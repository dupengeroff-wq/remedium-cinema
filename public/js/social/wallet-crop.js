const {el,button}=RC;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const maxArea=6000000;
function canvas(width,height){
  const node=el('canvas');
  node.width=width;node.height=height;
  const ctx=node.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='white';ctx.fillRect(0,0,width,height);
  return ctx;
}
function toBlob(node){
  return new Promise((resolve,reject)=>node.toBlob(blob=>blob?resolve(blob):reject(Error('Не удалось обработать фото.')),'image/png'));
}

async function photo(file){
  if(!file?.size || file.size>12*1024*1024)throw Error('Выбери изображение до 12 МБ.');
  const bytes=new Uint8Array(await file.slice(0,32).arrayBuffer());
  const head=String.fromCharCode(...bytes);
  const heic=/^....ftyp(heic|heix|heim|heis|mif1|hevc)/s.test(head);
  if(!heic&&!head.startsWith('\x89PNG\r\n\x1a\n')&&!head.startsWith('\xff\xd8\xff')&&!/^RIFF....WEBP/s.test(head))
    throw Error('Выбери PNG, JPEG, WebP или HEIC.');
  const url=URL.createObjectURL(file);
  const img=new Image();
  try{
    img.src=url;
    await img.decode();
  }catch{throw Error(heic?'Этот браузер не открыл HEIC. Выбери скриншот или JPEG.':'Не удалось открыть изображение.');}
  finally{URL.revokeObjectURL(url);}
  const w=img.naturalWidth,h=img.naturalHeight;
  if(w*h>20000000||Math.max(w,h)>8192||Math.min(w,h)<24)throw Error('Выбери фото до 20 Мп или скриншот.');
  return img;
}

// Downscale only the detection pass on large photos. Crop directly from the
// decoded original at integer pixel coordinates, without interpolation.
function scanner(){
  let worker,finish;
  function stop(){
    worker?.terminate();worker=null;
    finish?.({unavailable:true});
  }
  async function scan(image,initial){
    const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
    const k=Math.min(1,Math.sqrt(4000000/(w*h)),3000/Math.max(w,h));
    const width=Math.round(w*k),height=Math.round(h*k);
    const ctx=canvas(width,height);
    ctx.drawImage(image,0,0,width,height);
    const pixels=ctx.getImageData(0,0,width,height);
    ctx.canvas.width=1;
    const result=await new Promise(resolve=>{
      const timer=setTimeout(stop,14000);
      finish=value=>{finish=null;clearTimeout(timer);resolve(value);};
      try{
        worker??=new Worker('/wallet-reader.js');
        worker.onmessage=e=>finish?.(e.data);
        worker.onerror=stop;
        worker.postMessage({pixels,initial},[pixels.data.buffer]);
      }catch{stop();}
    });
    if(result.points){
      const xs=result.points.map(p=>p.x*w/width),ys=result.points.map(p=>p.y*h/height);
      // Small tolerance for detector rounding. The quiet zone is added
      // separately so adjacent ads, backgrounds and labels stay outside.
      const l=Math.max(0,Math.floor(Math.min(...xs))-2),t=Math.max(0,Math.floor(Math.min(...ys))-2);
      const r=Math.min(w,Math.ceil(Math.max(...xs))+2),b=Math.min(h,Math.ceil(Math.max(...ys))+2);
      if(r-l>=24&&b-t>=24)result.box={l,t,r,b};
    }
    return result;
  }
  return {scan,stop};
}

