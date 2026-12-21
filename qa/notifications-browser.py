"""Real browsers connected to the Express application and an isolated PostgreSQL fixture."""
from vk_fixture import route_vk, SDK
import json
import os
import re
import subprocess
import sys
import uuid
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
output = Path(sys.argv[1]).resolve()
output.mkdir(parents=True, exist_ok=True)
baseline_path = Path(sys.argv[2]).resolve()
engine = os.environ.get('REMEDIUM_QA_ENGINE', 'chromium')
fixture = subprocess.Popen(
    ['node', 'qa/notifications-fixture.mjs', str(baseline_path)], cwd=root,
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
)
bell = '.rc-notifications-toggle'
panel = '#rcNotifications'
themes = ['none', 'zero-two', 'nefertiti', 'hello-kitty-pink', 'sakura-night', 'coraline', 'new-year-night']
measurements = []
sizes = [(320, 650), (375, 812), (390, 844), (430, 932), (844, 390), (1366, 880)]


def local_cookie(context, origin, account):
    name, value = account['cookie'].split('=', 1)
    context.add_cookies([{
        'name': name, 'value': value, 'url': origin + '/',
        'httpOnly': True, 'sameSite': 'Lax', 'secure': True,
    }])


def api(context, origin, method, path, body=None, expected=200):
    if path == '/api/notifications/system':
        body = dict(body, confirm=True, password=env['password'])
    response = context.request.fetch(origin + path, method=method, headers={'Origin': origin}, data=body)
    assert response.status == expected, (method, path, response.status, response.text())
    return response.json()


def page_at(browser, size, account, route, base=False):
    context = browser.new_context(viewport=dict(width=size[0], height=size[1]),
                                  has_touch=size[0] < 900, reduced_motion='reduce', ignore_https_errors=True)
    origin = env['baseline' if base else 'origin']
    local_cookie(context, origin, account)
    context.route('**/*',lambda route:route_vk(route,origin))
    if route=='/' or route.startswith('/?'):
        context.add_init_script(SDK)
    page = context.new_page()
    page.goto(origin + route, wait_until='domcontentloaded')
    expect(page.locator('#cinemaMenuToggle')).to_be_visible(timeout=14000)
    if not base:
        expect(page.locator(bell)).to_be_visible()
    return context, page


def rectangle(page, selectors):
    return page.evaluate('''selectors=>Object.fromEntries(selectors.map(selector=>{
      const n=document.querySelector(selector);
      if(!n || !n.getClientRects().length)return [selector,null];
      const b=n.getBoundingClientRect();
      return [selector,[b.x,b.y,b.width,b.height]];
    }))''', selectors)


def same_geometry(before, after, label):
    for selector, rect in before.items():
        updated = after[selector]
        assert (rect is None) == (updated is None), (label, selector, rect, updated)
        if rect:
            assert max(abs(a - b) for a, b in zip(rect, updated)) <= 1, (label, selector, rect, updated)


def after_layout(page):
    page.evaluate('document.fonts.ready')
    page.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')


def wait_cinema(page):
    expect(page.locator('#roomInviteActions')).to_be_visible()
    expect(page.locator('#movieSourceToggle')).to_be_enabled()
    after_layout(page)


def dismiss_awards(page):
    # This fixture has one pre-acknowledged award. Leave the existing award
    # workflow alone if the application has no modal to acknowledge.
    notice = page.locator('.achievement-notice[open]')
    if notice.count():
        notice.get_by_role('button', name='Продолжить путешествие').click()


def screenshot(page, name):
    page.screenshot(path=str(output / (name + '.png')), animations='disabled')


def verify_panel(page, size):
    page.locator(bell).click()
    expect(page.locator(panel)).to_be_visible()
    after_layout(page)
    bounds = page.locator(panel).bounding_box()
    assert bounds['x'] >= 0 and bounds['y'] >= 0, bounds
    assert bounds['x'] + bounds['width'] <= size[0] + 1, (size, bounds)
    assert bounds['y'] + bounds['height'] <= size[1] + 1, (size, bounds)
    assert page.locator(panel).evaluate('n=>n.scrollWidth<=n.clientWidth+1')


