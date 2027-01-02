"""Private loopback only. No production messages, images or credentials."""
import json, os, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
engine,out=sys.argv[1],Path(sys.argv[2])
out.mkdir(exist_ok=True,parents=True)
root=Path(__file__).resolve().parents[1]
env=dict(os.environ,RC_INVITATION_BROWSER='1',RC_PAIR_BROWSER='1',RC_HISTORY_SCROLL='1',REMEDIUM_TEST_NATIVE_PG='0',REMEDIUM_TEST_NEON_QA='0')
child=subprocess.Popen(['node','qa/notifications-fixture.mjs'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,cwd=root,env=env)
themes=['zero-two','none','nefertiti','sakura-night','hello-kitty-pink','coraline','new-year-night']
errors=[]
def context(user):
    c=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,ignore_https_errors=True,locale='ru-RU',timezone_id='Europe/Moscow',service_workers='block')
    c.add_init_script("Object.defineProperty(navigator,'standalone',{value:true,configurable:true})")
    c.route('**/*',lambda route:route.continue_() if route.request.url.startswith(origin+'/') else route.abort())
    k,v=data[user]['cookie'].split('=',1)
    c.add_cookies([dict(name=k,value=v,url=origin+'/',secure=True,httpOnly=True)])
    c.set_default_timeout(22000)
    c.on('page',lambda p:p.on('pageerror',lambda e: errors.append(str(e))))
    return c
def theme(c,t):
    assert c.request.patch(origin+'/api/profile/theme',headers={'Origin':origin},data={'theme':t}).ok
def shot(p,name):
    p.wait_for_timeout(630)
    p.screenshot(path=out/(engine+'-'+name+'.png'),full_page=True)
def fits(p):
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    assert p.evaluate("""[...document.querySelectorAll('button:not([hidden]),input,select')].every(e=>!e.clientWidth||e.getBoundingClientRect().right<=innerWidth+1)""")
def run():
    owner=context('owner');guest=context('alice')
    theme(owner,'zero-two');theme(guest,'zero-two')
    a=owner.new_page()
    a.goto(origin+'/profile',wait_until='domcontentloaded')
    a.locator('#cinemaMenuToggle').tap()
    a.locator('#cinemaMenu a[href="/invitations"]').wait_for()
    shot(a,'menu')
    a.locator('#cinemaMenu a[href="/invitations"]').tap()
    f=a.frame_locator('iframe[src="/invitations"]')
    f.locator('#recipient option').last.wait_for(state='attached')
    f.locator('#recipient').select_option(index=1)
    f.locator('#title').fill('Интерстеллар')
    f.locator('#find').tap()
    f.locator('#cover img:not([hidden])').wait_for()
    shot(a,'editor')
    f.locator('#history').tap()
    f.locator('#matches button').filter(has_text='Один дома').first.tap()
    f.locator('#cover img:not([hidden])').wait_for()
    assert f.locator('#title').input_value()=='Один дома'
    f.locator('#file').set_input_files(str(root/'public/posters/interstellar-157336.webp'))
    expect(f.locator('#progress')).to_have_text('')
    f.locator('#title').fill('Интерстеллар')
    f.locator('#preview').tap()
    f.locator('#modal').wait_for()
    assert f.locator('#yes').is_disabled()
    shot(a,'preview')
    f.locator('#create').tap()
    f.locator('#address').wait_for()
    address=f.locator('#address').input_value()
    assert address.startswith(origin+'/invitation#')
    f.locator('#copy').tap()
    expect(f.locator('#copied')).not_to_be_empty()
    f.locator('.status.pending').wait_for()
    shot(a,'created')
    print('admin menu, search, history, file, preview and link OK',flush=True)
    b=guest.new_page()
    b.goto(origin+'/profile',wait_until='domcontentloaded')
    b.locator('#cinemaMenuToggle').tap()
    assert not b.locator('#cinemaMenu a[href="/invitations"]').count()
    guest.clear_cookies()
    b.goto(address,wait_until='domcontentloaded')
    b.locator('.auth-form [name=login]').fill('qa_alice')
    b.locator('.auth-form [name=password]').fill(data['password'])
    b.locator('.auth-submit').tap()
    b.locator('#card').wait_for()
    assert b.url==address
    print('login preserves invitation OK',flush=True)
    for t in themes:
        theme(guest,t)
        b.goto('about:blank')
        b.goto(address,wait_until='domcontentloaded')
        b.locator('#card').wait_for()
        assert b.locator('#film').inner_text()=='Интерстеллар'
        assert b.locator('#yes').bounding_box()['width']==b.locator('#no').bounding_box()['width']
        fits(b)
        shot(b,t)
        assert b.evaluate('''async()=>{const css=getComputedStyle(document.body,'::before').backgroundImage;
          const img=new Image();img.src=css.split('url("')[1].split('")')[0];await img.decode();return img.naturalWidth>0}''')
        assert b.locator('.ticket img').evaluate('e=>e.naturalWidth>0')
        assert b.evaluate("document.documentElement.hasAttribute('data-winter-theme')?'new-year-night':document.documentElement.dataset.siteTheme||'none'")==t
        print(t,'OK',flush=True)
    for w,h in [(320,568),(844,390),(1366,768)]:
        b.set_viewport_size(dict(width=w,height=h))
        b.wait_for_timeout(250)
        fits(b);shot(b,str(w))
    b.locator('#yes').tap()
    expect(b.locator('#result h1')).to_have_text('До встречи ♡')
    b.goto(address)
    expect(b.locator('#result h1')).to_have_text('Приглашение недоступно')
    f.locator('#refresh').tap()
    f.locator('.status.accepted').wait_for()
    f.locator('#leave').tap()
    expect(a.locator('iframe[src="/invitations"]')).to_have_count(0)
    notices=owner.request.get(origin+'/api/notifications').json()['items']
    assert len([n for n in notices if n.get('href')=='/invitations?answers'])==1
    print('vote, reuse denied, notification, return OK',flush=True)
    assert not errors,errors
    owner.close();guest.close()
try:
    data=json.loads(child.stdout.readline())
    origin=data['origin'];assert origin.startswith('https://127.0.0.1:')
    with sync_playwright() as pw:
        browser=getattr(pw,engine).launch(executable_path=os.getenv(engine.upper()+'_BIN'))
        try:run()
        finally:
            print('errors',errors,flush=True)
            for c in browser.contexts:
                for p in c.pages:
                    if not p.is_closed():p.screenshot(path=out/(engine+'-last-'+str(len(c.pages))+'.png'))
            browser.close()
finally:
    child.stdin.close();child.wait(timeout=30)
