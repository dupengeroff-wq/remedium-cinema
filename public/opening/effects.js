window.MoonScene.petals=function({host,motion,w,h,light,layout}){
  const {x,y,width,mx,my,sky,portrait}=layout;
  // Use two irregular arcs per fall. Opacity eases away well before the text or moon.
  const paths=portrait?[
    [.118,.060,.30, .032,.032,11,.83, 9800,.15,-24],
    [.887,.037,.315, .016,.040, 7,.72, 9800,.50, 26],
    [.055,.303,.63, .066,.050, 9,.73, 9800,.74,-42],
    [.905,.275,.495, .046,.033,13,.67, 9800,.30,-21],
    [.189,.322,.538,-.093,.040, 6,.60, 9800,.13, 30],
    [.070,.560,.800, .113,.034,12,.76, 9800,.51, 24],
    [.922,.507,.785,-.042,.039, 8,.62, 9800,.84,-35],
    [.830,.066,.288, .083,.025, 5,.52, 4900,.02, 26]
  ]:[
    [.055,.040,.62,.030,.023, 9,.73,9800,.14,-24],
    [.536,.020,.63,-.04,.022,10,.64,9800,.52,26],
    [.103,.43,.69,.048,.03,8,.56,9800,.24,-28],
    [.934,.03,.35,.027,.02,9,.69,9800,.2,-12],
    [.468,.425,.805,.03,.02,11,.77,9800,.35,26]
  ];
  const r=(sky||width)*187/864;
  for(const [i,[start,from,to,delta,sway,size,strength,dur,phase,tilt]] of paths.entries()){
   if(light&&(i%2||i===4))continue;
   const el=document.createElement('i');el.className='fall';
   const len=size*Math.min(1.35,Math.min(w,h)/420);
   el.style.cssText='top:0;left:0;width:'+len+'px;height:'+len*.485+'px;';
   const frames=Array.from({length:65},(_,j)=>{
    const t=j/64,a=t*2*Math.PI,phi=phase*6.28;
    const X=w*(start+delta*t+sway*(Math.sin(a*1.63+phi)*.72+.35*Math.sin(a*.84-phi)));
    const Y=h*(from+(to-from)*(t+.017*Math.sin(2*a)));
    const dist=Math.hypot(X-mx,Y-my);
    const face=portrait?(X>x+width*.335&&X<x+width*.86&&Y>y+width*.63&&Y<y+width*1.14):(X>x+width*.27&&X<x+width*.91&&Y>.2*h&&Y<.75*h);
    const alpha=Math.min(1,Math.max(0,(dist-r-len*1.75)/(len*2.7)));
    const opacity=face?0:strength*Math.sin(Math.PI*t)**.86*alpha;
    return {transform:'translate3d('+X+'px,'+Y+'px,0) rotate('+(tilt+31*Math.sin(a*1.61+phi)+10*Math.sin(a*2.6))+'deg) scaleY('+(.3+.70*(.5+.5*Math.cos(a*2.7+phi)))+')',opacity};
   });
   host.append(el);motion(el,frames,dur,phase);
  }
};
