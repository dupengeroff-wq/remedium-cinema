const {el,button,link}=RC;
const stores=['Перекрёсток','Пятёрочка','Ашан','Лента','Магнит','ВкусВилл','Дикси','О’КЕЙ'];
const root='/api/wallet';
const imageUrl=card=>root+'/'+card.id+'/image?v='+card.revision;
function action(label,fn,cls){
  const node=button('',fn);node.className=cls;
  node.setAttribute('aria-label',label);node.title=label;
  return node;
}
function code(card,small=false,png){
  const img=el('img');
  img.alt='Код карты «'+card.name+'»';
  if(small)img.loading='lazy';
  img.onload=()=>{img.dataset.loaded='';};
  img.onerror=()=>{img.dataset.failed='';img.alt='Не удалось загрузить код';};
  img.src=png?'data:image/png;base64,'+png:imageUrl(card);
  return img;
}

export function mountWallet(main,socket,owner,active,onError,icon,initial,dirty){
  document.title='Мои карты · REMEDIUM CINEMA';
  const page=el('div',null,'profile-view wallet');
  const panel=el('section',null,'social-panel wallet-panel');
  const header=el('div',null,'wallet-title');
  const back=link('В профиль','/profile','wallet-back');back.prepend(icon('back'));
  const title=el('h1','Мои карты');title.prepend(icon('wallet'));
  header.append(back,title);
  const grid=el('div',null,'wallet-grid');
  const notice=el('p','Загружаем карты…','wallet-hint');
  const add=button('Добавить карту',()=>edit(),true);add.prepend(icon('plus'));
  add.classList.add('wallet-add');add.disabled=true;
  const privacy=el('p','Карты видны только тебе','wallet-private');privacy.prepend(icon('lock'));
  panel.append(header,grid,notice,add);
  page.append(panel,privacy);main.replaceChildren(page);
  const dialog=el('dialog',null,'social-dialog wallet-modal');
  dialog.setAttribute('aria-labelledby','walletTitle');
  document.body.append(dialog);
  let cards=[],requestId=0,viewId=0,stop,busy=false,disposed=false;
  // Keep the user's file references local to this view. Never persist full
  // screenshots or hold onto decoded full-resolution bitmaps after editing.
  const originals=new Map();
  const alive=()=>!disposed&&active();
  function clear(){
    ++viewId;stop?.();stop=null;
    dialog.replaceChildren();
  }
  function close(){
    if(dialog.open)dialog.close();
    clear();
  }
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  dialog.onclose=()=>{if(!dialog.open)clear();};
  function show(label,mode=''){
    clear();
    dialog.dataset.mode=mode;
    const heading=el('h2',label);heading.id='walletTitle';
    const quit=action('Закрыть',()=>{if(!busy)close();},'btn rc-modal-close');
    const head=el('div',null,'wallet-head');head.append(heading,quit);
    const body=el('div',null,'wallet-body');
    const message=el('p',null,'wallet-error');message.setAttribute('role','alert');
    dialog.append(head,body,message);
    if(!dialog.open)dialog.showModal();
    else quit.focus({preventScroll:true});
    dialog.scrollTop=0;
    return body;
  }
  function draw(first=new Map()){
    const existing=new Map(Array.from(grid.children,n=>[n.dataset.key,n]));
    const cells=cards.map(card=>{
      const key=card.id+card.revision;
      if(existing.has(key))return existing.get(key);
      const cell=el('div',null,'wallet-cell');cell.dataset.key=key;
      const open=action('Открыть '+card.name,()=>view(card),'wallet-tile');
      open.append(code(card,true,first.get(card.id)));
      const row=action('Действия · '+card.name,()=>actions(card),'wallet-label wallet-more');
      const name=el('span',card.name);name.title=card.name;
      row.append(name,icon('more'));cell.append(open,row);
      return cell;
    });
    while(!cells.length||cells.length%3){
      const empty=action('Добавить карту',()=>edit(),'wallet-tile wallet-empty');
      empty.append(icon('plus'));cells.push(empty);
    }
    grid.replaceChildren(...cells);
  }
  async function request(url,options={}){
    const res=await fetch(url,{...options,cache:'no-store',credentials:'same-origin'});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw Object.assign(Error(data.error||'Не удалось открыть карты.'),{status:res.status});
    return data;
  }
  async function refresh(){
    if(!alive()||busy)return;
    const id=++requestId;
    try{
      const data=await request(root);
      if(!alive()||id!==requestId)return;
      if(data.owner!==owner)return onError({status:401});
      if(!data.cards)throw Error('Карты временно недоступны.');
      if(!grid.children.length||JSON.stringify(cards)!==JSON.stringify(data.cards)){
        cards=data.cards;
        for(const [id,source] of originals){
          if(!cards.some(c=>c.id===id&&c.revision===source.revision))originals.delete(id);
        }
        if(dialog.open&&dialog.dataset.mode==='code')close();
        draw();
      }
      notice.replaceChildren();add.disabled=false;
      page.inert=false;page.removeAttribute('data-covered');dialog.removeAttribute('data-covered');
    }catch(error){
      if(!alive()||id!==requestId)return;
      if(error.status===401)return onError(error);
      close();grid.replaceChildren();cards=[];add.disabled=true;
      page.inert=false;page.removeAttribute('data-covered');dialog.removeAttribute('data-covered');
      notice.replaceChildren(el('span','Не удалось загрузить карты. '),button('Повторить',refresh));
    }
  }
  async function save(card,method,data,name,source){
    if(!alive()||busy)return;
    const headers={'X-Wallet-Owner':owner};
    if(card)headers['X-Wallet-Revision']=card.revision;
    let body;
    if(data instanceof Blob){
      headers['X-Wallet-Name']=encodeURIComponent(name);
      headers['Content-Type']='image/png';body=data;
    }else if(data){
      headers['Content-Type']='application/json';body=JSON.stringify(data);
    }
    busy=true;++requestId;dialog.setAttribute('aria-busy','true');
    try{
      const result=await request(root+(card?'/'+card.id:''),{method,headers,body});
      if(!alive())return;
      if(source)originals.set(result.id,{...source,revision:result.revision});
      for(const changed of result.updated||[]){
        const previous=originals.get(changed.id);
        if(previous&&previous.revision===changed.before)previous.revision=changed.revision;
      }
      close();
    }catch(error){
      if(!alive())return;
      if(error.status===401)return onError(error);
      dialog.querySelector('.wallet-error').textContent=error.message;
      if(error.status!==409)return;
    }finally{
      busy=false;dialog.removeAttribute('aria-busy');
      if(!document.hidden&&page.inert)refresh();
    }
    await refresh();
  }
  function view(card){
    const body=show(card.name,'code');
    const mount=el('div',null,'wallet-code');
    const source=grid.children[cards.indexOf(card)]?.querySelector('img');
    const png=source?.src.startsWith('data:image/png;base64,')?source.src.split(',')[1]:null;
    const image=code(card,false,png);
    image.onerror=()=>{
      if(mount.isConnected)mount.replaceChildren(button('Повторить загрузку',()=>view(card)));
    };
    mount.append(image);
    body.append(mount);
  }
  function actions(card){
    const body=show(card.name,'actions');
    const i=cards.findIndex(c=>c.id===card.id);
    body.append(button('Изменить название',()=>rename(card)),button('Заменить изображение',()=>edit(card)));
    if(originals.has(card.id))body.append(button('Изменить обрезку',()=>edit(card,originals.get(card.id))));
    const row=el('div',null,'wallet-row');
    for(const delta of [-1,1]){
      const move=button(delta<0?'Переместить назад':'Переместить вперёд',()=>save(card,'PATCH',{move:delta}));
      move.disabled=!cards[i+delta];row.append(move);
    }
    const del=button('Удалить карту',()=>{
      const content=show('Удалить карту?');
      const yes=button('Удалить',()=>save(card,'DELETE'));yes.classList.add('wallet-delete');
      const cancel=button('Отмена',()=>actions(card));
      content.append(el('p','Карта «'+card.name+'» исчезнет на всех твоих устройствах.','wallet-hint'),cancel,yes);
      cancel.focus();
    });
    del.classList.add('wallet-delete');
    if(cards.length>1)body.append(row);
    body.append(del);
  }
  function nameInput(value){
    const input=el('input',null,'field');
    input.type='text';input.placeholder='Название магазина';input.maxLength=48;
    input.setAttribute('aria-label','Название магазина');input.value=value;
    return input;
  }
  function rename(card){
    const body=show('Название магазина');
    const input=nameInput(card.name);
    const ok=button('Сохранить',()=>save(card,'PATCH',{name:input.value.trim()}),true);
    input.oninput=()=>{ok.disabled=!input.value.trim();};
    input.onkeydown=e=>{if(e.key==='Enter'&&!ok.disabled)ok.click();};
    body.append(input,ok);input.focus();input.select();
  }
  function edit(card,previous){
    const body=show(card?'Изменить карту':'Добавить карту','edit');
    const id=viewId;
    let attempt=0;
    const input=el('input');
    input.type='file';input.accept='image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif';
    input.hidden=true;
    const choose=button('Выбрать фото',()=>input.click(),true);
    const host=el('div',null,'wallet-editor');
    const hint=el('p','Выбери скриншот или фото. На сервер отправится только выделенная область.','wallet-hint');
    host.append(hint,choose,el('small','PNG, JPEG, WebP или HEIC до 12 МБ','wallet-hint'));
    body.append(input,host);
    const store=el('select',null,'field');store.setAttribute('aria-label','Магазин');
    store.add(new Option('Выбери магазин',''));
    for(const name of stores)store.add(new Option(name,name));
    store.add(new Option('Другой магазин','other'));
    const custom=nameInput(card?.name||'');
    if(card)store.value=stores.includes(card.name)?card.name:'other';
    const chosen=()=>store.value==='other'?custom.value.trim():store.value;
    async function start(file,source){
      const run=++attempt;
      const current=()=>alive()&&viewId===id&&attempt===run;
      stop?.();stop=null;
      host.replaceChildren(el('p','Ищем код на изображении…','wallet-hint'));
      try{
        const {cropEditor}=await import('/wallet-crop.js');
        if(!current())return;
        await cropEditor(file,host,current,preview,fn=>{stop=fn;},source);
      }catch(error){
        if(current())host.replaceChildren(el('p',error.message,'wallet-hint'),choose);
      }
    }
    input.onchange=()=>{
      const file=input.files[0];input.value='';
      if(file)start(file);
    };
    function preview({png,verified,canvas,adjust,original:source}){
      const state=el('p',verified?'Код распознан':'Не удалось проверить код. Убедись, что он виден целиком.','wallet-hint');
      const options=el('div',null,'wallet-row');
      options.append(button('Обрезать',adjust),button('Другое фото',()=>input.click()));
      const submit=button('Сохранить',()=>save(card,card?'PUT':'POST',png,chosen(),source),true);
      custom.oninput=store.onchange=()=>{custom.hidden=store.value!=='other';submit.disabled=!chosen();};
      store.onchange();
      host.replaceChildren(canvas,state,options,store,custom,submit,
        el('small','Если код меняется со временем, обновляй фото перед покупкой.','wallet-hint'));
      dialog.scrollTop=0;
    }
    if(previous)start(null,previous);
  }
  const visible=()=>{
    if(document.hidden){
      page.setAttribute('data-covered','');dialog.setAttribute('data-covered','');page.inert=true;
    }else refresh();
  };
  document.addEventListener('visibilitychange',visible);
  socket.on('wallet-changed',refresh);
  socket.io.on('reconnect',refresh);
  const first=new Map();
  cards=initial.map(({png,...card})=>{
    if(png)first.set(card.id,png);
    return card;
  });
  draw(first);
  notice.replaceChildren();add.disabled=false;
  if(document.hidden)visible();
  if(dirty)refresh();
  return ()=>{
    disposed=true;originals.clear();cards=[];
    socket.off('wallet-changed',refresh);socket.io.off('reconnect',refresh);
    document.removeEventListener('visibilitychange',visible);
    close();dialog.remove();page.remove();
  };
}
