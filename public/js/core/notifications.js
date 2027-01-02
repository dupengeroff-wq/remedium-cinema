(() => {
  const {el,api}=RC;
  const header=document.querySelector('.cinema-header,.social-top');
  if(!header)return;
  const base='/api/notifications';
  const labels={messages:'Личные сообщения',friends:'Заявки в друзья',invites:'Приглашения в кинозал',
    achievements:'Достижения',updates:'Информационные обновления'};
  const shapes={
    bell:'M5 10a7 7 0 0 1 14 0c0 5 1 6 2 7H3c1-1 2-2 2-7m5 10a2 2 0 0 0 4 0',
    friends:'M15 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM4 20v-1a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v1m0-14h4m-2-2v4',
    message:'M4 5h16v12h-9l-5 4v-4H4zM8 9h8m-8 4h6',
    invite:'M4 7h16v13H4zM4 11h16M8 7l2 4m4-4 2 4M10 14l4 2-4 2z',
    achievement:'M7 3h10v6a5 5 0 1 1-10 0V3ZM7 5H3v2a5 5 0 0 0 4 5m10-7h4v2a5 5 0 0 1-4 5m-5 2v6m-4 0h8',
    release:'M12 2 21 7v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
    share:'M13 5l8 7-8 7v-5c-5 0-8 1-10 5 0-6 3-10 10-10z',
    pause:'M9 5v14M15 5v14',
    hand:'M8 13V5a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v7-3a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-13 4l-3-4a1.5 1.5 0 0 1 2-2l2 2',
    lock:'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4m-4 4v2',
    system:'M12 3 2 20h20L12 3zm0 6v5m0 3h.01'
  };
  function icon(name) {
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','1.65');
    svg.setAttribute('stroke-linecap','round');
    svg.setAttribute('stroke-linejoin','round');
    path.setAttribute('d',shapes[name]||shapes.bell);
    svg.append(path);
    return svg;
  }
  function button(label,style,handler) {
    const node=el('button',label,style);
    node.type='button';
    node.addEventListener('click',handler);
    return node;
  }
  const bell=button(null,'cinema-menu-toggle rc-notifications-toggle',open);
  const badge=el('span',null,'rc-notifications-badge');
  badge.setAttribute('aria-hidden','true');
  bell.append(icon('bell'),badge);
  bell.setAttribute('aria-controls','rcNotifications');
  bell.setAttribute('aria-expanded','false');
  bell.setAttribute('aria-haspopup','dialog');
  bell.hidden=true;
  (header.querySelector('.social-brand-group')||header).append(bell);

  const dialog=el('dialog',null,'rc-notifications');
  dialog.id='rcNotifications';
  dialog.setAttribute('aria-labelledby','rcNotificationsTitle');
  const head=el('div',null,'rc-notifications-heading');
  const title=el('h2','Уведомления');
  title.id='rcNotificationsTitle';
  const close=button(null,'rc-notifications-close rc-modal-close',dismiss);
  close.setAttribute('aria-label','Закрыть уведомления');
  title.tabIndex=-1;
  title.autofocus=true;
  head.append(icon('bell'),title,close);

  const controls=el('div',null,'rc-notifications-controls');
  const filters=el('div',null,'rc-notifications-filters');
  filters.setAttribute('role','group');
  filters.setAttribute('aria-label','Показать уведомления');
  const all=button('Все','rc-notifications-filter',()=>setView('all'));
  const onlyUnread=button('Непрочитанные','rc-notifications-filter',()=>setView('unread'));
  filters.append(all,onlyUnread);
  const readAll=button('Прочитать все','rc-notifications-action',()=>mutate('/read-all',{through},true));
  controls.append(filters,readAll);
  const releasePanel=el('div',null,'rc-notifications-scroll rc-release-panel');
  releasePanel.hidden=true;
  let releaseTicket=0;

  const scroll=el('div',null,'rc-notifications-scroll');
  const list=el('ul',null,'rc-notifications-list');
  const state=el('div',null,'rc-notifications-state');
  const status=el('p',null,'rc-notifications-status');
  status.setAttribute('role','status');
  const more=button('Показать ещё','rc-notifications-action rc-notifications-more',()=>loadMore());
  scroll.append(list,state,status,more);
  dialog.append(head,controls,scroll,releasePanel);
  const safeArea=el('span',null,'rc-notifications-insets');
  safeArea.setAttribute('aria-hidden','true');
  document.body.append(dialog,safeArea);

  let account=null, generation=0, view='all', unread=0, through='0', clockOffset=0;
  let items=[],next=null,loaded=false,inFlight=false,paging=false,queued=false,mutating=false;
  let suspended=false,summaryRequest=null;
  let revision=0,timer,retries=0, socket,settingsView,closingAnimation=null;
  const relative=new Intl.RelativeTimeFormat('ru',{numeric:'always'});
  const dates=new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',year:'numeric'});

  function updateBadge(count) {
    unread=count;
    window.CinemaPwa?.badge(count);
    badge.hidden=count===0;
    badge.textContent=count>99?'99+':String(count);
    onlyUnread.textContent='Непрочитанные'+(count?' · '+(count>99?'99+':String(count)):'');
    bell.setAttribute('aria-label',count?'Уведомления, непрочитанных: '+count:'Уведомления');
    readAll.disabled=!count || mutating;
  }
  updateBadge(0);

  function setNotice(message,retry) {
    status.replaceChildren();
    if(message)status.append(el('span',message));
    if(retry)status.append(button('Повторить','rc-notifications-action',retry));
    status.hidden=!message;
  }

  function showState(titleText,description) {
    state.replaceChildren(icon('bell'),el('strong',titleText),el('p',description));
  }

  function dateLabel(iso) {
    const now=new Date(Date.now()+clockOffset), event=new Date(iso);
    const minutes=Math.floor((now-event)/60000);
    if(minutes<1)return 'Только что';
    if(minutes<60)return relative.format(-minutes,'minute');
    if(minutes<360)return relative.format(-Math.floor(minutes/60),'hour');
    if(now.toDateString()===event.toDateString())return 'Сегодня';
    const yesterday=new Date(now);
    yesterday.setDate(now.getDate()-1);
    if(yesterday.toDateString()===event.toDateString())return 'Вчера';
    return dates.format(event);
  }

  function itemRow(item) {
    const row=el('li',null,'rc-notifications-row');
    row.dataset.id=item.id;
    row.classList.toggle('is-unread',item.unread);
    const main=item.releaseVersion?button(null,'rc-notifications-item rc-release-notice',()=>{
      showReleases(item.releaseVersion);
      if(item.unread)mutate('/'+item.id+'/read',{},true);
    }):item.href?el('a',null,'rc-notifications-item'):el('div',null,'rc-notifications-item');
    const art=el('span',null,'rc-notifications-art'+(item.kind==='achievement'?' is-achievement':''));
    const kind=item.kind.startsWith('friend_')?'friends':item.kind;
    art.append(icon(item.releaseVersion?'release':kind));
    if(item.image){
      const image=el('img');
      image.alt='';
      image.loading='lazy';
      image.decoding='async';
      image.src=item.image;
      image.addEventListener('error',()=>image.remove(),{once:true});
      art.append(image);
    }
    const copy=el('span',null,'rc-notifications-copy');
    const label=el('strong',item.title);
    if(item.count>1)label.append(el('span',item.count>99?'99+':String(item.count),'rc-notifications-message-count'));
    const time=el('time',dateLabel(item.createdAt));
    time.dateTime=item.createdAt;
    time.title=new Date(item.createdAt).toLocaleString('ru');
    copy.append(label,el('span',item.description,'rc-notifications-description'),time);
    main.append(art,copy);
    if(item.href&&!item.releaseVersion) {
      main.href=item.href;
      main.addEventListener('click',async event=>{
        if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!item.unread)return;
        event.preventDefault();
        if(await mutate('/'+item.id+'/read',{},false))location.assign(item.href);
      });
    }
    row.append(main);
    if(item.unread) {
      const mark=button(null,'rc-notifications-mark',()=>mutate('/'+item.id+'/read',{},true));
      mark.setAttribute('aria-label','Отметить прочитанным: '+item.title);
      mark.title='Отметить прочитанным';
      mark.append(el('span'));
      row.append(mark);
    }
    return row;
  }

  function paint() {
    const focused=document.activeElement?.closest('.rc-notifications-row');
    const wasMark=document.activeElement?.classList.contains('rc-notifications-mark');
    const top=scroll.scrollTop;
    list.replaceChildren(...items.map(itemRow));
    scroll.scrollTop=top;
    if(focused) {
      const replacement=[...list.children].find(row=>row.dataset.id===focused.dataset.id);
      (replacement?.querySelector(wasMark?'.rc-notifications-mark':'a,.rc-release-notice')||(view==='unread'?onlyUnread:all)).focus({preventScroll:true});
    }
    state.hidden=items.length>0;
    if(!state.hidden){
      if(!loaded)showState('Загружаем уведомления…','');
      else if(view==='unread')showState('Ты всё прочитал','Новых уведомлений пока нет');
      else showState('Пока нет уведомлений','Здесь будут появляться важные события');
    }
    more.hidden=!next;
    more.disabled=paging;
    all.setAttribute('aria-pressed',String(view==='all'));
    onlyUnread.setAttribute('aria-pressed',String(view==='unread'));
  }

  function releaseDemo(type) {
    const demo=el('div',null,'rc-release-demo');
    demo.setAttribute('aria-label','Демонстрационный пример');
    if(type==='player-actions'){
      const pair=el('span',null,'rc-actions-sample');
      pair.setAttribute('aria-hidden','true');
      const dots=el('span',null,'rc-release-demo-icon');
      dots.append(el('span',null,'menu-dots'));
      const share=el('span',null,'rc-release-demo-icon');
      share.append(icon('share'));
      pair.append(dots,share);
      let timer;
      const tryIt=button('Показать на 3 секунды','rc-notifications-action rc-actions-try',()=>{
        clearTimeout(timer);
        pair.classList.add('is-visible');
        timer=setTimeout(()=>pair.classList.remove('is-visible'),3000);
      });
      tryIt.append(pair);
      demo.append(tryIt);
    }else if(type==='rsvp'){
      const preview=el('div',null,'rc-release-demo-cell');
      const art=el('img');art.src='/posters/interstellar-157336.webp';
      art.alt='';art.loading='lazy';art.className='rc-rsvp-art';
      preview.append(art,el('strong','Интерстеллар'),el('small','Посмотрим вместе? ♡'));
      demo.append(preview);
    }else if(type==='sidebar'){
      const sample=el('span',null,'rc-sidebar-demo');
      sample.append(icon('achievement'),'Достижения');
      demo.append(el('small','ЛИЧНОЕ'),sample);
    }else if(type==='history'){
      const strip=el('div',null,'rc-history-demo');
      for(const key of ['home-alone-771','interstellar-157336','black-mirror-42009','avatar-fire-and-ash-83533','chernobyl-87108','breaking-bad-1396']){
        const img=el('img');img.alt='';img.loading='lazy';img.src='/posters/'+key+'.webp';
        strip.append(img);
      }
      demo.append(strip,el('small','Попробуй пролистать примеры обложек.'));
    }else if(type==='wallet'){
      const slots=el('div',null,'rc-wallet-demo');
      slots.setAttribute('aria-hidden','true');
      for(let i=0;i<3;i++)slots.append(el('span','+'));
      demo.append(slots,el('small','Мой профиль → Мои карты'));
    }else if(type==='caption'){
      const sample=el('span',null,'rc-caption-sample');
      sample.append(el('bdi','Зритель:'),' Какой классный момент!');
      demo.append(sample);
    } else if(type==='opening'){
      const image=el('img');
      image.src='/opening/moon.webp';
      image.alt='Zero Two на фоне луны и моря';
      image.loading='lazy';
      demo.append(image,el('strong','REMEDIUM CINEMA'),el('small','Фон при открытии кинозала'));
    } else if(type==='private'){
      const art=el('span',null,'rc-release-demo-icon');art.append(icon('lock'));
      demo.append(art,el('strong','Частный кинозал'),el('small','Поддерживаются только официальные ссылки VK Видео'));
    } else if(type==='push-style'){
      for(const [heading,body] of [['💬 Eva','Привет! Посмотрим сегодня фильм? ❤️'],['👤 Заявка в друзья','Eva хочет добавить тебя в друзья.'],['🤝 Теперь вы друзья','Eva — заявка принята.'],['🍿 Приглашение в кинозал','Eva приглашает тебя на совместный просмотр.'],['🏆 Новое достижение','Ты получил достижение «Первый кадр»!'],['✨ Что нового · 1.2.0','Новая версия уже доступна.'],['✨ Важное уведомление','Для тебя появилась новая информация.']]){
        const notice=el('div',null,'rc-release-feature');notice.append(el('strong',heading),el('p',body));demo.append(notice);
      }
      demo.append(el('small','Примеры. Имена и личный текст зависят от настроек приватности.'));
    } else if(type==='winter'){
      const image=el('img');
      image.src='/assets/profile-themes/new-year-v1/night-photo.webp';
      image.alt='Оригинальное зимнее оформление темы «Новогодняя ночь»';
      image.loading='lazy';
      image.addEventListener('error',()=>image.remove(),{once:true});
      demo.append(image,el('small','Оригинальное оформление темы'));
    } else if(type==='chat'){
      demo.append(el('small','Совместный просмотр начался','rc-release-system'),el('span','Какой красивый фильм ♡','rc-release-bubble'));
      const typing=el('span','● ● ●  Печатает…','rc-release-typing');
      const toggle=button('Показать / скрыть индикатор','rc-notifications-action',()=>{
        typing.hidden=!typing.hidden;
        toggle.setAttribute('aria-pressed',String(!typing.hidden));
      });
      toggle.setAttribute('aria-pressed','true');
      demo.append(typing,toggle);
    } else if(type==='pause'){
      const pair=el('div',null,'rc-release-compare');
      for(const [label,shape] of [['До','pause'],['После','hand']]){
        const cell=el('div',null,'rc-release-demo-cell'),art=el('span',null,'rc-release-demo-icon');
        art.append(icon(shape));cell.append(el('small',label),art);pair.append(cell);
      }
      const result=el('small','Только демонстрация — не влияет на просмотр.');
      const control=button('Попробовать','rc-notifications-action',()=>{
        result.textContent='Демонстрация: просьба о паузе отправлена.';
      });
      demo.append(pair,control,result);
    } else if(type==='recovery'){
      const art=el('span',null,'rc-release-demo-icon');art.append(icon('lock'));
      const result=el('small','Без отправки реального запроса');
      demo.append(art,el('strong','Восстановление доступа'),button('Пример запроса','rc-notifications-action',()=>{
        result.textContent='Демонстрация: запрос ожидает подтверждения.';
      }),result);
    }
    return demo;
  }
  function releaseCard(release,latest,expanded){
    const detail=el('details',null,'rc-release-card');
    detail.open=expanded;
    const label=el('summary');
    label.append(el('strong','Версия '+release.version),el('small',dates.format(new Date(release.date+'T12:00:00'))+(latest?' · Актуальная версия':'')));
    detail.append(label);
    const body=el('div',null,'rc-release-content');
    body.append(el('h3',release.title),el('p',release.summary));
    for(const [heading,entries] of [['Новые возможности',release.features],['Визуальные улучшения',release.improvements],['Исправления ошибок',release.fixes]]){
      if(!entries.length)continue;
      const section=el('section',null,'rc-release-section');
      section.append(el('h4',heading));
      for(const entry of entries){
        if(typeof entry==='string'){section.append(el('p','✓ '+entry));continue;}
        const card=el('div',null,'rc-release-feature');
        card.append(el('strong',entry.title),el('p',entry.description));
        if(entry.demo)card.append(releaseDemo(entry.demo));
        section.append(card);
      }
      body.append(section);
    }
    body.append(el('p','С заботой о каждой детали ♡','rc-release-footer'));
    detail.append(body);return detail;
  }
  function resetReleaseView(){
    releaseTicket++;
    releasePanel.hidden=true;releasePanel.replaceChildren();
    controls.hidden=false;scroll.hidden=false;
    title.textContent='Уведомления';
    close.setAttribute('aria-label','Закрыть уведомления');
  }
  async function showReleases(version){
    if(!account||!dialog.open||fullscreen())return;
    const id=account,epoch=generation,ticket=++releaseTicket;
    title.textContent='Что нового';
    close.setAttribute('aria-label','Закрыть историю обновлений');
    controls.hidden=true;scroll.hidden=true;releasePanel.hidden=false;
    const back=button('← К уведомлениям','rc-notifications-action',()=>{
      resetReleaseView();title.focus({preventScroll:true});wake(0);
    });
    const body=el('div',null,'rc-release-history');
    body.append(el('p','Загружаем историю обновлений…'));
    releasePanel.replaceChildren(back,body);releasePanel.scrollTop=0;title.focus({preventScroll:true});
    try{
      const data=await api(base+'/releases');
      if(!current(id,epoch,data)||ticket!==releaseTicket||!dialog.open)return;
      const history=data.releases;
      const target=history.find(release=>release.version===version)||history[0];
      body.replaceChildren(...history.map((release,i)=>releaseCard(release,i===0,release===target)));
      if(target&&target!==history[0])body.children[history.indexOf(target)]?.scrollIntoView({block:'start'});
    }catch(error){
      if(!current(id,epoch)||ticket!==releaseTicket)return;
      if(error.status===401){setUser(null);return;}
      body.replaceChildren(el('p','Не удалось загрузить обновления.'),button('Повторить','rc-notifications-action',()=>showReleases(version)));
    }
  }
  function openUpdates(){
    if(!account||fullscreen())return;
    if(!dialog.open)open();
    showReleases();
  }

  function fullscreen() {
    return document.fullscreenElement||document.webkitFullscreenElement||
      document.querySelector('#playerShell.is-fullscreen')||document.getElementById('video')?.webkitDisplayingFullscreen;
  }

  function position() {
    if(!dialog.open)return;
    const viewport=window.visualViewport;
    const x=viewport?.offsetLeft||0,y=viewport?.offsetTop||0;
    const right=x+(viewport?.width||innerWidth),bottom=y+(viewport?.height||innerHeight);
    const padding=getComputedStyle(safeArea), anchor=bell.getBoundingClientRect();
    const leftEdge=x+Math.max(8,parseFloat(padding.paddingLeft));
    const rightEdge=right-Math.max(8,parseFloat(padding.paddingRight));
    const lowerEdge=bottom-Math.max(8,parseFloat(padding.paddingBottom));
    const topEdge=y+Math.max(8,parseFloat(padding.paddingTop));
    const width=Math.min(424,rightEdge-leftEdge);
    const preferred=Math.max(topEdge,anchor.bottom+8);
    const top=lowerEdge-preferred<224?topEdge:preferred;
    const left=Math.max(leftEdge,Math.min(anchor.right,rightEdge)-width);
    dialog.style.setProperty('--notifications-left',left+'px');
    dialog.style.setProperty('--notifications-top',top+'px');
    dialog.style.setProperty('--notifications-width',width+'px');
    dialog.style.setProperty('--notifications-height',Math.max(0,lowerEdge-top)+'px');
  }

  function open() {
    if(!account||fullscreen()||dialog.open)return;
    resetReleaseView();
    view='all';items=[];next=null;loaded=false;
    paint();setNotice('');
    dialog.showModal();
    bell.setAttribute('aria-expanded','true');
    position();
    wake(0);
  }

  // Animate only user-initiated dismissal. Forced fullscreen/account closes
  // keep their immediate native behavior.
  function dismiss(){
    if(!dialog.open||closingAnimation)return;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||typeof dialog.animate!=='function'){
      dialog.close();return;
    }
    const currentStyle=getComputedStyle(dialog);
    dialog.setAttribute('data-closing','');
    const animation=dialog.animate([
      {opacity:currentStyle.opacity,transform:currentStyle.transform==='none'?'translateY(0)':currentStyle.transform},
      {opacity:0,transform:'translateY(-4px)'}
    ],{duration:180,easing:'ease-in',fill:'forwards'});
    closingAnimation=animation;
    animation.finished.then(()=>{
      if(closingAnimation!==animation)return;
      if(dialog.open)dialog.close();
    },()=>{
      if(closingAnimation!==animation)return;
      closingAnimation=null;
      dialog.removeAttribute('data-closing');
    });
  }
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();dismiss();
  });

  // Keep the focus return, but only show a keyboard ring for keyboard dismissal.
  const resetBellRing=()=>bell.removeAttribute('data-pointer-return');
  dialog.addEventListener('pointerdown',()=>bell.setAttribute('data-pointer-return',''));
  dialog.addEventListener('keydown',resetBellRing);
  bell.addEventListener('blur',resetBellRing);
  bell.addEventListener('keydown',resetBellRing);
  dialog.addEventListener('close',()=>{
    const animation=closingAnimation;closingAnimation=null;animation?.cancel();
    dialog.removeAttribute('data-closing');
    revision++;
    resetReleaseView();
    bell.setAttribute('aria-expanded','false');
    if(account&&!fullscreen()&&!bell.hidden)bell.focus({preventScroll:true});
  });
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return;
    const rect=dialog.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dismiss();
  });
  function closeForFullscreen(){if(dialog.open&&fullscreen())dialog.close();}
  for(const event of ['fullscreenchange','webkitfullscreenchange','webkitbeginfullscreen']){
    document.addEventListener(event,closeForFullscreen,true);
  }
  window.addEventListener('cinema-presentation',closeForFullscreen);
  window.addEventListener('resize',position);
  for(const event of ['resize','scroll'])window.visualViewport?.addEventListener(event,position);

  function setView(value) {
    if(view===value)return;
    revision++;view=value;items=[];next=null;loaded=false;
    scroll.scrollTop=0;setNotice('');paint();wake(0);
  }

  function wake(delay=90,reset=true) {
    if(!account||suspended)return;
    if(reset)retries=0;
    if(inFlight){queued=true;return;}
    clearTimeout(timer);
    timer=setTimeout(refresh,delay);
  }

  function current(id,epoch,body) {
    return id===account && epoch===generation && (!body || body.accountId===id);
  }

  function applySummary(data) {
    updateBadge(data.unread);
    through=data.through;
    clockOffset=Date.parse(data.serverNow)-Date.now();
  }

  function firstPage() {
    return base+'?view='+view;
  }

  async function refresh() {
    const id=account,epoch=generation,ticket=++revision,opened=dialog.open;
    if(!id||suspended)return;
    inFlight=true;
    const controller=new AbortController();
    summaryRequest=controller;
    const deadline=setTimeout(()=>controller.abort(),16000);
    try {
      const data=await api(opened?firstPage():base+'/unread',{signal:controller.signal});
      if(!current(id,epoch,data)) {
        if(current(id,epoch))setUser(null);
        return;
      }
      if(ticket!==revision || opened!==dialog.open)return;
      applySummary(data);
      retries=0;
      if(opened) {
        items=data.items;next=data.next;loaded=true;
        paint();setNotice('');
      }
    } catch(error) {
      if(!current(id,epoch))return;
      if(error.status===401){setUser(null);return;}
      if(ticket===revision && dialog.open) {
        if(!loaded)state.hidden=true;
        setNotice('Не удалось обновить уведомления.',()=>wake(0));
      }
      if(ticket===revision && retries<2)wakeAfterFlight();
    } finally {
      clearTimeout(deadline);
      summaryRequest=null;
      inFlight=false;
      if(queued){queued=false;wake(90,false);}
    }
  }

  function wakeAfterFlight() {
    const delay=[1200,3500][retries++];
    clearTimeout(timer);
    timer=setTimeout(()=>wake(0,false),delay);
  }

  async function loadMore() {
    if(!next||paging||inFlight)return;
    const id=account,epoch=generation,ticket=revision;
    paging=true;more.disabled=true;
    try {
      const data=await api(firstPage()+'&before='+encodeURIComponent(next));
      if(!current(id,epoch,data)||ticket!==revision)return;
      const seen=new Set(items.map(item=>item.id));
      for(const item of data.items)if(!seen.has(item.id))items.push(item);
      next=data.next;
      applySummary(data);
      paint();setNotice('');
      (more.hidden?list.lastElementChild?.querySelector('a,button')||onlyUnread:more).focus({preventScroll:true});
    } catch(error) {
      if(current(id,epoch)&&error.status===401)setUser(null);
      else if(current(id,epoch)&&ticket===revision)setNotice('Не удалось загрузить историю.',loadMore);
    } finally {
      paging=false;more.disabled=false;
    }
  }

  async function mutate(path,values,repaint) {
    if(!account||mutating)return false;
    const id=account,epoch=generation;
    mutating=true;readAll.disabled=true;
    try {
      const data=await api(base+path,{method:'POST',body:{...values,accountId:id}});
      if(!current(id,epoch,data))return false;
      if(repaint)wake(0);
      return true;
    } catch(error) {
      if(current(id,epoch)&&[401,409].includes(error.status))setUser(null);
      else if(current(id,epoch))setNotice('Не удалось отметить уведомления.',()=>mutate(path,values,repaint));
      return false;
    } finally {
      mutating=false;readAll.disabled=!unread;
    }
  }

  function setUser(user) {
    const id=user?.id||null;
    if(id===account)return;
    account=id;generation++;revision++;clearTimeout(timer);
    summaryRequest?.abort();
    if(dialog.open)dialog.close();
    bell.hidden=!id;
    items=[];through='0';next=null;loaded=false;clockOffset=0;
    list.replaceChildren();setNotice('');updateBadge(0);
    settingsView?.reset();
    if(id){
      wake(0);
      if(location.pathname==='/'&&['?notifications=1','?updates=1'].includes(location.search)){
        const updates=location.search==='?updates=1';
        history.replaceState(null,'','/'+location.hash);
        queueMicrotask(()=>{if(account===id&&!document.querySelector('dialog[open]'))(updates?openUpdates:open)();});
      }
    }
  }

  function watchSocket(nextSocket) {
    const events=['connect','notifications-changed','direct-update','direct-unread','friends-update','achievements-changed'];
    if(socket===nextSocket)return;
    if(socket){
      for(const event of events)socket.off(event,onSocketChange);
      socket.off('notification-settings-changed',onSettingsChange);
      socket.off('disconnect',onDisconnect);
    }
    socket=nextSocket;
    for(const event of events)socket.on(event,onSocketChange);
    socket.on('notification-settings-changed',onSettingsChange);
    socket.on('disconnect',onDisconnect);
  }

  const onSocketChange=()=>wake();
  function onSettingsChange() {
    wake();
    settingsView?.refresh();
  }
  const onDisconnect=reason=>{if(reason==='io server disconnect')wake();};

  function settingsSection() {
    const node=el('details',null,'settings-section rc-notifications-settings');
    node.append(el('summary','Уведомления'));
    const fields=el('div'), message=el('p',null,'form-status');
    message.setAttribute('role','status');
    node.append(fields,message);
    const inputs=new Map();
    for(const [key,label] of Object.entries(labels)){
      const row=el('label',label,'privacy-row'), input=el('input');
      input.type='checkbox';
      input.disabled=true;
      input.addEventListener('change',()=>save(key,input));
      inputs.set(key,input);row.append(input);fields.append(row);
    }
    let pending=false,refreshPending=false,change=0,snapshot;
    function apply(settings){
      snapshot=settings;
      for(const [key,input] of inputs) {input.checked=settings[key];input.disabled=false;}
    }
    async function settingsRequest(method,settings) {
      if(!node.isConnected||!node.open||!account)return;
      const id=account,epoch=generation,ticket=++change;
      if(method==='PATCH'||!snapshot)message.textContent=method==='GET'?'Загрузка…':'';
      try{
        const data=await api(base+'/settings',method==='GET'?{}:{method,body:{settings,accountId:id}});
        if(!current(id,epoch,data)||ticket!==change||!node.isConnected)return;
        apply(data.settings);
        if(method==='PATCH')message.textContent='Сохранено';
      } catch(error){
        if(!current(id,epoch)||ticket!==change||!node.isConnected)return;
        if([401,409].includes(error.status)){setUser(null);return;}
        if(snapshot)apply(snapshot);
        message.replaceChildren(el('span','Не удалось обновить настройки. '),
          button('Повторить','rc-notifications-action',()=>method==='GET'?refresh():savePatch(settings)));
      }
    }
    async function savePatch(settings) {
      if(pending)return;
      pending=true;
      for(const input of inputs.values())input.disabled=true;
      try{await settingsRequest('PATCH',settings);}
      finally{pending=false;if(refreshPending){refreshPending=false;refresh();}}
    }
    const save=(key,input)=>savePatch({[key]:input.checked});
    const refresh=()=>{if(pending)refreshPending=true;else settingsRequest('GET');};
    node.addEventListener('toggle',()=>{if(node.open)refresh();});
    settingsView={refresh,reset(){
      change++;snapshot=null;message.textContent='';
      for(const input of inputs.values()){input.checked=false;input.disabled=true;}
    }};
    return node;
  }

  window.addEventListener('online',()=>wake(0));
  window.addEventListener('pageshow',event=>{suspended=false;if(event.persisted){wake(0);settingsView?.refresh();}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){wake(0);settingsView?.refresh();}});
  window.addEventListener('pagehide',event=>{
    // Never let an old document poll or apply a response after navigation.
    suspended=true;queued=false;clearTimeout(timer);
    generation++;revision++;
    summaryRequest?.abort();
    if(!event.persisted)return;
    if(dialog.open)dialog.close();
    items=[];through='0';next=null;loaded=false;
    list.replaceChildren();setNotice('');updateBadge(0);settingsView?.reset();
  });

  window.CinemaNotifications={setUser,watchSocket,settingsSection,closeForFullscreen,openUpdates};
})();
