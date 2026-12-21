"""Local event double for room tests. No video, third-party calls or player screenshots."""
SDK="""
window.VK={VideoPlayer(frame){
 const events={};let time=0,start=0,state='paused';
 const elapsed=()=>time+(state==='playing'?(performance.now()-start)/1000:0);
 const emit=name=>queueMicrotask(()=>events[name]?.({time:elapsed(),duration:3600,state}));
 const api={emit,on:(k,cb)=>{events[k]=cb}, getDuration:()=>3600, getCurrentTime:elapsed,
  getState:()=>state, play(){if(state!=='playing'){start=performance.now();state='playing';emit('started')}},
  pause(){time=elapsed();state='paused';emit('paused')}, seek(value){time=value;start=performance.now();emit('seeked')},
  mute(){},unmute(){},setVolume(){},destroy(){clearInterval(timer)}};
 const timer=setInterval(()=>{if(state==='playing')emit('timeupdate')},250);
 window.fixturePlayer=api;return api;
}};
"""
def route_vk(route,origin):
    u=route.request.url
    if u==origin or u.startswith(origin+'/'):
        return route.continue_()
    if u=='https://vkvideo.ru/js/api/videoplayer.js':
        return route.fulfill(content_type='application/javascript',body=SDK)
    if u=='https://vkvideo.ru/video_ext.php?oid=-10&id=20&js_api=1':
        return route.fulfill(content_type='text/html',body='<title>Local event fixture</title>')
    return route.abort()
