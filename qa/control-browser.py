"""Authenticated loopback checks with synthetic accounts and a test push provider."""
import json, os, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
engine = os.environ.get('REMEDIUM_QA_ENGINE', 'chromium')
out = Path(sys.argv[1]).resolve() / engine
out.mkdir(parents=True, exist_ok=True)
child = subprocess.Popen(['node', 'qa/notifications-fixture.mjs', str(Path(sys.argv[2]).resolve()), '--pwa'],
                         cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
def cookie(name):
    key, value = env[name]['cookie'].split('=',1)
    ctx.add_cookies([dict(name=key,value=value,url=origin+'/',secure=True,httpOnly=True,sameSite='Lax')])
def click(name):
    p.get_by_role('button',name=name,exact=True).click()
def ready():
    expect(p.locator('#view article').first).to_be_visible(timeout=14000)
def shot(name):
    p.evaluate('window.scrollTo(0,0)')
    p.screenshot(path=str(out/(name+'.png')),full_page=True,animations='disabled')
def widths():
    for width,height in [(320,568),(375,667),(390,844),(430,932),(844,390),(768,1024),(1280,800)]:
        p.set_viewport_size(dict(width=width,height=height))
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth'), (p.url,p.viewport_size)
        assert p.evaluate("""[...document.querySelectorAll('button,select,input,textarea,article')].every(e=>{
          const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1})""")
    p.set_viewport_size(dict(width=390,height=844))
try:
    env=json.loads(child.stdout.readline())
    origin=env['origin']
    with sync_playwright() as pw:
        launch={}
        if engine=='chromium':
            launch['args']=['--ignore-certificate-errors']
            if os.environ.get('RC_CHROMIUM_BINARY'):launch['executable_path']=os.environ['RC_CHROMIUM_BINARY']
        browser=getattr(pw,engine).launch(**launch)
        ctx=browser.new_context(ignore_https_errors=True,has_touch=True,is_mobile=True,viewport=dict(width=390,height=844))
        ctx.add_init_script("Object.defineProperty(navigator,'standalone',{value:true,configurable:true})")
        cookie('owner')
        p=ctx.new_page()
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.goto(origin+'/profile',wait_until='domcontentloaded')
        p.locator('#cinemaMenuToggle').click()
        p.get_by_text('Панель управления',exact=True).click()
        ready()
        assert p.url.endswith('/admin')
        shot('01-overview')
        names=['Пользователи','Кинозалы','Уведомления','База данных','Резервные копии','Безопасность','Обновления','Ошибки','Журнал действий','Запросы на восстановление']
        keys=['users','rooms','announcements','database','backups','security','updates','errors','audit','recovery-requests']
        widths()
        click('Видимость разделов')
        dialog=p.locator('.visibility-dialog[open]')
        switches=dialog.get_by_role('switch')
        expect(switches).to_have_count(3)
        for toggle in switches.all():
            for value in ('false','true'):
                toggle.click()
                expect(toggle).to_have_attribute('aria-checked',value)
                expect(toggle).to_have_attribute('aria-disabled','false')
        dialog.get_by_role('button',name='Закрыть').click()
        expect(dialog).to_have_count(0)
        assert len(names)==len(keys)
        for i,(name,key) in enumerate(zip(names,keys),2):
            click(name);ready();widths()
            shot('%02d-'%i+key)
            if key=='announcements':
                click('Создать объявление')
                p.get_by_label('Заголовок').fill('Новая тема в коллекции')
                p.get_by_label('Текст').fill('Выбери оформление в настройках своего профиля.')
                p.get_by_label('Категория').select_option('theme')
                p.get_by_label('Переход внутри сайта').select_option('/profile')
                p.get_by_label('Получатели').select_option('all')
                p.get_by_role('checkbox').check()
                widths();shot('11-compose')
                click('Предпросмотр')
                expect(p.get_by_text('Проверь объявление')).to_be_visible()
                widths();shot('12-review')
                p.get_by_label('Текущий пароль владельца').fill(env['password'])
                p.get_by_role('checkbox').check()
                click('Опубликовать')
                expect(p.get_by_text('Опубликовано',exact=True)).to_be_visible()
                shot('13-published')
            click('Обзор');ready()
        p.set_viewport_size(dict(width=1280,height=800));shot('14-desktop')
        p.set_viewport_size(dict(width=390,height=844))
        assert not p.evaluate("""async()=> (await Promise.all((await caches.keys()).map(async n=>
            (await (await caches.open(n)).keys()).some(r=>r.url.includes('/admin'))))).some(Boolean)""")
        print(engine,'all sections, mobile widths, landscape, tablet, desktop, draft, publish, no admin cache',flush=True)
        p.goto(origin+'/',wait_until='domcontentloaded')
        p.locator('#cinemaMenuToggle').click()
        player=p.locator('#playerShell').element_handle()
        p.get_by_text('Панель управления',exact=True).click()
        frame=p.frame_locator('iframe[title="Панель управления"]')
        expect(frame.locator('#view article').first).to_be_visible()
        frame.get_by_text('На сайт',exact=True).click()
        assert player.evaluate('e=>e===document.querySelector("#playerShell")')
        p.goto(origin+'/admin');ready()
        p.evaluate("window.dispatchEvent(new Event('offline'))")
        expect(p.locator('main')).to_be_hidden()
        p.reload();ready()
        cookie('alice')
        p.evaluate("new BroadcastChannel('rc-session-change').postMessage('changed')")
        expect(p.locator('main')).to_be_hidden()
        assert p.goto(origin+'/admin').status==403
        p.goto(origin+'/profile',wait_until='domcontentloaded')
        expect(p.locator('#cinemaMenuToggle')).to_be_visible()
        expect(p.get_by_text('Панель управления',exact=True)).to_have_count(0)
        assert not errors,errors
        print(engine,'room document preserved, offline lock and account switch passed',flush=True)
        ctx.close();browser.close()
finally:
    child.stdin.close()
    child.wait(timeout=20)
