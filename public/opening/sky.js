(()=>{
  'use strict';
  const root=document.getElementById('rc-opening');
  if(!root)return;
  const host=root.querySelector('#rc-sky'),mini=root.querySelector('#rc-mini');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const events=new AbortController(),options={signal:events.signal};
  const make=(width,height)=>Object.assign(document.createElement('canvas'),{width,height});
  const light=(navigator.deviceMemory||8)<=2||(navigator.hardwareConcurrency||8)<=2||navigator.connection?.saveData;
  // Keep the same point in the cycle across the two origins. No storage or URL state.
  root.style.setProperty('--rc-phase',-(Date.now()%4900)+'ms');
  const source=document.querySelector('link[data-rc-art]').href;
  const art=mini.src===source?mini:new Image();
  art.fetchPriority='high';
  let raf=0,previous='';
  function motion(el,keyframes,period,phase=0){
    const delay=-((Date.now()+period*phase)%period);
    const a=el.animate(keyframes,{iterations:Infinity,duration:period,delay,fill:'both'});
    if(document.hidden)a.pause();
  }
  function compose(){
    if(!root.isConnected||events.signal.aborted)return;
    const w=host.clientWidth,h=host.clientHeight;
    const img=art.naturalWidth?art:mini;
    if(!w||!h||!img.naturalWidth)return;
    const key=[w,h,devicePixelRatio,img.naturalWidth,reduce.matches].join('-');
    if(previous===key)return;
    const dpr=Math.min(devicePixelRatio||1,Math.sqrt((light?1e6:2350000)/(w*h)),img.naturalWidth>300?3:1.75);
    const c=make(Math.round(w*dpr),Math.round(h*dpr)),g=c.getContext('2d',{alpha:false});
    if(!g)return;
    MoonScene.paint(g,img,c.width,c.height,make);
    previous=key;
    host.replaceChildren(c);
    if(reduce.matches||!host.animate||img!==art)return;
    const params={host,c,make,motion,w,h,dpr,light,layout:MoonScene.layout(w,h)};
    if(!light)MoonScene.clouds(params);
    MoonScene.petals(params);
  }
  function redraw(){
    cancelAnimationFrame(raf);
    raf=requestAnimationFrame(compose);
  }
  function visibility(){
    root.toggleAttribute('data-paused',document.hidden);
    for(const a of host.getAnimations({subtree:true}))document.hidden?a.pause():a.play();
  }
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(redraw):null;
  observer?.observe(host);
  addEventListener('resize',redraw,options);
  reduce.addEventListener('change',redraw,options);
  document.addEventListener('visibilitychange',visibility,options);
  root.addEventListener('rc-release',()=>{
    cancelAnimationFrame(raf);
    observer?.disconnect();
    events.abort();
    for(const a of root.getAnimations({subtree:true}))a.cancel();
    host.replaceChildren();
    delete window.MoonScene;
  },{once:true});
  art.addEventListener('load',compose,options);
  if(art!==mini){
    mini.addEventListener('load',redraw,options);
    art.src=source;
  }
  if(art.complete&&art.naturalWidth)compose();
  else redraw();
})();
