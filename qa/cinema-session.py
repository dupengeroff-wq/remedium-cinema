"""Two independent viewers, real loopback TLS, Socket.IO and a generated movie."""
import json
import os
import subprocess
import uuid
from pathlib import Path
from playwright.sync_api import expect, sync_playwright


def viewer(browser, name, path):
    context = browser.new_context(ignore_https_errors=True, has_touch=True,
                                  viewport={'width': 390, 'height': 844})
    key, value = env[name]['cookie'].split('=', 1)
    context.add_cookies([dict(name=key, value=value, url=origin+'/', secure=True, httpOnly=True)])
    context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
    page = context.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror', lambda error: errors.append(error.name))
    page.goto(origin+path, wait_until='domcontentloaded')
    return page


def watch(browser):
    host = viewer(browser, 'alice', '/')
    host.click('#movieSourceToggle')
    host.fill('#url', origin+'/qa-video.mp4')
    host.click('#load')
    host.wait_for_function('document.querySelector("#video").readyState>=2')
    response = host.request.post(origin+'/api/friends/'+env['bob']['id']+'/invite',
                                 headers={'Origin': origin}, data={'clientId': str(uuid.uuid4())})
    assert response.status == 201
    invitation = response.json()['message']['invite']
    guest = viewer(browser, 'bob', '/?room='+invitation['room']+'&invite='+invitation['code'])
    guest.wait_for_function("document.body.classList.contains('guest-view') && !!document.querySelector('#video').src")
    expect(guest.locator('#finishMovie')).to_be_hidden()
    expect(host.locator('#askPause')).to_be_hidden()
    expect(guest.locator('#askPause')).to_be_visible()
    print('PASS host, invitation, guest controls', flush=True)
    host.locator('#video').evaluate('v=>{v.muted=true;return v.play()}')
    guest.wait_for_function("!document.querySelector('#video').paused || !document.querySelector('#soundPrompt').classList.contains('hidden')")
    if guest.locator('#soundPrompt').is_visible() and guest.locator('#video').evaluate('v=>v.paused'):
        guest.click('#soundPrompt')
    for page in [host, guest]:
        page.wait_for_function("!document.querySelector('#video').paused && document.querySelector('#video').currentTime>.25")
    guest.tap('#askPause')
    expect(host.locator('#pauseNotice')).to_contain_text('просит сделать паузу')
    guest.tap('#askPause')
    host.locator('#video').evaluate('v=>v.pause()')
    guest.wait_for_function("document.querySelector('#video').paused")
    expect(host.locator('#messages .room-chat-event').filter(has_text='просит сделать паузу')).to_have_count(1)
    host.locator('#video').evaluate('v=>{v.currentTime=12}')
    guest.wait_for_function("document.querySelector('#video').currentTime>=10")
    drift = abs(host.locator('#video').evaluate('v=>v.currentTime')-guest.locator('#video').evaluate('v=>v.currentTime'))
    assert drift < 0.5, drift
    print('PASS play, hand, pause, seek. Paused drift (s)', round(drift, 3), flush=True)
    host.evaluate("CinemaUI.toggleFullscreen()")
    host.click('#forward')
    guest.wait_for_function("document.querySelector('#video').currentTime>21")
    host.click('#back')
    guest.wait_for_function("Math.abs(document.querySelector('#video').currentTime-12)<.5")
    host.evaluate("CinemaUI.toggleFullscreen()")
    print('PASS fullscreen +10 and -10', flush=True)
    line = 'Тестовая реплика 🎬'
    guest.fill('#message', line)
    expect(host.locator('#roomTyping')).to_be_visible()
    guest.click('#send')
    expect(host.locator('#messages')).to_contain_text(line)
    expect(host.locator('#roomTyping')).to_be_hidden()
    guest.context.close()
    expect(host.locator('#messages')).to_contain_text('покинул')
    guest = viewer(browser, 'bob', '/?room='+invitation['room'])
    expect(guest.locator('#askPause')).to_be_visible()
    expect(guest.locator('#messages').get_by_text(line, exact=True)).to_have_count(1)
    print('PASS typing, chat, departure and rejoin', flush=True)
    host.click('#finishMovie')
    host.click('#confirmFinishMovie')
    expect(host.locator('#finishMovie')).to_be_hidden()
    expect(guest.locator('#messages')).not_to_contain_text(line)
    expect(guest.locator('#messages')).to_contain_text('Совместный просмотр завершён')
    assert not errors, errors
    print('PASS finish and chat reset', flush=True)


errors = []
root = Path(__file__).resolve().parents[1]
child = subprocess.Popen(['node', 'qa/notifications-fixture.mjs'], cwd=root,
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
try:
    env = json.loads(child.stdout.readline())
    origin = env['origin']
    assert origin.startswith('https://127.0.0.1:')
    with sync_playwright() as pw:
        engine = os.getenv('REMEDIUM_QA_ENGINE', 'chromium')
        executable = os.getenv('RC_CHROMIUM_BINARY') if engine == 'chromium' else None
        with getattr(pw, engine).launch(executable_path=executable) as browser:
            watch(browser)
finally:
    child.stdin.close()
    child.wait(timeout=20)
