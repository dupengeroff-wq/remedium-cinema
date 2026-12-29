// Paint three small pieces once. Coordinates refer to the unchanged 864 x 1536 art.
window.MoonScene.clouds=function({host,c,make,motion,w,h,dpr,layout}){
  const {x,y,width,portrait}=layout;
  // Small patches entirely outside the lunar disc and face. Only the original cloud texture moves.
  if(portrait){
   for(const [sx,sy,sw,sh,d,phase] of [[85,184,147,185,4,.02],[635,343,186,128,5,.31],[85,513,216,116,7,.54]]){
    const l=x+width*sx/864,top=y+width*sy/864,ww=width*sw/864,hh=width*sh/864;
    if(l+ww<0||l>w)continue;
    const piece=make(Math.ceil(ww*dpr),Math.ceil(hh*dpr)),ctx=piece.getContext('2d');
    if(!ctx)continue;
    ctx.drawImage(c,l*c.width/w,top*c.height/h,ww*c.width/w,hh*c.height/h,0,0,piece.width,piece.height);
    ctx.scale(piece.width/2,piece.height/2);
    const mask=ctx.createRadialGradient(1,1,.04,1,1,1);
    mask.addColorStop(0,'#000');mask.addColorStop(.58,'#0008');mask.addColorStop(1,'#0000');
    ctx.globalCompositeOperation='destination-in';ctx.fillStyle=mask;ctx.fillRect(0,0,2,2);
    piece.className='sheet';Object.assign(piece.style,{width:ww+'px',height:hh+'px',top:top+'px',left:l+'px',opacity:.54});
    host.append(piece);
    motion(piece,Array.from({length:41},(_,k)=>{const a=2*Math.PI*k/40;return {transform:'translate3d('+Math.sin(a)*d*width/864+'px,'+Math.cos(a)*width/1100+'px,0)'}}),19600,phase);
   }
  }
};
