"""Offline regression for fullscreen chat. Real sockets, fake VK events, no remote access."""
import json
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright
from vk_fixture import SDK

ROOT = Path(__file__).resolve().parents[1]


def scenario(browser, fixture):
    origin = fixture['origin']
    assert origin.startswith('https://127.0.0.1:')

    def local(route):
        url = route.request.url
        if url.startswith(origin + '/'):
            return route.continue_()
        if url == 'https://vkvideo.ru/js/api/videoplayer.js':
            return route.fulfill(content_type='application/javascript', body=SDK)
        if url.startswith('https://vkvideo.ru/video_ext.php?oid=-10&id=20&'):
            return route.fulfill(content_type='text/html', body='<body style="background:white">')
        return route.abort()

    def join(role, path):
        ctx = browser.new_context(ignore_https_errors=True, service_workers='block')
        ctx.route('**/*', local)
        name, value = fixture[role]['cookie'].split('=', 1)
        ctx.add_cookies([dict(name=name, value=value, url=origin+'/', httpOnly=True, secure=True)])
        page = ctx.new_page()
        page.goto(origin+path, wait_until='domcontentloaded')
        page.wait_for_function('inRoom && socket.connected')
        return page

    def send(page, text):
        assert page.evaluate("text=>request('chat',{room,chatId,id:randomKey(),text})", text)['ok']

    host = join('owner', '/')
    link = host.evaluate("async()=> '/?room='+room+'&invite='+(await request('invite',null)).invite")
    guest = join('alice', link)
    assert host.evaluate("()=>request('media',{url:'https://vkvideo.ru/video-10_20',chatId})")['ok']
    for page in (host, guest):
        page.wait_for_function('mediaReady && vkPlayer.getDuration()===3600')
    host.evaluate("$('play').click()")
    guest.wait_for_function('getPlaying()')
    send(guest, 'before')
    host.wait_for_function('messages.length===1')
    for page in (host, guest):
        page.keyboard.press('f')
        page.wait_for_function("document.fullscreenElement===$('playerShell') || $('playerShell').classList.contains('is-fallback')")
        assert page.locator('#cinemaCaption').is_hidden()
    for sender, receiver in ((guest, host), (host, guest)):
        receiver.bring_to_front()
        before = receiver.evaluate('[generation,mediaId,chatId,muted]')
        send(sender, '<b>test</b>')
        receiver.wait_for_function("!$('cinemaCaption').hidden")
        caption = receiver.locator('#cinemaCaption')
        assert caption.text_content().endswith(': <b>test</b>')
        assert not caption.locator('b').count()
        # The gradient begins above the controls. White text must stay above
        # that layer while pointer input passes through to the player.
        assert caption.evaluate("""node => {
            const style = getComputedStyle(node);
            const panel = node.parentElement.querySelector('.controls');
            return style.pointerEvents === 'none' &&
                   Number(style.zIndex) > Number(getComputedStyle(panel).zIndex);
        }""")
        assert sender.locator('#cinemaCaption').is_hidden()
        send(sender, 'next')
        receiver.wait_for_function("$('cinemaCaption').textContent.endsWith(': next')")
        assert receiver.evaluate('getPlaying()')
        assert receiver.evaluate('[generation,mediaId,chatId,muted]') == before
        if sender == guest:
            receiver.wait_for_function("$('cinemaCaption').hidden")
    send(host, 'discard')
    assert host.evaluate("()=>request('watch-finish',{mediaId})")['ok']
    for page in (host, guest):
        page.wait_for_function("!mediaId && !vkPlayer && !messages.length && !$('cinemaCaption').textContent")
        page.context.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for engine in (pw.chromium, pw.webkit):
            child = subprocess.Popen(['node', 'qa/vk-loopback.mjs'], cwd=ROOT, stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, text=True, env=dict(os.environ, NODE_ENV='test',
                                     REMEDIUM_TEST_NEON_QA='0', REMEDIUM_TEST_NATIVE_PG='0'))
            try:
                fixture = json.loads(child.stdout.readline())
                browser = engine.launch(executable_path=os.getenv(engine.name.upper()+'_BIN'))
                scenario(browser, fixture)
                browser.close()
                print(engine.name, 'fullscreen chat OK', flush=True)
            finally:
                child.stdin.close()
                child.wait(timeout=30)
