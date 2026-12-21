"""Private mode, real loopback HTTPS and disposable accounts. No network beyond loopback."""
import json, os, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
out=Path(sys.argv[1]).resolve()
out.mkdir(parents=True,exist_ok=True)
env=dict(os.environ, RC_PAIR_BROWSER='1',REMEDIUM_TEST_NATIVE_PG='0',REMEDIUM_TEST_NEON_QA='0')
child=subprocess.Popen(['node','qa/notifications-fixture.mjs',str(Path(sys.argv[2]).resolve())],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,env=env)
sizes=[(390,844),(320,568),(375,667),(402,874),(430,932),(768,1024),(1280,800),(1440,900)]
def run(browser,engine,site,user,size,before=False):
    width,height=size
    context=browser.new_context(viewport=dict(width=width,height=height),is_mobile=width<768,has_touch=width<=768,ignore_https_errors=True,reduced_motion='reduce')
    context.route('**/*',lambda r:r.continue_() if r.request.url.startswith(site+'/') else r.abort())
    page=context.new_page()
    page.set_default_timeout(16000)
    page.on('pageerror',lambda x: print('Page error',str(x)[:140],flush=True))
    def capture(name):
        page.evaluate('document.fonts.ready')
        page.wait_for_timeout(200)
        page.screenshot(path=out/f"{engine}-{width}-{'before' if before else 'after'}-{name}.png",animations='disabled')
    try:
        page.goto(site+'/',wait_until='domcontentloaded')
        page.locator('.auth-tabs').wait_for()
        tabs=page.locator('.auth-tabs button')
        expect(tabs).to_have_count(3 if before else 2)
        if not before:
            expect(page.get_by_text('Частный кинозал. Только для личного использования',exact=True)).to_be_visible()
            assert not page.locator('#playerShell,#movieSourcePanel,[name=nickname]').count()
        assert page.locator('.auth-universe').evaluate('n=>n.scrollWidth<=n.clientWidth+1')
        capture('login')
        if not before:
            tabs.nth(1).click()
            expect(page.locator('[name=code]')).to_be_visible()
            tabs.first.click()
        if not before and width==390:
            assert page.locator('.auth-submit').evaluate("e=>getComputedStyle(e).color==='rgb(20, 20, 20)'")
            page.locator('[name=login]').fill('qa_owner')
            page.locator('[name=password]').fill(data['password'])
            page.locator('.auth-submit').click()
            page.locator('#movieSourceToggle').wait_for()
            context.clear_cookies()
        key,val=user['cookie'].split('=',1)
        context.add_cookies([dict(url=site+'/',name=key,value=val,secure=True,httpOnly=True)])
        page.reload(wait_until='domcontentloaded')
        page.locator('#movieSourceToggle').click()
        panel=page.locator('#movieSourcePanel')
        expect(panel).to_be_visible()
        assert panel.evaluate('n=>n.scrollWidth<=n.clientWidth+1')
        capture('vk')
        if not before:
            for label,url,expected in [('blocked','https://youtu.be/abcdefghijk','Этот источник не поддерживается'),('pending','https://m.vkvideo.ru/video-10_22','Правомерность публикации не подтверждена'),('unavailable','https://vk.com/video-10_21','Видео недоступно для воспроизведения')]:
                page.locator('#url').fill(url)
                page.locator('#load').click()
                expect(page.locator('#movieSourceStatus')).to_contain_text(expected)
                assert not page.locator('#vk iframe').count()
                assert panel.evaluate('n=>n.scrollWidth<=n.clientWidth+1')
                page.wait_for_timeout(120)
                assert panel.evaluate('n=>{const a=n.getBoundingClientRect(),b=n.querySelector("#movieSourceStatus").getBoundingClientRect();return b.bottom<=a.bottom+1&&b.top>=a.top-1}')
                capture(label)
        print(engine,width,height,'baseline' if before else 'private','OK',flush=True)
    except Exception:
        capture('failure')
        raise
    finally:
        context.close()
try:
    data=json.loads(child.stdout.readline())
    with sync_playwright() as pw:
        for engine in os.environ.get('RC_ENGINES','chromium webkit').split():
            browser=getattr(pw,engine).launch(**({'executable_path':os.environ['RC_CHROMIUM_BINARY']} if engine=='chromium' and 'RC_CHROMIUM_BINARY' in os.environ else {}))
            print(engine,browser.version,flush=True)
            for size in sizes:
                run(browser,engine,data['origin'],data['alice'],size)
                if size[0] in (390,1440):run(browser,engine,data['baseline'],data['alice'],size,True)
            browser.close()
finally:
    child.stdin.close()
    child.wait(timeout=30)
