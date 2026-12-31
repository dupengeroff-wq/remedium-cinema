"""Offline VK SDK contract. Requires a reviewed VK SDK file as argv[1].
Real app, Socket.IO and two browsers' contexts. Only the remote video frame
is simulated. Never loads media, consumes a real session or accepts a live URL.
"""
import hashlib,json,os,subprocess,sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

sdk=Path(sys.argv[1]).read_bytes()
if hashlib.sha256(sdk).hexdigest()!='96493bba5783a8a410033506b763ba180c4f4da5aa02ec105d74641aff4ed16a':
    raise ValueError('Review SDK version before changing the contract')
root=Path(__file__).resolve().parents[1]
frame="""<!doctype html><meta charset="utf-8"><title>Offline API test</title><script>
let state='paused',time=0,peer;
function emit(event){
  if(peer)parent.postMessage({event,state,time,duration:300,volume:0.7,muted:false},peer)
}
addEventListener('message',e=>{
 if(e.source!==parent)return;
 peer=e.origin;
 const cmd=e.data;
 if(cmd.method==='init')emit('inited');
 if(cmd.method==='play'){state='playing';emit('started')}
 if(cmd.method==='pause'){state='paused';emit('paused')}
 if(cmd.method==='seek'){time=cmd.time;emit('seeked')}
});
setInterval(()=>{if(state==='playing'){time+=.25;emit('timeupdate')}},250);
</script>"""
def scenario(engine,runner):
    env=dict(os.environ,RC_PAIR_BROWSER='1',REMEDIUM_TEST_NEON_QA='0',REMEDIUM_TEST_NATIVE_PG='0')
    fixture='qa/vk-loopback.mjs' if os.getenv('RC_VK_SCHEMA_027')=='1' else 'qa/notifications-fixture.mjs'
    child=subprocess.Popen(['node',fixture],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,env=env)
    try:
        d=json.loads(child.stdout.readline())
        origin=d['origin']
        assert origin.startswith('https://127.0.0.1:')
        seen=[]
        def block_external(r):
            u=r.request.url
            if u.startswith(origin+'/'):return r.continue_()
            if u=='https://vkvideo.ru/js/api/videoplayer.js':
                seen.append('sdk')
                return r.fulfill(content_type='application/javascript',body=sdk)
            for key in ('20','23'):
                if u=='https://vkvideo.ru/video_ext.php?oid=-10&id='+key+'&hd=2&js_api=1':
                    seen.append(key)
                    return r.fulfill(content_type='text/html',body=frame)
            return r.abort()
        def page(role,path):
            ctx=runner.new_context(viewport={'width':1280,'height':800},ignore_https_errors=True,service_workers='block',reduced_motion='reduce')
            ctx.route('**/*',block_external)
            name,value=d[role]['cookie'].split('=',1)
            ctx.add_cookies([dict(name=name,value=value,url=origin+'/',httpOnly=True,secure=True)])
            p=ctx.new_page()
            p.set_default_timeout(16000)
            p.goto(origin+path,wait_until='domcontentloaded')
            p.wait_for_function('inRoom && socket.connected')
            return p
        a=page('owner','/')
        inv=a.evaluate("async()=>{let x=await request('invite',null);return x.ok?'/?room='+room+'&invite='+x.invite:null}")
        assert inv
        b=page('alice',inv)
        assert a.evaluate('isHost') and not b.evaluate('isHost')
        for url in ('https://vkvideo.ru.evil.invalid/video-10_20', 'https://vk.com/video-10_21'):
            denied=a.evaluate('''url=>request('media',{url,rights:true,available:true,
                embed:'https://vkvideo.ru/video_ext.php?oid=-10&id=20'})''',url)
            assert not denied['ok'] and ('источник' in denied['error'] or 'недоступно' in denied['error'])
        assert not b.evaluate('''()=>request('media',{url:'https://vk.com/video-10_20'})''')['ok']
        assert not seen
        def load_video(key):
            a.locator('#movieSourceToggle').click()
            a.locator('#url').fill('https://m.vkvideo.ru/video-10_'+key)
            a.locator('#load').click()
            for p in (a,b):
                p.wait_for_function("key=>mediaReady && media.key==='-10_'+key && vkPlayer.getDuration()===300",arg=key)
            assert seen.count(key)>=2
        load_video('20')
        assert seen.count('sdk')>=2
        print(engine,'two approved frames and SDK inited OK',flush=True)
        a.evaluate("document.getElementById('play').click()")
        b.wait_for_function("vkPlayer.getState()==='playing' && vkPlayer.getCurrentTime()>0")
        a.evaluate('seekTo(45)')
        b.wait_for_function('vkPlayer.getCurrentTime()>=44 && vkPlayer.getCurrentTime()<54')
        b.locator('#askPause').click()
        expect(a.locator('#messages').get_by_text('просит сделать паузу',exact=False)).to_have_count(1)
        a.evaluate("document.getElementById('play').click()")
        b.wait_for_function("vkPlayer.getState()==='paused'")
        print(engine,'play, seek, pause request, pause OK',flush=True)
        b.evaluate("window.previousConnection=socket.id;socket.io.engine.close()")
        b.wait_for_function('socket.connected && socket.id!==window.previousConnection && inRoom && mediaReady')
        b.wait_for_function("vkPlayer.getState()==='paused' && Math.abs(vkPlayer.getCurrentTime()-45)<10")
        print(engine,'reconnected and restored position OK',flush=True)
        load_video('23')
        a.locator('#finishMovie').click()
        a.locator('#confirmFinishMovie').click()
        for p in (a,b):expect(p.locator('#vk iframe')).to_have_count(0)
        print(engine,'changed source and ended for both OK',flush=True)
    finally:
        child.stdin.close()
        code=child.wait(timeout=20)
        if code and not sys.exc_info()[0]:raise RuntimeError("Fixture exit "+str(code))

with sync_playwright() as pw:
    for engine in os.getenv('RC_ENGINES','chromium webkit').split():
        opts={'executable_path':os.environ['RC_CHROMIUM_BINARY']} if engine=='chromium' and os.getenv('RC_CHROMIUM_BINARY') else {}
        runner=getattr(pw,engine).launch(**opts)
        try:scenario(engine,runner)
        finally:runner.close()
