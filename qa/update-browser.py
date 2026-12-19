"""Local-only UI regression harness: real updated client code + deterministic API fixtures.
Does not contact Render, GitHub or production Neon. Requires Python Playwright/Chromium or WebKit.
Run from repository root: python qa/update-browser.py [screenshot-directory]
Requires Pillow in addition to Playwright.
"""
import json, mimetypes, os, sys, io, re, base64, uuid, subprocess
from pathlib import Path
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
from PIL import Image
root=Path(__file__).resolve().parents[1]
output=Path(sys.argv[1]) if len(sys.argv)>1 else None
if output: output.mkdir(parents=True,exist_ok=True)
user={'id':'11111111-1111-4111-8111-111111111111','nickname':'Тестовый аккаунт','login':'qa','friendCode':'QA-123','theme':'zero-two','themeKey':'zero-two','role':'member'}
friend={'id':'22222222-2222-4222-8222-222222222222','nickname':'Тестовый собеседник','login':'qa_friend','relationship':'friend'}
dialogid='33333333-3333-4333-8333-333333333333'
second_friend={'id':'44444444-4444-4444-8444-444444444444','nickname':'Второй QA друг','login':'qa_second','relationship':'friend'}
items=json.loads((root/'src/server/modules/achievements/catalog.json').read_text())
items=[dict(x,progress=x['target'] if i<2 else 0,earnedAt='2026-12-01T10:00:00Z' if i<2 else None) for i,x in enumerate(items)]
state={'ack':False,'notice':False,'fail':False,'requests':0,'theme':'zero-two','sent':[],'ackFail':False,'prepared':0,'chatFail':False,'claimFail':False}
alias={'/account.js':'js/core/account.js','/navigation.js':'js/core/navigation.js','/reconnect.js':'js/core/reconnect.js','/social.js':'js/social/social.js','/achievements.js':'js/social/achievements.js','/social.css':'css/pages/social.css','/achievements.css':'css/pages/achievements.css','/profile-themes.css':'css/themes/profile-themes.css'}
socketjs='''window.io=()=>{const map=new Map();const s={connected:false,active:true,on(e,f){if(!map.has(e))map.set(e,new Set());map.get(e).add(f);return s},off(e,f){map.get(e)?.delete(f);return s},emit(){return s},connect(){return s},disconnect(){s.connected=false;return s},fire(e,d){for(const f of map.get(e)||[])f(d)}};window.testSocket=s;return s}'''
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args): pass
 def reply(self,status,data,mime='application/json'):
  if isinstance(data,dict): data=json.dumps(data,ensure_ascii=False).encode()
  elif isinstance(data,str): data=data.encode()
  self.send_response(status);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
 def do_POST(self):
  p=urlparse(self.path).path;body=json.loads(self.rfile.read(int(self.headers.get('Content-Length',0))) or b'{}')
  if p.endswith('/prepare'):
   state['prepared']+=1;return self.reply(200,{'accountId':user['id'],'pending':2 if state['notice'] and not state['ack'] else 0})
  if p.endswith('/claim') and state['claimFail']: return self.reply(503,{'error':'QA: claim failed'})
  if p.endswith('/claim'): return self.reply(200,{'accountId':user['id'],'items':items[:2] if state['notice'] and not state['ack'] else []})
  if p.endswith('/release'): return self.reply(200,{'accountId':user['id'],'ok':True})
  if p.endswith('/ack'):
   if state['ackFail']: return self.reply(503,{'error':'QA: повторить подтверждение'})
   assert body['ids']==[x['id'] for x in items[:2]];state['ack']=True;return self.reply(200,{'accountId':user['id'],'ok':True})
  if p=='/api/auth/return-welcome': return self.reply(200,{'userId':user['id'],'days':0})
  if p=='/api/dialogs':
   state.setdefault('actions',[]).append(('message',body['userId']))
   return self.reply(200,{'id':dialogid})
  if p.startswith('/api/friends/') and p.endswith('/invite'):
   state.setdefault('actions',[]).append(('invite',p.split('/')[3]))
   return self.reply(201,{'id':dialogid})
  if p.endswith('/read'): return self.reply(200,{'ok':True})
  if p.endswith('/messages'):
   m={'id':str(3+len(state['sent'])),'senderId':user['id'],'body':body['body'],'createdAt':'2026-12-05T12:00:00Z','deleted':False,'invite':None};state['sent'].append(m);return self.reply(201,{'message':m})
  return self.reply(404,{'error':'fixture route missing'})
 def do_DELETE(self):
  p=urlparse(self.path).path
  if p=='/api/friends/'+second_friend['id']:
   state.setdefault('actions',[]).append(('remove',second_friend['id']))
   state['secondRemoved']=True
   return self.reply(200,{'ok':True})
  return self.reply(405,{'error':'fixture disabled'})
 def do_GET(self):
  p=urlparse(self.path).path
  if p=='/api/auth/me': return self.reply(200,{'user':dict(user,theme=state['theme'],themeKey=state['theme'])})
  if p=='/api/achievements':
   state['requests']+=1
   return self.reply(503,{'error':'QA error'}) if state['fail'] else self.reply(200,{'accountId':user['id'],'items':items})
  if p.startswith('/api/profiles/'):
   own=p.endswith(user['id'])
   person=dict(user if own else friend, publicId='001' if own else '002', registeredAt='2026-01-01T10:00:00Z',bio='QA профиль',online=True)
   return self.reply(200,{'person':person,'self':own,'preview':False,'theme':state['theme'],'themeKey':state['theme'],'relationship':'friend','personal':{},'shared':[],'history':None,'canSeeFriends':False})
  if p=='/api/dialogs/unread': return self.reply(200,{'unread':1})
  if p in ['/api/friends','/api/people']:
   return self.reply(200,{'people':[friend]+([second_friend] if state.get('extraFriend') and not state.get('secondRemoved') else [])})
  if p=='/api/dialogs': return self.reply(200,{'dialogs':[{'id':dialogid,'person':friend,'unread':1,'preview':'Приглашение в кинозал','isInvite':True,'at':'2026-12-01T10:00:00Z'}]})
  if p.endswith('/messages') and p.startswith('/api/dialogs/'):
   if state['chatFail']: return self.reply(503,{'error':'QA chat failure'})
   return self.reply(200,{'person':friend,'canSend':True,'readByOther':'0','more':False,'messages':[{'id':'1','senderId':friend['id'],'body':'Тестовое сообщение','createdAt':'2026-12-01T10:00:00Z','deleted':False,'invite':None},{'id':'2','senderId':friend['id'],'body':'Приглашение в кинозал','createdAt':'2026-12-02T10:00:00Z','deleted':False,'invite':{'room':'test','code':'test','status':'expired'}}]+state['sent']})
  if p=='/theme-contract.js': return self.reply(200,'window.CinemaThemeContract='+json.dumps({'defaultTheme':'none','choices':{x:x for x in ['none','zero-two','nefertiti','hello-kitty-pink','sakura-night']},'legacyDisplay':{}}),'application/javascript')
  if p=='/socket.io/socket.io.js': return self.reply(200,socketjs,'application/javascript')
  if p in ['/achievements','/friends','/messages'] or p.startswith('/messages/'): f=root/'public/social.html'
  else: f=root/'public'/alias.get(p,p.lstrip('/'))
  if not f.is_file(): return self.reply(404,b'not found','text/plain')
  self.reply(200,f.read_bytes(),mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
# No browser navigation is needed: the real HTML and scripts are loaded into an
# isolated document. Only the path selector and dynamic import are adapted in
# this harness; account/API/socket responses are test fixtures, not production.
def data_uri(path):
 return 'data:'+str(mimetypes.guess_type(path.name)[0] or 'application/octet-stream')+';base64,'+base64.b64encode(path.read_bytes()).decode()
for item in items:
 for key in ['frontImage','backImage','frontOriginal','backOriginal']:
  # The WebP is real project artwork; use the same local data for fallback in QA.
  if key.endswith('Image'):
   with Image.open(root/'public'/item[key].lstrip('/')) as img:
    img.thumbnail((384,576));out=io.BytesIO();img.save(out,format='WEBP',quality=84);item[key]='data:image/webp;base64,'+base64.b64encode(out.getvalue()).decode()
 for side in ['front','back']: item[side+'Original']=item[side+'Image']
def respond(path,method='GET',body=None):
 h=object.__new__(Handler);h.path=path;data=json.dumps(body or {}).encode();h.rfile=io.BytesIO(data);h.headers={'Content-Length':str(len(data))};result={}
 def reply(status,data,mime='application/json'): result.update(status=status,data=data)
 h.reply=reply;{'POST':h.do_POST,'GET':h.do_GET,'DELETE':h.do_DELETE}[method]();return result
theme_contract=subprocess.check_output(['node','--input-type=module','-e',"import {browserThemeContract as c} from './src/server/modules/profiles/theme-contract.js';console.log(JSON.stringify(c))"],cwd=root,text=True).strip()
html=(root/'public/social.html').read_text();html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S);html=re.sub(r'<link\b[^>]*>','',html)
# Inline style assets; absolute and relative artwork references resolve only to local files.
csspaths=['css/pages/social.css','css/themes/profile-themes.css','assets/auth/auth.css']+['assets/profile-themes/'+n for n in ['site.css','approved-tokens.css','approved-layout.css','default.css','zero-two.css','appearance-gate.css','stage6-motion.css','stage7-responsive.css','stage8-ratings.css','history-alignment-v2.css','return-welcome.css','achievement-notice.css','directory.css']]+['assets/profile-badges/badges.css','css/pages/achievements.css']
styles=[]
for name in csspaths:
 p=root/'public'/name
 if not p.exists(): continue
 def asset(m, directory=p.parent):
  val=m.group(1).strip('"\''); f=root/'public'/val.lstrip('/') if val.startswith('/') else directory/val
  if f.is_file() and f.stat().st_size<20_000_000: return 'url("'+data_uri(f)+'")'
  return m.group(0)
 styles.append(re.sub(r'url\(([^)]+)\)',asset,p.read_text()))
