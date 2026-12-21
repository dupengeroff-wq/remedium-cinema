"""Real index.html and full cinema client on a synthetic HTTP origin.
Browser localStorage is populated only with synthetic data; external URLs are intercepted.
No production server, credentials, or user data are accessed.
"""
import json, mimetypes, os, sys, subprocess
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
PUB=ROOT/'public'
OUT=Path(sys.argv[1]) if len(sys.argv)>1 else None
if OUT: OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='https://rc-fixture.invalid'
KEY='remediumCinemaPersonalWatchV1'
SEED='remediumCinemaBuiltInList20261109'
contract=json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {browserThemeContract as c} from './src/server/modules/profiles/theme-contract.js';console.log(JSON.stringify(c))"],cwd=ROOT,text=True))
catalog=json.loads((ROOT/'src/server/data/catalog-posters.json').read_text())
fixture=[{'id':f'qa-film-{i}','name':('Парни с тату' if i==0 else 'Ты умрешь через 6 часов' if i==1 else 'A very long QA movie name ' * 3 if i==2 else f'QA фильм {i}'),'status':'done' if i<63 else 'progress' if i<66 else 'no' if i%2 else 'none','category':'main' if i<100 else 'moderation','source':'https://vkvideo.ru/video-10_20' if i==0 else '', 'poster':''} for i in range(126)]
fixture[0]['legacyExtra']='preserve this unknown field'
raw=json.dumps(fixture,ensure_ascii=False,separators=(',',':'))
aliases={'/app.js':'js/cinema/app.js','/cinema-ui.js':'js/cinema/cinema-ui.js','/account.js':'js/core/account.js','/navigation.js':'js/core/navigation.js','/reconnect.js':'js/core/reconnect.js','/player.css':'css/pages/player.css','/social.css':'css/pages/social.css','/watchlist.css':'css/pages/watchlist.css','/profile-themes.css':'css/themes/profile-themes.css'}
socketjs="""window.io=()=>{const events=new Map();const s={connected:false,active:true,id:'qa-socket',on(e,f){if(!events.has(e))events.set(e,new Set());events.get(e).add(f);return s},off(e,f){events.get(e)?.delete(f);return s},emit(){return s},timeout(){return s},connect(){return s},disconnect(){s.connected=false;return s}};return s}"""
engine=os.getenv('REMEDIUM_QA_ENGINE','chromium')
def check(name): print('PASS',name,flush=True)
def saved(page): return page.evaluate("(key)=>JSON.parse(localStorage.getItem(key))",KEY)
def shot(page,name):
 if OUT: page.screenshot(path=str(OUT/(name+'.png')))
