"""Run with REMEDIUM_QA_ENGINE=chromium or webkit, using disposable local accounts only."""
import hashlib
from vk_fixture import route_vk, SDK
import json
import os
from pathlib import Path
import subprocess
import uuid

from playwright.sync_api import expect, sync_playwright


def page_for(browser, origin, path, account=None):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True,
                                  reduced_motion='reduce', ignore_https_errors=True)
    if account:
        key, value = account['cookie'].split('=', 1)
        context.add_cookies([dict(name=key, value=value, url=origin + '/', secure=True, httpOnly=True)])
    context.route('**/*',lambda route:route_vk(route,origin))
    if path=='/' or path.startswith('/?'):
        context.add_init_script(SDK)
    page = context.new_page()
    page.set_default_timeout(12000)
    page.goto(origin + path, wait_until='domcontentloaded')
    page.evaluate('document.fonts.ready')
    return page


def access(page):
    tabs = page.locator('.auth-tabs button')
    expect(tabs).to_have_count(2)
    for index in (1, 0):
        tab = tabs.nth(index)
        tab.press('Enter')
        expect(tab).to_be_focused()
        expect(tab).to_have_attribute('aria-pressed', 'true')
        for name in ('login', 'password'):
            field = page.locator(f'.auth-form [name={name}]').first
            row = field.locator('..')
            row.tap(position={'x': 15, 'y': 24})
            expect(field).to_be_focused()
            field.blur()
            row.click(position={'x': 115, 'y': 5})
            expect(field).to_be_focused()
        eye = row.locator('button')
        eye.press('Enter')
        expect(field).to_have_attribute('type', 'text')
        expect(eye).to_be_focused()
        eye.press('Enter')
        expect(field).to_have_attribute('type', 'password')


def profile_frame(page):
    clipped = 'getComputedStyle(document.body).clipPath.startsWith("path(")'
    page.wait_for_function(clipped)
    shell = page.locator('.profile-view')
    expect(shell).to_have_css('border-bottom-left-radius', '16px')
    expect(shell).to_have_css('box-shadow', 'none')
    for selector, panel in [('#cinemaMenuToggle', '#cinemaMenu.is-open'),
                            ('.profile-settings-action', '#socialDialog[open]')]:
        page.locator(selector).click()
        expect(page.locator(panel)).to_be_visible()
        expect(page.locator('body')).to_have_css('clip-path', 'none')
        page.keyboard.press('Escape')
        page.wait_for_function(clipped)
    page.set_viewport_size({'width': 768, 'height': 1024})
    expect(page.locator('body')).to_have_css('clip-path', 'none')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_function(clipped)
    assert page.evaluate('document.documentElement.scrollWidth === innerWidth')


def profile(page):
    offer=page.locator('.an-invitation')
    expect(offer).to_be_visible(timeout=15000)
    expect(offer.locator('.ti-identity strong')).to_have_text('Алиса')
    expect(offer.locator('.ti-identity small')).to_have_text('@qa_alice')
    expect(offer.locator('#themeInvitationTitle')).to_contain_text('Алиса,')
    expect(offer).to_contain_text('Zero Two')
    offer.locator('#ti-keep').click()
    expect(offer).to_have_count(0)
    profile_frame(page)
    gear = page.locator('.profile-settings-action')
    for trigger in (gear, page.locator('.profile-theme-toggle')):
        for close in ('escape', 'cross'):
            trigger.press('Enter')
            expect(page.locator('#socialDialog')).to_be_visible()
            if close == 'escape':
                page.keyboard.press('Escape')
            else:
                page.locator('.dialog-close').press('Enter')
            expect(trigger).to_be_focused()
    gear.press('Enter')
    items = page.locator('.account-settings-item')
    back = page.locator('.account-settings-back')
    for index in range(4):
        item = items.nth(index)
        item.press('Enter')
        expect(back).to_be_focused()
        back.press('Enter')
        expect(item).to_be_focused()
    items.last.press('Enter')
    toggle = page.locator('.privacy-row input').first
    expected = not toggle.is_checked()
    toggle.press('Space')
    with page.expect_response('**/api/profile/privacy') as result:
        page.locator('.settings-form [type=submit]').click()
    assert result.value.json()['privacy']['watchTime'] == expected
    expect(page.locator('.settings-form [role=status]')).to_contain_text('Сохранено')
    back.press('Enter')
    items.last.press('Enter')
    expect(toggle).to_be_checked(checked=expected)
    page.keyboard.press('Escape')


def winter_materials(page, origin):
    directory = '/assets/profile-themes/new-year-v1/'
    textures = {'snow-medium-left', 'snow-medium-right', 'snow-mid', 'frost-left', 'frost-right'}
    expected = {origin + directory + name + '.webp' for name in textures}
    loaded, missing = set(), set()

    def record(response):
        if response.status == 404:
            missing.add(response.url)
        elif response.ok:
            loaded.add(response.url)

    page.on('response', record)
    response = page.request.patch(origin + '/api/profile/theme', headers={'Origin': origin},
                                  data={'theme': 'new-year-night'})
    assert response.ok
    page.reload()
    shell = page.locator('.profile-view')
    expect(shell).to_be_visible()
    page.wait_for_load_state('networkidle')
    image = shell.evaluate('node => getComputedStyle(node).backgroundImage')
    assert all(url in image for url in expected), image
    assert expected <= loaded, expected - loaded
    assert not missing, missing


