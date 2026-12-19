from playwright.sync_api import sync_playwright
import os,time,secrets
from pathlib import Path
url=os.environ['APP_ORIGIN']
from urllib.parse import urlparse
if urlparse(url).hostname not in ('127.0.0.1','localhost','::1'):
 raise RuntimeError('Use an isolated loopback test instance')
out=Path('qa/browser-run')
out.mkdir(parents=True,exist_ok=True)
time.sleep(1)
if os.getenv('REMEDIUM_QA_ENGINE') not in (None,'chromium','webkit'):
 raise ValueError('REMEDIUM_QA_ENGINE must be chromium or webkit')
with sync_playwright() as p:
 for name,engine in [('webkit',p.webkit),('chromium',p.chromium)]:
  if os.getenv('REMEDIUM_QA_ENGINE',name)!=name: continue
  b=engine.launch(executable_path=os.getenv('RC_CHROMIUM_BINARY') if name=='chromium' else None)
  print(name,b.version,flush=True)
  # This scenario intercepts HTTP errors, while qa/pwa-browser.py checks the real worker.
  ctx=b.new_context(service_workers='block',ignore_https_errors=True,viewport={'width':390,'height':844},has_touch=True,is_mobile=True,timezone_id='Europe/Moscow')
  login='viewer'+secrets.token_hex(4);pw=secrets.token_hex(16)
  resp=ctx.request.post(url+'/api/auth/register',headers={'Origin':url},data=dict(login=login,nickname='Кинозритель',password=pw,confirmation=pw))
  assert resp.ok,resp.status
  resp_id=ctx.request.get(url+'/api/auth/me').json()['user']['id']
  page=ctx.new_page();page.set_default_timeout(10000);errors=[]
  page.on('pageerror',lambda e,errors=errors,page=page:errors.append((urlparse(page.url).path,str(e))))
  page.on('console',lambda m:print(m.text[:180],flush=True) if m.type=='error' else None)
  page.goto(url+'/friends')
  page.wait_for_selector('.connection-state.is-online',state='attached')
  page.wait_for_timeout(700)
  page.locator('#cinemaMenuToggle').click()
  labels=page.locator('.cinema-nav-label').all_text_contents()
  assert labels[-1]=='Выход' and labels.count('Достижения')==labels.count('Что нового')==1
  page.get_by_role('button',name='Что нового',exact=True).click()
  history=page.locator('.rc-release-history details')
  history.first.wait_for()
  response=ctx.request.get(url+'/api/notifications/releases')
  assert response.ok
  releases=response.json()['releases']
  assert history.locator('summary strong').all_text_contents()==['Версия '+r['version'] for r in releases]
  assert 'Актуальная версия' in history.first.locator('summary').inner_text()
  assert history.first.evaluate('node=>node.open')
  assert all(fix in history.first.inner_text() for fix in releases[0]['fixes'])
  page.keyboard.press('Escape')
  page.locator('#cinemaMenuToggle').click()
  page.locator('a[href="/achievements"]').click()
  flip=page.locator('.ac-flip');flip.first.wait_for()
  assert flip.count()==20
  page.wait_for_function("document.querySelector('img.ac-front').naturalWidth>0")
  page.wait_for_timeout(600)
  assert flip.first.locator('.ac-back').evaluate('n=>getComputedStyle(n).visibility')=='hidden'
  page.screenshot(path=out/(name+'-phone.png'))
  flip.first.tap();flip.nth(1).focus();page.keyboard.press('Space')
  page.wait_for_timeout(750)
  assert page.locator('.ac-flip[aria-pressed=true]').count()==2
  assert flip.first.locator('.ac-front').evaluate('n=>getComputedStyle(n).visibility')=='hidden'
  page.screenshot(path=out/(name+'-backs.png'))
  page.locator('.ac-zoom').first.click()
  page.locator('.ac-detail[open]').wait_for()
  page.screenshot(path=out/(name+'-detail.png'))
  page.keyboard.press('Escape')
  flip.first.focus();page.keyboard.press('Enter')
  assert flip.first.get_attribute('aria-pressed')=='false'
  page.evaluate('''async()=>{for(let i=0;i<8;i++){document.querySelector('.ac-flip').click();await new Promise(r=>setTimeout(r,85))}}''')
  page.wait_for_timeout(720)
  assert flip.first.get_attribute('aria-pressed')=='false'
  assert flip.first.locator('.ac-front').evaluate('n=>getComputedStyle(n).visibility')=='visible'
  for w,h in [(320,640),(375,812),(390,844),(844,390),(768,1024),(1024,768),(1440,950)]:
   page.set_viewport_size(dict(width=w,height=h))
   page.wait_for_timeout(160)
   dims=page.evaluate("""()=>[document.documentElement.scrollWidth,innerWidth,getComputedStyle(document.querySelector('.ac-grid')).gridTemplateColumns,document.querySelector('.ac-flip').offsetWidth]""")
   print(w,dims,flush=True)
   assert dims[0]<=dims[1] and len(dims[2].split())==3
   assert page.evaluate("()=>[...document.querySelectorAll('.ac-grid article')].every(n=>n.scrollWidth<=n.clientWidth+1)")
   if w in (844,768,1440):page.screenshot(path=out/(name+'-'+str(w)+'.png'))
  for i in range(20):
   f=flip.nth(i);f.scroll_into_view_if_needed()
   page.wait_for_function('(i)=>[...document.querySelectorAll(".ac-flip")[i].querySelectorAll("img")].every(n=>n.naturalWidth>0)',arg=i)
  page.evaluate("()=>document.querySelectorAll('.ac-flip[aria-pressed=false]').forEach(n=>n.click())")
  page.wait_for_timeout(800)
  page.screenshot(path=out/(name+'-all-backs.jpg'),full_page=True,quality=85)
  page.evaluate("()=>document.querySelectorAll('.ac-flip').forEach(n=>n.click())")
  page.wait_for_timeout(750)
  page.screenshot(path=out/(name+'-all-fronts.jpg'),full_page=True,quality=85)
  page.go_back();page.wait_for_url('**/friends');page.wait_for_timeout(900);page.go_forward();flip.first.wait_for()
  page.wait_for_timeout(900);page.reload();flip.first.wait_for()
  page.emulate_media(reduced_motion='reduce')
  assert page.locator('.ac-rotor').first.evaluate('n=>getComputedStyle(n).transitionDuration')=='0s'
  page.wait_for_load_state('networkidle')
  for theme in ['zero-two','nefertiti','hello-kitty-pink','sakura-night','coraline','new-year-night','none']:
   resp=ctx.request.patch(url+'/api/profile/theme',headers={'Origin':url},data={'theme':theme})
   assert resp.ok,resp.status
   page.reload();flip.first.wait_for();page.wait_for_selector('.connection-state.is-online',state='attached');page.wait_for_timeout(900)
   page.wait_for_load_state('networkidle')
   page.screenshot(path=out/(name+'-'+theme+'.jpg'),quality=80)
  for route in ['/','/profile','/profile/'+resp_id,'/messages']:
   page.goto(url+route)
   page.wait_for_selector('.connection-state.is-online',state='attached')
   page.wait_for_timeout(800)
   page.wait_for_load_state('networkidle')
   page.locator('#cinemaMenuToggle').click()
   page.locator('a[href="/achievements"]').click()
   flip.first.wait_for()
   page.wait_for_timeout(850)
   page.wait_for_load_state('networkidle')
  before=page.locator('.ac-summary').inner_text()
  page.route('**/api/achievements',lambda r:r.fulfill(status=503,json={'error':'offline'}))
  page.evaluate("window.dispatchEvent(new Event('online'))")
  page.locator('.ac-notice button').wait_for()
  assert page.locator('.ac-summary').inner_text()==before
  page.unroute('**/api/achievements')
  page.locator('.ac-notice button').click()
  page.locator('.ac-notice button').wait_for(state='hidden')
  page.route('**/assets/achievements/first-frame/*',lambda r:r.fulfill(status=404))
  page.reload()
  page.locator('span.ac-front').wait_for()
  page.wait_for_timeout(850)
  ctx.clear_cookies()
  page.evaluate("window.dispatchEvent(new Event('online'))")
  flip.first.wait_for(state='detached')
  assert not page.locator('.ac-summary').count()
  print('errors',errors,flush=True)
  assert not errors
  b.close()