try:
    env = json.loads(fixture.stdout.readline())
    origin, alice, bob, eve, owner = (env[k] for k in ('origin', 'alice', 'bob', 'eve', 'owner'))
    with sync_playwright() as pw:
        launch = {}
        if engine == 'chromium' and os.environ.get('RC_CHROMIUM_BINARY'):
            launch['executable_path'] = os.environ['RC_CHROMIUM_BINARY']
        browser = getattr(pw, engine).launch(**launch)
        auth = browser.new_context(ignore_https_errors=True)
        for account, route in [(alice, '/api/auth/me'), (bob, '/api/auth/me')]:
            separate = browser.new_context(ignore_https_errors=True)
            local_cookie(separate, origin, account)
            assert api(separate, origin, 'GET', route)['user']['id'] == account['id']
            separate.close()
        local_cookie(auth, origin, alice)
        producer = browser.new_context(ignore_https_errors=True)
        local_cookie(producer, origin, owner)

        for theme in themes:
            api(auth, origin, 'PATCH', '/api/profile/theme', {'theme': theme})
            ctx, page = page_at(browser, (390, 844), alice, '/profile')
            after_layout(page)
            if theme == 'none':
                screenshot(page, '01-closed-default')
            dismiss_awards(page)
            verify_panel(page, (390, 844))
            expect(page.locator(panel).get_by_text('Новая заявка в друзья')).to_be_visible()
            expect(page.locator(panel).get_by_text('Первый кадр')).to_be_visible()
            art = page.locator('.rc-notifications-art.is-achievement img')
            expect(art).to_have_count(1)
            assert art.evaluate('async image=>{await image.decode();return image.naturalWidth>24}')
            screenshot(page, 'theme-' + theme)
            page.keyboard.press('Escape')
            expect(page.locator(panel)).not_to_be_visible()
            expect(page.locator(bell)).to_be_focused()
            ctx.close()

        api(auth, origin, 'PATCH', '/api/profile/theme', {'theme': 'coraline'})
        api(auth, env['baseline'], 'GET', '/health')
        local_cookie(auth, env['baseline'], alice)
        api(auth, env['baseline'], 'PATCH', '/api/profile/theme', {'theme': 'coraline'})
        # Baseline and candidate use the same synthetic source data and session.
        for size in sizes:
            cases = {
                '/': ['.wrap', '.layout', '#playerShell', '#cinemaChat', '#movieSourceToggle'],
                '/profile': ['#socialMain', '.profile-card'],
                '/friends': ['#socialMain', '#friend-list'],
                '/messages': ['#socialMain', '.dialogs-layout'],
                '/messages/' + env['dialog']: ['#socialMain', '.dialogs-layout', '.direct-room'],
            }
            for route, selectors in cases.items():
                bx, before = page_at(browser, size, alice, route, base=True)
                cx, after = page_at(browser, size, alice, route)
                if route == '/':
                    wait_cinema(before)
                    wait_cinema(after)
                else:
                    expect(before.locator(selectors[-1]).first).to_be_visible()
                    expect(after.locator(selectors[-1]).first).to_be_visible()
                after_layout(before)
                after_layout(after)
                prior = rectangle(before, selectors)
                current = rectangle(after, selectors)
                assert any(prior.values()), (route, size)
                same_geometry(prior, current, (route, size, 'closed'))
                assert after.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1')
                if route == '/messages':
                    back, button = after.locator('.social-back').bounding_box(), after.locator(bell).bounding_box()
                    brand = after.locator('.social-brand').bounding_box()
                    menu = after.locator('#cinemaMenuToggle').bounding_box()
                    original_back = before.locator('.social-back').bounding_box()
                    if back['y'] < brand['y'] + brand['height'] and brand['y'] < back['y'] + back['height']:
                        assert brand['x'] + brand['width'] <= back['x'] + 1, (size, brand, back)
                    assert back['x'] + back['width'] <= button['x'] + 1, (size, back, button)
                    assert abs(menu['y'] - button['y']) <= 1, (size, menu, button)
                    assert abs(original_back['y'] - back['y']) <= 1, (size, original_back, back)
                if route == '/':
                    verify_panel(after, size)
                    same_geometry(current, rectangle(after, selectors), (route, size, 'open'))
                    if size[0] in (320, 844, 1366):
                        screenshot(after, f'viewport-{size[0]}x{size[1]}')
                    after.keyboard.press('Escape')
                    for p in (before, after):
                        p.locator('#cinemaMenuToggle').click()
                        p.locator('#nav-watchlist').click()
                        expect(p.locator('#watchlist')).to_be_visible()
                        after_layout(p)
                    watch = ['#watchlist', '.watch-actions', '#playerShell', '#cinemaChat']
                    same_geometry(rectangle(before, watch), rectangle(after, watch), (route, size, 'watchlist'))
                # Keep the dialog distinct from its list without exporting the fixture ID.
                route_label = 'messages/:id' if route.startswith('/messages/') else (route.split('/')[1] or 'cinema')
                measurements.append({'route': route_label, 'viewport': size,
                                     'baseline': prior, 'candidate': current})
                bx.close()
                cx.close()

        host_context, host = page_at(browser, (390, 844), alice, '/')
        wait_cinema(host)
        host.locator('#movieSourceToggle').click()
        host.locator('#url').fill('https://vkvideo.ru/video-10_20')
        host.locator('#load').click()
        host.wait_for_function("window.fixturePlayer && window.fixturePlayer.getDuration()>0")
        invitation = api(host_context, origin, 'POST', '/api/friends/' + bob['id'] + '/invite',
                         {'clientId': str(uuid.uuid4())}, expected=201)['message']['invite']
        guest_context, guest = page_at(browser, (390, 844), bob,
                                       '/?room=' + invitation['room'] + '&invite=' + invitation['code'])
        guest.wait_for_function("document.body.classList.contains('guest-view') && window.fixturePlayer && window.fixturePlayer.getDuration()>0")
        host.evaluate('fixturePlayer.play()')
        host.wait_for_function("fixturePlayer.getState()==='playing' && fixturePlayer.getCurrentTime() > .2")
        guest.wait_for_function("fixturePlayer.getState()==='playing' || !document.querySelector('#soundPrompt').classList.contains('hidden')")
        prompt = guest.locator('#soundPrompt')
        if prompt.is_visible() and guest.evaluate("fixturePlayer.getState()==='paused'"):
            prompt.click()
        guest.wait_for_function("fixturePlayer.getState()==='playing' && fixturePlayer.getCurrentTime() > .2")
        playing_at = [p.evaluate('fixturePlayer.getCurrentTime()') for p in (host, guest)]
        api(producer, origin, 'POST', '/api/notifications/system',
            {'accountId': owner['id'], 'recipient': alice['id'], 'kind': 'technical',
             'key': str(uuid.uuid4()), 'title': 'Проверка во время фильма', 'description': 'QA'})
        verify_panel(host, (390, 844))
        expect(host.locator(panel).get_by_text('Проверка во время фильма')).to_be_visible()
        host.keyboard.press('Escape')
        host.evaluate('CinemaUI.toggleFullscreen()')
        expect(host.locator('#playerShell')).to_have_class(re.compile('is-fullscreen'))
        api(producer, origin, 'POST', '/api/notifications/system',
            {'accountId': owner['id'], 'recipient': alice['id'], 'kind': 'technical',
             'key': str(uuid.uuid4()), 'title': 'Проверка в полноэкранном режиме', 'description': 'QA'})
        expect(host.locator(panel)).not_to_be_visible()
        host.evaluate('CinemaUI.toggleFullscreen()')
        expect(host.locator('#playerShell')).not_to_have_class(re.compile('is-fullscreen'))
        for p, prior_time in zip((host, guest), playing_at):
            p.wait_for_function("(time)=>{return fixturePlayer.getState()==='playing' && fixturePlayer.getCurrentTime()>time+.25}", arg=prior_time)
            assert p.locator('#vk iframe').get_attribute('src')=='https://vkvideo.ru/video_ext.php?oid=-10&id=20&js_api=1'
        host_context.close()
        guest_context.close()

        ctx, a = page_at(browser, (390, 844), alice, '/achievements')
        device, second = page_at(browser, (390, 844), env['alice2'], '/friends')
        verify_panel(a, (390, 844))
        verify_panel(second, (390, 844))
        a.locator(panel).get_by_role('button', name='Непрочитанные').click()
        expect(a.locator(panel).get_by_text('Новая заявка в друзья')).to_be_visible()
        screenshot(a, '02-unread')
        a.locator(panel).get_by_role('button', name='Отметить прочитанным: Новая заявка в друзья').click()
        expect(a.locator(panel).get_by_text('Новая заявка в друзья')).to_have_count(0)
        expect(second.locator(panel).get_by_role('button', name='Отметить прочитанным: Новая заявка в друзья')).to_have_count(0)
        a.locator(panel).get_by_role('button', name='Прочитать все').click()
        expect(a.locator(panel).get_by_text('Ты всё прочитал')).to_be_visible()
        screenshot(a, '03-all-read')
        expect(second.locator('.rc-notifications-badge')).not_to_be_visible()
        patch = {'accountId': owner['id'], 'recipient': alice['id'], 'kind': 'feature',
                 'key': str(uuid.uuid4()), 'title': '<img src=x onerror=alert(1)>', 'description': 'Изолированный сценарий'}
        api(producer, origin, 'POST', '/api/notifications/system', patch)
        expect(second.locator(panel).get_by_text(patch['title'], exact=True)).to_be_visible()
        expect(a.locator(panel).get_by_text(patch['title'], exact=True)).to_be_visible()
        a.keyboard.press('Escape')
        ctx.set_offline(True)
        expect(a.locator('.rc-notifications-badge')).to_have_text('1')
        api(producer, origin, 'POST', '/api/notifications/system',
            dict(patch, key=str(uuid.uuid4()), title='Обновление на втором устройстве'))
        ctx.set_offline(False)
        expect(a.locator('.rc-notifications-badge')).to_have_text('2', timeout=14000)
        a.reload(wait_until='domcontentloaded')
        expect(a.locator('.rc-notifications-badge')).to_have_text('2')
        a.goto(origin + '/profile?edit=1', wait_until='domcontentloaded')
        a.locator('#socialDialog .account-settings-item').filter(has_text='Уведомления').click()
        details = a.locator('#socialDialog .rc-notifications-settings')
        details.locator('summary').click()
        expect(details.get_by_role('checkbox', name='Личные сообщения')).to_be_enabled()
        details.get_by_role('checkbox', name='Информационные обновления').scroll_into_view_if_needed()
        screenshot(a, '04-settings')
        details.get_by_role('checkbox', name='Информационные обновления').uncheck()
        expect(details.get_by_text('Сохранено')).to_be_visible()
        expect(second.locator('.rc-notifications-badge')).not_to_be_visible()
        ctx.close()
        device.close()
        empty_context, empty_page = page_at(browser, (390, 844), eve, '/achievements')
        expect(empty_page.locator('.rc-notifications-badge')).not_to_be_visible()
        verify_panel(empty_page, (390, 844))
        expect(empty_page.locator(panel).get_by_text('Пока нет уведомлений')).to_be_visible()
        screenshot(empty_page, '05-empty')
        empty_context.close()
        browser.close()
    assert len({(m['route'], tuple(m['viewport'])) for m in measurements}) == len(measurements), 'Duplicate route and viewport'
    (output / 'geometry.json').write_text(json.dumps(measurements, ensure_ascii=False, indent=2))
    print(f'{engine}: {len(measurements)} geometry comparisons, {len(themes)} themes, panel, live sync, offline and settings passed')
finally:
    fixture.stdin.close()
    try:
        fixture.wait(timeout=12)
    except subprocess.TimeoutExpired:
        fixture.terminate()
        fixture.wait(timeout=12)