function selection(img,rect){
  const w=img.naturalWidth,h=img.naturalHeight;
  const stage=el('div',null,'wallet-stage');
  stage.style.setProperty('--ratio',w/h);
  img.draggable=false;img.alt='Исходное изображение';
  const frame=el('div',null,'wallet-selection');
  frame.tabIndex=0;
  frame.setAttribute('aria-label','Переместить рамку стрелками');
  for(const [key,label] of [['lt','Верхний левый'],['rt','Верхний правый'],['lb','Нижний левый'],['rb','Нижний правый']]){
    const handle=button('',()=>{});
    handle.dataset.corner=key;handle.className='wallet-handle';
    handle.setAttribute('aria-label',label+' угол. Изменить стрелками');
    frame.append(handle);
  }
  function draw(){
    Object.assign(frame.style,{left:rect.l*100/w+'%',top:rect.t*100/h+'%',
      width:(rect.r-rect.l)*100/w+'%',height:(rect.b-rect.t)*100/h+'%'});
  }
  function move(base,corner,x,y){
    x=Math.round(x);y=Math.round(y);
    if(corner){
      if(corner.includes('l'))rect.l=clamp(base.l+x,0,base.r-24);
      else rect.r=clamp(base.r+x,base.l+24,w);
      if(corner.includes('t'))rect.t=clamp(base.t+y,0,base.b-24);
      else rect.b=clamp(base.b+y,base.t+24,h);
    }else{
      x=clamp(x,-base.l,w-base.r);y=clamp(y,-base.t,h-base.b);
      Object.assign(rect,{l:base.l+x,r:base.r+x,t:base.t+y,b:base.b+y});
    }
    draw();
  }
  let drag;
  stage.onpointerdown=e=>{
    if(!e.isPrimary)return;
    const bounds=stage.getBoundingClientRect();
    let corner=e.target.dataset.corner;
    if(e.target===img||e.target===stage){
      const x=clamp(Math.round((e.clientX-bounds.left)*w/bounds.width),0,w-24);
      const y=clamp(Math.round((e.clientY-bounds.top)*h/bounds.height),0,h-24);
      Object.assign(rect,{l:x,t:y,r:x+24,b:y+24});corner='rb';draw();
    }
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,bounds,corner,base:{...rect}};
    stage.setPointerCapture(e.pointerId);
  };
  stage.onpointermove=e=>{
    if(drag?.id===e.pointerId)move(drag.base,drag.corner,(e.clientX-drag.x)*w/drag.bounds.width,(e.clientY-drag.y)*h/drag.bounds.height);
  };
  stage.onlostpointercapture=()=>{drag=null;};
  frame.onkeydown=e=>{
    const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!d)return;
    e.preventDefault();
    const step=e.shiftKey?1:Math.max(1,Math.round(w/120));
    move({...rect},e.target.dataset.corner,d[0]*step,d[1]*step);
  };
  stage.append(img,frame);draw();
  return stage;
}

export async function cropEditor(file,host,alive,onPreview,registerStop,previous){
  const selected=previous?.file||file;
  const img=await photo(selected);
  if(!alive())return;
  const reader=scanner();
  registerStop(reader.stop);
  const initial=await reader.scan(img,true);
  if(!alive())return;
  const w=img.naturalWidth,h=img.naturalHeight;
  const rect={...(previous?.rect||initial.box||{l:0,t:0,r:w,b:h})};
  function adjust(reason=''){
    const help=el('p',reason||'Перетащи рамку или её углы. Оставь весь код внутри.','wallet-hint');
    const stage=selection(img,rect);
    const reset=button('Сбросить',()=>{Object.assign(rect,{l:0,t:0,r:w,b:h});adjust();});
    const apply=button('Применить',()=>preview(true),true);
    const actions=el('div',null,'wallet-row');actions.append(reset,apply);
    host.replaceChildren(help,stage,actions);
  }
  async function preview(manual){
    const width=rect.r-rect.l,height=rect.b-rect.t;
    const pad=Math.ceil(Math.min(width,height)*.20);
    const cw=width+2*pad,ch=height+2*pad;
    if(cw*ch>maxArea||Math.max(cw,ch)>4096)return adjust('Выдели меньшую область вокруг кода.');
    host.replaceChildren(el('p','Проверяем код…','wallet-hint'));
    try{
      const ctx=canvas(cw,ch);
      ctx.drawImage(img,rect.l,rect.t,width,height,pad,pad,width,height);
      const check=await reader.scan(ctx.canvas,false);
      if(!alive())return;
      const verified=check.count===1&&(!initial.count||check.matches);
      if(!verified&&!manual)return adjust('Проверь границы кода и нажми «Применить».');
      if(initial.count&&!verified&&!check.unavailable)
        return adjust('Не удалось прочитать исходный код целиком. Измени границы рамки.');
      const png=await toBlob(ctx.canvas);
      if(!alive())return;
      if(png.size>1572864)return adjust('Выдели меньшую область. Лимит кода — 1,5 МБ.');
      ctx.canvas.className='wallet-preview';
      onPreview({png,verified,canvas:ctx.canvas,adjust:()=>adjust(),original:{file:selected,rect:{...rect}}});
    }catch{if(alive())adjust('Не удалось обрезать фото. Уменьши область.');}
  }
  if(previous||initial.box)await preview(false);
  else adjust(initial.count>1?'Найдено несколько кодов. Оставь в рамке один.':'Выдели код вручную. Перетащи углы рамки и нажми «Применить».');
}
