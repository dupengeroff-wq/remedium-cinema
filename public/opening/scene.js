// Both documents render from the same clock. No identity, storage or network access.
(function (scope) {
  'use strict';
  function layout(w,h) {
    if(w/h < .89) {
      const width=Math.max(w,h*9/16), height=width*16/9;
      const x=(w-width)*.57, y=(h-height)*.17;
      return {portrait:true,x,y,width,mx:x+width*.497,my:y+width*.332,
        eyeX:x+width*.635,eyeY:y+width*.868, horizon:y+width*1.05};
    }
    const width=Math.min(w*.745,h*1.16);
    const x=w-width, y=h*.435-width*.866;
    const sky=Math.min(w*.724,h*1.02);
    const mx=(w-width*.58)*.48, my=h*.307;
    return {portrait:false,x,y,width,sky,mx,my,eyeX:x+width*.635,eyeY:h*.435,horizon:y+width*1.047};
  }

  function paint(ctx,art,w,h,make) {
    const {x,y,width,portrait,sky,mx,my,horizon}=layout(w,h);
    ctx.fillStyle='#100309';ctx.fillRect(0,0,w,h);
    if(portrait) ctx.drawImage(art,x,y,width,width*16/9);
    else {
      const tmp=make(w,h),c=tmp.getContext('2d');
      function mask(a,b,d,e,stops) {
        const g=c.createLinearGradient(a,b,d,e);
        for(const [t,col] of stops)g.addColorStop(t,'rgba(0,0,0,'+col+')');
        c.globalCompositeOperation='destination-in';c.fillStyle=g;c.fillRect(0,0,w,h);
        c.globalCompositeOperation='source-over';
      }
      function stamp(){
        ctx.drawImage(tmp,0,0);c.clearRect(0,0,w,h);
      }
      // The sky and reflection use only unoccupied parts of the original artwork.
      const sx=mx-sky*.497,sy=my-sky*.333;
      c.drawImage(art,sx,sy,sky,sky*16/9);
      mask(sx,0,sx+sky,0,[[0,0],[.13,1],[.85,1],[1,0]]);
      mask(0,sy,0,sy+sky,[[0,0],[.09,1],[.445,1],[.575,0]]);
      stamp();
      const seaWidth=mx*1.23;
      c.drawImage(art,0,877,182,487,0,horizon-h*.035,seaWidth,h*.51);
      mask(0,horizon-h*.05,0,h,[[0,0],[.12,.85],[.64,.58],[1,.18]]);
      mask(0,0,seaWidth,0,[[0,0],[.23,.7],[.64,.85],[.79,1],[.91,0],[1,0]]);
      stamp();
      c.save();c.translate(mx*2.03,0);c.scale(-1,1);
      c.drawImage(art,0,877,182,487,0,horizon-h*.035,seaWidth,h*.51);c.restore();
      mask(0,horizon-h*.05,0,h,[[0,0],[.12,.8],[.64,.55],[1,.18]]);
      mask(mx*.9,0,mx*2,0,[[0,0],[.13,.97],[.48,.61],[.99,0]]);
      stamp();
      c.drawImage(art,x,y,width,width*16/9);
      mask(0,y,0,y+width,[[0,0],[.52,0],[.58,1],[1,1]]);
      mask(x,0,x+width,0,[[0,0],[.16,.025],[.26,.39],[.37,1],[1,1]]);
      stamp();
      tmp.width=1;tmp.height=1;
    }
    // Leave the face still. Light falls off toward the edges.
    const shade=ctx.createLinearGradient(0,0,0,h);
    shade.addColorStop(0,'#1d020c44');shade.addColorStop(.4,'#2002120e');
    shade.addColorStop(.71,'#1c010e30');shade.addColorStop(1,'#0e010ac9');
    ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
    const edge=ctx.createRadialGradient(w*.5,h*.45,.09*h,w*.5,h*.45,Math.hypot(w*.5,h*.55));
    edge.addColorStop(0,'#15010800');edge.addColorStop(.68,'#13010923');edge.addColorStop(1,'#0b0009a8');
    ctx.fillStyle=edge;ctx.fillRect(0,0,w,h);
  }
  scope.MoonScene={paint,layout};
})(typeof window==='undefined'?module.exports:window);
