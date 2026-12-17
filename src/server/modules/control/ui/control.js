'use strict';
const sections={overview:'Обзор',users:'Пользователи',rooms:'Кинозалы',announcements:'Уведомления',database:'База данных',backups:'Резервные копии',security:'Безопасность',updates:'Обновления',errors:'Ошибки',audit:'Журнал действий','recovery-requests':'Запросы на восстановление'};
const icons={
  'recovery-requests':'M12 2 3 6v6q0 6 9 10 9-4 9-10V6z M8 12l3 3 5-6',
  eye:'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12Z',
  vote:'M20.8 8.7a4.5 4.5 0 0 0-7.7-3.2L12 6.6l-1.1-1.1a4.5 4.5 0 0 0-6.4 6.4l7.5 7.5 7.5-7.5a4.5 4.5 0 0 0 1.3-3.2Z',
  roulette:'M3 6h2c5 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c1.4 0 2.5-.8 3.5-2.2m7-7.7C16.3 6.7 17.5 6 19 6h2m-3-3 3 3-3 3',
  films:'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 5v14M17 5v14M3 10h4m-4 4h4m10-4h4m-4 4h4',
  overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  users:'M15 21v-2a6 6 0 0 0-12 0v2 M12.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4q6 3 0 6m1 4q5 1 4 7',
  rooms:'M3 4h18v13H3z M9 21h6 M10 8l5 2.5L10 13z',
  announcements:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4z M10 20q2 3 4 0',
  database:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
  backups:'M4 5h16v16H4z M8 5V2h8v3 M12 9v8m-4-4 4 4 4-4',
  security:'M12 2 3 6v6q0 6 9 10 9-4 9-10V6z M8 12l3 3 5-6',
  updates:'M4 11a8 8 0 1 1 2 7M4 4v7h7',errors:'M12 3 2 21h20z M12 10v4m0 3v.1',
  audit:'M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h3',online:'M2 12h5l3-8 4 16 3-8h5',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l4 2'
};
const kinds={release:'Новое обновление',theme:'Новая тема',feature:'Новая функция',info:'Информация',maintenance:'Плановое обслуживание',technical:'Техническое предупреждение'};
const links={'':'Без ссылки','/':'Главная','/profile':'Профиль','/friends':'Друзья','/messages':'Сообщения','/achievements':'Достижения'};
const audiences={self:'Только мне',all:'Все аккаунты'};
const levels={info:'Информация',warning:'Предупреждение',error:'Ошибка',critical:'Критическая ошибка'};
const actions={visibility:'Видимость разделов',open:'Вход в панель',verify:'Проверка пароля',draft:'Создание черновика',publish:'Публикация',targeted:'Адресная отправка',access:'Доступ'};
Object.assign(actions,{recovery_decision:'Решение по восстановлению',recovery_deny:'Отклонение восстановления',recovery_challenge:'Проверка личности',recovery_approve:'Одобрение восстановления',recovery_completed:'Восстановление завершено',recovery_toggle:'Настройка восстановления',recovery_enable:'Включение запросов',recovery_disable:'Отключение запросов'});
const results={ok:'Успешно',denied:'Отказ',failed:'Ошибка',duplicate:'Повтор без отправки'};
const $=s=>document.querySelector(s),main=$('main'),nav=$('nav'),view=$('#view'),message=$('#message');
let section='overview',params={},version=0,expiry,lastCheck,locked=false,editing=false;
const none='Нет данных',date=v=>v?new Date(v).toLocaleString('ru-RU'):none;
const duration=s=>Math.floor(s/3600)+' ч '+Math.floor(s%3600/60)+' мин';
function el(tag,text,cls){
  const n=document.createElement(tag);
  if(text!=null)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function icon(key){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',icons[key]);svg.append(path);return svg;
}
function button(label,fn,cls){
  const b=el('button',label,cls);b.type='button';
  b.onclick=async()=>{
    b.disabled=true;
    try{await fn();}catch(e){problem(e);}finally{b.disabled=false;}
  };
  return b;
}
function card(title,parent=view){
  const a=el('article');if(title)a.append(el('h2',title));parent.append(a);return a;
}
function note(parent,text,cls){parent.append(el('p',text,cls));}
function rows(parent,values){
  for(const [name,value] of Object.entries(values)){
    const row=el('div',null,'row');row.append(el('span',name),el('b',value??none));parent.append(row);
  }
}
function controls(parent,...items){const bar=el('div',null,'actions');bar.append(...items);parent.append(bar);}
function field(parent,name,type='text',value='',options){
  const label=el('label',name),n=el(options?'select':type==='textarea'?'textarea':'input');
  if(options)for(const [v,label] of Object.entries(options))n.add(new Option(label,v));
  else if(type!=='textarea')n.type=type;
  if(type==='checkbox'){n.checked=!!value;label.prepend(n);}else{n.value=value;label.append(n);}
  parent.append(label);return n;
}
function sample(parent,title,body,caption){
  const box=el('div',null,'sample');box.append(el('b',title),el('div',body),el('small',caption));parent.append(box);
}
function exit(){if(parent!==window)parent.postMessage('close-control',location.origin);else location.replace('/');}
$('#exit').onclick=e=>{e.preventDefault();exit();};
addEventListener('keydown',e=>{if(e.key==='Escape'&&!visibilityDialog?.open&&parent!==window)exit();});
let lastInput=Date.now();
for(const name of ['pointerdown','keydown','scroll'])addEventListener(name,()=>{lastInput=Date.now();},{passive:true});
function lock(text){
  visibilityDialog?.close();
  locked=true;version++;clearTimeout(expiry);main.hidden=true;view.replaceChildren();nav.replaceChildren();
  params={};message.className='warn';message.textContent=text;
  message.append(' ',button('Проверить снова',()=>location.reload()));
}
function problem(e){
  if(locked)return;
  message.className='bad';message.textContent=e.message;message.scrollIntoView({block:'nearest'});
}
async function request(path,data){
  let r;
  try{
    r=await fetch('/api/admin/'+path,{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',
      redirect:'error',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(15000)});
  }catch{throw Error('Связь прервалась. Перед повторной отправкой проверь историю.');}
  const value=await r.json().catch(()=>null);
  if(r.status===401||r.status===403&&value?.error!=='Неверный текущий пароль.')lock('Сессия недоступна. Войди на сайте.');
  if(!r.ok||!value)throw Error(value?.error||'Проверка недоступна.');
  if(locked)throw Error('Сессия завершена.');
  return value;
}
async function session(){
  if(locked||document.hidden)return;
  if(Date.now()-lastInput>600000)return lock('Панель закрыта после 10 минут бездействия.');
  try{
    const data=await request('session');
    if(document.hidden||locked)return;
    main.hidden=false;
    clearTimeout(expiry);
    const left=Date.parse(data.expires)-Date.now();
    if(left<=0)return lock('Сессия истекла.');
    expiry=setTimeout(()=>session(),Math.min(left,60000));
    if(!view.childNodes.length)load();
  }catch{if(!locked)lock('Не удалось подтвердить сессию. Проверь подключение.');}
}
if('BroadcastChannel' in window)new BroadcastChannel('rc-session-change').onmessage=()=>lock('Сессия изменилась.');
addEventListener('pagehide',()=>lock('Доступ приостановлен.'));
addEventListener('offline',()=>lock('Нет подключения.'));
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){visibilityDialog?.close();main.hidden=true;for(const p of view.querySelectorAll('input[type=password]'))p.value='';}
  else session();
});
function go(key,filters={}){
  if(editing&&!confirm('Покинуть форму? Несохранённые изменения пропадут.'))return;
  editing=false;section=key;params=filters;load();window.scrollTo(0,0);
}
$('#refresh').onclick=()=>go(section,params);
function navigation(){
  nav.replaceChildren();nav.className=section==='overview'?'home':'detail';
  for(const [key,title] of Object.entries(sections)){
    const b=button(title,()=>go(key));b.prepend(icon(key));
    if(key===section)b.setAttribute('aria-current','page');
    nav.append(b);
  }
  const visibility=el('button','Видимость разделов');
  visibility.prepend(icon('eye'));
  visibility.setAttribute('aria-haspopup','dialog');
  visibility.onclick=openVisibility;
  nav.append(visibility);
}

