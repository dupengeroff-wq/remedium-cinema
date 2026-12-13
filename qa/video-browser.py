"""Playback QA on the local HTTPS fixture. --live needs public, embeddable media.
Install Playwright, a browser with H.264 and VP8 support, ffmpeg and openssl first.
No production accounts, cookies or database connections are used.
"""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import uuid
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
engine = os.environ.get('REMEDIUM_QA_ENGINE', 'chromium')
external = '--live' in sys.argv
# Chromium's private contexts can block storage used by third-party frames.
# A separate temporary ordinary profile per participant uses browser defaults.
fresh_profile = '--profile' in sys.argv and engine == 'chromium'
blocked = set()
errors = []
env = {k: v for k, v in os.environ.items()
       if k not in ('DATABASE_URL', 'REMEDIUM_QA_DATABASE_URL', 'REMEDIUM_TEST_NEON_QA', 'REMEDIUM_TEST_NATIVE_PG')}


def track(request):
    host = urlsplit(request.url).hostname or ''
    if re.search(r'(^|.)(b-cdn.net|bunny.net|bunnycdn.com|videobb.[^.]+)$', host):
        blocked.add(host)


def record_error(error):
    # The message and stack can contain full URLs. Emit only known diagnostic markers.
    cause = next((name for name in ('localStorage', 'sessionStorage', 'indexedDB', 'cookie',
                  'cross-origin', 'postMessage', 'Permissions Policy') if name in error.message), '')
    scripts = set(re.findall(r'https?://([a-zA-Z0-9.-]+)', error.stack or ''))
    name = next((kind for kind in ('SecurityError', 'TypeError', 'SyntaxError', 'ReferenceError')
                 if kind in error.name), 'PageError')
    errors.append((name, cause, sorted(scripts)[:3]))


def open_room(browser, account, path, mobile):
    options = dict(ignore_https_errors=True, is_mobile=mobile, has_touch=mobile,
                   viewport={'width': 390, 'height': 844} if mobile else {'width': 1366, 'height': 850})
    if '--reduced-motion' in sys.argv:
        options['reduced_motion'] = 'reduce'
    if fresh_profile:
        context = browser.launch_persistent_context('', **launch, **options)
        print('Temporary Chromium profile', context.browser.version, flush=True)
    else:
        context = browser.new_context(**options)
    name, value = account['cookie'].split('=', 1)
    context.add_cookies([{'name': name, 'value': value, 'url': origin+'/', 'httpOnly': True, 'secure': True}])
    context.on('request', track)
    if not external:
        context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
    page = context.new_page()
    page.set_default_timeout(20000)
    page.on('pageerror', record_error)
    page.add_init_script('''if (window === window.top) {
      window.ruEvents = [];
      window.addEventListener('message', e=>{
        if(e.origin!=='https://rutube.ru' || e.source!==document.querySelector('#vk iframe')?.contentWindow)return;
        let msg=e.data;
        try { if(typeof msg==='string') msg=JSON.parse(msg); } catch { return; }
        if(['player:ready','player:init','player:error','player:playStart','player:playComplete'].includes(msg?.type))
          window.ruEvents.push(msg.type);
        if(msg?.type==='player:changeState' &&
            ['playing','pause','paused','stopped','buffering','seeking'].includes(msg?.data?.state))
          window.ruEvents.push(msg.data.state);
      });
    }''')
    page.goto(origin+path, wait_until='domcontentloaded')
    return page


def choose(page, url):
    if not page.locator('#url').is_visible():
        page.locator('#movieSourceToggle').click()
    page.locator('#url').fill(url)
    page.locator('#load').click()


def invite_guest(browser, host):
    response = host.context.request.post(origin+'/api/friends/'+fixture['bob']['id']+'/invite',
                                         headers={'Origin': origin}, data={'clientId': str(uuid.uuid4())})
    assert response.status == 201
    invite = response.json()['message']['invite']
    guest = open_room(browser, fixture['bob'], '/?room='+invite['room']+'&invite='+invite['code'], True)
    guest.wait_for_function("inRoom && !isHost")
    return guest


def diagnostic(page):
    # Only controlled labels and counts. Never print provider payloads, query strings or cookies.
    return page.evaluate("""() => ({source:media?.type, ready:mediaReady, playing:getPlaying(),
        duration:getDuration(),
        time:getTime(), prompt:playbackPrompt,
        fullscreen:document.querySelector('#playerShell').classList.contains('is-fullscreen'),
        events:window.ruEvents.slice(-6), frames:document.querySelectorAll('#vk iframe').length,
        status:document.querySelector('#playerStatus').innerText.slice(0,120)})""")


