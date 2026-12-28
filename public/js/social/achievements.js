const {el,api,button,date,duration}=window.RC;
const groups={silver:'Серебряные достижения',gold:'Золотые достижения',diamond:'Алмазные достижения'};
const sheet=el('link');
sheet.rel='stylesheet';
sheet.href='/achievements.css?v=collection3';
if(!document.querySelector('link[data-achievement-sheet]')){sheet.dataset.achievementSheet='';document.head.append(sheet);}

function bar(label){
  const node=el('progress');
  node.setAttribute('aria-label',label);
  return node;
}

function artwork(card,side){
  const image=el('img',null,'ac-face ac-'+side);
  image.alt='';
  image.width=768;
  image.height=1152;
  image.decoding='async';
  image.dataset.source=card[side+'Image'];
  image.onerror=()=>{
    const original=card[side+'Original'];
    if(image.getAttribute('src')!==original)image.src=original;
    else{
      const fallback=el('span','Изображение недоступно',image.className);
      image.replaceWith(fallback);
    }
  };
  return image;
}

function tile(card,observe,enlarge){
  const article=el('article');
  const rotor=el('span',null,'ac-rotor');
  rotor.append(artwork(card,'front'),artwork(card,'back'));
  const flip=el('button',null,'ac-flip');
  flip.type='button';
  flip.setAttribute('aria-label',card.title+' · показать оборот');
  flip.setAttribute('aria-pressed','false');
  const condition=el('span',card.description);
  condition.hidden=true;
  condition.id='condition-'+card.id;
  flip.setAttribute('aria-describedby',condition.id);
  flip.append(rotor);
  const title=el('h3',card.title);
  const progress=bar(card.title);
  const count=el('span',null,'ac-value');
  const state=el('span',null,'ac-state');
  const zoom=button('Увеличить',()=>enlarge(card));
  zoom.className='ac-zoom';
  zoom.setAttribute('aria-label','Увеличить оборот · '+card.title);
  zoom.hidden=true;
  // Some WebKit compositors paint the mirrored face despite backface-visibility.
  // Follow the actual rotation, including reversals from rapid consecutive taps.
  let frame;
  function syncFaces(){
    if(!rotor.isConnected||typeof DOMMatrixReadOnly!=='function'||typeof rotor.getAnimations!=='function')return;
    const matrix=new DOMMatrixReadOnly(getComputedStyle(rotor).transform==='none'
      ?undefined:getComputedStyle(rotor).transform);
    const back=matrix.m11<0;
    rotor.firstElementChild.style.visibility=back?'hidden':'visible';
    rotor.lastElementChild.style.visibility=back?'visible':'hidden';
    if(rotor.getAnimations().some(animation=>animation.playState==='running')){
      frame=requestAnimationFrame(syncFaces);
    }else{
      for(const face of rotor.children)face.style.removeProperty('visibility');
    }
  }
  flip.onclick=()=>{
    const back=flip.getAttribute('aria-pressed')!=='true';
    flip.setAttribute('aria-pressed',String(back));
    zoom.hidden=!back;
    cancelAnimationFrame(frame);
    syncFaces();
  };
  const actions=el('div',null,'ac-actions');
  actions.append(zoom);
  article.append(flip,title,progress,count,state,actions,condition);
  observe(flip);
  return {article,dispose(){cancelAnimationFrame(frame);},update(item){
    progress.max=item.target;
    progress.value=item.progress;
    count.textContent=item.unit==='с'
      ?duration(item.progress)+' / '+duration(item.target)
      :item.progress+' / '+item.target+' '+item.unit;
    state.textContent=item.earnedAt?'Получено':'В процессе';
    state.title=item.earnedAt?date(item.earnedAt):'';
    article.classList.toggle('ac-earned',Boolean(item.earnedAt));
  }};
}