vk_parser=subprocess.check_output(['node','--input-type=module','-e',"import {parseMedia,unsupported} from './src/server/modules/playback/media.js';console.log('window.CinemaVK={parse:'+parseMedia.toString()+',unsupported:'+JSON.stringify(unsupported)+'}')"],cwd=ROOT,text=True)
def make_route(theme,legacy=None):
 def route(r):
  u=urlparse(r.request.url);p=u.path
  if u.hostname!='rc-fixture.invalid':
   if u.hostname=='example.test':return r.fulfill(status=200,content_type='text/html',body='<html>QA external link only</html>')
   return r.abort()
  def respond(data,status=200):r.fulfill(status=status,content_type='application/json',body=json.dumps(data,ensure_ascii=False))
  if p=='/vk-source.js':return r.fulfill(content_type='application/javascript',body=vk_parser)
  if p=='/api/media/check':
   payload=r.request.post_data_json
   if 'urls' in payload:return respond({'results':[{'url':v} for v in payload['urls']]})
   return respond({'url':payload['url']})
  if p=='/api/auth/me':return respond({'user':{'id':'11111111-1111-4111-8111-111111111111','login':'qa','nickname':'QA account','role':'member','theme':theme,'themeKey':legacy or theme,'friendCode':'QA-123'}})
  if p=='/api/section-visibility':return respond({'watchlist':True,'poll':True,'roulette':True})
  if p=='/api/dialogs/unread':return respond({'unread':0})
  if p.endswith('/return-welcome'):return respond({'userId':'11111111-1111-4111-8111-111111111111','days':0})
  if p=='/api/achievements/notifications/prepare':return respond({'accountId':'11111111-1111-4111-8111-111111111111','pending':0})
  if p=='/api/achievements/notifications/claim':return respond({'accountId':'11111111-1111-4111-8111-111111111111','items':[],'busy':False})
  if p=='/api/profile/theme-invitation':return respond({'accountId':'11111111-1111-4111-8111-111111111111','eligible':False})
  if p.startswith('/api/'):return respond({'error':'fixture route not needed'},404)
  if p=='/socket.io/socket.io.js':return r.fulfill(content_type='application/javascript',body=socketjs)
  if p=='/theme-contract.js':return r.fulfill(content_type='application/javascript',body='window.CinemaThemeContract='+json.dumps(contract))
  if p=='/catalog-posters.js':return r.fulfill(content_type='application/javascript',body='const LOCAL_POSTERS=Object.freeze('+json.dumps(catalog)+');')
  f=PUB/('index.html' if p in ['/','/index.html'] else aliases.get(p,p.lstrip('/')))
  if not f.is_file():return r.fulfill(status=404,body='not found')
  return r.fulfill(status=200,path=str(f),content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
 return route
with sync_playwright() as pw:
 browser=getattr(pw,engine).launch(**({'args':['--no-sandbox'],'executable_path':os.getenv('RC_CHROMIUM_BINARY')} if engine=='chromium' else {}))
 errors=[]
 def setup(theme,width,height,legacy=None,initial=raw):
  ctx=browser.new_context(viewport={'width':width,'height':height},device_scale_factor=1,has_touch=True,accept_downloads=True)
  ctx.route('**/*',make_route(theme,legacy))
  ctx.add_init_script(script="if(location.origin==="+json.dumps(ORIGIN)+"&&localStorage.getItem('qa-watch-fixture')===null){localStorage.setItem("+json.dumps(KEY)+","+json.dumps(initial)+");localStorage.setItem("+json.dumps(SEED)+",'yes');localStorage.setItem('qa-watch-fixture','1')}")
  page=ctx.new_page();page.set_default_timeout(10000);page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(ORIGIN+'/',wait_until='domcontentloaded')
  page.wait_for_function("typeof watchPanel!=='undefined' && typeof watchLoad==='function' && !!document.querySelector('#nav-watchlist')",timeout=15000)
  page.wait_for_function("(document.documentElement.hasAttribute('data-winter-theme')?'new-year-night':document.documentElement.dataset.siteTheme||'none')==="+json.dumps(theme),timeout=15000)
  page.wait_for_function("!document.documentElement.hasAttribute('data-appearance-pending')",timeout=15000)
  page.wait_for_function("CinemaNav.visibilityReady() && CinemaNav.sectionVisible('watchlist')")
  # Socket transport is deliberately disconnected in this UI fixture. Dismiss
  # its entry overlay and dispatch the existing navigation event; the actual
  # cinema app listener opens the real native dialog.
  page.evaluate("document.getElementById('entry').classList.add('hidden'); CinemaNav.setOpen(true); document.querySelector('#nav-watchlist').click()")
  page.locator('#watchlist[open]').wait_for()
  page.wait_for_load_state('networkidle')
  return ctx,page
 def dimensions(page,width,height):
  q=page.locator('#watchlist')
  metrics=q.evaluate("""e=>{const box=x=>x.getBoundingClientRect().toJSON(),cs=x=>getComputedStyle(x),row=e.querySelector('.watch-item'),add=e.querySelector('#watchAdd'),imp=e.querySelector('#watchImport'),exp=e.querySelector('#watchExport'),cat=e.querySelector('#watchNewCategory'),act=row.querySelector('.watch-actions'),poster=row.querySelector('.watch-poster'),body=e.querySelector('.watch-body'),style=x=>[cs(x).backgroundImage,cs(x).backgroundColor,cs(x).borderColor,cs(x).boxShadow,cs(x).height,cs(x).fontWeight];return {panel:box(e),body:box(body),bodyScroll:body.scrollWidth,bodyClient:body.clientWidth,docScroll:document.documentElement.scrollWidth,header:box(e.querySelector('.watch-head')),add:box(add),cat:box(cat),addStyle:style(add),impStyle:style(imp),expStyle:style(exp),row:box(row),poster:box(poster),act:box(act),controls:[...act.children].map(box),blur:cs(e).backdropFilter||cs(e).webkitBackdropFilter,backgroundImage:cs(e).backgroundImage,stats:[...e.querySelectorAll('.watch-stat')].map(box),selects:[...e.querySelectorAll('select.watch-control')].map(x=>[cs(x).appearance||cs(x).webkitAppearance,cs(x).backgroundImage])}}""")
  assert metrics['docScroll']<=width+1 and metrics['bodyScroll']<=metrics['bodyClient']+1,metrics
  p=metrics['panel'];assert p['left']>=-1 and p['right']<=width+1 and p['top']>=-1 and p['bottom']<=height+1,metrics
  assert abs(metrics['add']['top']-metrics['cat']['top'])<1 and 5<=metrics['add']['left']-metrics['cat']['right']<=12 and metrics['cat']['width']>metrics['add']['width'],metrics
  assert metrics['addStyle']==metrics['impStyle']==metrics['expStyle'],metrics
  assert metrics['backgroundImage']=='none' and metrics['blur']!='none',metrics
  assert len(metrics['controls'])==2 and max(c['top'] for c in metrics['controls'])-min(c['top'] for c in metrics['controls'])<1,metrics
  assert metrics['controls'][-1]['right']<=metrics['row']['right']+1 and metrics['controls'][0]['left']>=metrics['poster']['right']-1,metrics
  assert abs(metrics['poster']['height']/metrics['poster']['width']-1.5)<.05,metrics
  assert len(metrics['stats'])==3
  assert all(a=='none' and 'linear-gradient' in img and 'data:image/svg+xml' in img for a,img in metrics['selects']),metrics
  return metrics
 def close(page):
  page.locator('#watchlist [data-close-panel]').click();page.locator('#watchlist[open]').wait_for(state='hidden')
 for theme in contract['choices']:
  for width,height in [(320,740),(375,812),(390,844),(430,932),(844,390),(1280,900)]:
   ctx,page=setup(theme,width,height)
   assert page.locator('.watch-item').count()==126 and saved(page)==fixture
   assert '126 в коллекции' in page.locator('#watchStats').inner_text() and '63 просмотрено' in page.locator('#watchStats').inner_text() and '3 смотрим' in page.locator('#watchStats').inner_text()
   dimensions(page,width,height)
   # Check known local posters and lazy loading on real asset bytes.
   for i in [0,1]:
    if fixture[i]['name'].lower() in catalog:
     page.locator('.watch-poster img').nth(i).wait_for(state='visible')
     page.wait_for_function("Array.from(document.querySelectorAll('.watch-poster img')).slice(0,2).every(i=>i.complete&&i.naturalWidth>0)",timeout=10000)
   assert page.locator('#watchEditor').is_hidden()
   if width==390:shot(page,'watchlist-'+theme)
   page.locator('.watch-more').first.click()
   menu=page.locator('#watchActionMenu');menu.wait_for()
   rect=menu.bounding_box();assert rect and rect['x']>=-1 and rect['x']+rect['width']<=width+1 and rect['y']>=-1 and rect['y']+rect['height']<=height+1,rect
   assert menu.locator('button').count()==3
   if width==390:shot(page,'movie-menu-'+theme)
   page.locator('#watchSearch').click();assert menu.is_hidden()
   close(page);assert saved(page)==fixture;ctx.close()
  check(theme+': 126 entries, exact storage preservation, unified controls, compact rows, menu bounds, six viewports')
 # Legacy display mapping, no separate collection or seed rewrite.
 for legacy,theme in contract['legacyDisplay'].items():
  ctx,page=setup(theme,390,844,legacy);assert saved(page)==fixture;dimensions(page,390,844);ctx.close()
 check('all six legacy theme keys')
 ctx,page=setup('zero-two',390,844)
 sources=['https://vkvideo.ru/video-10_20', 'http://example.test/insecure', 'https://example.test/'+('a'*4000), '', None]
 assert page.evaluate("sources=>watchNormalize(sources.map(source=>({name:'QA', source})),false).map(item=>item.source)", sources)==[sources[0],'','','','']
 page.locator('#watchSearch').fill('ПАРНИ');page.wait_for_function("document.querySelectorAll('.watch-item').length===1");assert 'Парни с тату' in page.locator('.watch-title').inner_text()
 page.locator('#watchSearch').fill('very long qa');page.wait_for_function("document.querySelectorAll('.watch-item').length===1&&document.querySelector('.watch-title').textContent.includes('very long QA')")
 page.locator('#watchSearch').fill('');page.wait_for_function("document.querySelectorAll('.watch-item').length===126")
 page.locator('#watchCategory').select_option('moderation');assert page.locator('.watch-item').count()==26
 page.locator('#watchCategory').select_option('all');assert page.locator('.watch-item').count()==126
 check('Cyrillic and Latin search, category filter, clearing')
 first=page.locator('.watch-item').first
 first.locator('select').select_option('progress');assert saved(page)[0]['status']=='progress'
 assert '62 просмотрено' in page.locator('#watchStats').inner_text() and '4 смотрим' in page.locator('#watchStats').inner_text()
 first.locator('.watch-more').click()
 page.get_by_role('button',name='Изменить ссылку',exact=True).click()
 assert page.locator('#watchLinkDraft').input_value()==fixture[0]['source']
 page.locator('#watchLinkCancel').click()
 page.locator('#watchAdd').click();assert page.locator('#watchEditor').is_visible();shot(page,'movie-add-zero-two')
 page.locator('#watchName').fill('Новый QA сериал');page.locator('#watchNewCategory').select_option('moderation');page.locator('#watchLinkManage').click();page.locator('#watchLinkDraft').fill('http://example.test/invalid')
 page.locator('#watchLinkForm button[type=submit]').click();assert page.locator('#watchLinkError').inner_text() and len(saved(page))==126
 page.locator('#watchLinkDraft').fill('https://vkvideo.ru/video-10_22');page.locator('#watchLinkForm button[type=submit]').click();page.locator('#watchPoster').fill('https://example.test/poster.webp');page.locator('#watchCommit').click()
 page.wait_for_function("document.getElementById('watchEditor').hidden");assert len(saved(page))==127 and saved(page)[-1]['category']=='moderation'
 page.locator('#watchAdd').click();page.locator('#watchName').fill('Новый QA фильм');page.locator('#watchNewCategory').select_option('main');page.locator('#watchCommit').click();assert len(saved(page))==128
 page.locator('#watchSearch').fill('Новый QA сериал');page.wait_for_function("document.querySelectorAll('.watch-item').length===1")
 page.locator('.watch-more').click();page.get_by_role('button',name='Изменить ссылку',exact=True).click()
 page.locator('#watchLinkDraft').fill('https://vkvideo.ru/video-10_23');page.locator('#watchLinkForm button[type=submit]').click();page.wait_for_selector('#watchLinkDialog',state='hidden');assert saved(page)[-2]['source']=='https://vkvideo.ru/video-10_23'
 page.locator('.watch-more').click();page.get_by_role('button',name='Удалить из коллекции',exact=True).click()
 page.locator('#watchDeleteCancel').click();page.wait_for_selector('#watchDeleteDialog',state='hidden');assert len(saved(page))==128
 page.locator('.watch-more').click();page.get_by_role('button',name='Удалить из коллекции',exact=True).click();page.locator('#watchDeleteConfirm').click();page.wait_for_function("(key)=>JSON.parse(localStorage.getItem(key)).length===127",arg=KEY)
 check('status, counts, link dialog, add film and series, edit, confirmation/cancel and removal only in fixture')
 page.locator('#watchSearch').fill('')
 def do_import(filename,content,mime,expected):
  page.locator('#watchFile').set_input_files({'name':filename,'mimeType':mime,'buffer':content.encode()})
  page.locator('.site-question[open]').get_by_role('button',name='ОК',exact=True).click()
  page.wait_for_function("(x)=>JSON.parse(localStorage.getItem(x.key)).length===x.count",arg={'key':KEY,'count':expected})
 do_import('qa.json',json.dumps({'version':1,'items':[{'name':'Импорт QA','category':'main','status':'done','source':'http://example.test/invalid'}]}),'application/json',128)
 do_import('qa.html','<!doctype html><script>const initial = [["Legacy QA", "progress"]].map(x=>x);</script>','text/html',129)
 page.locator('#watchSearch').fill('Импорт QA');page.wait_for_function("document.querySelectorAll('.watch-item').length===1");assert not saved(page)[-2].get('source') and page.locator('.watch-actions a').count()==0
 page.locator('#watchSearch').fill('')
 with page.expect_download() as dl:page.locator('#watchExport').click()
 downloaded=dl.value;assert json.loads(Path(downloaded.path()).read_text())=={'version':1,'items':saved(page)}
 after=saved(page);close(page);page.reload(wait_until='domcontentloaded');page.wait_for_function("typeof watchRender==='function'&&CinemaNav.visibilityReady()&&!!document.querySelector('#nav-watchlist')")
 page.evaluate("openCinemaPanel(document.getElementById('watchlist'))");assert saved(page)==after
 page.wait_for_function("document.querySelectorAll('.watch-item').length===129")
 check('JSON and legacy HTML import, invalid source omitted, exact JSON export, persisted after reload')
 other=ctx.new_page();other.goto(ORIGIN+'/');other.wait_for_function("typeof watchRender==='function'")
 other.evaluate("(key)=>{const a=JSON.parse(localStorage.getItem(key));a[0].status='done';localStorage.setItem(key,JSON.stringify(a))}",KEY)
 page.wait_for_function("document.querySelector('.watch-item select').value==='done'")
 assert saved(page)[0]['legacyExtra']==fixture[0]['legacyExtra']
 other.wait_for_load_state('networkidle')
 check('same-browser tab storage synchronization; unknown legacy field preserved')
 # Fail a save without losing the previous raw localStorage or UI state.
 page.evaluate("(key)=>{window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException('QA quota','QuotaExceededError');return window.originalSetItem.call(this,k,v)}}",KEY)
 before=saved(page);page.locator('.watch-item select').first.select_option('no');assert saved(page)==before;assert page.locator('.watch-item select').first.input_value()==before[0]['status']
 page.evaluate("()=>{Storage.prototype.setItem=window.originalSetItem}")
 page.locator('#watchAdd').click();page.locator('#watchName').focus();page.set_viewport_size({'width':390,'height':430});page.locator('#watchName').scroll_into_view_if_needed()
 rect=page.locator('#watchName').bounding_box();assert rect and rect['y']>=-1 and rect['y']+rect['height']<=431,rect
 check('storage quota error preserves data and reduced viewport input')
 ctx.close()
 ctx,page=setup('zero-two',390,844,initial='{"malformed":true}')
 assert page.locator('#watchStorageStatus').is_visible() and page.locator('#watchAdd').is_disabled()
 assert page.evaluate("(key)=>localStorage.getItem(key)",KEY)=='{"malformed":true}'
 page.wait_for_load_state('networkidle')
 ctx.close();check('damaged existing storage never overwritten or reseeded')
 assert not errors,errors
 browser.close()