html=html.replace('</head>','<style>'+ '\n'.join(styles)+'</style></head>')
with sync_playwright() as pw:
 engine=os.getenv('REMEDIUM_QA_ENGINE','chromium')
 if engine not in ('chromium','webkit'): raise ValueError('REMEDIUM_QA_ENGINE must be chromium or webkit')
 if engine=='chromium':
  executable=os.getenv('CHROMIUM') or os.getenv('RC_CHROMIUM_BINARY') or ('/usr/bin/chromium' if Path('/usr/bin/chromium').is_file() else None)
  browser=pw.chromium.launch(**({'executable_path':executable} if executable else {}),args=['--no-sandbox'])
 else: browser=pw.webkit.launch()
 print('Browser engine:',engine,flush=True)
 def check(name): print('PASS',name,flush=True)
 def shot(page,name):
  if output:
   page.locator('.appearance-gate').wait_for(state='hidden',timeout=10000)
   page.screenshot(path=str(output/(name+'.png')))
 def no_overflow(page): assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
 errors=[]
 def go(path,width=390,height=844,navigable=False):
  page=browser.new_page(viewport={'width':width,'height':height},device_scale_factor=1,has_touch=True)
  page.on('pageerror',lambda e: errors.append(str(e)))
  if navigable:
   # A synthetic origin served entirely by Playwright enables actual link and
   # location.href navigation without contacting the public site.
   page.route('https://rc-fixture.invalid/**',lambda route:route.fulfill(status=200,content_type='text/html',body='<html><body></body></html>'))
   page.goto('https://rc-fixture.invalid'+path)
  page.set_content(html,wait_until='domcontentloaded');page.expose_function('fixtureResponse',respond)
  page.add_script_tag(content="window.fetch=async (url,opt={})=>{const r=await fixtureResponse(url,opt.method||'GET',opt.body?JSON.parse(opt.body):null);return {ok:r.status<400,status:r.status,json:async()=>r.data}};if(!crypto.randomUUID)crypto.randomUUID=()=> '"+str(uuid.uuid4())+"';window.CinemaThemeContract="+theme_contract+";")
  for name in ['assets/profile-themes/appearance.js','js/core/account.js','assets/profile-themes/stage7-viewport.js','assets/profile-themes/return-welcome.js','assets/profile-themes/achievement-notice.js','js/core/navigation.js','js/core/reconnect.js']:
   source=(root/'public'/name).read_text()
   if name.endswith('/appearance.js'):
    art=root/'public/assets/profile-themes/zero-two-original.jpeg'
    if art.exists(): source=source.replace("'/assets/profile-themes/zero-two-original.jpeg'",json.dumps(data_uri(art)))
   page.add_script_tag(content=source)
  page.add_script_tag(content=socketjs)
  source=(root/'public/js/social/achievements.js').read_text().replace('export function mountCollection(', 'window.mountCollection=function(')
  page.add_script_tag(content=source)
  source=(root/'public/js/social/social.js').read_text().replace("location.pathname.split('/').filter(Boolean)",json.dumps(path.strip('/').split('/')),1).replace("await import('/achievements.js')","await Promise.resolve({mountCollection:window.mountCollection})")
  page.add_script_tag(content=source);page.wait_for_function("!document.documentElement.hasAttribute('data-appearance-pending')",timeout=10000)
  return page
 page=go('/achievements',320);page.locator('.ac-grid article').nth(19).wait_for(timeout=10000);assert page.locator('.ac-grid article').count()==20;assert [page.locator('.ac-grid').nth(i).locator('article').count() for i in range(3)]==[8,7,5];assert page.locator('.ac-grid').first.evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length')==3;assert not page.locator('.ac-notice').inner_text();no_overflow(page);check('20 cards, 8/7/5, 3 columns at 320px, disconnected Socket.IO, no false warning')
 flip=page.locator('.ac-flip').first;flip.click();assert flip.get_attribute('aria-pressed')=='true';assert page.locator('.ac-flip').nth(1).get_attribute('aria-pressed')=='false';flip.focus();page.keyboard.press('Space');assert flip.get_attribute('aria-pressed')=='false';check('independent click and keyboard flip')
 state['fail']=True;page.evaluate("testSocket.fire('achievements-changed')");page.get_by_role('button',name='Повторить',exact=True).wait_for(timeout=10000);assert page.locator('.ac-grid article').count()==20;no_overflow(page);state['fail']=False;page.get_by_role('button',name='Повторить',exact=True).click();page.wait_for_function("document.querySelector('.ac-notice').textContent==='' ");check('API failure retains cards, retry recovers');shot(page,'achievements')
 state['notice']=True;page.evaluate("CinemaAchievementNotice.setPlaybackGuard(()=>true);testSocket.fire('achievements-changed')");page.wait_for_timeout(350);assert page.locator('.achievement-notice[open]').count()==0;page.evaluate("CinemaAchievementNotice.setPlaybackGuard(()=>false)");page.locator('.achievement-notice[open]').wait_for(timeout=10000);assert page.locator('.an-card').count()==2;no_overflow(page);check('notification deferred by playback guard');shot(page,'notification');page.close();page=go('/achievements',320);page.locator('.achievement-notice[open]').wait_for(timeout=10000);assert not state['ack'];check('unconfirmed notification returns on next page');state['ackFail']=True;page.get_by_role('button',name='Продолжить путешествие').click();page.get_by_text('QA: повторить подтверждение').wait_for(timeout=10000);assert page.locator('.achievement-notice[open]').count()==1;state['ackFail']=False;page.get_by_role('button',name='Продолжить путешествие').click();page.wait_for_function("!document.querySelector('.achievement-notice[open]')");assert state['ack'];page.close();page=go('/achievements',320);page.locator('.ac-grid article').nth(19).wait_for(timeout=10000);page.wait_for_timeout(500);assert page.locator('.achievement-notice[open]').count()==0;check('notification, API confirmation failure, retry, no repeat on new page (fixture server)');page.close()
 page=go('/friends');page.locator('.friend-row').first.wait_for(timeout=10000);no_overflow(page);page.get_by_role('button',name='Добавить друга').click();assert page.locator('.directory-search input').evaluate('e=>e===document.activeElement');page.locator('.friend-more summary').click();assert page.locator('.friend-menu a').first.is_visible();assert page.locator('.friend-menu').get_by_text('Удалить из друзей').is_visible();page.get_by_role('heading',name='Друзья').click();assert page.locator('.friend-more[open]').count()==0;page.get_by_role('tab',name='Мой код').click();assert 'QA-123' in page.locator('.friend-code').inner_text();page.get_by_role('tab',name='Все друзья · 1').click();shot(page,'friends');check('friends, add search, context menu and code tab');page.close()
 page=go('/messages');page.locator('.dialog-row').first.wait_for(timeout=10000);no_overflow(page);assert page.locator('.dialog-row.has-unread').count()==1;shot(page,'messages');page.get_by_role('button',name='Новый диалог').click();page.locator('.new-dialog-choices button').first.wait_for(timeout=10000);check('dialog list, unread indicator, new conversation chooser');page.close()
 page=go('/messages/'+dialogid);page.locator('.direct-date').nth(1).wait_for(timeout=10000);assert page.locator('.direct-date').count()==2;assert 'Срок приглашения истёк' in page.locator('.direct-invite-card').inner_text();assert page.locator('.direct-invite-card a').count()==0;no_overflow(page);shot(page,'dialog');page.locator('.direct-compose textarea').fill('Проверка отправки');page.locator('.direct-send').click();page.get_by_text('Проверка отправки',exact=False).wait_for(timeout=10000);assert len(state['sent'])==1;assert page.get_by_role('link',name='К списку диалогов').get_attribute('href')=='/messages';check('dialog dates, expired invitation, single send, return link');page.close()
 state['theme']='none';page=go('/friends');page.locator('.friend-row').first.wait_for(timeout=10000);no_overflow(page);assert page.evaluate("!document.documentElement.hasAttribute('data-site-theme')");check('Default theme, no horizontal overflow');page.close()
 # Check all five active visual styles, legacy storage mappings, narrow and landscape sizes.
 contract=json.loads(theme_contract)
 for theme in contract['choices']:
  state['theme']=theme
  for path,width,height,selector in [('/friends',320,740,'.friend-row'),('/messages',390,844,'.dialog-row'),('/messages/'+dialogid,844,390,'.direct-bubble'),('/achievements',320,740,'.ac-grid article')]:
   page=go(path,width,height);page.locator(selector).first.wait_for(timeout=10000);no_overflow(page)
   assert page.evaluate("document.documentElement.hasAttribute('data-winter-theme')?'new-year-night':document.documentElement.dataset.siteTheme||'none'")==theme
   if path=='/achievements': assert page.locator('.ac-grid article').count()==20
   page.close()
  state['notice']=True;state['ack']=False;page=go('/friends',320,740);page.locator('.achievement-notice[open]').wait_for(timeout=10000);no_overflow(page)
  assert page.locator('.achievement-notice').evaluate("e=>getComputedStyle(e).getPropertyValue('--an-accent').trim().length>0")
  page.get_by_role('button',name='Продолжить путешествие').click();page.wait_for_function("!document.querySelector('.achievement-notice[open]')");page.close()
  check('theme '+theme+': 4 screens, notice and narrow/landscape geometry')
 for old,new in contract['legacyDisplay'].items():
  page=go('/friends',320);assert page.evaluate("([old,expected])=>CinemaAppearance.normalize(old)===expected",[old,new]);page.close()
 check('all six legacy theme keys map to the production visual contract')
 state['theme']='zero-two';state['notice']=False;state['ack']=True
 page=go('/messages/'+dialogid);page.locator('.direct-compose textarea').wait_for(timeout=10000);page.wait_for_function("!document.querySelector('.direct-compose textarea').disabled")
 page.locator('.direct-compose textarea').fill('Черновик без потери')
 state['chatFail']=True;page.evaluate("testSocket.fire('direct-update',{conversationId:"+json.dumps(dialogid)+"})")
 page.locator('.direct-refresh-status').get_by_text('Не удалось обновить переписку.').wait_for(timeout=10000)
 assert page.locator('.direct-compose textarea').input_value()=='Черновик без потери';assert page.locator('.direct-bubble').count()>0
 state['chatFail']=False;page.locator('.direct-refresh-status').get_by_role('button',name='Повторить').click();page.wait_for_function("document.querySelector('.direct-refresh-status').textContent==='' ")
 assert page.locator('.direct-compose textarea').input_value()=='Черновик без потери';page.close();check('chat transient refresh failure preserves messages and draft')
 state['notice']=True;state['ack']=False;page=go('/friends');page.locator('.achievement-notice[open]').wait_for(timeout=10000)
 state['claimFail']=True;page.evaluate("Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});window.dispatchEvent(new Event('offline'))")
 page.wait_for_function("!document.querySelector('.achievement-notice[open]')");assert not state['ack'];page.close();state['claimFail']=False
 check('network loss removes stale notification without acknowledgement')
 # Post-release UI: inspect actual computed styles, not just class names.
 state['notice']=False;state['ack']=True
 for theme in contract['choices']:
  state['theme']=theme
  for width,height in [(320,740),(375,812),(390,844),(430,932),(844,390)]:
   page=go('/friends',width,height);page.locator('.friend-row').first.wait_for(timeout=10000)
   menu=page.locator('.friend-more summary').first;menu.click()
   page.wait_for_function("document.querySelector('.friend-menu').getBoundingClientRect().height>0")
   assert page.locator('.friend-menu-item').count()==4
   metrics=page.locator('.friend-menu').evaluate("""e=>({rect:e.getBoundingClientRect().toJSON(),blur:getComputedStyle(e).backdropFilter||getComputedStyle(e).webkitBackdropFilter,rows:[...e.querySelectorAll('.friend-menu-item')].map(x=>{const s=getComputedStyle(x);return {border:s.borderTopWidth,shadow:s.boxShadow,weight:s.fontWeight,size:s.fontSize,height:x.getBoundingClientRect().height,icon:!!x.querySelector('svg')}})})""")
   assert all(x['border']=='0px' and x['shadow']=='none' and x['icon'] and x['size']=='14px' for x in metrics['rows']),metrics
   assert len(set(x['height'] for x in metrics['rows']))==1,metrics
   assert metrics['rect']['left']>=-1 and metrics['rect']['right']<=width+1 and metrics['rect']['bottom']<=height+1,metrics
   assert metrics['blur']!='none',metrics
   assert page.locator('.friend-menu-item').first.get_attribute('href')=='/profile/'+friend['id']
   assert page.locator('.friend-profile').first.get_attribute('href')=='/profile/'+friend['id']
   if width==390: shot(page,'menu-'+theme)
   if width==375:
    page.get_by_text('Удалить из друзей',exact=True).click()
    page.get_by_role('button',name='Отмена',exact=True).wait_for(timeout=10000)
    page.get_by_role('button',name='Отмена',exact=True).click()
   else:
    menu.click();assert page.locator('.friend-more[open]').count()==0
   no_overflow(page);page.close()
   page=go('/messages/'+dialogid,width,height);page.locator('.direct-bubble').first.wait_for(timeout=10000)
   styles=page.locator('.dialogs-layout.open').evaluate("""e=>{const s=getComputedStyle(e);return {bg:s.backgroundColor,blur:s.backdropFilter||s.webkitBackdropFilter,opacity:s.opacity,parts:[...e.querySelectorAll('.direct-room,.direct-head,.direct-stream,.direct-compose')].map(x=>{const t=getComputedStyle(x);return {image:t.backgroundImage,color:t.backgroundColor,border:t.borderTopWidth}})}}""")
   assert styles['blur']!='none' and styles['opacity']=='1',styles
   assert styles['bg']!='rgb(0, 0, 0)' and styles['bg']!='rgba(0, 0, 0, 0)',styles
   assert all(x['image']=='none' and x['color'] in ['rgba(0, 0, 0, 0)','transparent'] and x['border']=='0px' for x in styles['parts']),styles
   assert page.locator('.direct-more summary').count()==1
   page.locator('.direct-more summary').click()
   assert page.locator('.direct-more .friend-menu-item').count()==1
   assert not page.get_by_text('Скрыть диалог',exact=True).count()
   assert not page.locator('.direct-bubble').get_by_text('Удалить',exact=True).count()
   page.locator('.direct-more summary').click()
   if width==390: shot(page,'dialog-'+theme)
   # Simulated visual viewport reduction; not a physical iOS keyboard test.
   if width==375:
    page.locator('.direct-compose textarea').focus()
    page.set_viewport_size({'width':width,'height':430})
    page.wait_for_timeout(200)
    assert page.locator('.direct-compose textarea').is_visible()
    rect=page.locator('.direct-compose textarea').bounding_box()
    assert rect and rect['y']>=-1 and rect['y']+rect['height']<=431,rect
    no_overflow(page)
   no_overflow(page);page.close()
  for path in ['/profile','/profile/'+friend['id']]:
   page=go(path,390,844);page.locator('.profile-hero').wait_for(timeout=10000)
   assert not page.locator('.profile-details').get_by_text(re.compile(r'^ID:')).count()
   assert page.locator('.profile-details').get_by_text('@'+(user['login'] if path=='/profile' else friend['login']),exact=True).count()==1
   if theme=='zero-two':
    assert page.locator('.profile-avatar-frame').evaluate("e=>getComputedStyle(e,'::after').content")=='"002"'
   if path=='/profile': shot(page,'profile-'+theme)
   no_overflow(page);page.close()
  check('postrelease '+theme+': glass, menu, profile ID, five viewports and reduced viewport')
 # Exercise all menu actions with real DOM clicks and captured fixture API requests.
 state['theme']='zero-two';state['extraFriend']=True;state['secondRemoved']=False;state['actions']=[]
 page=go('/friends',390,844,True);page.locator('.friend-row').nth(1).wait_for(timeout=10000)
 page.locator('.friend-more summary').nth(1).click()
 assert page.locator('.friend-row').count()==2
 assert page.locator('.friend-row').first.is_visible()
 page.locator('.friend-more[open] .friend-menu-item').get_by_text('Открыть профиль',exact=True).click()
 page.wait_for_url('**/profile/'+second_friend['id']);page.close()
 page=go('/friends',390,844,True);page.locator('.friend-row').first.wait_for(timeout=10000)
 page.locator('.friend-profile').first.click();page.wait_for_url('**/profile/'+friend['id']);page.close()
 for label,kind in [('Написать сообщение','message'),('Пригласить в кинозал','invite')]:
  page=go('/friends',390,844,True);page.locator('.friend-more summary').first.click()
  page.locator('.friend-more[open] .friend-menu-item').get_by_text(label,exact=True).click()
  page.wait_for_url('**/messages/'+dialogid)
  assert state['actions'][-1]==(kind,friend['id']),state['actions']
  page.close()
 page=go('/friends',430,390,True);page.locator('.friend-row').nth(1).wait_for(timeout=10000)
 page.locator('.friend-more summary').nth(1).click()
 page.locator('.friend-more[open] .friend-menu-item').get_by_text('Удалить из друзей',exact=True).click()
 assert not state['secondRemoved']
 page.get_by_role('button',name='Удалить',exact=True).click()
 page.wait_for_function("document.querySelectorAll('.friend-row').length===1")
 assert state['actions'][-1]==('remove',second_friend['id'])
 page.close();state['extraFriend']=False
 check('actual menu clicks: profile and avatar/name navigation, message, invite, confirmed removal, second row intact')
 assert not errors,errors
 browser.close()