export function mountCollection(main,socket,accountId,active,fail){
  document.title='Достижения · REMEDIUM CINEMA';
  main.classList.add('ac-page');
  main.setAttribute('aria-live','off');
  const notice=el('div',null,'ac-notice');
  notice.setAttribute('role','status');
  const summary=el('div',null,'ac-summary');
  const total=bar('Вся коллекция');
  const collections=el('div');
  const dialog=el('dialog',null,'ac-detail');
  dialog.setAttribute('aria-labelledby','ac-title');
  const tiles=new Map();
  let disposed=false,busy=false,queued=false,error=false;
  const valid=()=>!disposed&&active();
  function enlarge(card){
    const heading=el('h2',card.title);
    heading.id='ac-title';
    const image=el('img');
    image.alt='';
    image.src=card.backOriginal;
    image.onerror=()=>image.remove();
    const award=tiles.get(card.id).article.querySelector('.ac-state').title;
    dialog.replaceChildren(button('Закрыть',()=>dialog.close()),heading,image,el('p',card.description));
    if(award)dialog.append(el('p','Получено '+award));
    dialog.showModal();
  }
  function load(node){
    for(const img of node.querySelectorAll('img[data-source]')){
      img.src=img.dataset.source;
      delete img.dataset.source;
    }
  }
  const observer=window.IntersectionObserver && new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
      load(entry.target);
      observer.unobserve(entry.target);
    }
  },{rootMargin:'360px'});
  const observe=node=>observer?observer.observe(node):load(node);
  main.replaceChildren(el('h1','Достижения'),notice,collections,dialog);
  function render(items){
    if(!tiles.size){
      main.insertBefore(summary,notice);
      main.insertBefore(total,notice);
      for(const [rarity,label] of Object.entries(groups)){
        const section=el('section');
        const grid=el('div',null,'ac-grid');
        section.append(el('h2',label),grid);
        for(const card of items.filter(item=>item.rarity===rarity)){
          const view=tile(card,observe,enlarge);
          tiles.set(card.id,view);
          grid.append(view.article);
        }
        collections.append(section);
      }
    }
    for(const item of items)tiles.get(item.id).update(item);
    const earned=items.filter(item=>item.earnedAt).length;
    total.max=items.length;
    total.value=earned;
    summary.replaceChildren(el('span','Получено '+earned+' из '+items.length),el('span',Math.floor(100*earned/items.length)+'%'));
  }
  function status(){
    if(!valid())return;
    notice.replaceChildren();
    const offline=navigator.onLine===false;
    if(error||offline){
      const message=offline?'Нет интернет-соединения.':tiles.size?'Не удалось обновить данные. Показаны последние доступные данные.':'Не удалось загрузить достижения.';
      const retry=button('Повторить',refresh);
      retry.classList.add('ac-retry');retry.disabled=busy||offline;
      notice.append(el('span',message),retry);
    }else if(!tiles.size){
      notice.textContent='Загружаем коллекцию…';
    }
  }
  async function refresh(){
    if(!valid())return;
    if(navigator.onLine===false){status();return;}
    if(busy){queued=true;return;}
    busy=true;
    status();
    try{
      const data=await api('/api/achievements');
      if(!valid())return;
      if(data.accountId!==accountId){fail({status:401});return;}
      if(!Array.isArray(data.items)||data.items.length!==20||new Set(data.items.map(item=>item.id)).size!==20||
         !Object.entries({silver:8,gold:7,diamond:5}).every(([rarity,count])=>data.items.filter(item=>item.rarity===rarity).length===count)||
         (tiles.size&&data.items.some(item=>!tiles.has(item.id))))throw Error('Неполная коллекция');
      render(data.items);
      error=false;
    }catch(reason){
      if(!valid())return;
      if(reason.status===401){fail(reason);return;}
      error=true;
    }finally{
      busy=false;
      if(valid()){
        status();
        const again=queued;queued=false;
        if(again&&!error&&navigator.onLine!==false)refresh();
      }
    }
  }
  const visible=()=>{if(!document.hidden)refresh();};
  socket.on('achievements-changed',refresh);
  socket.on('connect',refresh);
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('online',refresh);
  window.addEventListener('offline',status);
  status();
  const ready=refresh();
  const dispose=()=>{
    disposed=true;
    for(const view of tiles.values())view.dispose();
    tiles.clear();
    if(dialog.open)dialog.close();
    observer?.disconnect();
    socket.off('achievements-changed',refresh);
    socket.off('connect',refresh);
    document.removeEventListener('visibilitychange',visible);
    window.removeEventListener('online',refresh);
    window.removeEventListener('offline',status);
    main.classList.remove('ac-page');
  };
  dispose.ready=ready;
  return dispose;
}
