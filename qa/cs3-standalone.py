"""Anonymous browser only, isolated profile, no account input or screenshots of private data."""
from playwright.sync_api import sync_playwright
from time import monotonic,sleep
from datetime import datetime,timezone
import tempfile,os,subprocess,sys
base='https://remedium-cinema-em75.onrender.com/'
launcher='https://remedium-cinema-start.onrender.com/'
idle=int(os.environ.get('RC_IDLE','0'))
def log(*args):print(datetime.now(timezone.utc).isoformat(timespec='milliseconds'),*args,flush=True)
script="""(()=>{
 const n=()=>{const el=document.querySelector('#rc-sky');
 if(document.querySelector('#entry,.appearance-gate,.appearance-progress')&&!window.rcOld){window.rcOld=true;console.info('RC signal stale')}
 if(document.querySelector('.rc-beam')&&!window.rcBar){window.rcBar=true;console.info('RC signal bar')}
 if(el&&!window.rcDetected){window.rcDetected=true;console.info('RC signal sky')}
 if(el?.querySelector('canvas')?.width&&!window.rcPainted){window.rcPainted=true;console.info('RC signal art')}
 if(document.querySelector('.rc-brand')&&!window.rcTitle){window.rcTitle=true;console.info('RC signal title')}
 if(/APPLICATION LOADING|SERVICE WAKING UP|START BUILDING ON RENDER|INCOMING HTTP REQUEST DETECTED/i.test(document.body?.innerText||'')&&!window.rcProvider){window.rcProvider=true;console.info('RC signal provider')}
 requestAnimationFrame(n)};requestAnimationFrame(n);
})();"""
# Second, independent anonymous visit once the installed app is already waking the server.
if '--fresh' in sys.argv:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        fresh=browser.new_page(viewport={'width':414,'height':896},has_touch=True,is_mobile=True)
        fresh.add_init_script(script)
        signals=[]
        documents=[]
        def seen(msg):
            if msg.text.startswith('RC signal '):
                signals.append(msg.text)
                log('fresh',round(monotonic()-start,3),msg.text)
        def received(res):
            if res.request.is_navigation_request():
                documents.append(res.url)
                log('fresh document',round(monotonic()-start,3),res.status)
            if res.url==base+'ready':
                log('fresh readiness',round(monotonic()-start,3),res.status,res.headers.get('content-type','')[:16])
        fresh.on('console',seen)
        fresh.on('response',received)
        start=monotonic()
        log('fresh visit')
        fresh.goto(launcher,wait_until='commit')
        fresh.wait_for_selector('.auth-universe[open] .auth-submit',timeout=135000)
        log('fresh login visible',round(monotonic()-start,3))
        assert documents==[launcher,base+'?arrival=3']
        assert fresh.url==base and fresh.locator('#rc-sky,#cinemaContent').count()==0
        assert 'RC signal provider' not in signals and signals.count('RC signal sky')==1
        assert 'RC signal stale' not in signals and all('RC signal '+k in signals for k in ('title','art','bar'))
        browser.close()
        sys.exit(0)

with sync_playwright() as pw, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    ctx=pw.chromium.launch_persistent_context(profile,executable_path='/usr/bin/google-chrome',headless=False,
       args=['--no-first-run','--disable-default-apps'],no_viewport=True)
    ctx.add_init_script(script)
    events=[]
    def record(text):
        events.append(text)
        log(round(monotonic()-t,3),text)
    ctx.on('console',lambda msg:record(msg.text) if msg.text.startswith('RC signal ') else None)
    def response(res):
        if res.url==base+'ready': record('ready '+str(res.status)+' '+res.headers.get('content-type','')[:16])
        if res.request.is_navigation_request():
            record('doc '+('app' if res.url.startswith(base+'?arrival=') else 'root' if res.url==base else 'start' if res.url==launcher else 'other')+' '+str(res.status))
    ctx.on('response',response)
    p=ctx.new_page()
    t=monotonic()
    p.goto(launcher,wait_until='commit')
    p.wait_for_selector('.auth-universe[open] .auth-submit',timeout=135000)
    p.wait_for_selector('#rc-sky',state='detached',timeout=12000)
    log('initial login visible',round(monotonic()-t,3))
    assert 'RC signal provider' not in events and 'RC signal stale' not in events
    assert events.count('RC signal sky')==1 and events.count('doc app 200')==1
    assert all('RC signal '+k in events for k in ('title','art','bar'))
    p.wait_for_function('()=>!!navigator.serviceWorker.controller',timeout=20000)
    log('browser entry, seconds',round(monotonic()-t,3))
    session=ctx.new_cdp_session(p)
    session.send('PWA.install',{'manifestId':base})
    session.send('PWA.changeAppUserSettings', {'manifestId':base,'displayMode':'standalone'})
    log('PWA installed')
    p.goto('about:blank')
    for win in ctx.pages:
        if win!=p and not win.is_closed():win.close()
    if idle:
        log('No application requests during idle interval, seconds',idle)
        sleep(idle)
        # Remain offline with respect to the app until a separate inspection
        # of Render's metrics confirms idle. Only check this public test ref.
        if os.environ.get('RC_CONFIRM_SLEEP')=='1':
            ref='refs/heads/qa/cs3-standalone-20261228'
            assert os.environ['GITHUB_REF']==ref
            for _ in range(72):
                try:
                    output=subprocess.check_output(['git','ls-remote','--heads','https://github.com/dupengeroff-wq/remedium-cinema.git',ref],timeout=10,text=True)
                    if output.strip() and output.split()[0]!=os.environ['GITHUB_SHA']:
                        log('Idle confirmed externally')
                        break
                except (subprocess.SubprocessError, OSError):
                    pass
                sleep(25)
            else:
                ctx.close()
                raise RuntimeError('No confirmed sleep within the observation window')
    for check in ['first','repeat']:
        events.clear()
        t=monotonic()
        log('launch',check)
        with ctx.expect_page(timeout=25000) as opened:
            session.send('PWA.launch',{'manifestId':base})
        app=opened.value
        if idle and check=='first':
            visitor=subprocess.Popen([sys.executable,'-u',__file__,'--fresh'])
        app.wait_for_selector('.auth-universe[open] .auth-submit',timeout=135000)
        app.wait_for_selector('#rc-sky',state='detached',timeout=12000)
        log(check,'login visible',round(monotonic()-t,3))
        log('display',app.evaluate("['standalone','browser','minimal-ui','window-controls-overlay'].filter(v=>matchMedia('(display-mode:'+v+')').matches)"))
        assert app.evaluate("matchMedia('(display-mode:standalone)').matches")
        log('PASS standalone')
        assert 'RC signal stale' not in events,events
        assert events.count('RC signal sky')<=1 and 'RC signal provider' not in events,events
        assert app.url==base and app.locator('#cinemaContent').count()==0
        log('final worker and navigation',app.evaluate("()=>[!!navigator.serviceWorker.controller,performance.getEntriesByType('navigation').map(n=>[n.name.endsWith('?arrival=3'),Math.round(n.workerStart),Math.round(n.responseStart)])]"))
        if idle and check=='first':
            code=visitor.wait(timeout=155)
            assert code==0
            assert events.count('doc app 200')==1,events
            assert all('RC signal '+k in events for k in ('title','art','bar')),events
        else:
            assert 'RC signal sky' not in events and 'doc app 200' not in events,events
            log('PASS direct warm launch without a second document')
        app.close()
    if idle:assert visitor.wait(timeout=155)==0
    ctx.close()
