// Cut out small bounded pieces once. No frame loop, pixel readback, full-screen
// filters or character-wide transform. Paths below use a 432 × 768 artboard.
(function(scope){
  'use strict';
  function layers(host,base,make,play){
    const W=host.clientWidth,H=host.clientHeight;
    const {x,y,width,mx,my,sky,portrait,horizon}=scope.MoonScene.layout(W,H);
    const scale=width/432, dpr=base.width/W;
    const cycle=t=>Math.sin(t*2*Math.PI),pulse=t=>.5-.5*Math.cos(t*2*Math.PI);
    function cut(label,l,t,w,h,draw,move,origin='50% 50%'){
      if(l>=W||t>=H||l+w<=0||t+h<=0)return;
      const element=make(Math.ceil(w*dpr),Math.ceil(h*dpr));
      const c=element.getContext('2d');
      if(!c)return;
      element.className='layer';element.dataset.layer=label;
      Object.assign(element.style,{left:l+'px',top:t+'px',width:w+'px',height:h+'px',transformOrigin:origin});
      c.scale(element.width/w,element.height/h);
      draw(c,()=>c.drawImage(base,-l,-t,W,H),w,h);
      host.append(element);play(element,move);
      return element;
    }
    function island(label,a,b,w,h,path,motion,origin){
      cut(label,x+a*scale,y+b*scale,w*scale,h*scale,(c,copy)=>{
        c.save();c.scale(scale,scale);c.translate(-a,-b);
        c.clip(new Path2D(path));
        c.translate(a,b);c.scale(1/scale,1/scale);
        copy();c.restore();
      },motion,origin);
    }
    // Only suit fabric below the collar moves. Neck and jaw stay on the still plate.
    island('jacket',245,520,194,249,
      'M260 697 Q318 570 367 542 Q406 517 436 531 L436 768 H245Z',
      t=>[0,-2.1*scale*pulse(2*t),1,1,-.28*pulse(t*2)],'98% 90%');
    island('collar',141,523,123,128,
      'M150 640 Q187 588 221 556 Q233 540 248 531 L257 596 L223 645Z',
      t=>[-.65*scale*pulse(2*t-.07),-1.6*scale*pulse(2*t-.07),1,1,.25*pulse(t*2)],'20% 90%');
    // Separate locks with different phase and pivot. No eye or face pixels.
    island('near-lock',193,397,164,293,
      'M318 398 Q325 504 262 590 Q246 622 194 673 Q266 632 289 602 Q351 531 348 402 Z',
      t=>[0,0,1,1,1.15*cycle(t)+.36*cycle(3*t-.13)],'85% 4%');
    island('far-lock',76,457,147,269,
      'M179 458 Q171 498 124 548 Q80 605 85 715 Q92 621 135 577 Q201 506 215 475Z',
      t=>[0,0,1,1,1.5*cycle(t-.16)+.37*cycle(3*t-.26)],'84% 1%');
    island('tips',65,534,110,210,
      'M154 535 C98 608 87 652 69 735 Q90 660 154 579 L171 545Z',
      t=>[0,0,1,1,1.98*cycle(t-.24)+.65*cycle(3*t-.29)],'90% 3%');
    // Fine rim-lit filaments move in front of the darker locks.
    cut('silk',x+70*scale,y+453*scale,146*scale,246*scale,c=>{
      c.scale(scale,scale);
      for(const [d,color,line] of [
        ['M109 1 C94 79 -18 109 11 231','#ff9bbb97',.68],
        ['M115 6 C93 100 8 103 20 227','#fa779b94',.48],
        ['M125 14 C110 86 43 118 26 212','#ff90a696',.72]
      ]){
        c.lineWidth=line;c.strokeStyle=color;c.stroke(new Path2D(d));
      }
    },t=>[0,0,.68+.23*pulse(2*t),1,2.1*cycle(t-.07)+.6*cycle(2*t)],'74% 0%');
    // A soft edge avoids rectangular borders around drifting cloud fragments.
    function feather(c,w,h,inner=.4){
      c.save();c.translate(w/2,h/2);c.scale(w/2,h/2);
      const g=c.createRadialGradient(0,0,inner,0,0,1);
      g.addColorStop(0,'black');g.addColorStop(1,'transparent');
      c.globalCompositeOperation='destination-in';c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
    }
    const size=sky||width;
    for(const [i,dx,dy,w,h] of [[0,-.52,-.12,.34,.29],[1,-.30,.084,.60,.17],[2,.13,-.04,.43,.20]]){
      cut('cloud-'+i,mx+dx*size,my+dy*size,w*size,h*size,(c,copy,w,h)=>{
        copy();feather(c,w,h,.32);
      },t=>[size*(.018+i*.006)*cycle(t+i*.27),size*.006*cycle(t+.32*i),.55+.18*pulse(2*t-.12*i),1]);
    }
    // Thin luminance slices travel at different speeds across the reflection.
    const span=portrait?width*.32:mx*1.43;
    const left=portrait?x-4:mx-span*.54;
    const depth=portrait?width*.435:H*.31;
    for(let i=0;i<3;i++){
      const piece=cut('tide-'+i,left,horizon,span,depth,(c,copy,w,h)=>{
        c.save();c.beginPath();
        for(let j=i;j<39;j+=3){
          const a=j/39;
          c.rect(0,h*(a*.42+a*a*.58),w,.75+a*2.35);
        }
        c.clip();copy();c.restore();feather(c,w,h,.6);
      },t=>[(2+i*1.72)*cycle(3*t+i*.29),1.25*cycle(3*t+.4*i),.18+.48*pulse(3*t+i/3),1]);
      if(piece)piece.style.mixBlendMode='screen';
    }
  }
  scope.MoonScene.layers=layers;
})(window);
