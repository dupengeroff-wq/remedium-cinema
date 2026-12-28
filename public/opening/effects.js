(function(scope){
  'use strict';
  // A single cycle sampled into compositor keyframes. Sizes are in CSS pixels.
  function effects(w,h) {
    const {mx,my,portrait,width,sky,horizon,eyeX,eyeY}=scope.MoonScene.layout(w,h);
    const unit=Math.min(w,h)/420, tau=2*Math.PI;
    const out=[];
    const pulse=(t,phase=0)=>(1-Math.cos(t*tau+phase))/2;
    const lamp=(x,y,r,s,color,fn)=>out.push({kind:'mist',x,y,w:r*2,h:s*2,color,fn});
    const disc=(portrait?width:sky)*187/864;
    lamp(mx,my,disc*1.72,disc*1.65,'#ff577b',t=>[0,0,.03+.15*pulse(2*t),1+.08*pulse(t)]);
    lamp(mx,my+disc*.72,disc*1.4,disc*.58,'#ff8398',t=>[-disc*.2*Math.sin(t*tau),0,.19*pulse(2*t,-1),1]);
    lamp(portrait?w*.05:mx,horizon,w*.32,h*.115,'#ff3e63',t=>[0,0,.07+.22*pulse(2*t,-.55),.91+.14*pulse(t)]);
    lamp(eyeX-width*.145,eyeY+width*.04,width*.16,width*.18,'#ff9d8c',t=>[0,0,.012+.087*pulse(2*t,-.78),1]);
    lamp(eyeX-.097*width,eyeY-.157*width,width*.19,width*.085,'#ffabb1',
      t=>[.02*width*Math.sin(t*tau),0,.035+.22*pulse(2*t,-.48),1]);
    lamp(mx-.21*disc,my-.55*disc,.84*disc,.5*disc,'#ffd7bc',t=>[0,0,.12*pulse(2*t,-.07),1]);
    for(let i=0;i<13;i++){
      const x=w*((i*.618+.04)%1),y=h*(.037+.30*((i*.396)%1));
      if(Math.hypot(x-mx,y-my)<disc*1.07||(!portrait&&x>eyeX-width*.26))continue;
      const r=unit*(1.4+(i%3)*.65);
      out.push({kind:'spark',x,y,w:r,h:r,color:'#ffd5c8',fn:t=>[0,0,.14+.72*pulse((2+i%3)*t,i*1.62),.65+.54*pulse((2+i%3)*t,i*1.62)]});
    }
    const fogX=portrait?w*.2:mx*.88;
    for(let i=0;i<5;i++){
      const depth=i/4;
      lamp(fogX+(depth-.5)*w*.67,horizon-h*(.022+.086*(i%2)),w*(.27+i*.019),h*(.028+.028*(i%3)),'#d66884',
        t=>[w*.095*Math.sin(t*tau+i*.78),h*.021*Math.cos(t*tau+i),.02+.11*pulse(t,i*.81),1+.16*pulse(t,i)]);
    }
    lamp(w*.19,h*.91,w*.55,h*.09,'#ed5c74',t=>[w*.17*Math.cos(t*tau),-.022*h*Math.sin(t*tau),.035+.08*pulse(t),1]);
    let seed=2175;
    const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    for(let i=0;i<(portrait?22:31);i++){
      const x=w*rnd(),y=h*(.04+1.04*rnd());
      const depth=rnd(),phase=rnd(),petal=i%8===0;
      const r=unit*(petal?3.2+rnd()*3:.65+2.35*depth**3);
      const rise=h*(.07+.22*depth),travel=(.04+.05*depth)*w;
      if(x>eyeX-.175*width&&x<eyeX+.18*width&&y>eyeY-width*.17&&y-rise<eyeY+width*.18)continue;
      out.push({kind:petal?'petal':'spark',x,y,w:r*2,h:r*2,color:i%3?'#ff8b9b':'#ffd9ae',phase,
        fn:t=>[travel*(t-.5+.23*Math.sin(t*tau+phase*6)), -rise*t,
          (.5+depth*.46)*Math.sin(t*Math.PI)**1.4*(.72+.28*pulse(t*3,phase*9)),
          .86+.17*pulse(t*2,phase*8),-36+29*Math.sin(t*tau+phase*9)]});
    }
    return out;
  }
  scope.MoonScene.effects=effects;
})(typeof window==='undefined'?require('./scene.js'):window);
