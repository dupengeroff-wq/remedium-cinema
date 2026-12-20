"""Local PostgreSQL fixture. Run with REMEDIUM_QA_ENGINE=chromium or webkit."""
import json
import os
from pathlib import Path
import runpy
import subprocess

from playwright.sync_api import expect, sync_playwright


page_for = runpy.run_path(str(Path(__file__).with_name('controls-browser.py')))['page_for']


def transitions(page, themes):
    """Cover every ordered pair once plus one self-selection for each theme."""
    visited = set()
    fingerprints = {}
    changes = []
    page.on('response', lambda r: changes.append(r.status)
            if r.url.endswith('/api/profile/theme') and r.request.method == 'PATCH' else None)
    page.evaluate('window.auditThemeDocument = true')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    for stride in range(1, len(themes)):
        for step in range(1, len(themes)+1):
            before = themes[((step-1)*stride) % len(themes)]
            target = themes[(step*stride) % len(themes)]
            for current in ([before, target] if (before, before) not in visited else [target]):
                assert page.evaluate('CinemaAppearance.activeTheme()') == before
                page.locator('.profile-theme-toggle').click()
                expect(page.locator('.profile-theme-card[aria-pressed=true]')).to_have_attribute('data-theme', before)
                count = len(changes)
                page.locator(f'.profile-theme-card[data-theme="{current}"]').click()
                expect(page.locator('#socialDialog')).not_to_be_visible(timeout=12000)
                page.wait_for_function('t => CinemaAppearance.activeTheme() === t && !document.documentElement.hasAttribute("data-appearance-pending")',arg=current)
                page.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
                state = page.evaluate("""() => {
                    const root = document.documentElement, body = document.body;
                    const shell = getComputedStyle(document.querySelector('.profile-view'));
                    return [!!window.auditThemeDocument,root.dataset.siteTheme||'',root.hasAttribute('data-winter-theme'),
                        body.dataset.profileTheme,body.classList.contains('profile-kitty'),
                        body.classList.contains('profile-themed'),document.querySelectorAll('.stage5-wallpaper').length,
                        shell.borderColor,shell.backgroundImage.replace(/https?:[^"]+?assets/g,'assets'),
                        getComputedStyle(body).color, getComputedStyle(body).backgroundColor,
                        getComputedStyle(body).clipPath !== 'none',
                        document.querySelectorAll('.profile-avatar-frame img').length];
                }""")
                assert state[:6] == [True, '' if current in ('none','new-year-night') else current,
                                     current == 'new-year-night', current, current == 'hello-kitty-pink',
                                     current not in ('none','zero-two','coraline')], (before,current,state[:6])
                assert state[6] <= 1 and state[11], (before,current,state[6],state[11])
                assert changes[count:] == ([] if current == before else [200]), (before,current,changes[count:])
                first = fingerprints.setdefault(current,state)
                assert first == state,(before,current,[i for i in range(len(state)) if first[i]!=state[i]])
                visited.add((before,current))
                print('transition',before,current,'OK',flush=True)
    assert len(visited) == len(themes)**2 and not errors, (len(visited),errors)


def captions(page, origin, target):
    page.goto(origin + '/achievements', wait_until='domcontentloaded')
    label = page.locator('.ac-summary span').last
    expect(label).to_be_visible()
    page.wait_for_function('t => CinemaAppearance.activeTheme() === t', arg=target)
    expect(page.locator('.ac-flip').first).to_be_visible()
    protected = target not in ('none', 'nefertiti')
    assert label.evaluate("n => getComputedStyle(n,'::before').content !== 'none'") == protected
    if target in ('nefertiti', 'sakura-night'):
        badge = page.locator('#cinemaMenuUnread')
        expect(badge).to_be_visible()
        ratio = badge.evaluate("""n => {
            const c = document.createElement('canvas').getContext('2d');
            function luminance(css) {
                c.clearRect(0,0,1,1);
                c.fillStyle=css;
                c.fillRect(0,0,1,1);
                const rgba=c.getImageData(0,0,1,1).data;
                if (rgba[3] !== 255) throw Error('Expected opaque badge');
                const [r,g,b]=Array.from(rgba, v => v/255).map(v =>
                    v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
                return .2126*r + .7152*g + .0722*b;
            }
            const s=getComputedStyle(n);
            return (luminance(s.color)+.05)/(luminance(s.backgroundColor)+.05);
        }""")
        assert ratio >= 4.5, (target, ratio)
    if target == 'hello-kitty-pink':
        page.goto(origin + '/', wait_until='domcontentloaded')
        page.wait_for_function('t => CinemaAppearance.activeTheme() === t', arg=target)
        expect(page.locator('#movieSourceToggle')).to_be_enabled()
        red, green, blue, alpha = page.locator('.hero .eyebrow').evaluate("""n => {
            const c=document.createElement('canvas').getContext('2d');
            c.fillStyle=getComputedStyle(n).color;
            c.fillRect(0,0,1,1);
            return Array.from(c.getImageData(0,0,1,1).data);
        }""")
        assert [red, green, blue, alpha] == [255, 207, 225, 255]
        page.locator('#message').fill('Тест подписи')
        page.locator('#send').click()
        expect(page.locator('#cinemaChat .msgtime').last).to_have_css('color', 'rgb(228, 196, 210)')
    print('captions', target, 'OK')
    page.goto(origin + '/profile', wait_until='domcontentloaded')
    page.locator('.profile-view').wait_for()


def run(browser, data):
    origin = data['origin']
    assert origin.startswith('https://127.0.0.1:')
    page = page_for(browser, origin, '/profile', data['alice'])
    page.set_default_timeout(20000)
    page.locator('.profile-view').wait_for()
    expected = ['none', 'zero-two', 'nefertiti', 'sakura-night', 'hello-kitty-pink', 'coraline', 'new-year-night']
    assert sorted(page.evaluate('Object.keys(CinemaAppearance.choices)')) == sorted(expected)
    transitions(page, expected)
    for target in expected:
        page.locator('.profile-theme-toggle').click()
        page.locator(f'.profile-theme-card[data-theme="{target}"]').click()
        expect(page.locator('#socialDialog')).not_to_be_visible()
        page.reload()
        page.locator('.profile-view').wait_for()
        assert page.evaluate('CinemaAppearance.activeTheme()') == target
        assert page.request.get(origin + '/api/auth/me').json()['user']['theme'] == target
        print('reload', target, 'OK')
        captions(page, origin, target)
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