let visibilityDialog;
async function openVisibility(event){
  if(locked||visibilityDialog?.open)return;
  const dialog=visibilityDialog=el('dialog',null,'visibility-dialog');
  const title=el('h2','Видимость разделов');
  title.id='visibilityTitle';title.tabIndex=-1;title.autofocus=true;
  dialog.setAttribute('aria-labelledby',title.id);
  const close=el('button',null,'rc-modal-close');
  close.setAttribute('aria-label','Закрыть');
  close.innerHTML='<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3L9 9M9 3L3 9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" fill="none"/></svg>';
  close.onclick=()=>dialog.close();
  dialog.onclick=e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  };
  const trigger=event.currentTarget;
  dialog.onpointerdown=()=>trigger?.setAttribute('data-visibility-pointer','');
  const reset=()=>trigger?.removeAttribute('data-visibility-pointer');
  dialog.onkeydown=reset;
  dialog.onclose=()=>{
    dialog.remove();
    trigger?.addEventListener('blur',reset,{once:true});
    trigger?.addEventListener('keydown',reset,{once:true});
  };
  dialog.append(title,close,el('p','Настройки общие для всех аккаунтов'));
  const status=el('small','Загрузка…');
  status.setAttribute('role','status');
  dialog.append(status);
  document.body.append(dialog);dialog.showModal();
  const controls=[];
  let state,busy=false;
  function paint(){
    for(const {key,toggle,caption} of controls){
      toggle.setAttribute('aria-checked',String(state[key]));
      toggle.setAttribute('aria-disabled',String(busy));
      caption.textContent=state[key]?'Отображается у всех':'Скрыто у всех';
    }
  }
  try{state=await request('section-visibility');}
  catch(e){status.textContent=e.message;return;}
  if(!dialog.open)return;
  status.textContent='';
  for(const [key,label,glyph] of [['poll','Голосование за фильм','vote'],['roulette','Кинорулетка','roulette'],['watchlist','Наш список фильмов','films']]){
    const toggle=el('button'),text=el('span',label),caption=el('small');
    toggle.setAttribute('role','switch');toggle.setAttribute('aria-label',label);
    text.append(caption);toggle.append(icon(glyph),text,el('i'));
    controls.push({key,toggle,caption});dialog.insertBefore(toggle,status);
    toggle.onclick=async()=>{
      if(busy)return;
      busy=true;paint();
      status.textContent='';
      try{state=await request('section-visibility',{section:key,enabled:!state[key]});}
      catch(e){status.textContent=e.message;}
      finally{busy=false;paint();}
    };
  }
  paint();
}
function paginate(data){
  const page=Number(params.page||0);
  if(!data.items.length)note(view,'Нет записей.');
  if(page||data.more){
    const prev=button('Назад',()=>go(section,{...params,page:page-1}));
    const next=button('Далее',()=>go(section,{...params,page:page+1}));
    prev.disabled=!page;next.disabled=!data.more;controls(view,prev,el('span',page+1),next);
  }
}
function home(s){
  const warning=!s.compatible||!s.push||Number(s.overdue)||Number(s.failed);
  const c=card();
  c.append(el('h2',!s.compatible?'Проверь схему базы':warning?'Есть предупреждения':'Основные проверки пройдены','dot '+(!s.compatible?'bad':warning?'warn':'ok')));
  note(c,'Проверено '+date(s.checked)+' · '+(s.deployed?.slice(0,10)||'Версия неизвестна'));
  note(c,'Приложение, сессия и PostgreSQL ответили. Агрегаты на '+date(s.sampled)+'.');
  const grid=el('div',null,'grid');view.append(grid);
  for(const [key,title,value] of [['users','Пользователей',s.users],['online','Онлайн',s.online],['rooms','Активных залов',s.rooms],['time','Просмотрено',duration(s.seconds)]]){
    const a=el('div',null,'metric');a.append(icon(key),el('strong',value),el('small',title));grid.append(a);
  }
  rows(card('Сервисы'),{'PostgreSQL':'Ответ за '+s.latencyDb+' мс','Миграции и триггеры':s.compatible?'Проверены':'Расхождение',
    'Socket.IO':s.sockets+' соединений','Центр уведомлений':s.notifications+' записей',
    'Web Push':s.push?'Ключи настроены':'Не подключено','Просрочено в очереди':s.overdue,'Ошибок доставки за сутки':s.failed});
  rows(card('Процесс с момента запуска'),{'Время работы':duration(s.uptime),'Память RSS':s.memory+' МБ','CPU в среднем на одно ядро':s.cpu+'%',
    'Запросы HTTP':s.requests,'Ответы 5xx':s.errors,'Среднее время API':s.latency==null?none:s.latency+' мс'});
}
function users(s,d){
  const f=card('Активность');
  const days=field(f,'Период','',params.days||'7',{1:'Сутки',7:'7 дней',30:'30 дней'});
  days.onchange=()=>go('users',{...params,days:days.value,page:0});
  rows(f,{'Новые регистрации':d.registrations,'Были активны':d.active,'Сейчас онлайн':s.online,'С активной подпиской':s.subscribers,
    'Подтверждённое время':duration(s.seconds),'Достижений выдано':s.awards});
  const a=card('Аккаунты · только просмотр');
  const q=field(a,'Имя или номер','search',params.q),sort=field(a,'Порядок','',params.sort||'number',{number:'По номеру',name:'По имени',recent:'Сначала новые'});
  const find=()=>go('users',{q:q.value,sort:sort.value,days:days.value});
  q.onkeydown=e=>{if(e.key==='Enter')find();};controls(a,button('Показать',find));
  for(const u of d.items){
    const r=el('div',null,'person'),info=el('div'),avatar=el('span',Array.from(u.nickname)[0]||'✧','avatar');
    if(u.avatar){const img=el('img');img.alt='';img.loading='lazy';img.onerror=()=>img.replaceWith(avatar);img.src=u.avatar;r.append(img);}else r.append(avatar);
    info.append(el('b',u.nickname+' · '+u.public_id.padStart(3,'0')),el('small',(u.role==='creator'?'Создатель':'Участник')+' · '+u.theme),el('small','Регистрация '+date(u.created_at)));
    r.append(info);a.append(r);
  }
  paginate(d);rows(card('Темы всех аккаунтов'),d.themes);
}
function announcements(s,d){
  controls(view,button('Создать объявление',()=>compose(), 'primary'));
  rows(card('Доставка'),{'В центре':s.notifications,'Активные устройства':s.devices,'В очереди сейчас':s.pending,'Web Push':s.push?'Ключи настроены':'Не подключено'});
  view.append(el('h2','История объявлений'));
  for(const a of d.items){
    const c=card(a.title);note(c,a.description);
    rows(c,{'Категория':kinds[a.kind],'Создано':date(a.created_at),'Аудитория':audiences[a.audience],'Переход':links[a.href],
      'Канал':a.push?'Центр и push':'Центр','Состояние':a.sent_at?'Опубликовано':'Черновик'});
    if(a.sent_at)rows(c,{'Отправлено':date(a.sent_at),'Действие':'№ '+a.action_id,'Адресатов':a.recipients,
      'Поставлено в очередь':a.queued,'Ожидают':a.pending,'Принято сервисом':a.accepted,'Подписка недействительна':a.invalid,
      'Ошибка':a.failed,'Пропущено':a.skipped,'Нет результата':a.queued-a.pending-a.accepted-a.invalid-a.failed-a.skipped});
    else controls(c,button('Предпросмотр',()=>review(a.id)),button('Изменить копию',()=>compose(a)));
  }
  paginate(d);
}
function compose(previous={}){
  view.replaceChildren();editing=true;
  const c=card('Новое объявление');
  const kind=field(c,'Категория','',previous.kind||'info',kinds);
  const title=field(c,'Заголовок','text',previous.title);title.maxLength=100;
  const description=field(c,'Текст','textarea',previous.description);description.maxLength=280;
  const href=field(c,'Переход внутри сайта','',previous.href,links);
  const audience=field(c,'Получатели','','self',audiences);
  const push=field(c,'Также отправить Web Push','checkbox',false);
  note(c,'Объявление сохранится в центре. Пользователи сами управляют индикатором новостей и push на своих устройствах.');
  const id=crypto.randomUUID();
  let saving=false;
  async function save(preview){
    if(saving)return;
    saving=true;
    try{
      await request('drafts',{id,kind:kind.value,title:title.value,description:description.value,href:href.value,audience:audience.value,push:push.checked});
      editing=false;
      if(preview)await review(id);else go('announcements');
    }finally{saving=false;}
  }
  controls(c,button('Сохранить черновик',()=>save(false)),button('Предпросмотр',()=>save(true),'primary'),button('Назад',()=>go('announcements')));
  window.scrollTo(0,0);
}
async function review(id){
  const ticket=version,p=await request('preview',{id});
  if(ticket!==version)return;
  view.replaceChildren();message.textContent='';
  const c=card('Проверь объявление');
  sample(c,p.title,p.description,'Центр уведомлений · Только что');
  if(p.push)sample(c,'REMEDIUM CINEMA','Новости REMEDIUM CINEMA','Системное уведомление');
  rows(c,{'Категория':kinds[p.kind],'Переход':links[p.href],'Канал':p.push?'Центр и push':'Центр',
    'Аудитория':audiences[p.audience],'Получателей':p.recipients,'Подходящих устройств':p.devices});
  note(c,(p.audience==='all'?'Массовая рассылка. ':'')+'Отменить публикацию нельзя. Постановка в очередь не подтверждает доставку.','warn');
  note(c,'Предпросмотр действителен до '+date(p.expires)+'. Пароль подтверждает только эту отправку.');
  const password=field(c,'Текущий пароль владельца','password');password.autocomplete='current-password';
  const confirm=field(c,'Подтверждаю отправку этим получателям','checkbox',false);
  const send=button('Опубликовать',async()=>{
    if(!confirm.checked||!password.value)throw Error('Введи пароль и подтверди отправку.');
    const data={id,signature:p.signature,expires:p.expires,confirm:true,password:password.value};
    password.value='';confirm.checked=false;
    const r=await request('publish',data);
    if(ticket!==version)return;
    go('announcements');
    message.className='ok';message.textContent='Действие № '+r.action+'. Получателей '+r.recipients+'. В очередь push добавлено '+r.queued+'.';
  },'primary');
  controls(c,send,button('Вернуться без отправки',()=>go('announcements')));
  window.scrollTo(0,0);
}
function recoveryRequests(d){
  const state=card('Приём запросов');
  const contactMode=d.identityMode==='trusted-contact';
  rows(state,{'Статус':d.enabled?'Включён':'Отключён','Подтверждение личности':contactMode?'Личный контакт и одноразовый код':d.verificationAvailable?'Независимый сервис настроен':'Проверка не подключена'});
  note(state,contactMode?'Свяжись с пользователем через ранее известный контакт и убедись, что он сам запросил восстановление. Передавай код только ему.':'Принятие возможно только после независимого подтверждения личности и исходного браузера. Пароль владельца сам по себе не разрешает восстановление.');
  const password=field(state,'Текущий пароль владельца','password');password.autocomplete='current-password';
  const toggle=button(d.enabled?'Отключить приём':'Включить приём',async()=>{
    if(!password.value||!confirm('Подтвердить изменение приёма запросов?'))return;
    const data={enabled:!d.enabled,confirm:true,password:password.value};password.value='';
    await request('recovery-requests/settings',data);go('recovery-requests');
  });
  toggle.disabled=!d.enabled&&!d.canEnable;controls(state,toggle);
  const statuses={pending_identity:'Ожидает подтверждения личности',challenge_sent:'Ожидает подтверждения через канал',approved:'Принят · разрешение в исходном браузере до 30 минут',completed:'Восстановлен',denied:'Отклонён',cancelled:'Отменён',expired:'Истёк'};
  for(const item of d.items){
    const c=card(item.nickname+' · '+String(item.public_id??'').padStart(3,'0'));
    rows(c,{'Логин':item.login,'Дата запроса':date(item.created_at),'Статус':statuses[item.status]||'Неизвестен'});
    if(!['pending_identity','challenge_sent','approved'].includes(item.status))continue;
    const pass=field(c,'Текущий пароль владельца','password');pass.autocomplete='current-password';
    const deny=button('Отклонить',async()=>{
      if(!pass.value||!confirm('Отклонить запрос?'))return;
      const data={id:item.id,decision:'deny',confirm:true,password:pass.value};pass.value='';
      await request('recovery-requests/decision',data);go('recovery-requests',params);
    });
    deny.disabled=!d.enabled;
    const decide=(label,decision)=>button(label,async()=>{
      const handoff=contactMode&&decision==='approve';
      if(!pass.value||!confirm(handoff?'Ты лично подтвердил через ранее известный контакт, что пользователь сам запросил восстановление? Код передай только этому пользователю.':'Подтвердить действие?'))return;
      const data={id:item.id,decision,confirm:true,password:pass.value,...(handoff?{identityConfirmed:true}:{})};pass.value='';
      const result=await request('recovery-requests/decision',data);
      if(handoff&&typeof result.handoffCode==='string'){
        c.replaceChildren(el('h2','Запрос принят'));
        note(c,'Код показывается один раз. Передай его пользователю через ранее известный контакт. Действует 30 минут.');
        const code=field(c,'Одноразовый код','text',result.handoffCode);code.readOnly=true;code.autocomplete='off';code.spellcheck=false;
        controls(c,button('Закрыть код',()=>go('recovery-requests',params)));
      }else go('recovery-requests',params);
    });
    if(item.status==='pending_identity'){
      const challenge=contactMode?decide('Принять','approve'):decide('Начать независимую проверку','challenge');challenge.disabled=!d.enabled;controls(c,challenge,deny);
    }else if(item.status==='challenge_sent'){
      const approve=decide('Принять','approve');approve.disabled=!d.enabled;controls(c,approve,deny);
    }else controls(c,deny);
  }
  paginate(d);
}
function render(s,d){
  if(section!=='overview')view.append(el('h1',sections[section]));
  switch(section){
    case 'overview':return home(s);
    case 'users':return users(s,d);
    case 'recovery-requests':return recoveryRequests(d);
    case 'announcements':return announcements(s,d);
    case 'rooms':
      rows(card('Сейчас на этом сервере'),{'Активные залы':s.rooms,'Уникальные участники':s.participants,'Подключения к залам':s.connections,
        'Все соединения Socket.IO':s.sockets,'Сбои связи с запуска':s.disconnects,'Точность синхронизации':none});
      rows(card('За всё время'),{'Сеансы просмотра':s.sessions,'Подтверждено по участникам':duration(s.seconds)});
      return note(view,'Активным считается зал с подключёнными участниками. Паузу нельзя отличить по числу подключений.');
    case 'database':
      rows(card('PostgreSQL'),{'Ответ':s.latencyDb+' мс','Соединений с базой':d.connections,'Размер':d.bytes?Math.round(d.bytes/1048576)+' МБ':none,
        'Аккаунты':s.users,'Дружеские связи':s.friends,'Сообщения':s.messages,'Достижения':s.awards,'Уведомления':s.notifications,
        'Последняя миграция':d.migrations.filter(m=>m.applied).at(-1)?.name});
      note(view,d.compatible?'Список миграций совпадает. Основные триггеры проверены.':'Обнаружено расхождение схемы.',d.compatible?'ok':'bad');
      for(const m of [...d.migrations].reverse())note(view,m.name+' · '+(!m.expected?'Неизвестная версия':m.applied?date(m.applied):'Не применена'));
      break;
    case 'backups':
      rows(card('Восстановление Neon'),{'Проверено':date(d.checked_at),'Окно на момент проверки':d.window_seconds?duration(d.window_seconds):none,'Доступно с этой даты на момент проверки':date(d.earliest_at)});
      note(view,'Окно Neon сдвигается со временем. Перед восстановлением проверь доступность нужной точки.');
      rows(card('Контрольная точка Neon'),{'Тип':({branch:'Ветка без вычислительного узла',snapshot:'Снимок Neon'})[d.anchor_kind],'Создана':date(d.anchor_at),'Срок хранения до':date(d.anchor_until)});
      rows(card('Отдельная копия'),{'Статус':d.status==='verified'?'Проверена':d.status==='failed'?'Ошибка':'Нет подтверждённых данных',
        'Создана':date(d.backup_at),'Размер, байт':d.bytes,'Проверка целостности':date(d.verified_at),'Проверка восстановления':date(d.restored_at)});
      break;
    case 'security':
      rows(card('Права владельца'),{'Серверная сессия':'Проверена','Идентификация':'Закреплённый аккаунт и роль creator','Рассылка':'Пароль на одну операцию','Отказы за сутки':d.denials,'Подтверждения за сутки':d.confirmations,'TOTP':'Не подключено'});
      note(view,'После пяти неверных подтверждений за десять минут отправка временно ограничивается. Обычный вход остаётся доступен.');
      note(view,'Изменение ролей, блокировка аккаунтов, чтение переписки и восстановление базы здесь недоступны.');
      break;
    case 'updates':{
      const current=d.history.find(r=>r.commit_sha===d.deployed);
      rows(card('Работающий процесс'),{'Коммит Render':d.deployed,'Дата публикации':date(current?.deployed_at),'GitHub main':d.main,'Последняя проверка Live':date(current?.checked_at),'Render API':'Не подключено','Прямой доступ к частным Actions':'Не подключено'});
      if(d.main&&d.deployed&&d.main!==d.deployed)note(view,'Версии main и процесса различаются.','warn');
      note(view,'Ниже приведены подтверждённые проверки релизов. Сведения фиксируются при публикации.');
      if(!d.history.length)note(view,none);
      for(const r of d.history){
        const c=card(date(r.deployed_at));note(c,r.commit_sha);
        const a=el('a','Успешная проверка № '+r.qa_run);
        a.href='https://github.com/dupengeroff-wq/remedium-cinema-qa/actions/runs/'+r.qa_run;
        a.target='_blank';a.rel='noopener noreferrer';c.append(a,el('small','Подтверждено '+date(r.checked_at)));
      }
      break;
    }
    case 'errors':{
      const a=card('События процесса');
      note(a,'До 360 групп за последние сутки. Интервал группировки 5 минут. После перезапуска список начинается заново.');
      const q=field(a,'Поиск по событию','search',params.q),hours=field(a,'Период','',params.hours||'24',{1:'Час',6:'6 часов',24:'Сутки'}),
        level=field(a,'Важность','',params.level,{'':'Все',...levels});
      controls(a,button('Применить',()=>go('errors',{q:q.value,hours:hours.value,level:level.value})));
      for(const r of d.items){
        const c=card(r.label);
        note(c,levels[r.level]+' · '+date(r.at)+' · '+r.count+' раз',r.level==='info'?'':r.level==='warning'?'warn':'bad');
      }
      paginate(d);break;
    }
    case 'audit':
      note(view,'Записи сохраняются в PostgreSQL. Редактирование и очистка недоступны.');
      for(const a of d.items){
        const c=card('№ '+a.id+' · '+actions[a.action]);note(c,date(a.happened_at)+' · '+a.actor);
        note(c,results[a.result]+(a.reason?' · HTTP '+a.reason:''),a.result==='ok'?'ok':'warn');
        if(a.target)c.append(el('small','Объект '+a.target));
        c.append(el('small','Запрос '+a.request_id));
      }
      paginate(d);
  }
}
async function load(){
  const ticket=++version;
  navigation();view.replaceChildren(el('p','Проверяем показатели…'));message.textContent='';
  try{
    const [s,d]=await Promise.all([request('overview'),['overview','rooms'].includes(section)?null:request(section+'?'+new URLSearchParams(params))]);
    if(ticket!==version)return;
    view.replaceChildren();render(s,d);lastCheck=s.checked;
  }catch(e){
    if(ticket!==version)return;
    view.replaceChildren(el('p','Последняя успешная проверка · '+date(lastCheck)));
    problem(e);
  }
}
session();
