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
let state='paused',time=0,peer,muted=false,requireMute=false;
function emit(event){
  if(peer)parent.postMessage({event,state,time,duration:300,volume:0.7,muted},peer)
}
addEventListener('message',e=>{
 if(e.source!==parent)return;
 peer=e.origin;
 const cmd=e.data;
 if(cmd.method==='init')emit('inited');
 if(cmd.method==='mute')muted=true;
 if(cmd.method==='unmute')muted=false;
 if(cmd.method==='play'){
   if(requireMute&&!muted)return emit('autoplaySoundProhibited');
   state='playing';emit('started');
 }
 if(cmd.method==='pause'){state='paused';emit('paused')}
 if(cmd.method==='seek'){time=cmd.time;emit('seeked')}
});
setInterval(()=>{if(state==='playing'){time+=.25;emit('timeupdate')}},250);
</script><body style="margin:0;height:100vh"></body>"""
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
        # A failed guest-side SDK request must not affect the host's frame.
        b.context.route('https://vkvideo.ru/js/api/videoplayer.js',lambda r:r.abort(),times=1)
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
        def slow_guest(host,guest):
            # The SDK is cached. Hold only the guest's frame past the old
            # 1.5 s fallback, while the host starts and changes position.
            held=[]
            guest.context.route('**/video_ext.php?*',lambda route:held.append(route),times=1)
            assert host.evaluate("()=>request('media',{url:'https://vkvideo.ru/video-10_23'})")['ok']
            host.wait_for_function("mediaReady && media.key==='-10_23'")
            guest.wait_for_function("media?.key==='-10_23' && !mediaReady && !!window.VK?.VideoPlayer")
            host.evaluate("document.getElementById('play').click()")
            host.wait_for_function("getPlaying()")
            host.evaluate('seekTo(64)')
            guest.wait_for_function("guestPlayback?.playing && guestPlayback.time>=63")
            guest.wait_for_timeout(1900)
            assert len(held)==1
            block_external(held.pop())
            guest.wait_for_function("mediaReady && getPlaying() && getTime()>=63",timeout=8000)
            assert guest.evaluate('mediaId')==host.evaluate('mediaId')
            assert abs(guest.evaluate('getTime()')-host.evaluate('getTime()'))<4
            print(engine,'late guest ready at live position OK',flush=True)

        def finish(host,guest):
            host.bring_to_front()
            host.frame_locator('#vk iframe').locator('body').click()
            expect(host.locator('.movie-actions')).to_have_css('opacity','1')
            host.locator('#finishMovie').click()
            host.locator('#confirmFinishMovie').click()
            for p in (host,guest):expect(p.locator('#vk iframe')).to_have_count(0)

        b.set_viewport_size({'width':393,'height':852})
        slow_guest(a,b)
        original=a.evaluate('[room,mediaId,chatId,generation]')
        remote=next(f for f in b.frames if f.url.startswith('https://vkvideo.ru/video_ext.php'))
        remote.evaluate("state='error';emit('error')")
        button=b.locator('#soundPrompt')
        expect(button).to_have_text('Повторить подключение')
        expect(b.locator('#placeholder')).to_be_hidden()
        a.evaluate('seekTo(105)')
        b.wait_for_function('guestPlayback.time>=104')
        # The replacement guest frame allows only muted autoplay.
        muted_frame=frame.replace('requireMute=false','requireMute=true')
        b.context.route('**/video_ext.php?*',lambda r:r.fulfill(content_type='text/html',body=muted_frame),times=1)
        button.click()
        b.wait_for_function("mediaReady && getPlaying() && getTime()>=104 && vkPlayer.isMuted()")
        expect(button).to_have_text('Включить звук')
        button.click()
        b.wait_for_function("!vkPlayer.isMuted() && getPlaying()")
        assert original==a.evaluate('[room,mediaId,chatId,generation]') and a.evaluate('getPlaying()')
        assert b.evaluate('[room,mediaId,chatId]')==original[:3]
        assert abs(b.evaluate('getTime()')-a.evaluate('getTime()'))<4
        print(engine,'local guest retry, muted autoplay and sound OK',flush=True)
        finish(a,b)
        print(engine,'changed source and ended for both OK',flush=True)
        a.context.close()
        b.context.close()
        host=page('alice','/')
        invitation=host.evaluate("async()=>{let x=await request('invite',null);return x.ok?'/?room='+room+'&invite='+x.invite:null}")
        assert invitation
        guest=page('owner',invitation)
        assert host.evaluate('isHost') and not guest.evaluate('isHost')
        slow_guest(host,guest)
        finish(host,guest)
        print(engine,'friend hosting, admin watching OK',flush=True)
    finally:
        for ctx in runner.contexts:ctx.close()
        child.stdin.close()
        code=child.wait(timeout=20)
        if code and not sys.exc_info()[0]:raise RuntimeError("Fixture exit "+str(code))

with sync_playwright() as pw:
    for engine in os.getenv('RC_ENGINES','chromium webkit').split():
        opts={'executable_path':os.environ['RC_CHROMIUM_BINARY']} if engine=='chromium' and os.getenv('RC_CHROMIUM_BINARY') else {}
        runner=getattr(pw,engine).launch(**opts)
        try:scenario(engine,runner)
        finally:runner.close()
