"""Keyboard focus in profile dialogs on a disposable local account."""
import json
import os
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
server = subprocess.Popen(['node', 'qa/notifications-fixture.mjs'], cwd=root,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
try:
    env = json.loads(server.stdout.readline())
    origin = env['origin']
    assert origin.startswith('https://127.0.0.1:')
    with sync_playwright() as pw:
        for engine in ('chromium', 'webkit', 'firefox'):
            binary = os.getenv('RC_CHROMIUM_BINARY') if engine == 'chromium' else None
            with getattr(pw, engine).launch(executable_path=binary) as browser:
                ctx = browser.new_context(viewport={'width': 390, 'height': 844},
                                          ignore_https_errors=True, service_workers='block')
                key, value = env['alice']['cookie'].split('=', 1)
                ctx.add_cookies([dict(url=origin+'/', name=key, value=value, secure=True, httpOnly=True)])
                ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
                page = ctx.new_page()
                for theme in ['none','zero-two','nefertiti','hello-kitty-pink','sakura-night','coraline','new-year-night']:
                    response = ctx.request.patch(origin+'/api/profile/theme', headers={'Origin': origin}, data={'theme': theme})
                    assert response.ok
                    page.goto(origin+'/profile', wait_until='load')
                    gear = page.locator('.profile-settings-action')
                    expect(gear).to_be_visible()
                    for _ in range(20):
                        page.keyboard.press('Tab')
                        if gear.evaluate('el => document.activeElement === el'):
                            break
                    expect(gear).to_be_focused()
                    for selector in ('.profile-settings-action', '.profile-theme-toggle'):
                        button = page.locator(selector)
                        expect(button).to_be_focused()
                        assert button.evaluate("el => el.matches(':focus-visible') && !!el.getAttribute('aria-label')")
                        page.keyboard.press('Enter')
                        expect(page.locator('#socialDialog')).to_be_visible()
                        page.keyboard.press('Escape')
                        expect(page.locator('#socialDialog')).to_be_hidden()
                        expect(button).to_be_focused(timeout=1800)
                        page.keyboard.press('Tab')
                print(engine, 'PASS keyboard in both dialogs, 7 themes', flush=True)
finally:
    server.stdin.close()
    assert server.wait(timeout=15) == 0
