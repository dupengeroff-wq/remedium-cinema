"""Private, loopback-only browser checks with synthetic photos built by wallet-samples.mjs."""
from pathlib import Path
import json, os, sys, subprocess, tempfile
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(sys.argv[2]).resolve()
OUT.mkdir(parents=True,exist_ok=True)
def scenario(pw,engine,d,samples):
    origin=d['origin']
    assert origin.startswith('https://127.0.0.1:')
    # Pin only this disposable loopback certificate for Chromium's SW.
    launch={}
    if engine=='chromium':
        import ssl,hashlib,base64,urllib.parse
        port=urllib.parse.urlparse(origin).port
        cert=ssl.get_server_certificate(('127.0.0.1',port)).encode()
        key=subprocess.check_output(['openssl','x509','-noout','-pubkey'],input=cert)
        spki=subprocess.check_output(['openssl','pkey','-pubin','-outform','DER'],input=key)
        pin=base64.b64encode(hashlib.sha256(spki).digest()).decode()
        launch['args']=['--ignore-certificate-errors-spki-list='+pin]
    b=getattr(pw,engine).launch(executable_path=os.getenv(engine.upper()+'_BIN'),**launch)
    ctx=b.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,ignore_https_errors=True,
                      service_workers='allow',locale='ru-RU',timezone_id='Europe/Moscow')
    cookie=d['alice']['cookie'].split('=',1)
    ctx.add_cookies([dict(name=cookie[0],value=cookie[1],url=origin+'/',secure=True,httpOnly=True)])
    p=ctx.new_page()
    p.set_default_timeout(12000)
    errors=[];paths=[]
    ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith((origin+'/','blob:'+origin+'/')) else r.abort())
    p.on('pageerror',lambda e:errors.append(str(e)[:135]))
    p.on('request',lambda r:paths.append(r.url.split('?')[0]))
    p.on('response',lambda r:print('http error',r.status,r.url.split('?')[0][:70]) if r.status>=400 else None)
    def theme(value):
        assert ctx.request.patch(origin+'/api/profile/theme',headers={'Origin':origin},data={'theme':value}).ok
        # The socket verifies the account after a theme change. Check the live
        # update before a reload so WebKit doesn't cancel that in-flight read.
        if p.url.startswith(origin+'/profile'):
            p.wait_for_function('t=>document.body.dataset.profileTheme===t',arg=value)
    def shot(name):
        if p.locator('.wallet-code img').count():
            p.wait_for_function("document.querySelector('.wallet-code img')?.naturalWidth>0")
            p.locator('.wallet-code img').evaluate('el=>el.decode()')
            p.wait_for_function("getComputedStyle(document.querySelector('.wallet-modal')).opacity==='1'")
        p.wait_for_timeout(600)
        p.screenshot(path=OUT/(engine+'-'+name+'.png'))
    def ready():
        p.wait_for_selector('.wallet-grid > *')
        p.wait_for_function("[...document.querySelectorAll('.wallet-grid img')].every(i=>i.complete&&i.naturalWidth)")
    def click(label):
        p.get_by_role('button',name=label,exact=True).last.click()
    def upload(name):
        p.locator('.wallet-modal input[type=file]').set_input_files(samples/name)
        p.wait_for_selector('.wallet-preview,.wallet-stage',timeout=20000)
        print(name,p.locator('.wallet-editor').inner_text()[:38])
        assert p.locator('.wallet-preview').count() and 'Код распознан' in p.locator('.wallet-editor').inner_text()
    def submit(n):
        click('Сохранить')
        p.wait_for_selector('.wallet-modal',state='hidden')
        p.wait_for_function("n=>document.querySelectorAll('.wallet-cell').length===n",arg=n)
        ready()
    def close():
        click('Закрыть')
        p.wait_for_selector('.wallet-modal',state='hidden')
    def item(i):
        return p.locator('.wallet-cell .wallet-tile').nth(i)
    def menu(i):
        p.locator('.wallet-more').nth(i).click()
    try:
        theme('zero-two')
        p.goto(origin+'/profile',wait_until='domcontentloaded')
        entry=p.locator('.profile-wallet-link')
        entry.wait_for()
        p.wait_for_function("navigator.serviceWorker.controller?.state==='activated'",timeout=20000)
        print(engine,'PWA active')
        assert not any('/wallet' in s for s in paths)
        shot('profile')
        epoch=p.evaluate('performance.timeOrigin')
        entry.click()
        ready()
        assert p.evaluate('performance.timeOrigin')==epoch
        assert p.locator('.wallet-grid').evaluate("e=>getComputedStyle(e).display==='grid'")
        assert p.locator('.wallet-empty').count()==3
        assert not any('/wallet-reader' in s for s in paths)
        shot('empty')
        p.locator('.wallet-empty').first.click()
        shot('choose')
        upload('qr.png')
        p.locator('select[aria-label="Магазин"]').select_option('Перекрёсток')
        shot('add')
        submit(1)
        shot('one')
        item(0).click()
        shot('qr')
        close()
        print('smoke ok',errors)
        # Adjust a corner on the source, then verify the saved code again.
        menu(0)
        click('Изменить обрезку')
        click('Обрезать')
        handle=p.locator('[data-corner="rb"]')
        bounds=handle.bounding_box()
        x=bounds['x']+20;y=bounds['y']+20
        old=p.locator('.wallet-selection').get_attribute('style')
        p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+5,y+5,steps=6);p.mouse.up()
        assert old!=p.locator('.wallet-selection').get_attribute('style')
        shot('crop')
        click('Применить')
        p.get_by_text('Код распознан',exact=True).wait_for()
        submit(1)
        def add_sample(n,file,store):
            p.locator('.wallet-add').click()
            upload(file)
            p.locator('.wallet-modal select').select_option(store)
            if store=='other':p.locator('.wallet-modal input[type=text]').fill('Мой магазин')
            submit(n)
        add_sample(2,'bars.jpeg','Лента')
        item(1).click()
        shot('bars')
        close()
        add_sample(3,'matrix.webp','Пятёрочка')
        shot('filled')
        item(2).click();shot('matrix');close()
        menu(0)
        assert p.get_by_text('Изменить обрезку',exact=True).is_visible()
        close()
        assert not p.locator('.wallet-empty').count()
        print('3 formats OK')
        p.reload(wait_until='domcontentloaded');ready()
        assert p.locator('.wallet-cell').count()==3
        assert p.locator('.wallet-cell img').evaluate_all("imgs=>imgs.every(i=>i.src.startsWith('data:image/png;base64,'))")
        epoch=p.evaluate('performance.timeOrigin')
        p.locator('.wallet-back').click()
        entry.wait_for()
        assert p.locator('.wallet-modal').count()==0
        paths.clear()
        entry.click()
        ready()
        p.go_back()
        entry.wait_for()
        p.go_forward()
        ready()
        assert p.evaluate('performance.timeOrigin')==epoch
        assert not any('/image?' in s for s in paths)
        assert p.locator('.wallet-modal').count()==1
        print('in-document navigation and small first row OK')
        for key in ['none','zero-two','nefertiti','sakura-night','hello-kitty-pink','coraline','new-year-night']:
            theme(key)
            p.reload(wait_until='domcontentloaded')
            ready()
            p.wait_for_function('t=>document.body.dataset.profileTheme===t',arg=key)
            p.wait_for_timeout(480)
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
            assert p.locator('.wallet-tile img').evaluate_all("""imgs=>imgs.length===3&&imgs.every(i=>{
              const r=i.parentNode.getBoundingClientRect(),s=getComputedStyle(i);
              return s.filter==='none'&&s.objectFit==='contain'&&Math.abs(r.width-r.height)<2&&s.opacity==='1'
            })""")
            shot(key)
            item(0).click()
            art=p.locator('.wallet-code img')
            p.wait_for_selector('.wallet-code img[data-loaded]')
            assert art.evaluate("""i=>getComputedStyle(i).filter==='none'&&getComputedStyle(i).opacity==='1'&&getComputedStyle(i.parentNode).backgroundColor==='rgb(255, 255, 255)'""")
            close()
            print('theme',key)
        theme('zero-two')
        p.reload(wait_until='domcontentloaded');ready()
        p.set_viewport_size(dict(width=844,height=390))
        p.wait_for_function("innerWidth===844 && getComputedStyle(document.documentElement).getPropertyValue('--rc-visible-width')==='844px'")
        p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))")
        shot('landscape')
        item(1).click();shot('bar-wide')
        bounds=p.locator('.wallet-code img').bounding_box()
        assert bounds['y']>0 and bounds['y']+bounds['height']<=390
        close()
        p.set_viewport_size(dict(width=390,height=844))
        add_sample(4,'next.png','other')
        add_sample(5,'last.png','Ашан')
        shot('five')
        for i in range(5):
            src=p.locator('.wallet-cell img').nth(i).get_attribute('src')
            if src.startswith('data:image/png;base64,'):
                import base64
                payload=base64.b64decode(src.split(',',1)[1],validate=True)
            else:
                res=ctx.request.get(origin+src)
                assert res.ok
                payload=res.body()
            (samples/('processed-'+str(i)+'.png')).write_bytes(payload)
        verify=subprocess.run(['node','qa/wallet-samples.mjs',str(samples),'verify'],cwd=ROOT,check=True,capture_output=True,text=True)
        print(verify.stdout.split('verified',1)[1])
        menu(3);click('Изменить название')
        name='Демонстрационное название магазина в две строки'
        p.locator('.wallet-modal input').fill(name);submit(5)
        menu(3);shot('menu')
        assert p.locator('#walletTitle').inner_text()==name
        geom=p.locator('.wallet-modal .rc-modal-close').bounding_box()
        assert geom['width']==geom['height']==32
        p.mouse.click(geom['x']-3,geom['y']+14)
        p.wait_for_selector('.wallet-modal',state='hidden')
        menu(3);click('Переместить назад')
        p.wait_for_function('n=>document.querySelectorAll(".wallet-label span")[2].textContent===n',arg=name)
        menu(2);click('Заменить изображение');upload('bars.jpeg');submit(5)
        assert item(2).locator('img').evaluate('n=>n.naturalWidth>n.naturalHeight*2')
        menu(2);click('Удалить карту');click('Отмена')
        assert p.locator('.wallet-cell').count()==5
        click('Удалить карту');click('Удалить')
        p.wait_for_function("document.querySelectorAll('.wallet-cell').length===4")
        p.locator('.wallet-add').click()
        p.locator('input[type=file]').set_input_files(samples/'blank.png')
        p.locator('.wallet-stage').wait_for()
        click('Применить')
        p.get_by_text('Не удалось проверить код.',exact=False).wait_for()
        close()
        p.locator('.wallet-back').click()
        p.locator('.profile-wallet-link').wait_for()
        assert not errors,errors
        assert p.evaluate("""async()=>{for(const key of await caches.keys()){
          for(const r of await (await caches.open(key)).keys())if(new URL(r.url).pathname.includes('wallet'))return false;
        }return true;}""")
        assert not any('cdn.jsdelivr' in path for path in paths)
        print('management and fallback OK')
        desktop=b.new_context(viewport={'width':1366,'height':768},ignore_https_errors=True,service_workers='block',locale='ru-RU')
        k,v=d['alice2']['cookie'].split('=',1)
        desktop.add_cookies([dict(name=k,value=v,url=origin+'/',secure=True,httpOnly=True)])
        desktop.route('**/*',lambda r:r.continue_() if r.request.url.startswith((origin+'/','blob:'+origin+'/')) else r.abort())
        mobile=p
        p=desktop.new_page()
        p.set_default_timeout(12000)
        p.on('pageerror',lambda e: errors.append(str(e)[:135]))
        p.goto(origin+'/profile?cards=1',wait_until='domcontentloaded');ready()
        assert p.locator('.wallet-cell').count()==4
        shot('desktop')
        mobile.locator('.profile-wallet-link').click()
        mobile.locator('.wallet-cell').first.wait_for()
        menu(0);click('Изменить название')
        p.locator('.wallet-modal input').fill('Синхронизация')
        submit(4)
        mobile.get_by_text('Синхронизация',exact=True).wait_for(timeout=9000)
        item(0).click();close()
        assert not errors,errors
        print(engine,'all wallet flows OK')
    except Exception:
        shot('failure')
        print('error',errors,p.locator('body').inner_text()[-240:])
        raise
    finally:
        b.close()

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
        subprocess.run(['node','qa/wallet-samples.mjs',tmp],cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
        child=subprocess.Popen(['node','qa/notifications-fixture.mjs'],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,
            env=dict(os.environ,RC_PAIR_BROWSER='1',REMEDIUM_TEST_NATIVE_PG='0',REMEDIUM_TEST_NEON_QA='0'))
        try:
            scenario(pw,sys.argv[1],json.loads(child.stdout.readline()),Path(tmp))
        finally:
            child.stdin.close()
            child.wait(timeout=30)
