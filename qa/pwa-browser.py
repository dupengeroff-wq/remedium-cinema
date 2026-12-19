"""Loopback HTTPS Playwright checks. OS permission and PushManager are faked only for the opt-in UI check."""
import json
import os
import subprocess
import sys
import uuid
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
output = Path(sys.argv[1]).resolve()
output.mkdir(parents=True, exist_ok=True)
baseline = Path(sys.argv[2]).resolve()
engine = os.environ.get('REMEDIUM_QA_ENGINE', 'chromium')
child = subprocess.Popen(['node', 'qa/notifications-fixture.mjs', str(baseline), '--pwa'],
                         cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
push_state = r"""(() => {
  let permission='default', subscription;
  const fixtureKeys={
    p256dh:'BJl8AV3_QrchJ0VVnO18LrWLen9wS1RF-pNXMRoIqoX2vQ2XvBbEnphin-dmeWHvfyPNl_57OZ59A7GgqRewbH4',
    auth:'AAAAAAAAAAAAAAAAAAAAAA'
  };
  window.qaRequestCount=0;
  window.qaPermission='denied';
  const original=window.Notification||function(){};
  Object.defineProperty(original,'permission',{configurable:true,get:()=>permission});
  original.requestPermission=async()=>{window.qaRequestCount++;permission=window.qaPermission;return permission;};
  window.Notification=original;
  const fake={
    getSubscription:async()=>subscription||null,
    subscribe:async({applicationServerKey})=>{
      const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveKey','deriveBits']);
      const publicKey=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
      fixtureKeys.p256dh=btoa(String.fromCharCode(...publicKey)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
      subscription={endpoint:'https://fcm.googleapis.com/fcm/send/qa-browser-'+crypto.randomUUID(),
        options:{applicationServerKey},unsubscribe:async()=>{subscription=null;return true;},toJSON(){
          return {endpoint:this.endpoint,keys:fixtureKeys,expirationTime:null};
        }};
      return subscription;
    }
  };
  Object.defineProperty(ServiceWorkerRegistration.prototype,'pushManager',{configurable:true,get:()=>fake});
  Object.defineProperty(navigator,'standalone',{configurable:true,value:true});
})();"""

def cookie(ctx, origin, account):
    name, value = account['cookie'].split('=', 1)
    ctx.add_cookies([{'name':name,'value':value,'url':origin+'/',
                      'secure':True,'httpOnly':True,'sameSite':'Lax'}])

def api(ctx,origin,path,method='GET',payload=None,status=200):
    response=ctx.request.fetch(origin+path,method=method,headers={'Origin':origin},data=payload)
    assert response.status==status,(path,response.status,response.text()[:300])
    return response.json()

def shot(page,name):
    page.screenshot(path=str(output/(name+'.png')),animations='disabled')

def view(page,path='/profile'):
    page.goto(origin+path,wait_until='domcontentloaded')
    expect(page.locator('#cinemaMenuToggle')).to_be_visible(timeout=14000)

def installed(page):
    page.wait_for_function("navigator.serviceWorker.controller && navigator.serviceWorker.controller.state === 'activated'",timeout=18000)

def geometry(page, selectors):
    return page.evaluate("""ss=>ss.map(s=>{
      const r=document.querySelector(s)?.getBoundingClientRect();
      return r?[r.x,r.y,r.width,r.height]:null;
    })""",selectors)

try:
    env=json.loads(child.stdout.readline())
    origin=env['origin']
    apple_ua='Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
    with sync_playwright() as pw:
        launch={'args':['--ignore-certificate-errors']} if engine=='chromium' else {}
        if engine=='chromium' and os.environ.get('RC_CHROMIUM_BINARY'):
            launch['executable_path']=os.environ['RC_CHROMIUM_BINARY']
        browser=getattr(pw,engine).launch(**launch)
        settings={'ignore_https_errors':True,'reduced_motion':'reduce','viewport':{'width':390,'height':844}}
        context=browser.new_context(**settings,user_agent=apple_ua,has_touch=True)
        cookie(context,origin,env['alice'])
        manifest_response=context.request.get(origin+'/manifest.webmanifest')
        assert manifest_response.headers['content-type'].startswith('application/manifest+json')
        manifest=manifest_response.json()
        assert (manifest['id'],manifest['scope'],manifest['display'])==('/','/','standalone')
        for asset in manifest['icons']+[{'src':'/assets/pwa/remedium-touch-v1.png','sizes':'180x180'}]:
            raw=context.request.get(origin+asset['src'])
            assert raw.ok and raw.headers['content-type']=='image/png'
            data=raw.body()
            size=int(asset['sizes'].split('x')[0])
            assert int.from_bytes(data[16:20],'big')==size and int.from_bytes(data[20:24],'big')==size
        page=context.new_page()
        view(page,'/profile')
        installed(page)
        expect(page.locator('link[rel=apple-touch-icon]')).to_have_attribute('sizes','180x180')
        page.locator('#cinemaMenuToggle').click()
        page.get_by_role('button',name='Установить приложение').click()
        expect(page.locator('.rc-app-install')).to_be_visible()
        expect(page.locator('.rc-app-install')).to_contain_text('На экран Домой')
        shot(page,'01-install')
        page.keyboard.press('Escape')
        expect(page.locator('.rc-app-install')).not_to_be_visible()
        expect(page.locator('#cinemaMenuToggle')).to_be_focused()

        # An authorized navigation and API read must leave only the public allowlist in CacheStorage.
        view(page,'/messages/'+env['dialog'])
        expect(page.locator('.direct-room')).to_be_visible()
        keys=page.evaluate("""async()=>await Promise.all((await caches.keys()).map(async key=>
           [key,(await (await caches.open(key)).keys()).map(x=>new URL(x.url).pathname)]))""")
        assert len(keys)==1 and keys[0][0]=='remedium-app-public-v1'
        assert set(keys[0][1])=={'/offline-v1.html','/assets/pwa/remedium-192-v1.png','/assets/pwa/remedium-512-v1.png',
                                 '/assets/pwa/remedium-touch-v1.png','/assets/pwa/remedium-maskable-v1.png'},keys
        if engine=='webkit':
            assert context.request.post(origin+'/qa-offline').status==204
            page.goto(origin+'/messages/'+env['dialog'],wait_until='domcontentloaded')
        else:
            context.set_offline(True)
            page.reload(wait_until='domcontentloaded')
        expect(page.get_by_role('heading',name='Нет подключения')).to_be_visible()
        assert page.locator('.direct-room').count()==0
        shot(page,'02-offline')
        if engine=='webkit':
            assert context.request.post(origin+'/qa-online').status==204
        else:
            context.set_offline(False)
        page.get_by_role('button',name='Повторить подключение').click()
        expect(page.locator('.direct-room')).to_be_visible()
        assert '/messages/'+env['dialog'] in page.url
        print(engine,'install metadata, service worker, offline, retry and private cache isolation OK',flush=True)

        # Upgrade an actual running worker without reloading the current document.
        page.evaluate("window.qaSameDocument='kept'")
        assert context.request.post(origin+'/qa-sw-update').status==204
        page.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())")
        page.wait_for_function("navigator.serviceWorker.getRegistration().then(r=>Boolean(r.waiting))",timeout=18000)
        assert page.evaluate('window.qaSameDocument')=='kept'
        page.close()
        page=context.new_page()
        view(page,'/profile')
        page.wait_for_function("caches.keys().then(keys=>keys.includes('remedium-app-public-v2')&&!keys.includes('remedium-app-public-v1'))",timeout=18000)
        context.close()
        print(engine,'worker update waits for the old document and clears the old public cache OK',flush=True)

        for permitted in (False,True):
            ctx=browser.new_context(**settings,user_agent=apple_ua,has_touch=True)
            ctx.add_init_script(push_state)
            cookie(ctx,origin,env['alice'])
            p=ctx.new_page()
            view(p,'/profile?edit=1')
            installed(p)
            p.locator('#socialDialog .account-settings-item').filter(has_text='Уведомления').click()
            box=p.locator('.rc-push-settings')
            box.locator('summary').click()
            enable=box.get_by_role('button',name='Включить уведомления на устройстве')
            expect(enable).to_be_enabled()
            assert p.evaluate('qaRequestCount')==0
            assert p.get_by_role('button',name='Установить приложение').count()==0
            if permitted:
                p.evaluate("window.qaPermission='granted'")
            enable.click()
            assert p.evaluate('qaRequestCount')==1
            if permitted:
                expect(box.get_by_text('Уведомления включены.')).to_be_visible()
                expect(box.get_by_role('checkbox',name='Личные сообщения')).to_be_checked()
                box.get_by_role('checkbox',name='Новости сайта').uncheck()
                expect(box.get_by_text('Сохранено.')).to_be_visible()
                assert api(ctx,origin,'/api/push/settings')['settings']['updates'] is False
                box.get_by_role('checkbox',name='Новости сайта').scroll_into_view_if_needed()
                shot(p,'03-push-settings')
                box.get_by_role('button',name='Отключить на этом устройстве').click()
                expect(box.get_by_text('Уведомления отключены на этом устройстве.')).to_be_visible()
                assert api(ctx,origin,'/api/push/settings')['enabled'] is False
                enable.click()
                expect(box.get_by_text('Уведомления включены.')).to_be_visible()
                latest=api(ctx,origin,'/api/push/settings')
                assert latest['enabled'] is True and latest['settings']['updates'] is False
                box.get_by_role('button',name='Отключить на этом устройстве').click()
                expect(box.get_by_text('Уведомления отключены на этом устройстве.')).to_be_visible()
            else:
                expect(box.get_by_text('Разрешение не предоставлено.')).to_be_visible()
                assert api(ctx,origin,'/api/push/settings')['enabled'] is False
            ctx.close()
        print(engine,'standalone, explicit permission, deny, subscribe, unsubscribe and categories OK',flush=True)

        modes=[]
        for theme in ['none','zero-two','nefertiti','hello-kitty-pink','sakura-night','coraline','new-year-night']:
            session=browser.new_context(**settings)
            cookie(session,origin,env['alice'])
            api(session,origin,'/api/profile/theme','PATCH',{'theme':theme})
            for width,height in [(320,640),(375,812),(390,844),(430,932),(844,390),(1366,880)]:
                candidate=browser.new_context(ignore_https_errors=True,reduced_motion='reduce',
                                              viewport={'width':width,'height':height})
                old=browser.new_context(ignore_https_errors=True,reduced_motion='reduce',
                                        viewport={'width':width,'height':height})
                cookie(candidate,origin,env['alice'])
                cookie(old,env['baseline'],env['alice'])
                p=candidate.new_page();q=old.new_page()
                view(p,'/messages')
                q.goto(env['baseline']+'/messages',wait_until='domcontentloaded')
                for target in [p,q]:
                    expect(target.locator('.dialogs-layout .dialog-row').first).to_be_visible()
                    target.evaluate('document.fonts.ready')
                sels=['.social-top','.social-brand','#socialMain','.dialogs-layout','.rc-notifications-toggle']
                prior,after=geometry(q,sels),geometry(p,sels)
                for before,now in zip(prior,after):
                    assert before and now and max(abs(a-b) for a,b in zip(before,now))<=1,(theme,width,prior,after)
                assert p.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth+1')
                assert p.locator('meta[name=theme-color]').get_attribute('content').startswith('#')
                modes.append({'theme':theme,'size':[width,height],'baseline':prior,'candidate':after})
                if width==390:
                    shot(p,'theme-'+theme)
                candidate.close();old.close()
            session.close()
        (output/'geometry.json').write_text(json.dumps(modes,indent=2))
        print(engine,len(modes),'theme and viewport geometry comparisons passed',flush=True)
        browser.close()
finally:
    child.stdin.close()
    try:
        child.wait(timeout=12)
    except subprocess.TimeoutExpired:
        child.terminate()
        child.wait(timeout=12)