def collection(page):
    page.locator('#cinemaMenuToggle').click()
    page.locator('#nav-watchlist').click()
    page.locator('#watchAdd').click()
    page.locator('#watchName').fill('QA double confirmation')
    page.locator('#watchCommit').click()
    page.locator('#watchSearch').fill('QA double confirmation')
    # Filtering runs on the next animation frame. Wait for the exact result.
    expect(page.locator('.watch-title')).to_have_text(['QA double confirmation'])
    page.locator('.watch-more').click()
    page.get_by_role('button', name='Удалить из коллекции', exact=True).click()
    page.locator('#watchDeleteConfirm').dblclick()
    expect(page.locator('#watchDeleteDialog')).not_to_be_visible()
    expect(page.locator('#watchlist')).to_be_visible()
    expect(page.locator('.watch-more')).to_have_count(0)
    assert not page.evaluate('window.getSelection().toString()')
    # The backdrop guard must not interfere with selecting text inside the dialog.
    search = page.locator('#watchSearch')
    search.dblclick(position={'x': 10, 'y': 18})
    assert search.evaluate('field => field.selectionEnd > field.selectionStart')
    page.keyboard.press('Escape')
    expect(page.locator('#watchlist')).not_to_be_visible()


def pause(browser, host, origin, bob):
    host.locator('#movieSourceToggle').click()
    host.locator('#url').fill('https://vkvideo.ru/video-10_20')
    host.locator('#load').click()
    host.wait_for_function("window.fixturePlayer && window.fixturePlayer.getDuration()>0")
    result = host.context.request.post(origin + '/api/friends/' + bob['id'] + '/invite',
                                       headers={'Origin': origin}, data={'clientId': str(uuid.uuid4())})
    assert result.status == 201
    invite = result.json()['message']['invite']
    guest = page_for(browser, origin, '/?room=' + invite['room'] + '&invite=' + invite['code'], bob)
    hand = guest.locator('#askPause')
    expect(hand).to_be_visible()
    expect(hand).to_be_enabled()
    for _ in range(2):
        guest.locator('#message').tap()
        guest.keyboard.press('Shift+Tab')
        expect(hand).to_be_focused()
        expect(hand).to_have_css('outline-style', 'solid')
        guest.locator('#messages').tap()
        expect(hand).to_have_css('outline-style', 'none')
    host.evaluate('fixturePlayer.play()')
    host.wait_for_function("fixturePlayer.getCurrentTime() > .3")
    hand.tap()
    notice = host.locator('#messages').get_by_text('просит сделать паузу', exact=False)
    expect(notice).to_have_count(1)
    hand.press('Enter')
    expect(guest.locator('#toast')).to_contain_text('Повтори запрос через минуту')
    expect(notice).to_have_count(1)
    host.evaluate("fixturePlayer.pause(); fixturePlayer.seek(25)")
    host.wait_for_function("Math.abs(fixturePlayer.getCurrentTime()-25)<1")
    host.evaluate("fixturePlayer.emit('recommendationClicked')")
    expect(host.locator('#vk iframe')).to_have_count(0)
    expect(host.locator('#playerStatus')).to_contain_text('проверенную ссылку')
    guest.context.close()


def run(browser, data):
    origin = data['origin']
    assert origin.startswith(('https://127.0.0.1:', 'https://localhost:'))
    for test, path, user in [(access, '/profile', None), (profile, '/profile', data['alice'])]:
        page = page_for(browser, origin, path, user)
        test(page)
        page.context.close()
        print(test.__name__, 'OK')
    winter = page_for(browser, origin, '/profile', data['eve'])
    winter_materials(winter, origin)
    for resource, digest in [
        ('kitty', '2d41083174e4f8c1fd8a235269f95c4728950492a3628411d8f3922159599232'),
        ('clouds', 'c5f5c5d5cbbed5f9d72a4f402e2cecf5f1926ca6f3fc58c4c51da563d3dd2b41')
    ]:
        response = winter.request.get(f'{origin}/profile-theme-{resource}.webp')
        assert response.status == 200 and response.headers['content-type'].startswith('image/webp')
        assert hashlib.sha256(response.body()).hexdigest() == digest
    print('original backgrounds OK')
    winter.context.close()
    print('winter OK')
    host = page_for(browser, origin, '/', data['alice'])
    for path in ('/health', '/ready'):
        response = host.context.request.get(origin + path)
        print(path, response.status)
        assert response.status == 200
    collection(host)
    print('collection OK')
    pause(browser, host, origin, data['bob'])
    print('pause OK')
    host.context.close()


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    engine = os.environ.get('REMEDIUM_QA_ENGINE', 'chromium')
    fixture = subprocess.Popen(['node', 'qa/notifications-fixture.mjs'], cwd=root,
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                               env={**os.environ, 'RC_FIRST_THEME_OFFER':'1', 'REMEDIUM_TEST_NEON_QA': '0', 'REMEDIUM_QA_DATABASE_URL': ''})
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
