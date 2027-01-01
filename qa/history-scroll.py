"""Loopback-only browser regression for the profile history strip."""
import json, os, sys, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[2]).resolve()
out.mkdir(exist_ok=True, parents=True)
themes = ['none','zero-two','nefertiti','sakura-night','hello-kitty-pink','coraline','new-year-night']
metrics = """g=>{
 const rect=e=>e.getBoundingClientRect(), pos=e=>[rect(e).left,rect(e).top,rect(e).width,rect(e).height];
 const tiles=[...g.children], first=tiles[0], poster=first.firstChild, caption=first.lastChild;
 const style=getComputedStyle(caption), ps=getComputedStyle(poster);
 const head=g.previousElementSibling;
 return {gallery:pos(g),header:pos(head),all:pos(head.lastChild),size:pos(poster).slice(2),
 border:[ps.border,ps.borderRadius],typography:[style.fontSize,style.lineHeight,style.padding,style.display],
 gap:getComputedStyle(g).columnGap,count:tiles.length,width:g.scrollWidth,
 heights:[...new Set(tiles.map(t=>rect(t).height))],scroll:g.scrollLeft,
 overflow:document.documentElement.scrollWidth>innerWidth+1,
 bad:tiles.filter(t=>{
    const p=t.firstChild,c=t.lastChild;
    return Math.abs(rect(p).width-rect(poster).width)>1||Math.abs(rect(p).height-rect(poster).height)>1||
     Math.abs(rect(t).top-rect(first).top)>1||Math.abs(rect(p).top-rect(poster).top)>1||
     (c.clientWidth&&(c.scrollWidth>c.clientWidth+1||rect(c).bottom>rect(t).bottom+1||rect(c).left<rect(t).left-1||rect(c).right>rect(t).right+1));
 }).length};
}"""

