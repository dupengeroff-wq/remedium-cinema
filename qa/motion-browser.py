"""Loopback-only Playwright regression tests. Select REMEDIUM_QA_ENGINE=chromium or webkit."""
import json
import os
from pathlib import Path
import subprocess
import uuid

from playwright.sync_api import expect, sync_playwright


def page_for(browser, origin, path, account):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True,
                                  service_workers='block', ignore_https_errors=True)
    key, value = account['cookie'].split('=', 1)
    context.add_cookies([dict(name=key, value=value, url=origin + '/', secure=True, httpOnly=True)])
    context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
    page = context.new_page()
    page.goto(origin + path, wait_until='domcontentloaded')
    return page


def check_wish_transition(page):
    toggle = page.locator('#cinemaMenuToggle')
    toggle.tap()
    expect(page.locator('#cinemaMenu')).to_have_css('transform', 'none')
    # Inspect the same rendering turn. Waiting for the dialog to settle misses
    # the sliding edge of the drawer behind the blurred backdrop.
    state = page.locator('#wishOpen').evaluate("""button => {
        button.click();
        const menu = document.getElementById('cinemaMenu');
        const scrim = document.getElementById('cinemaMenuScrim');
        return [document.getElementById('wishCompose').open,
                getComputedStyle(menu).visibility, getComputedStyle(scrim).display];
    }""")
    assert state == [True, 'hidden', 'none'], state
    expect(page.locator('#wishTitle')).to_be_focused()
    page.locator('#wishCancel').tap()
    expect(toggle).to_be_focused()


def run(browser, data):
    origin = data['origin']
    assert origin.startswith('https://127.0.0.1:')
    path = '/messages/' + data['dialog']
    page = page_for(browser, origin, path, data['alice'])
    page.set_default_timeout(25000)
    page.locator('.direct-bubble').first.wait_for()
    page.locator('.direct-compose textarea').fill('Длинная тестовая реплика для прокрутки. ' * 45)
    page.locator('.direct-send').click()
    expect(page.locator('.direct-compose textarea')).to_have_value('', timeout=15000)
    page.reload()
    page.wait_for_function("""() => {
        const n=document.querySelector('.direct-stream');
        return n && n.scrollTop > 220;
    }""")
    # Hold the GET while the reader moves up. The new message is our
    # completion signal, independent of how the client paints its rows.
    other = page_for(browser, origin, path, data['bob'])
    other.locator('.direct-bubble').first.wait_for()
    url = origin + '/api/dialogs/' + data['dialog'] + '/messages'
    held = []
    page.context.route('**/api/dialogs/*/messages', lambda route: held.append(route) if route.request.method == 'GET' else route.continue_())
    with page.expect_request(lambda r: r.url == url and r.method == 'GET'):
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    stream = page.locator('.direct-stream')
    stream.evaluate('n => n.scrollTop=70')
    incoming = 'Новая реплика для проверки позиции'
    response = other.request.post(url, headers={'Origin': origin},
                                  data={'body': incoming, 'clientId': str(uuid.uuid4())})
    assert response.ok
    for _ in range(50):
        if held:
            break
        page.wait_for_timeout(50)
    assert held
    page.context.unroute('**/api/dialogs/*/messages')
    for route in held:
        route.continue_()
    expect(stream).to_contain_text(incoming, timeout=15000)
    assert abs(stream.evaluate('n=>n.scrollTop') - 70) <= 1
    print('R9-01 OK')
    other.context.close()

    page.emulate_media(reduced_motion='no-preference')
    page.goto(origin+'/profile')
    page.locator('.profile-view').wait_for()
    page.wait_for_function("!document.documentElement.hasAttribute('data-appearance-revealed')")
    for mode in ('reduce', 'no-preference'):
        page.emulate_media(reduced_motion=mode)
        expect(page.locator('.appearance-gate')).to_be_hidden()
    for quality in ('light', 'full'):
        page.evaluate('q=>CinemaAppearance.setGlassQuality(q)', quality)
        assert page.evaluate("!document.documentElement.hasAttribute('data-appearance-revealed')")
    print('R9-02 OK')
    dialog = page.locator('#socialDialog')
    for mode in ('no-preference', 'reduce'):
        page.emulate_media(reduced_motion=mode)
        for selector in ('.profile-settings-action', '.profile-theme-toggle'):
            trigger = page.locator(selector)
            for key in ('Escape', 'Enter'):
                trigger.press('Enter')
                expect(dialog).to_be_visible()
                if key == 'Escape':
                    page.keyboard.press(key)
                else:
                    page.locator('.dialog-close').press(key)
                expect(trigger).to_be_focused()
                assert dialog.evaluate('n=>!n.open && !n.inert')
    print('R9-03 OK')
    page.emulate_media(reduced_motion='no-preference')
    check_wish_transition(page)
    assert page.request.patch(origin+'/api/profile/theme', headers={'Origin': origin},
                              data={'theme': 'zero-two'}).ok
    page.add_init_script("""window.entryMotion=[];
        document.addEventListener('transitionstart',e=>{
            if(e.target.id==='entry')entryMotion.push(e.propertyName);
        })""")
    pending = []
    page.context.route('**/socket.io/?*', lambda route: pending.append(route))
    # Keep this an internal visit so the connection overlay under test is visible.
    page.goto(origin+'/', referer=page.url, wait_until='domcontentloaded')
    page.wait_for_function("""document.documentElement.dataset.siteTheme==='zero-two' &&
        !document.documentElement.hasAttribute('data-appearance-pending') &&
        document.querySelector('#entry').dataset.entryPhase==='connecting'""")
    expect(page.locator('#entry')).to_be_visible()
    page.wait_for_function("getComputedStyle(document.querySelector('#entry')).opacity==='1'")
    for _ in range(50):
        if pending:
            break
        page.wait_for_timeout(50)
    assert pending
    page.context.unroute('**/socket.io/?*')
    for route in pending:
        route.continue_()
    expect(page.locator('#movieSourceToggle')).to_be_enabled(timeout=20000)
    expect(page.locator('#entry')).to_be_hidden()
    if page.evaluate("CSS.supports('transition-behavior: allow-discrete')"):
        page.wait_for_function("entryMotion.includes('opacity')")
    check_wish_transition(page)
    page.locator('#movieSourceToggle').click()
    expect(page.locator('#movieSourcePanel')).to_be_visible()
    print('R9-04 OK')
    page.context.close()


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    engine = os.environ.get('REMEDIUM_QA_ENGINE', 'chromium')
    fixture = subprocess.Popen(['node', 'qa/notifications-fixture.mjs'], cwd=root,
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                               env={**os.environ, 'REMEDIUM_TEST_NEON_QA': '0', 'REMEDIUM_QA_DATABASE_URL': ''})
    try:
        data = json.loads(fixture.stdout.readline())
        with sync_playwright() as pw:
            launch = {}
            if engine == 'chromium' and os.environ.get('RC_CHROMIUM_BINARY'):
                launch['executable_path'] = os.environ['RC_CHROMIUM_BINARY']
            browser = getattr(pw, engine).launch(**launch)
            run(browser, data)
            browser.close()
    finally:
        fixture.stdin.close()
        try:
            fixture.wait(timeout=15)
        except subprocess.TimeoutExpired:
            fixture.terminate()
            fixture.wait(timeout=10)
    assert fixture.returncode == 0