def reveal_controls(page):
    # The iframe owns pointer movement over the picture. The cinema's reveal
    # strip is at the bottom of the fullscreen shell.
    shell = page.locator('#playerShell')
    box = shell.bounding_box()
    page.mouse.move(box['x']+box['width']/2, box['y']+box['height']-10)
    expect(shell).not_to_have_class(re.compile('controls-hidden'))


def video_stats(page):
    samples = []
    for frame in page.frames[1:]:
        if not frame.is_detached():
            samples.extend(frame.locator('video').evaluate_all("""vs=>vs.map(v=>({
                time:v.currentTime, frames:v.getVideoPlaybackQuality().totalVideoFrames,
                width:v.videoWidth, paused:v.paused, ready:v.readyState, error:v.error?.code
            }))"""))
    return samples


def verify_paused(page, position):
    assert not page.evaluate('getPlaying()')
    assert abs(page.evaluate('getTime()')-position) < .5
    videos = [v for v in video_stats(page) if v['width'] and v['frames']]
    assert videos and all(v['paused'] for v in videos), 'Embedded video has not paused'


def decoded_sample(page):
    deadline = time.monotonic()+15
    while time.monotonic() < deadline:
        values = [[s['time'], s['frames']] for s in video_stats(page)
                  if not s['paused'] and s['width'] and s['frames'] > 0]
        if values:
            return max(values, key=lambda x: x[1])
        page.wait_for_timeout(200)
    raise AssertionError('No playing video element')


def replace_with_file(host, pages):
    if host.locator('#playerShell').evaluate("e=>e.classList.contains('is-fullscreen')"):
        reveal_controls(host)
        host.locator('#full').click()
    choose(host, origin+'/qa-video.mp4')
    for p in pages:
        p.wait_for_function("media?.type==='video' && mediaReady && !document.querySelector('#vk iframe')")


def check_pair(browser):
    host = open_room(browser, fixture['alice'], '/', '--mobile' in sys.argv)
    expect(host.locator('#movieSourceToggle')).to_be_enabled(timeout=20000)
    guest = invite_guest(browser, host)
    pages = [host, guest]
    requested = [set(), set()]
    for idx, page in enumerate(pages):
        page.on('request', lambda req, i=idx: requested[i].add(urlsplit(req.url).path)
                if urlsplit(req.url).hostname == 'rutube.ru' else None)
    stage = 'submit'
    try:
        choose(host, os.environ['RC_RUTUBE_URL'])
        stage = 'resolve and broadcast'
        for page in pages:
            page.wait_for_function("media?.type==='rutube' && new URL(media.url).hostname!=='r2be.ru'")
        identity = host.evaluate('[mediaId,media.id,media.url,media.embed]')
        assert guest.evaluate('[mediaId,media.id,media.url,media.embed]') == identity
        if os.getenv('RC_EXPECT_RUTUBE_ID'):
            assert identity[1] == os.environ['RC_EXPECT_RUTUBE_ID']
        path = '/play/embed/'+identity[1]
        assert urlsplit(identity[3]).path.rstrip('/') == path
        host.wait_for_timeout(1200)
        accepted = [any(x.rstrip('/') == path for x in group) for group in requested]
        print('Host and mobile guest agree on expanded URL and identity. Embed requests', accepted, flush=True)
        assert all(accepted)
        stage = 'reload guest'
        guest.reload(wait_until='domcontentloaded')
        guest.wait_for_function('inRoom && media?.type==="rutube"')
        assert guest.evaluate('[mediaId,media.id,media.url,media.embed]') == identity
        print('Guest reload preserved source', flush=True)
        stage = 'player ready'
        for page in pages:
            page.wait_for_function('mediaReady', timeout=24000)
        host.bring_to_front()
        host.keyboard.press('Escape')
        host.locator('#movieSourceToggle').focus()
        host.keyboard.press('f')
        stage = 'fullscreen'
        expect(host.locator('#playerShell')).to_have_class(re.compile('is-fullscreen'))
        stage = 'play control'
        host.locator('#play').click()
        for page in pages:
            stage = 'guest start' if page == guest else 'host start'
            page.wait_for_function("getPlaying() || !!document.querySelector('#soundPrompt').offsetWidth",
                                   polling=200, timeout=25000)
            print(stage, diagnostic(page), flush=True)
            if page.evaluate("!getPlaying() && waitingForPlaybackTap() && playbackPrompt==='start'"):
                if page == guest:
                    page.locator('#soundPrompt').tap()
                else:
                    page.locator('#soundPrompt').click()
            stage = 'guest progress' if page == guest else 'host progress'
            page.wait_for_function('getPlaying() && getTime() > 0.1', polling=200, timeout=30000)
            print(stage, decoded_sample(page), flush=True)
        stage = 'decode'
        before = [decoded_sample(p) for p in pages]
        host.wait_for_timeout(2000)
        after = [decoded_sample(p) for p in pages]
        print('Pair seconds and frames', before, after, flush=True)
        for start, end in zip(before, after):
            assert end[0] > start[0] and end[1] > start[1]
        host.bring_to_front()
        stage = 'pause'
        reveal_controls(host)
        host.locator('#play').click()
        for page in pages:
            page.wait_for_function('!getPlaying()')
        stopped = [p.evaluate('getTime()') for p in pages]
        host.wait_for_timeout(1200)
        assert abs(stopped[0]-stopped[1]) < 1.5
        for p, t in zip(pages, stopped):
            verify_paused(p, t)
        stage = 'seek'
        reveal_controls(host)
        host.locator('#forward').click()
        host.wait_for_timeout(1300)
        for p in pages:
            p.wait_for_function('t=>Math.abs(getTime()-t)<1.5', arg=stopped[0]+10)
        print('Pair paused', stopped, 'seek', [p.evaluate('getTime()') for p in pages], flush=True)
        stage = 'resume'
        reveal_controls(host)
        host.locator('#play').click()
        for p in pages:
            p.wait_for_function('t=>getPlaying() && getTime()>t+11', arg=stopped[0])
        stage = 'switch'
        replace_with_file(host, pages)
        print('Resume and source replacement OK', flush=True)
    except Exception as exc:
        print('Pair UNVERIFIED', stage, type(exc).__name__, [(diagnostic(p), video_stats(p)) for p in pages], flush=True)
        if stage != 'switch':
            try:
                replace_with_file(host, pages)
                print('Source replacement after failure OK', flush=True)
            except Exception as switch_error:
                print('Replacement UNVERIFIED', type(switch_error).__name__, flush=True)
        raise AssertionError('Pair failed at '+stage) from None
    finally:
        for page in pages:
            page.context.close()


