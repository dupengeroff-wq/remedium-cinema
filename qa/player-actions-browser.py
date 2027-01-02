"""Private loopback only. Real room, two sessions, simulated VK in a separate origin."""
import json
import os
from pathlib import Path
import subprocess
import sys
from playwright.sync_api import expect, sync_playwright
from vk_fixture import SDK

ROOT = Path(__file__).resolve().parents[1]
THEMES = ['zero-two', 'none', 'nefertiti', 'sakura-night', 'hello-kitty-pink', 'coraline', 'new-year-night']


def scenario(browser, fixture):
    origin = fixture['origin']
    assert origin.startswith('https://127.0.0.1:')
    errors = []

    def local(route):
        url = route.request.url
        if url.startswith(origin + '/'):
            return route.continue_()
        if url == 'https://vkvideo.ru/js/api/videoplayer.js':
            return route.fulfill(content_type='application/javascript', body=SDK)
        if url.startswith('https://vkvideo.ru/video_ext.php?oid=-10&id=20&'):
            return route.fulfill(content_type='text/html', body="""<body style="margin:0">
                <button style="width:100%;height:100%" aria-label="Player"></button>
                <script>
                window.taps=0;
                document.querySelector('button').addEventListener('click',()=>taps++);
                </script></body>""")
        return route.abort()

    def theme(ctx, name):
        assert ctx.request.patch(origin+'/api/profile/theme', headers={'Origin': origin}, data={'theme': name}).ok

    def join(role, path):
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
                                  ignore_https_errors=True, service_workers='block', locale='ru-RU')
        ctx.route('**/*', local)
        name, value = fixture[role]['cookie'].split('=', 1)
        ctx.add_cookies([dict(name=name, value=value, url=origin+'/', httpOnly=True, secure=True)])
        theme(ctx, THEMES[0])
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(origin+path, wait_until='domcontentloaded')
        page.wait_for_function('inRoom && socket.connected')
        return page

    def idle(page):
        page.wait_for_function("""getComputedStyle(document.querySelector('.movie-actions')).opacity==='0' &&
            getComputedStyle(document.getElementById('shareMovie')).pointerEvents==='none'""", timeout=7500)

    def wake(page):
        # A browser tap must still reach the frame. Nothing covers the film.
        frame = page.frame_locator('#vk iframe').locator('button')
        before = frame.evaluate('()=>window.taps')
        frame.tap(timeout=6500)
        # Sample both properties in the same frame, before the next idle timer.
        page.wait_for_function("""getComputedStyle(document.querySelector('.movie-actions')).opacity==='1' &&
            getComputedStyle(document.getElementById('shareMovie')).pointerEvents==='auto'""", timeout=3000)
        assert frame.evaluate('()=>window.taps') == before+1

    def check_dialog(page, action, dialog, close):
        page.locator(action).tap()
        expect(page.locator(dialog)).to_be_visible()
        page.wait_for_timeout(3450)
        expect(page.locator('.movie-actions')).to_have_css('opacity', '1')
        page.locator(close).tap()
        expect(page.locator(dialog)).to_be_hidden()
        idle(page)

    host = join('owner', '/')
    link = host.evaluate("async()=> '/?room='+room+'&invite='+(await request('invite',null)).invite")
    guest = join('alice', link)
    assert host.evaluate("()=>request('media',{url:'https://vkvideo.ru/video-10_20',chatId})")['ok']
    for page in [host, guest]:
        page.wait_for_function('mediaReady && vkPlayer.getDuration()===3600')
        page.locator('#playerShell').scroll_into_view_if_needed()
    assert guest.locator('#finishMovie').is_hidden()
    host.bring_to_front()
    idle(host)
    host.evaluate("""()=>{
      const buttons=document.querySelector('.movie-actions');
      window.activity=[];
      document.getElementById('vk').addEventListener('animationstart',()=>{
        activity.push(performance.now());
      });
      new MutationObserver(()=>{
        if(buttons.classList.contains('actions-idle'))window.fadedAt=performance.now();
      }).observe(buttons,{attributes:true,attributeFilter:['class']});
    }""")
    wake(host)
    host.wait_for_timeout(900)
    wake(host)
    idle(host)
    delays = host.evaluate('[activity.length, fadedAt-activity[0], fadedAt-activity.at(-1)]')
    print('tap count and idle delays (ms)', delays, flush=True)
    assert delays[0]>=2 and delays[1]>3700 and 2950<=delays[2]<3800
    wake(host)
    check_dialog(host, '#finishMovie', '#finishMovieDialog', '#continueMovie')
    print('paused, repeated taps, idle reset, finish dialog OK', flush=True)
    host.evaluate("$('play').click()")
    guest.wait_for_function('getPlaying()')
    identity = host.evaluate('[mediaId,chatId,generation,muted]')
    start = host.evaluate('getTime()')
    idle(host)
    wake(host)
    check_dialog(host, '#shareMovie', '#movieInvite', '#movieInvite [data-close-panel]')
    guest.bring_to_front()
    idle(guest)
    wake(guest)
    assert guest.locator('#finishMovie').is_hidden()
    host.bring_to_front()
    host.set_viewport_size({'width':844,'height':390})
    host.wait_for_function("document.querySelector('#playerShell').classList.contains('is-fullscreen')")
    idle(host)
    wake(host)
    check_dialog(host, '#finishMovie', '#finishMovieDialog', '#continueMovie')
    wake(host)
    check_dialog(host, '#shareMovie', '#movieInvite', '#movieInvite [data-close-panel]')
    host.set_viewport_size({'width':390,'height':844})
    host.wait_for_function("!document.querySelector('#playerShell').classList.contains('is-fullscreen')")
    assert identity == host.evaluate('[mediaId,chatId,generation,muted]')
    assert host.evaluate('getPlaying()') and guest.evaluate('getPlaying()')
    assert host.evaluate('getTime()') > start + 10
    assert abs(host.evaluate('getTime()')-guest.evaluate('getTime()')) < 4
    print('portrait, landscape, share, permissions and sync OK', flush=True)
    for name in THEMES:
        if name != THEMES[0]:
            theme(host.context,name)
            host.reload(wait_until='domcontentloaded')
            host.wait_for_function('inRoom && mediaReady && isHost')
        assert host.evaluate("document.documentElement.hasAttribute('data-winter-theme')?'new-year-night':document.documentElement.dataset.siteTheme||'none'")==name
        host.locator('#playerShell').scroll_into_view_if_needed()
        idle(host)
        wake(host)
        left,right=[host.locator(sel).bounding_box() for sel in ['#finishMovie','#shareMovie']]
        assert left['width']==right['width']==left['height']==right['height']==44
        assert left['y']==right['y'] and right['x']-left['x']==50
        print(name, '44px controls and touch OK', flush=True)
    # Rotation enters the site player on touch devices during playback.
    host.evaluate("if (!getPlaying()) $('play').click()")
    host.wait_for_function('getPlaying()')
    host.set_viewport_size({'width':844,'height':390})
    host.wait_for_function("document.querySelector('#playerShell').classList.contains('is-fullscreen')")
    idle(host)
    wake(host)
    host.locator('#finishMovie').tap()
    host.locator('#confirmFinishMovie').tap()
    host.wait_for_function("!document.querySelector('#playerShell').classList.contains('is-fullscreen')")
    host.set_viewport_size({'width':390,'height':844})
    for page in [host, guest]:
        page.wait_for_function('!mediaId && !vkPlayer')
        assert page.locator('#shareMovie').is_hidden()
    host.locator('#cinemaMenuToggle').tap()
    host.locator('#cinemaMenu button[aria-controls="rcNotifications"]').tap()
    demo = host.locator('.rc-release-card').first
    expect(demo.locator('summary strong')).to_have_text('Версия 1.10.1')
    demo.locator('.rc-actions-try').tap()
    expect(demo.locator('.rc-actions-sample')).to_have_css('opacity','1')
    expect(demo.locator('.rc-actions-sample')).to_have_css('opacity','0',timeout=6500)
    assert host.evaluate('!mediaId && !vkPlayer')
    print('release demo isolated OK', flush=True)
    for page in [host, guest]:
        page.context.close()
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for engine in sys.argv[1:] or ['chromium','webkit']:
            child = subprocess.Popen(['node', 'qa/notifications-fixture.mjs'], cwd=ROOT, stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, text=True, env=dict(os.environ, RC_PAIR_BROWSER='1',
                                     REMEDIUM_TEST_NEON_QA='0', REMEDIUM_TEST_NATIVE_PG='0'))
            try:
                fixture = json.loads(child.stdout.readline())
                browser = getattr(pw, engine).launch(executable_path=os.getenv(engine.upper()+'_BIN'))
                try:
                    scenario(browser, fixture)
                    print(engine, 'OK', flush=True)
                finally:
                    browser.close()
            finally:
                child.stdin.close()
                child.wait(timeout=30)