def run(browser,engine,d):
    origin=d['origin']
    assert origin.startswith('https://127.0.0.1:')
    ctx=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,
        ignore_https_errors=True,locale='ru-RU',service_workers='block')
    k,v=d['alice']['cookie'].split('=',1)
    ctx.add_cookies([dict(name=k,value=v,url=origin+'/',secure=True,httpOnly=True)])
    ctx.route('**/*',lambda route:route.continue_() if route.request.url.startswith(origin+'/') else route.abort())
    errors=[]
    p=None
    for theme in themes:
        # Keep each initial layout independent of theme-change events on the previous tab.
        if p:
            p.close()
        assert ctx.request.patch(origin+'/api/profile/theme',headers={'Origin':origin},data={'theme':theme}).ok
        p=ctx.new_page()
        p.set_default_timeout(16000)
        p.on('pageerror',lambda e: errors.append(str(e)))
        g=p.locator('.profile-history-gallery')
        p.goto(origin+'/profile',wait_until='domcontentloaded')
        g.wait_for()
        p.wait_for_function('t=>document.body.dataset.profileTheme===t',arg=theme)
        g.scroll_into_view_if_needed()
        p.wait_for_timeout(500)
        file=out/(engine+'-'+theme)
        m=g.evaluate(metrics)
        print(theme,m,flush=True)
        file.with_suffix('.json').write_text(json.dumps(m))
        g.locator('..').screenshot(path=file.with_suffix('.png'))
        assert m['count']==50 and len(m['heights'])==1 and not m['overflow'] and not m['bad'],m
        assert abs(4*m['size'][0]+3*6-m['gallery'][2])<1 and abs(m['size'][0]*1.5-m['size'][1])<1
        assert m['gap']=='6px' and m['width']>10*m['gallery'][2]
        assert g.evaluate('e=>e.scrollHeight===e.clientHeight')
        # Playwright supports native touch motion in Chromium only. Exercise
        # the WebKit scroll container with its own smooth scrolling API.
        if engine=='chromium':
            touch=ctx.new_cdp_session(p)
            box=g.bounding_box()
            y=box['y']+54
            def swipe(start,end):
                def issue(kind,x):
                    pts=[] if kind=='touchEnd' else [dict(x=x,y=y)]
                    touch.send('Input.dispatchTouchEvent',dict(type=kind,touchPoints=pts))
                issue('touchStart',start)
                for i in range(1,11):
                    issue('touchMove',start+(end-start)*i/10)
                    p.wait_for_timeout(16)
                issue('touchEnd',end)
            swipe(330,80)
            touch.detach()
        else:
            g.evaluate("e=>e.scrollBy({left:340,behavior:'smooth'})")
        p.wait_for_function("document.querySelector('.profile-history-gallery').scrollLeft>40")
        p.wait_for_timeout(1100)
        moved=g.evaluate(metrics)
        assert not moved['bad'] and moved['header']==m['header'] and moved['all']==m['all'],moved
        assert not p.locator('#socialDialog').is_visible()
        assert g.evaluate('e=>[...e.children].some(b=>Math.abs(b.getBoundingClientRect().left-e.getBoundingClientRect().left)<1.1)')
        g.locator('..').screenshot(path=out/(engine+'-'+theme+'-moved.png'))
        at=moved['scroll']
        if engine=='chromium':
            touch=ctx.new_cdp_session(p)
            swipe(80,330)
            touch.detach()
        else:
            g.evaluate("e=>e.scrollBy({left:-340,behavior:'smooth'})")
        p.wait_for_function("x=>document.querySelector('.profile-history-gallery').scrollLeft<x-25",arg=at)
        print('both directions OK',theme)
    p.wait_for_timeout(900)
    for count in (100,106):
        g.evaluate('e=>e.scrollLeft=e.scrollWidth')
        p.wait_for_function("n=>document.querySelectorAll('.profile-history-tile').length===n",arg=count)
    g.evaluate('e=>e.scrollLeft=e.scrollWidth')
    p.wait_for_timeout(450)
    last=g.evaluate(metrics)
    assert not last['bad'] and not last['overflow'] and len(last['heights'])==1
    assert last['header']==m['header'] and last['all']==m['all']
    assert g.locator('strong').all_text_contents()[6:]==['Фильм '+str(i) for i in range(7,107)]
    assert g.locator('strong').all_text_contents().count('Один дома')==2
    g.locator('..').screenshot(path=out/(engine+'-end.png'))
    # Do not send a film metadata lookup to an external provider.
    p.route('**/api/film-details?*',lambda route:route.fulfill(json={'film':None}))
    g.locator('button').last.click()
    p.locator('#socialDialog .film-details').wait_for()
    assert 'Фильм 106' in p.locator('#socialDialog').inner_text()
    p.locator('#socialDialog .dialog-close').first.click()
    p.locator('.profile-history-heading button').click()
    p.locator('#socialDialog .history-filter').wait_for()
    assert p.locator('#socialDialog .history-row').count()==50
    p.locator('#socialDialog .dialog-close').first.click()
    assert abs(g.evaluate('g=>g.scrollLeft')-last['scroll'])<2
    for w,h in [(320,640),(440,956),(844,390),(1366,768)]:
        p.set_viewport_size(dict(width=w,height=h))
        p.wait_for_timeout(450)
        g.evaluate('e=>e.scrollLeft=0')
        check=g.evaluate(metrics)
        assert not check['bad'] and not check['overflow'] and len(check['heights'])==1,check
        assert abs(4*check['size'][0]+18-check['gallery'][2])<1
        g.locator('..').screenshot(path=out/(engine+'-'+str(w)+'.png'))
    print('106 ordered sessions, film details, All, resize OK',engine)

    assert not errors,errors
    ctx.close()

if __name__=='__main__':
    engine=sys.argv[1]
    fixture=['node','qa/notifications-fixture.mjs']
    env=dict(os.environ,RC_PAIR_BROWSER='1',RC_HISTORY_SCROLL='1',REMEDIUM_TEST_NATIVE_PG='0',REMEDIUM_TEST_NEON_QA='0')
    proc=subprocess.Popen(fixture,cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,env=env)
    try:
        data=json.loads(proc.stdout.readline())
        with sync_playwright() as pw:
            b=getattr(pw,engine).launch(executable_path=os.getenv(engine.upper()+'_BIN'))
            run(b,engine,data)
            b.close()
    finally:
        proc.stdin.close()
        proc.wait(timeout=30)