def check_mobile_controls(guest):
    for size in [(390, 844), (844, 390)]:
        guest.set_viewport_size({'width':size[0], 'height':size[1]})
        guest.locator('#full').tap()
        expect(guest.locator('#playerShell')).to_have_class(re.compile('is-fullscreen'))
        guest.wait_for_function('''() => {
            const buttons = ['sound','full'].map(id=>document.getElementById(id).getBoundingClientRect());
            return buttons.every(b=>b.width && b.height && b.left>=0 && b.right<=innerWidth+1 &&
                b.top>=0 && b.bottom<=innerHeight+1) && buttons[0].right<=buttons[1].left;
        }''')
        was_muted = guest.evaluate('video.muted')
        for state in [not was_muted, was_muted]:
            guest.locator('#sound').tap()
            guest.wait_for_function('state=>video.muted===state', arg=state)
        guest.locator('#full').tap()
        expect(guest.locator('#playerShell')).not_to_have_class(re.compile('is-fullscreen'))
    guest.set_viewport_size({'width':390, 'height':844})


def check_files(browser):
    host = open_room(browser, fixture['alice'], '/', False)
    expect(host.locator('#movieSourceToggle')).to_be_enabled(timeout=15000)
    choose(host, origin+'/old.m3u8')
    expect(host.locator('#movieSourceStatus')).to_contain_text('RuTube')
    guest = invite_guest(browser, host)
    for ext in ['mp4', 'webm']:
        url = origin+'/qa-video.'+ext
        choose(host, url)
        for page in [host, guest]:
            page.wait_for_function("url=>{const v=document.querySelector('#video');return v.currentSrc===url && v.readyState>=3}", arg=url)
        expect(host.locator('#movieSourcePanel')).to_be_hidden()
        host.locator('#play').click()
        for page in [host, guest]:
            if page == guest:
                page.wait_for_function("!document.querySelector('#video').paused || !!document.querySelector('#soundPrompt').offsetWidth")
                if page.locator('#video').evaluate('v=>v.paused'):
                    page.locator('#soundPrompt').tap()
            page.wait_for_function("""()=>{const v=document.querySelector('#video');
                return !v.paused && v.currentTime>.6 && v.videoWidth>0 && v.getVideoPlaybackQuality().totalVideoFrames>1}""")
        samples = [page.locator('#video').evaluate('v=>[v.currentTime,v.getVideoPlaybackQuality().totalVideoFrames]') for page in [host, guest]]
        host.locator('#full').click()
        expect(host.locator('#playerShell')).to_have_class(re.compile('is-fullscreen'))
        host.locator('#play').click()
        for page in [host, guest]:
            page.wait_for_function("document.querySelector('#video').paused")
        host.locator('#full').click()
        expect(host.locator('#playerShell')).not_to_have_class(re.compile('is-fullscreen'))
        host.locator('#forward').click()
        for page in [host, guest]:
            page.wait_for_function("document.querySelector('#video').currentTime >= 10")
        if ext == 'mp4':
            check_mobile_controls(guest)
            previous = guest.evaluate('socket.id')
            guest.evaluate('socket.io.engine.close()')
            guest.wait_for_function('previous=>inRoom && socket.connected && socket.id!==previous', arg=previous)
            guest.wait_for_function("!isHost && mediaReady && !getPlaying() && getTime()>=10")
            guest.reload(wait_until='domcontentloaded')
            guest.wait_for_function("inRoom && !isHost && mediaReady && !getPlaying() && getTime()>=10")
            print('Mobile touch, rotate, fullscreen, mute, reconnect and reload OK', flush=True)
        print(ext, 'host and mobile guest [seconds, frames]', samples, 'pause and seek OK', flush=True)
    guest.context.close()
    host.context.close()


