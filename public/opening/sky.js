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
  const light=(navigator.deviceMemory||8)<=2||(navigator.hardwareConcurrency||8)<=2||navigator.connection?.saveData;
  const epoch=performance.now();
  function play(el,fn){
    const keys=Array.from({length:49},(_,i)=>{
      const [x,y,opacity,scale,angle=0]=fn(i/48);
      return {opacity,transform:'translate3d('+x+'px,'+y+'px,0) scale('+scale+') rotate('+angle+'deg)'};
    });
    const anim=el.animate(keys,{iterations:Infinity,duration:12000});
    anim.currentTime=(performance.now()-epoch)%12000;
    if(document.hidden)anim.pause();
  }
  function paint(image=art){
    if(!host.isConnected||!image.naturalWidth)return;
    const w=host.clientWidth,h=host.clientHeight;
    if(!w||!h)return;
    const ratio=Math.min(devicePixelRatio||1,light?1.25:2,Math.sqrt((light?850000:1760000)/(w*h)));
    const canvas=make(Math.round(w*ratio),Math.round(h*ratio));
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)return;
    MoonScene.paint(ctx,image,canvas.width,canvas.height,make);
    host.replaceChildren(canvas);
    if(reduce.matches||!host.animate)return;
    if(!light&&image===art&&typeof Path2D==='function')MoonScene.layers(host,canvas,make,play);
    const fx=MoonScene.effects(w,h);
    for(const obj of (light?fx.slice(0,5):fx)){
      const el=document.createElement('i');
      const height=obj.kind==='petal'?obj.h*.43:obj.h;
      el.className=obj.kind;
      Object.assign(el.style,{left:obj.x-obj.w/2+'px',top:obj.y-height/2+'px',width:obj.w+'px',height:height+'px',color:obj.color});
      host.append(el);
      play(el,t=>obj.fn((t+(obj.phase||0))%1));
    }
  }
  function resize(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>paint(art.naturalWidth?art:preview))}
  function visible(){document.documentElement.toggleAttribute('data-paused',document.hidden);for(const a of host.getAnimations({subtree:true}))document.hidden?a.pause():a.play()}
  addEventListener('resize',resize,options);
  document.addEventListener('visibilitychange',visible,options);
  if(typeof ResizeObserver==='function')new ResizeObserver(resize).observe(host);
  reduce.addEventListener('change',resize,options);
  const preview=new Image();
  preview.onload=()=>{if(!art.naturalWidth)paint(preview)};
  preview.src=document.getElementById('rc-mini').src;
  art.onload=()=>paint();
  art.src=document.querySelector('link[as="image"]').href;
})();
