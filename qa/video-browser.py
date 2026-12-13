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
import uuid
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
engine = os.environ.get('REMEDIUM_QA_ENGINE', 'chromium')
external = '--live' in sys.argv
blocked = set()
errors = []
env = {k: v for k, v in os.environ.items()
       if k not in ('DATABASE_URL', 'REMEDIUM_QA_DATABASE_URL', 'REMEDIUM_TEST_NEON_QA', 'REMEDIUM_TEST_NATIVE_PG')}


def track(request):
    host = urlsplit(request.url).hostname or ''
    if re.search(r'(^|.)(b-cdn.net|bunny.net|bunnycdn.com|videobb.[^.]+)$', host):
        blocked.add(host)


def open_room(browser, account, path, mobile):
    context = browser.new_context(ignore_https_errors=True, is_mobile=mobile, has_touch=mobile,
                                  viewport={'width': 390, 'height': 844} if mobile else {'width': 1366, 'height': 850})
    name, value = account['cookie'].split('=', 1)
    context.add_cookies([{'name': name, 'value': value, 'url': origin+'/', 'httpOnly': True, 'secure': True}])
    context.on('request', track)
    if not external:
        context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
    page = context.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror', lambda e: errors.append(e.name))
    page.goto(origin+path, wait_until='domcontentloaded')
    return page


def choose(page, url):
    if not page.locator('#url').is_visible():
        page.locator('#movieSourceToggle').click()
    page.locator('#url').fill(url)
    page.locator('#load').click()


def check_files(browser):
    host = open_room(browser, fixture['alice'], '/', False)
    expect(host.locator('#movieSourceToggle')).to_be_enabled(timeout=15000)
    choose(host, origin+'/old.m3u8')
    expect(host.locator('#movieSourceStatus')).to_contain_text('RuTube')
    response = host.context.request.post(origin+'/api/friends/'+fixture['bob']['id']+'/invite',
                                         headers={'Origin': origin}, data={'clientId': str(uuid.uuid4())})
    assert response.status == 201
    invite = response.json()['message']['invite']
    guest = open_room(browser, fixture['bob'], '/?room='+invite['room']+'&invite='+invite['code'], True)
    guest.wait_for_function("document.body.classList.contains('guest-view')")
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
        try:
            choose(page, os.environ.get('RC_'+provider.upper()+'_URL', sample))
            page.wait_for_function("p=>media?.type===p && mediaReady", arg=provider, timeout=22000)
            # Embedded players own inline controls. Use the site's fullscreen controls.
            page.keyboard.press('Escape')
            page.locator('#movieSourceToggle').focus()
            page.keyboard.press('f')
            page.locator('#play').click()
            page.wait_for_function("getPlaying() && getTime() > 0.1", timeout=40000)
            before = page.evaluate('getTime()')
            page.wait_for_function("t=>getPlaying() && getTime() > t+1", arg=before, timeout=15000)
            frames = [f for f in page.frames if f != page.main_frame and f.locator('video').count()]
            assert frames, 'No observable video element'
            decoded = """()=>Array.from(document.querySelectorAll('video')).some(v=>
                !v.paused && v.currentTime>0 && v.videoWidth>0 && v.getVideoPlaybackQuality().totalVideoFrames>2)"""
            assert any(f.evaluate(decoded) for f in frames), 'No decoded frames'
            page.mouse.move(20, 20)
            page.locator('#play').click()
            page.wait_for_function('!getPlaying()', timeout=8000)
            print(provider, 'progress, decoded frames, pause verified', flush=True)
        except Exception as exc:
            failed.append(provider)
            print(provider, 'UNVERIFIED', type(exc).__name__, page.locator('#playerStatus').inner_text(),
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
        browser = getattr(pw, engine).launch(executable_path=os.environ.get('RC_CHROMIUM') if engine == 'chromium' else None)
        print(engine, browser.version, flush=True)
        try:
            (check_services if external else check_files)(browser)
        finally:
            browser.close()
            print('Retired hosts contacted:', sorted(blocked), 'page errors:', errors[:4], flush=True)
        assert not blocked and not errors
finally:
    process.stdin.close()
    process.wait(timeout=20)
