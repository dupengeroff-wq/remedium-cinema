"""Private-pair authentication UI only. Disposable HTTPS loopback, no screenshots or secret logs."""
from pathlib import Path
import json
import secrets
import os
import subprocess
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SERVER = """
import {execFileSync} from 'node:child_process';
import {reserveFixture} from './test/reserve-fixture.js';
const pem=execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
  '-subj','/CN=localhost','-keyout','-','-out','-'],{stdio:['ignore','pipe','ignore']});
const f=await reserveFixture({key:pem,cert:pem});
if(!process.stdout.isTTY)process.stdout.write(JSON.stringify([f.origin,f.passwords[1]])+'\\n');
for await(const _ of process.stdin)break;
await f.close();
"""
SIZES = [(320,568),(375,667),(390,844),(402,874),(430,932),(768,1024),(1280,800),(1440,900)]


def run(browser, origin, password, mobile):
    context = browser.new_context(ignore_https_errors=True, service_workers='block',
                                  viewport=dict(width=390 if mobile else 1280, height=844 if mobile else 800))
    context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(origin+'/') else route.abort())
    page = context.new_page()
    page.set_default_timeout(12000)
    issues = []
    page.on('pageerror', lambda e: issues.append(type(e).__name__))
    page.on('download', lambda _: issues.append('download'))
    page.add_init_script("""window.copyAttempt=false;
        if(navigator.clipboard) navigator.clipboard.writeText=()=>{window.copyAttempt=true;};""")
    page.goto(origin+'/profile?edit=1')
    page.locator('.auth-form [name=login]').fill('fixture_1')
    page.locator('.auth-form [name=password]').fill(password)
    page.locator('.auth-form button[type=submit]').click()
    panel = page.locator('#socialDialogContent')
    panel.get_by_text('Безопасность аккаунта', exact=True).click()
    form = panel.locator('form').filter(has_text='Выпустить новые резервные коды')
    form.locator('input').fill(password)
    form.locator('button[type=submit]').click()
    show = panel.get_by_role('button', name='Показать коды')
    show.wait_for()
    masked = panel.locator('pre').inner_text()
    assert masked.count('•') and len(masked.splitlines()) == 8
    assert not panel.locator('[download]').count()
    assert not panel.get_by_text('Скопировать все коды').count()
    show.click()
    codes = panel.locator('pre').inner_text().splitlines()
    assert len(set(codes)) == 8 and all(len(code) == 24 for code in codes)
    assert page.evaluate("""values=> !window.copyAttempt && values.every(value=>
        !JSON.stringify([localStorage,sessionStorage,document.cookie,location.href]).includes(value))""", codes+[password])
    for width,height in (SIZES[:5] if mobile else SIZES[5:]):
        page.set_viewport_size(dict(width=width,height=height))
        assert panel.evaluate("""p=>p.scrollWidth<=p.clientWidth+1 &&
            [...p.querySelectorAll('pre,button')].every(e=>e.getBoundingClientRect().right<=innerWidth+1)"""), width
    if not mobile:
        # Exercise the actual masking deadline in the page.
        show.wait_for(timeout=65000)
        assert panel.locator('pre').inner_text() == masked
        show.click()
    page.evaluate("""() => {
        Object.defineProperty(document,'hidden',{value:true,configurable:true});
        document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
    }""")
    show.wait_for()
    assert panel.locator('pre').inner_text() == masked
    show.click()
    if mobile:
        page.locator('#socialDialog .dialog-close').click()
        page.wait_for_function("() => !document.querySelector('#socialDialog').open")
        page.wait_for_function("() => document.querySelector('#socialDialogContent pre')?.textContent.includes('больше')")
    else:
        panel.get_by_role('button', name='Продолжить').click()
        assert panel.locator('pre').count() == 0
    assert page.evaluate("codes=>codes.every(c=>!document.body.textContent.includes(c))", codes)
    assert page.evaluate("async()=>!!(await (await fetch('/api/auth/me')).json()).user")
    context.clear_cookies()
    page.goto(origin+'/profile?edit=1')
    page.get_by_role('button', name='Восстановление', exact=True).click()
    field = page.locator('input[name=code]')
    assert field.get_attribute('type') == 'password'
    assert field.get_attribute('autocomplete') == 'one-time-code'
    field.fill(codes[0])
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    assert not field.input_value()
    page.locator('.auth-form [name=login]').fill('fixture_1')
    field.fill(codes[0])
    new = secrets.token_urlsafe(24)
    for name in ['password','confirmation']:
        page.locator('.auth-form [name='+name+']').fill(new)
    page.locator('.auth-form button[type=submit]').click()
    page.get_by_text('Пароль изменён. Войди с новым паролем.', exact=True).wait_for()
    page.locator('.auth-form [name=password]').fill(new)
    page.locator('.auth-form button[type=submit]').click()
    panel.get_by_text('Безопасность аккаунта', exact=True).wait_for()
    assert not issues, issues
    context.close()
    return new


def check_tabs(browser, origin, password):
    context = browser.new_context(ignore_https_errors=True, service_workers='block')
    context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(origin+'/') else route.abort())
    tab, observer = context.new_page(), context.new_page()
    for page in [tab, observer]:
        page.goto(origin+'/profile')
    observer.evaluate("""() => {
        window.events=[];
        window.channel=new BroadcastChannel('rc-session-change');
        window.channel.onmessage=e=>window.events.push(e.data);
    }""")
    tab.evaluate("""async password=>{
        await RC.api('/api/auth/login',{method:'POST',body:{login:'fixture_1',password}});
    }""",password)
    observer.wait_for_function('window.events.length===1',timeout=5000)
    tab.evaluate("""async password=>{
        const response=await RC.api('/api/auth/recovery-codes',{method:'POST',body:{password}});
        if(response.recoveryCodes.length!==8)throw Error('Missing codes');
        response.recoveryCodes.length=0;
        await RC.api('/api/auth/logout',{method:'POST',body:{}});
        const marker=new BroadcastChannel('rc-session-change');
        marker.postMessage('end');marker.close();
    }""",password)
    observer.wait_for_function("window.events.includes('end')",timeout=5000)
    assert observer.evaluate('window.events') == ['changed','changed','end']
    context.close()


def check_engines(tabs_only=False):
    with sync_playwright() as pw:
        for engine in (pw.webkit, pw.chromium):
            opts = {'executable_path':os.environ.get('RC_CHROMIUM')} if engine.name=='chromium' else {}
            browser = engine.launch(**opts)
            with subprocess.Popen(['node','--input-type=module','-e',SERVER],cwd=ROOT,
                                  stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as server:
                try:
                    origin, password = json.loads(server.stdout.readline())
                    if not tabs_only:
                        for mobile in [True,False]:
                            password = run(browser, origin, password, mobile)
                            print(engine.name, 'mobile' if mobile else 'desktop', 'OK')
                    check_tabs(browser, origin, password)
                    print(engine.name, 'tabs OK')
                finally:
                    browser.close()
                    server.stdin.close()
                    server.wait(timeout=15)


if __name__ == '__main__':
    check_engines()