def check_services(browser):
    # No mocks in this path. Only count observed, progressing playback of a real video.
    samples = [('rutube', 'https://rutube.ru/video/a930fc3d073038eaf4fdc962e0e6b5cb/'),
               ('youtube', 'https://youtu.be/M7lc1UVf-VE'),
               ('vk', 'https://vkvideo.ru/video-216232488_456240345')]
    failed = []
    for (provider, sample), user in zip(samples, ['alice', 'bob', 'eve']):
        if '--rutube' in sys.argv and provider != 'rutube':
            continue
        page = open_room(browser, fixture[user], '/', '--mobile' in sys.argv)
        failures = set()
        page.on('requestfailed', lambda req: failures.add((urlsplit(req.url).hostname, 'failed')))
        page.on('response', lambda res: failures.add((urlsplit(res.url).hostname, res.status)) if res.status>=400 else None)
        stage = 'submit'
        try:
            choose(page, os.environ.get('RC_'+provider.upper()+'_URL', sample))
            stage = 'ready'
            page.wait_for_function("p=>media?.type===p && mediaReady", arg=provider, timeout=22000)
            stage = 'play'
            # Embedded players own inline controls. Use the site's fullscreen controls.
            page.keyboard.press('Escape')
            page.locator('#movieSourceToggle').focus()
            page.keyboard.press('f')
            page.locator('#play').click()
            page.wait_for_function("getPlaying() && getTime() > 0.1", timeout=40000)
            before = page.evaluate('getTime()')
            stage = 'first frame'
            first = decoded_sample(page)
            stage = 'progress'
            page.wait_for_function("t=>getPlaying() && getTime() > t+1", arg=before, timeout=15000)
            last = decoded_sample(page)
            print(provider, 'seconds and frames', first, last, flush=True)
            assert last[0] > first[0] and last[1] > first[1]
            stage = 'decode'
            assert last[0] > 0 and last[1] > 2, 'No decoded frames'
            stage = 'pause control'
            reveal_controls(page)
            page.locator('#play').click()
            stage = 'pause event'
            page.wait_for_function('!getPlaying()', timeout=8000)
            paused = page.evaluate('getTime()')
            page.wait_for_timeout(1100)
            verify_paused(page, paused)
            print(provider, 'progress, decoded frames, pause verified', flush=True)
        except Exception as exc:
            failed.append(provider)
            print(provider, 'UNVERIFIED', stage, type(exc).__name__, diagnostic(page), video_stats(page),
                  'failed hosts', list(failures)[:8], flush=True)
        finally:
            page.context.close()
    assert not failed, 'External playback unverified: '+', '.join(failed)


if not external:
    env['REMEDIUM_QA_WEBM'] = '1'
process = subprocess.Popen(['node', 'qa/notifications-fixture.mjs'], cwd=root, env=env,
                           stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
try:
    fixture = json.loads(process.stdout.readline())
    origin = fixture['origin']
    assert urlsplit(origin).hostname == '127.0.0.1'
    with sync_playwright() as pw:
        proxy = os.getenv('HTTPS_PROXY') if external else None
        launch = dict(
            proxy={'server':proxy, 'bypass':'localhost,127.0.0.1'} if proxy else None,
            executable_path=os.environ.get('RC_CHROMIUM') if engine == 'chromium' else None)
        browser = getattr(pw, engine)
        if not fresh_profile:
            browser = browser.launch(**launch)
            print(engine, browser.version, flush=True)
        try:
            if external and '--pair' in sys.argv:
                check_pair(browser)
            else:
                (check_services if external else check_files)(browser)
        finally:
            if not fresh_profile:
                browser.close()
            print('Retired hosts contacted:', sorted(blocked), 'page errors:', errors[:4], flush=True)
        assert not blocked and not errors
finally:
    process.stdin.close()
    process.wait(timeout=20)
