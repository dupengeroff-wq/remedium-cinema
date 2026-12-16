/* Compose photo snow on the real rounded border. Never modify a non-winter page. */
(() => {
  const script = document.currentScript;
  // The protected control panel permits only same-origin images. Render
  // the same contour directly to a canvas rather than load a data: image.
  const protectedPanel = location.pathname === '/admin' || location.pathname === '/admin/';
  const overlays = new WeakMap();
  const root = document.documentElement;
  const selectors = [
    ['hero','#entry .modal'],
    ['large','dialog[open],.directory-list,.profile-card,.dialogs-layout.open,.cinema-menu:not([hidden]),body:has(#view,#refresh) :is(article,.metric,.sample),#cinemaChat:not([hidden]),#playerShell:not(.has-media):not(.is-fullscreen),.ac-page button.ac-flip'],
    ['sample','.profile-theme-card[data-theme="new-year-night"] .profile-theme-sample'],
    ['small','.cinema-menu-toggle,.rc-notifications-toggle,.direct-send,.directory-action,.friend-actions button,.cinema-tool-close,.rc-notifications-close,.rc-modal-close,.dialog-close'],
    ['medium','#invite,#movieSourceToggle,.directory-search,.stat,.profile-rating-summary,.shared-profile-card,.friend-code,.direct-bubble,.direct-invite,.direct-compose .field,.rc-notifications-item,.profile-history-tile .history-poster,.profile-history-heading .btn,.profile-shared-history'],
    ['strip','.friend-tab[aria-selected="true"]']
  ];
  const observeSelector = selectors.map(([,s])=>s).join(',');
  const knownSnow = /\/(?:snowcap|snow-large-left|snow-large-right|snow-medium-left|snow-medium-right|snow-mid|snow-small)\.webp(?:[?"')]|$)/;
  const savedBackground=new WeakMap(), savedBorder=new WeakMap();
  const active = new Map(), changed = new Set(), cache = new Map();
  let assets, frame=0, needsScan=true;
  const sized = new ResizeObserver(items=>{for(const {target} of items)changed.add(target); enqueue();});
  const watched = new MutationObserver(items=>{
    if(!items.some(m=>m.type!=='childList'||[...m.addedNodes,...m.removedNodes]
      .some(n=>!(n instanceof Element&&n.hasAttribute('data-ice-overlay')))))return;
    needsScan=true;
    enqueue();
  });
  const image = name => new Promise((ok,no)=>{
    const i=new Image();i.onload=()=>ok(i);i.onerror=no;
    i.src=new URL(name,script.src).href;
  });
  const split = value => value.match(/(?:[^,(]+|\((?:[^()]|\([^()]*\))*\))+/g) || [];
  const variants = {
    hero:[12,3,12],large:[9,2.4,10],medium:[5.5,1.25,7],
    small:[3.8,1.8,5],sample:[2.15,.85,3.8],strip:[3.3,1.4,4]
  };
  const n = x => Math.max(0,Number.parseFloat(x)||0);
  const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x));
  const size = (v,base) => v?.endsWith('%')?n(v)*base/100:n(v);
  function radii(cs,w,h){
    const rb=['borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius'].map(k=>{
      const s=cs[k].split(' ');return [size(s[0],w),size(s[1]||s[0],h)];
    });
    const [a,b,c,d]=rb;
    const f=Math.min(1,w/(a[0]+b[0]||1),w/(c[0]+d[0]||1),h/(a[1]+d[1]||1),h/(b[1]+c[1]||1));
    return rb.map(pair=>pair.map(v=>v*f));
  }
  function geometry(w,h,rb,kind,color,border,tight){
    const density=w*h>270000?1:2;
    const [maxDepth,low,flank]=variants[kind];
    const pad=tight?0:Math.ceil(maxDepth+3);
    const key=[w,h,kind,color,...rb.flat(),border,density].join('|');
    if(cache.has(key))return cache.get(key);
    const canvas=document.createElement('canvas');
    canvas.width=w*density;canvas.height=(h+pad)*density;
    const ctx=canvas.getContext('2d');
    ctx.scale(density,density);
    const [lt,rt]=rb;
    if(kind!=='strip'&&border>0){
      const inset=border/2;
      ctx.beginPath();ctx.roundRect(inset,pad+inset,w-border,h-border,
          rb.map(([x,y])=>new DOMPoint(Math.max(0,x-inset),Math.max(0,y-inset))));
      ctx.lineWidth=border;ctx.strokeStyle=color;ctx.stroke();
    }
    const contour = x => {
      const curve=(u,[rx,ry])=>rx?ry*(1-Math.sqrt(Math.max(0,1-(1-u/rx)**2))):0;
      return pad+(x<lt[0]?curve(x,lt):w-x<rt[0]?curve(w-x,rt):0);
    };
    const bump=(x,c,s)=>Math.exp(-(((x-c)/s)**2));
    const noise=x=>Math.sin(x*.81)*.42+Math.sin(x*.37+1.6)*.55+Math.sin(x*1.95)*.16;
    const left=Math.max(2,lt[0]*.78),right=w-Math.max(2,rt[0]*.77);
    const u0=kind==='strip'?1:Math.max(.5,lt[0]*.08);
    const u1=w-(kind==='strip'?1:Math.max(.5,rt[0]*.08));
    const step=Math.max(.65,w/360);
    const rows=[];
    for(let x=u0;x<u1+step*.5;x+=step){
      x=Math.min(x,u1);
      const taper=Math.max(0,Math.min(1,(x-u0)/3,(u1-x)/3));
      const shoulder=bump(x,left,flank)+bump(x,right,flank*.87);
      const drifts=kind==='sample'?0:.71*bump(x,w*.23,flank*1.08)+.54*bump(x,w*.66,flank*1.33);
      const crest=clamp(low+shoulder*(maxDepth-low)*.88+drifts*maxDepth*.42+noise(x)*.68,.65,maxDepth)*taper;
      const drip=(kind==='hero'||kind==='large')?1.35*bump(x,left+5,.67)+1.2*bump(x,right-5,.74):0;
      const y=contour(x);
      rows.push([x,tight?y-.22:y-crest,y+taper*(tight?Math.max(.7,crest*.72):.65+Math.min(crest*.24,1.9)+drip)]);
      if(x===u1)break;
    }
    if(!rows.length)return null;
    ctx.beginPath();rows.forEach(([x,y],j)=>j?ctx.lineTo(x,y):ctx.moveTo(x,y));
    [...rows].reverse().forEach(([x,,y])=>ctx.lineTo(x,y));ctx.closePath();
    ctx.save();ctx.clip();
    // Snow color and fine grain come from two small, UI-free photograph patches.
    const texture=assets[kind==='small'||kind==='sample'?1:0];
    const pattern=ctx.createPattern(texture,'repeat');
    if(pattern.setTransform)pattern.setTransform(new DOMMatrix().translate(0,pad-8).scale(.64,.64));
    ctx.fillStyle=pattern;ctx.fillRect(0,0,w,h+pad);
    // Tint only the foot of the real texture; this does not create its shape.
    const tone=ctx.createLinearGradient(0,pad-maxDepth,0,pad+4);
    tone.addColorStop(0,'#e5f3ff18');tone.addColorStop(.63,'#15344d00');tone.addColorStop(1,'#0c25485a');
    ctx.fillStyle=tone;ctx.fillRect(0,0,w,h+pad);ctx.restore();
    const result={url:protectedPanel?null:'url("'+canvas.toDataURL('image/png')+'")',canvas:protectedPanel?canvas:null,pad};
    if(cache.size>=80)cache.delete(cache.keys().next().value);
    cache.set(key,result);return result;
  }
  function paintProtected(e,sample,r,w,h){
    const host=e.closest('dialog[open]')||document.body;
    let overlay=overlays.get(e);
    if(!overlay){
      overlay=document.createElement('canvas');
      overlay.dataset.iceOverlay='';
      overlay.setAttribute('aria-hidden','true');
      overlays.set(e,overlay);
    }
    if(overlay.parentElement!==host)host.append(overlay);
    overlay.width=sample.canvas.width;overlay.height=sample.canvas.height;
    overlay.getContext('2d').drawImage(sample.canvas,0,0);
    overlay.style.left=r.left+'px';overlay.style.top=(r.top-sample.pad)+'px';
    overlay.style.width=w+'px';overlay.style.height=(h+sample.pad)+'px';
  }
  function clear(e){
    overlays.get(e)?.remove();overlays.delete(e);
    for(const k of ['--ice-edge-paint','--ice-edge-outset','--ice-tab-paint'])e.style.removeProperty(k);
    if(savedBackground.has(e)){
      const [old,priority]=savedBackground.get(e);
      if(old)e.style.setProperty('background-image',old,priority);
      else e.style.removeProperty('background-image');
      savedBackground.delete(e);
    }
    if(savedBorder.has(e)){
      const [old,priority]=savedBorder.get(e);
      if(old)e.style.setProperty('border-image',old,priority);else e.style.removeProperty('border-image');
      savedBorder.delete(e);
    }
    delete e.dataset.iceEdge;delete e.dataset.iceTab;delete e.dataset.iceManaged;
    sized.unobserve(e);
  }
  function paint(e,kind){
    if(!e.isConnected)return;
    const cs=getComputedStyle(e);
    const r=e.getBoundingClientRect();
    const w=Math.round(r.width),h=Math.round(r.height);
    if(w<14||h<12||cs.visibility==='hidden'){
      overlays.get(e)?.remove();overlays.delete(e);return;
    }
    if(kind==='strip'){
      const ps=getComputedStyle(e,'::after');
      const width=n(ps.width)||Math.max(22,w-12);
      const sample=geometry(Math.round(width),1,[[0,0],[0,0],[0,0],[0,0]],'strip','transparent',0);
      if(sample){e.dataset.iceTab='';e.style.setProperty('--ice-tab-paint',sample.url);}
      return;
    }
    const clip=e.closest('.direct-stream, .profile-theme-grid, .profile-history-gallery');
    const firstBubble=e.matches('.direct-bubble')&&clip?.querySelector('.direct-bubble')===e;
    const tight=Boolean(firstBubble||(clip&&r.top-clip.getBoundingClientRect().top<variants[kind][0]+3));
    const line=n(cs.borderTopWidth);
    const sample=geometry(w,h,radii(cs,w,h),kind,line?cs.borderTopColor:'#b9d6ecb0',line||.8,tight);
    if(!sample)return;
    // Remove only legacy snow backgrounds. Positions for glass, frost and images stay intact.
    if(!savedBackground.has(e))savedBackground.set(e,[e.style.getPropertyValue('background-image'),e.style.getPropertyPriority('background-image')]);
    const [old,priority]=savedBackground.get(e);
    if(old)e.style.setProperty('background-image',old,priority);else e.style.removeProperty('background-image');
    const original=getComputedStyle(e).backgroundImage;
    const layers=split(original);
    if(layers.some(layer=>knownSnow.test(layer))){
      e.style.setProperty('background-image',layers.map(layer=>knownSnow.test(layer)?'none':layer.trim()).join(','),'important');
    }
    if(protectedPanel){
      paintProtected(e,sample,r,w,h);
    }else{
      if(!savedBorder.has(e))savedBorder.set(e,[e.style.getPropertyValue('border-image'),e.style.getPropertyPriority('border-image')]);
      e.style.setProperty('border-image',sample.url+' 0 fill / 0 / '+sample.pad+'px 0 0 0 stretch','important');
    }
    e.dataset.iceEdge=kind;
    e.style.setProperty('--ice-edge-paint',sample.url);
    e.style.setProperty('--ice-edge-outset',sample.pad+'px');
  }
  function update(){
    frame=0;
    if(!root.hasAttribute('data-winter-theme')){active.forEach((v,e)=>clear(e));active.clear();changed.clear();return;}
    if(!assets)return;
    if(needsScan){
      needsScan=false;
      for(const [e] of active)if(!e.isConnected||!e.matches(observeSelector)){clear(e);active.delete(e);}
      for(const e of document.querySelectorAll(observeSelector)){
        const key=selectors.find(([,s])=>e.matches(s))[0];
        if(active.get(e)!==key){active.set(e,key);sized.observe(e);}
        changed.add(e);
      }
    }
    for(const e of changed){const kind=active.get(e);if(kind)paint(e,kind);}
    changed.clear();
    root.dataset.winterEdgeReady='';
  }
  function enqueue(){if(!frame)frame=requestAnimationFrame(update);}
  watched.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden','data-winter-theme','aria-selected','class']});
  addEventListener('resize',()=>{needsScan=true;enqueue();},{passive:true});
  document.addEventListener('scroll',({target})=>{
    if(protectedPanel){active.forEach((v,e)=>changed.add(e));enqueue();return;}
    if(target instanceof Element&&target.matches('.direct-stream, .profile-theme-grid, .profile-history-gallery')){
      for(const e of target.querySelectorAll('[data-ice-edge]'))changed.add(e);
      enqueue();
    }
  },{capture:true,passive:true});
  addEventListener('cinema-presentation',()=>{needsScan=true;enqueue();});
  Promise.all([image('snow-grain.webp'),image('snow-grain-cold.webp')]).then(a=>{assets=a;needsScan=true;enqueue();}).catch(()=>{});
})();
