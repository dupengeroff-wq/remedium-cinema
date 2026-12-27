(()=>{
  'use strict';
  const host=document.getElementById('rc-sky');
  if(!host)return;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const art=new Image();
  art.fetchPriority='high';
  const listeners=new AbortController(), options={signal:listeners.signal};
  const make=(width,height)=>Object.assign(document.createElement('canvas'),{width,height});
  let frame=0;
  function paint(){
    if(!host.isConnected||!art.naturalWidth)return;
    const w=host.clientWidth,h=host.clientHeight;
    if(!w||!h)return;
    const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(1760000/(w*h)));
    const canvas=make(Math.round(w*ratio),Math.round(h*ratio));
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)return;
    MoonScene.paint(ctx,art,canvas.width,canvas.height,make);
    host.replaceChildren(canvas);
    if(reduce.matches||!host.animate)return;
    for(const obj of MoonScene.effects(w,h)){
      const el=document.createElement('i');
      const height=obj.kind==='petal'?obj.h*.43:obj.h;
      el.className=obj.kind;
      Object.assign(el.style,{left:obj.x-obj.w/2+'px',top:obj.y-height/2+'px',width:obj.w+'px',height:height+'px',color:obj.color});
      host.append(el);
      const keys=Array.from({length:33},(_,i)=>{
        const [x,y,opacity,scale,angle=0]=obj.fn(i/32);
        return {opacity,transform:'translate3d('+x+'px,'+y+'px,0) scale('+scale+') rotate('+angle+'deg)'};
      });
      const anim=el.animate(keys,{iterations:Infinity,duration:12000});
      anim.currentTime=Date.now()%12000+(obj.phase||0)*12000;
      if(document.hidden)anim.pause();
    }
  }
  function resize(){cancelAnimationFrame(frame);frame=requestAnimationFrame(paint)}
  function visible(){for(const a of host.getAnimations({subtree:true}))document.hidden?a.pause():a.play()}
  addEventListener('resize',resize,options);
  document.addEventListener('visibilitychange',visible,options);
  reduce.addEventListener('change',resize,options);
  art.onload=paint;
  art.src=new URL('moon.webp',document.currentScript.src);
  window.retireSky=async()=>{
    listeners.abort();cancelAnimationFrame(frame);
    art.onload=null;
    try{
      if(!reduce.matches&&host.animate)await host.animate([{opacity:1},{opacity:0}],{duration:540,easing:'ease-in-out',fill:'forwards'}).finished;
    }finally{host.remove()}
  };
})();
