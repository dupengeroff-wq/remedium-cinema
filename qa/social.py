"""Run against an isolated local cinema with APP_ORIGIN set, using Python Playwright."""
import os
import secrets
import uuid
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

origin = os.environ['APP_ORIGIN'].rstrip('/')
if urlparse(origin).hostname not in ('localhost', '127.0.0.1', '::1'):
    raise RuntimeError('Use an isolated loopback test instance')
shots = os.getenv('SOCIAL_SCREENSHOTS')


def api(ctx, method, path, data=None):
    r = ctx.request.fetch(origin + '/api/' + path, method=method,
                          headers={'Origin': origin}, data=data)
    assert r.ok, (method, path, r.status, r.text()[:150])
    return r.json()


def register(ctx, nickname):
    password = secrets.token_hex(16)
    return api(ctx, 'POST', 'auth/register', dict(login='user' + secrets.token_hex(4),
               nickname=nickname, password=password, confirmation=password))['user']


def check(browser, engine):
    opts = dict(ignore_https_errors=True, viewport=dict(width=390, height=844),
                has_touch=engine == 'webkit', is_mobile=engine == 'webkit', timezone_id='Europe/Moscow')
    me, peer, other = [browser.new_context(**opts) for _ in range(3)]
    user = register(me, 'Кинозритель')
    eva = register(peer, 'Ева')
    alex = register(other, 'Александр С Очень Длинным Именем')
    photo = (Path(__file__).parents[1] / 'public/assets/profile-badges/planet.png').read_bytes()
    assert peer.request.put(origin + '/api/profile/avatar', data=photo,
                            headers={'Origin': origin, 'Content-Type': 'application/octet-stream'}).ok
    api(peer, 'POST', 'friends/' + user['id'])
    page = me.new_page()
    page.set_default_timeout(9000)
    errors = []
    page.on('pageerror', lambda e: errors.append((page.url, str(e))))

    def online():
        page.locator('.connection-state.is-online').wait_for(state='attached')
        page.wait_for_load_state('networkidle')

    page.goto(origin + '/friends')
    tabs = page.get_by_role('tab')
    tabs.nth(1).click()
    page.get_by_title('Принять · Ева').click()
    expect(page.locator('.friend-row')).to_have_count(0)
    tabs.nth(1).focus()
    page.keyboard.press('ArrowRight')
    expect(tabs.nth(2)).to_have_attribute('aria-selected', 'true')
    expect(page.locator('.friend-code code')).to_have_text(user['friendCode'])
    search = page.get_by_role('searchbox')
    search.fill(alex['friendCode'])
    page.get_by_title('Добавить в друзья · ' + alex['nickname']).click()
    expect(page.get_by_title('Отменить заявку · ' + alex['nickname'])).to_be_visible()
    tabs.nth(1).click()
    api(other, 'PATCH', 'friends/' + user['id'], {'action': 'accept'})
    expect(tabs.nth(0)).to_contain_text('2')
    tabs.nth(0).click()
    search.fill('Ева')
    expect(page.locator('.friend-row')).to_have_count(1)
    profile = page.locator('.friend-profile')
    expect(profile).to_have_attribute('href', '/profile/' + eva['id'])
    expect(profile.locator('img')).to_be_visible()
    page.wait_for_function("document.querySelector('.friend-profile img')?.naturalWidth > 0")
    online()
    profile.locator('.social-avatar').click()
    page.wait_for_url('**/profile/' + eva['id'])
    online()
    page.goto(origin + '/friends')
    online()
    page.get_by_title('Написать · Ева').click()
    page.locator('.direct-compose textarea').fill('До встречи!')
    page.locator('.direct-send').click()
    expect(page.locator('.direct-bubble').first).to_contain_text('До встречи!')
    online()
    dialog = page.url.split('/')[-1]
    page.goto(origin + '/friends')
    online()
    page.get_by_title('Пригласить в кинозал · Ева').click()
    expect(page.locator('.direct-invite')).to_be_visible()
    online()
    page.goto(origin + '/friends')
    api(peer, 'POST', 'friends/' + user['id'] + '/invite')
    second = api(other, 'POST', 'dialogs', {'userId': user['id']})['id']
    api(other, 'POST', 'dialogs/' + second + '/messages',
        dict(clientId=str(uuid.uuid4()), body='Приглашение в кинозал'))
    api(peer, 'POST', 'friends/' + user['id'] + '/invite')
    online()
    for theme in ('none', 'zero-two', 'nefertiti', 'sakura-night', 'hello-kitty-pink'):
        api(me, 'PATCH', 'profile/theme', {'theme': theme})
        for route, selector in [('friends', '.friend-row'), ('messages', '.dialog-row')]:
            page.goto(origin + '/' + route)
            expect(page.locator(selector)).to_have_count(2)
            online()
            assert (page.locator('html').get_attribute('data-site-theme') or 'none') == theme
            for w, h in [(320, 568), (390, 844), (844, 390), (768, 1024), (1440, 900)]:
                page.set_viewport_size(dict(width=w, height=h))
                assert page.evaluate("""() => {
                    const av = document.querySelector('.directory .social-avatar');
                    return document.documentElement.scrollWidth <= innerWidth &&
                      getComputedStyle(av).borderRadius === '50%' &&
                      [...document.querySelectorAll('.directory-action,.friend-tab,.dialog-row')]
                        .every(n => n.getBoundingClientRect().height >= 44 &&
                                    n.getBoundingClientRect().right <= innerWidth);
                }"""), (engine, theme, route, w)
                if shots and w in (390, 1440):
                    page.wait_for_timeout(300)
                    page.screenshot(path=Path(shots) / f'{engine}-{theme}-{route}-{w}.png')
        print(engine, theme, 'layout OK', flush=True)
    assert not page.locator('.direct-room').count()
    expect(page.locator('.dialog-row time')).to_have_count(2)
    expect(page.locator('.dialog-row .social-icon')).to_have_count(1)
    expect(page.locator('.dialog-row .unread')).to_have_count(2)
    search.fill('@' + eva['login'])
    expect(page.locator('.dialog-row')).to_have_count(1)
    page.locator('.dialog-row time').click()
    page.wait_for_url('**/messages/' + dialog)
    expect(page.locator('.direct-invite').first).to_be_visible()
    expect(page.locator('.dialog-row[aria-current]')).to_have_count(1)
    expect(page.locator('.dialog-row[aria-current] .unread')).to_have_count(0)
    online()
    for w, h in [(1440, 900), (768, 1024), (700, 710), (390, 844), (320, 568)]:
        page.set_viewport_size(dict(width=w, height=h))
        expect(page.locator('.direct-compose')).to_be_visible()
        page.wait_for_function('''() => {
            const rect = document.querySelector('.direct-send').getBoundingClientRect();
            return rect.top >= 0 && rect.bottom <= innerHeight;
        }''')
        assert page.locator('.dialog-list').is_visible() == (w >= 700)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if shots and w in (390, 1440):
            page.screenshot(path=Path(shots) / f'{engine}-chat-{w}.png')
    page.goto(origin + '/friends')
    for choice in ('Отмена', 'Удалить'):
        page.get_by_title('Действия для Ева').click()
        page.get_by_role('button', name='Удалить из друзей').click()
        page.locator('dialog[open]').get_by_role('button', name=choice, exact=True).click()
        expect(page.locator('.friend-row')).to_have_count(2 if choice == 'Отмена' else 1)
    assert api(me, 'GET', 'dialogs/' + dialog + '/messages')['messages']
    assert not errors, errors
    print(engine, 'interactions OK', flush=True)


with sync_playwright() as pw:
    for name in os.getenv('SOCIAL_BROWSERS', 'webkit chromium').split():
        executable = (os.getenv('CHROMIUM_PATH') or os.getenv('RC_CHROMIUM_BINARY')) if name == 'chromium' else None
        browser = getattr(pw, name).launch(executable_path=executable)
        check(browser, name)
        browser.close()
