(() => {
  const {el,api}=RC;
  const content=document.getElementById('cinemaContent');
  const menu=document.getElementById('cinemaMenu');
  menu.tabIndex=-1;
  const toggle=document.getElementById('cinemaMenuToggle');
  const scrim=document.getElementById('cinemaMenuScrim');
  const onCinema=document.body.classList.contains('cinema-page');

  const nav=menu.querySelector('nav');
  function group(id,title,list=el('ul',null,'cinema-menu-list')){
    const heading=el('h3',title,'cinema-nav-heading');
    heading.id='cinema-nav-'+id;
    list.setAttribute('aria-labelledby',heading.id);
    nav.append(heading,list);
    return list;
  }
  const cinema=group('cinema','Кинозал',nav.querySelector('ul'));
  const personal=group('personal','Личное');
  const system=group('system','Система');
  const entries=[
    {group:cinema,label:'Главная',href:'/',icon:'home',id:'cinemaLandingLink'},
    {group:cinema,label:'Мой профиль',href:'/profile',icon:'profile'},
    {group:cinema,label:'Друзья',href:'/friends',icon:'friends'},
    {group:cinema,label:'Сообщения',href:'/messages',icon:'send',id:'cinemaMessagesLink',badge:'directUnread'},
    {group:personal,label:'Отправить послание',panel:'send-wish',icon:'mail-plus',id:'wishOpen'},
    {group:personal,label:'Послания',panel:'wishInbox',icon:'book-heart',badge:'wishBadge'},
    {group:cinema,label:'Голосование за фильм',panel:'pollPanel',icon:'vote'},
    {group:cinema,label:'Кинорулетка',panel:'roulettePanel',icon:'roulette'},
    {group:cinema,label:'Наш список фильмов',panel:'watchlist',icon:'films'},
    {group:personal,label:'Достижения',href:'/achievements',icon:'trophy'}
  ];
  let allowedId=null,controlLink,invitationLink,controlDialog;
  function showControl(user) {
    if(user?.canControl===true)allowedId=user.id;
    if(!user||user.id!==allowedId){
      allowedId=null;
      invitationLink?.remove();
      controlLink?.remove();
      controlLink=null;
      controlDialog?.close();
      return;
    }
    if(controlLink)return;
    invitationLink=ownerItem('/invitations','Приглашения','envelope');
    personal.append(invitationLink);
    controlLink=ownerItem('/admin','Панель управления','shield');
    system.append(controlLink);
  }
  function ownerItem(path,label,symbol){
    const link=el('a',null,'cinema-nav-row');
    link.href=path;
    link.append(icon(symbol),el('span',label,'cinema-nav-label'));
    const item=el('li');
    item.append(link);
    // Keep the room document, socket, player and chat mounted on iOS too.
    if(onCinema||path==='/invitations')link.onclick=e=>{
      if(e.metaKey||e.ctrlKey||e.shiftKey)return;
      e.preventDefault();
      setOpen(false);
      const dialog=controlDialog=el('dialog'),frame=el('iframe');
      dialog.style.cssText='padding:0;border:0;background:#0b0c10;width:100%;height:100dvh;max-height:100%;max-width:100%;margin:auto';
      frame.title=label;
      frame.style.cssText='display:block;width:100%;height:100%;border:0';
      frame.src=path;
      frame.referrerPolicy='no-referrer';
      const leave=event=>{
        if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data==='close-control')dialog.close();
      };
      addEventListener('message',leave);
      dialog.onclose=()=>{removeEventListener('message',leave);dialog.remove();controlDialog=null;toggle.focus({preventScroll:true});};
      dialog.append(frame);
      document.body.append(dialog);
      dialog.showModal();
    };
    return item;
  }
  if('BroadcastChannel' in window)new BroadcastChannel('rc-session-change').onmessage=()=>showControl(null);
  addEventListener('pageshow',e=>{
    if(e.persisted&&allowedId){
      showControl(null);
      api('/api/auth/me').then(({user})=>showControl(user)).catch(()=>{});
    }
  });
  const icons={
    envelope:'M5 4.5h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3Zm-2.5 2L10 12a3.3 3.3 0 0 0 4 0l7.5-5.5',
    shield:'M12 2 3 6v6q0 6 9 10 9-4 9-10V6z M8 12l3 3 5-6',
    trophy:'M7 3h10v6a5 5 0 0 1-10 0V3ZM7 5H3v2a5 5 0 0 0 5 5m9-7h4v2a5 5 0 0 1-5 5m-4 2v5m-4 2h8m-6-2h4',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
    logout:'M10 4H5v16h5 M9 12h12 M16 7l5 5-5 5',
    home:'M3 10.5 12 3l9 7.5 M5 9.5V21h14V9.5 M10 21v-6h4v6',
    profile:'M15.2 8a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0ZM5 20v-1.5a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5V20',
    friends:'M14 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM4 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M17 5a3 3 0 0 1 0 6m3 4a4 4 0 0 1 2 4v1',
    vote:'M20.8 8.7a4.5 4.5 0 0 0-7.7-3.2L12 6.6l-1.1-1.1a4.5 4.5 0 0 0-6.4 6.4l7.5 7.5 7.5-7.5a4.5 4.5 0 0 0 1.3-3.2Z',
    roulette:'M3 6h2c5 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c1.4 0 2.5-.8 3.5-2.2m7-7.7C16.3 6.7 17.5 6 19 6h2m-3-3 3 3-3 3',
    films:'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 5v14M17 5v14M3 10h4m-4 4h4m10-4h4m-4 4h4'
  };

  /* Lucide SVG paths (https://github.com/lucide-icons/lucide/tree/main/icons)
     ISC License

     Copyright (c) 2026 Lucide Icons and Contributors

     Permission to use, copy, modify, and/or distribute this software for any
     purpose with or without fee is hereby granted, provided that the above
     copyright notice and this permission notice appear in all copies.

     THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
     WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
     MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
     ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
     WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
     ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR
     IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
  */
  const lucideIcons={
    send:{
      transform:'translate(.6 .6) scale(.95)',
      paths:[
        'M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z',
        'm21.854 2.147-10.94 10.939'
      ]
    },
    'mail-plus':{
      transform:'translate(.6 .6) scale(.95)',
      paths:[
        'M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8',
        'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7',
        'M19 16v6',
        'M16 19h6'
      ]
    },
    'book-heart':{
      transform:'translate(.6 .6) scale(.95)',
      paths:[
        'M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20',
        'M8.62 9.8A2.25 2.25 0 1 1 12 6.836a2.25 2.25 0 1 1 3.38 2.966l-2.626 2.856a.998.998 0 0 1-1.507 0z'
      ]
    }
  };

  function icon(name) {
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');
    const lucide=lucideIcons[name];
    const isMessage=name==='send';
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width',lucide?'1.6':'1.65');
    svg.setAttribute('stroke-linecap','round');
    svg.setAttribute('stroke-linejoin','round');
    const shape=lucide?.transform?document.createElementNS(ns,'g'):svg;
    if(shape!==svg){
      shape.setAttribute('transform',lucide.transform);
      svg.append(shape);
    }
    for(const data of lucide?.paths||[icons[name]]){
      const path=document.createElementNS(ns,'path');
      path.setAttribute('d',data);
      shape.append(path);
    }
    if(lucide){
      svg.setAttribute('class',isMessage?'message-icon':'wish-icon');
      svg.setAttribute('width','20');
      svg.setAttribute('height','20');
    }
    return svg;
  }

  const account=el('a',null,'cinema-menu-account');
  account.href='/profile';
  account.hidden=true;
  const avatar=el('span',null,'cinema-menu-avatar');
  avatar.setAttribute('aria-hidden','true');
  const identity=el('span',null,'cinema-menu-identity');
  const nickname=el('strong');
  const login=el('span',null,'cinema-menu-login');
  const presence=el('span',null,'connection-state');
  identity.append(nickname,login,presence);
  account.append(avatar,identity);
  const head=menu.querySelector('.cinema-menu-head');
  const scrollArea=el('div',null,'cinema-menu-scroll');
  scrollArea.append(account,head,nav);
  menu.append(scrollArea);

  const {normalize,keyFor,apply:paintTheme,createPageState}=CinemaAppearance;
  const onProfile=/^\/profile(?:\/|$)/.test(location.pathname);
  const pageState=createPageState(onProfile);
  let accountId=null;
  let ownThemeKey=null;
  let revision=0;
  let ownerReady=false;
  let restoring=false;

  function paintPage() {
    if(onProfile && accountId && !ownerReady){
      paintTheme(CinemaAppearance.defaultTheme);
      CinemaAppearance.pending();
    } else CinemaAppearance.reveal(pageState.effective());
    updateMenuTheme();
  }

  async function refreshAppearance() {
    if(!accountId||restoring)return;
    const request=++revision;
    try {
      const {user}=await api('/api/auth/me');
      if(request!==revision)return;
      if(!user || user.id!==accountId){
        setUser(null);
        location.reload();
        return;
      }
      const changed=ownThemeKey!==(user.themeKey??user.theme);
      ownThemeKey=user.themeKey??user.theme;
      pageState.setAccount(user);
      paintPage();
      window.CinemaAchievementNotice?.setUser(user);
    window.CinemaPwa?.setUser(user);
    window.CinemaNotifications?.setUser(user);
      if(changed)window.dispatchEvent(new CustomEvent('cinema-appearance',{detail:{userId:user.id,theme:normalize(user.theme),themeKey:ownThemeKey}}));
    } catch { /* Keep only the current authenticated account palette while disconnected. */ }
  }
  window.addEventListener('storage',event=>{
    if(accountId && event.key===keyFor(accountId))refreshAppearance();
  });
  // The page controller revalidates the actual account and owner on BFCache restore.
  window.addEventListener('pagehide',event=>{
    if(!event.persisted)return;
    restoring=true;revision++;ownerReady=false;
    setOpen(false);
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
    CinemaAppearance.pending();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshAppearance()});

  function updateMenuTheme() {
    const theme=pageState.effective();
    menu.dataset.theme=theme==='none'?'':theme;
    // Both approved themes share the drawer layout. No theme-specific pinned rail.
    if(menu.classList.contains('is-pinned')){
      menu.classList.remove('is-pinned');
      document.body.classList.remove('cinema-menu-pinned');
      setOpen(false);
    }
  }

  function setProfileTheme(theme) {
    pageState.setOwner(theme);
    ownerReady=Boolean(accountId);
    paintPage();
  }

  function setUser(user,{invalidateOwner=false}={}) {
    restoring=false;revision++;
    if(onProfile&&invalidateOwner)ownerReady=false;
    const next=user?.id||null;
    if(next!==accountId || !next){
      ownerReady=false;
      delete document.body.dataset.profileTheme;
      document.body.classList.remove('profile-themed','profile-kitty');
    }
    const changedAccount=accountId!==next;
    accountId=next;
    if(changedAccount){
      let savedRoom=null;
      try {if(accountId)savedRoom=sessionStorage.getItem('remediumCinemaRoom:'+accountId);}catch{}
      setRoom(/^[\w-]{3,80}$/.test(savedRoom||'')?savedRoom:null);
      refreshId++;setUnread(0);
    }
    ownThemeKey=user?.themeKey??user?.theme??null;
    pageState.setAccount(user);
    if(user&&onProfile&&(!location.pathname.split('/')[2]||location.pathname.split('/')[2]===user.id))CinemaAppearance.prepare(user.theme);
    paintPage();
    window.CinemaReturnWelcome?.setUser(user);
    window.CinemaAchievementNotice?.setUser(user);
    window.CinemaPwa?.setUser(user);
    window.CinemaNotifications?.setUser(user);
    showControl(user);
    account.hidden=!user;
    const name=user?.nickname||'';
    nickname.textContent=name;
    login.textContent=user?'@'+user.login:'';
    const initial=name.slice(0,1).toUpperCase()||'✦';
    avatar.textContent=initial;
    if(user?.avatar){
      const image=el('img');
      image.alt='';image.decoding='async';
      image.src=user.avatar;
      image.onerror=()=>{if(avatar.contains(image))avatar.textContent=initial};
      avatar.replaceChildren(image);
    }
  }

  const visibilityKeys=new Map([['pollPanel','poll'],['roulettePanel','roulette'],['watchlist','watchlist']]);
  let visibility=null,visibilityRequest=0,retry;
  function sectionVisible(id){
    const key=visibilityKeys.get(id);
    return !key||visibility?.[key]===true;
  }
  async function syncVisibility(){
    clearTimeout(retry);
    const ticket=++visibilityRequest;
    try{
      const data=await api('/api/section-visibility');
      if(ticket!==visibilityRequest)return;
      if(![...visibilityKeys.values()].every(key=>typeof data[key]==='boolean'))throw Error();
      visibility=data;
      for(const id of visibilityKeys.keys()){
        const item=document.getElementById('nav-'+id).parentElement;
        const hidden=!sectionVisible(id);
        if(hidden&&item.contains(document.activeElement))menu.focus({preventScroll:true});
        item.hidden=hidden;
      }
      window.dispatchEvent(new Event('cinema-visibility'));
    }catch{
      if(ticket===visibilityRequest)retry=setTimeout(syncVisibility,15000);
    }
  }
  for(const entry of entries) {
    const row=el(entry.id==='wishOpen'?'button':'a',null,'cinema-nav-row');
    if(row.tagName==='A') row.href=entry.href||(onCinema?'':'/')+'#'+entry.panel;
    else row.type='button';
    if(entry.id||entry.panel) row.id=entry.id||'nav-'+entry.panel;
    if(entry.panel && (onCinema || entry.id==='wishOpen')) {
      const panelId=entry.panel==='send-wish'?'wishCompose':entry.panel;
      row.dataset.openPanel=panelId;
      row.setAttribute('aria-controls',panelId);
      row.setAttribute('aria-haspopup','dialog');
      row.setAttribute('aria-expanded','false');
    }
    if(entry.href==='/achievements')row.addEventListener('click',()=>setOpen(false));
    row.title=entry.label;
    row.append(icon(entry.icon),el('span',entry.label,'cinema-nav-label'));
    const showsFilmCount=entry.panel==='watchlist'&&onCinema;
    if(entry.badge||showsFilmCount) {
      const count=el('span',null,showsFilmCount?'cinema-nav-count':'unread');
      count.id=entry.badge||'watchCount';
      count.hidden=!showsFilmCount;
      row.append(count);
    }
    const item=el('li');
    item.hidden=visibilityKeys.has(entry.panel);
    item.append(row);
    entry.group.append(item);
  }

  const updatesItem=el('li'),updatesButton=el('button',null,'cinema-nav-row');
  updatesButton.type='button';
  updatesButton.setAttribute('aria-haspopup','dialog');
  updatesButton.setAttribute('aria-controls','rcNotifications');
  updatesButton.append(icon('films'),el('span','Что нового','cinema-nav-label'));
  updatesButton.addEventListener('click',()=>{setOpen(false);window.CinemaNotifications?.openUpdates();});
  updatesItem.append(updatesButton);system.append(updatesItem);

  syncVisibility();
  window.addEventListener('pageshow',e=>{if(e.persisted)syncVisibility();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncVisibility();});
  const logoutGroup=el('div',null,'cinema-menu-logout');
  if(window.CinemaPwa&&!CinemaPwa.standalone()){
    const install=el('button',null,'cinema-nav-row');
    install.type='button';
    install.append(icon('download'),el('span','Установить приложение','cinema-nav-label'));
    install.addEventListener('click',()=>{setOpen(false);CinemaPwa.install(toggle);});
    logoutGroup.append(install);
    window.addEventListener('appinstalled',()=>install.remove(),{once:true});
  }
  const logout=el('button',null,'cinema-nav-row');
  logout.type='button';
  logout.append(icon('logout'),el('span','Выход','cinema-nav-label'));
  const logoutError=el('p');
  logoutError.setAttribute('role','alert');
  logoutError.hidden=true;
  logoutGroup.append(logout,logoutError);
  scrollArea.append(logoutGroup);
  logout.onclick=async()=>{
    logout.disabled=true;
    logoutError.hidden=true;
    try {
      await api('/api/auth/logout',{method:'POST'});
    } catch(error) {
      if(error.status!==401) {
        logoutError.textContent='Не удалось выйти. Попробуй ещё раз.';
        logoutError.hidden=false;
        logout.disabled=false;
        return;
      }
    }
    window.CinemaNav.setRoom(null);
    setUser(null);
    location.replace('/');
  };

  function setRoom(id) {
    const roomUrl=id?'/?room='+encodeURIComponent(id):'/';
    const base=onCinema?'':roomUrl;
    if(location.pathname.replace(/\/$/,'')==='/achievements'){
      document.getElementById('cinemaLandingLink').href=roomUrl;
      document.querySelector('.social-brand').href=roomUrl;
    }
    for(const entry of entries) {
      if(entry.panel) {
        const row=document.getElementById(entry.id||'nav-'+entry.panel);
        if(row.tagName==='A') row.href=base+'#'+entry.panel;
        else if(!onCinema && entry.id==='wishOpen') row.dataset.room=id||'';
      }
    }
  }

  // Keep the focus return, but avoid a keyboard ring after a pointer dismissal.
  const resetRing = () => toggle.removeAttribute('data-pointer-return');
  document.addEventListener('pointerdown', event => {
    toggle.toggleAttribute('data-pointer-return',
      isOpen() || toggle.contains(event.target) ||
      !!document.querySelector('.cinema-tool[open]') || !!controlDialog?.open);
  }, true);
  document.addEventListener('keydown', resetRing, true);
  toggle.addEventListener('blur', resetRing);

  function isOpen() { return menu.classList.contains('is-open'); }
  function setOpen(open,restoreFocus=false) {
    menu.classList.toggle('is-open',open);
    document.documentElement.classList.toggle('cinema-menu-open',open);
    document.body.classList.toggle('cinema-menu-open',open);
    menu.inert=!open && !menu.classList.contains('is-pinned');
    toggle.setAttribute('aria-expanded',String(open));
    toggle.setAttribute('aria-label',open?'Закрыть меню':'Меню кинозала');
    scrim.hidden=!open;
    content.inert=open;
    if(open) {
      menu.setAttribute('role','dialog');
      menu.setAttribute('aria-modal','true');
      menu.focus({preventScroll:true});
    } else {
      menu.removeAttribute('role');
      menu.removeAttribute('aria-modal');
      if(restoreFocus) toggle.focus({preventScroll:true});
    }
  }

  function show(visible) {
    setOpen(false);
    menu.hidden=toggle.hidden=!visible;
    if(!visible)setUser(null);
    updateMenuTheme();
  }

  toggle.onclick=()=>setOpen(!isOpen(),true);
  scrim.onclick=()=>setOpen(false,true);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape' && isOpen()) setOpen(false,true);
  });
  menu.addEventListener('keydown',event=>{
    if(event.key!=='Tab' || scrim.hidden) return;
    const controls=menu.querySelectorAll('a[href]:not([hidden]),button:not([disabled])');
    const first=controls[0],last=controls[controls.length-1];
    if((event.shiftKey && (document.activeElement===first||document.activeElement===menu))||(!event.shiftKey && document.activeElement===last)) {
      event.preventDefault();
      (event.shiftKey?last:first).focus();
    }
  });
  const route=location.pathname.replace(/\/$/,'')||'/';
  for(const row of nav.querySelectorAll('a[href]')) {
    if(row.dataset.openPanel || row.hash) continue;
    if((row.pathname==='/' ? onCinema && row.id==='cinemaLandingLink' : row.pathname===route) ||
      (row.pathname==='/profile' && /^\/profile(?:\/|$)/.test(route)) ||
      (row.pathname==='/messages' && /^\/messages(?:\/|$)/.test(route))) row.setAttribute('aria-current','page');
  }

  function setUnreadBadge(node,count) {
    node.hidden=!count;
    node.textContent=count>99?'99+':count?'+'+count:'';
    if(count) node.setAttribute('aria-label','Непрочитанных: '+count);
    else node.removeAttribute('aria-label');
  }

  const unread=document.getElementById('directUnread');
  const menuUnread=document.getElementById('cinemaMenuUnread');
  let observedSocket,disposeUnreadSocket;
  let refreshId=0;
  function setUnread(count) {
    setUnreadBadge(unread,count);
    setUnreadBadge(menuUnread,count);
    if(count) toggle.setAttribute('aria-describedby',menuUnread.id);
    else toggle.removeAttribute('aria-describedby');
  }
  async function refreshUnread() {
    const id=++refreshId;
    try {
      const {unread:total}=await api('/api/dialogs/unread');
      if(id===refreshId && accountId) setUnread(Number(total)||0);
    } catch(error) {
      if(id===refreshId && error.status===401) setUnread(0);
    }
  }
  function watchUnread(socket) {
    if(observedSocket===socket)return;
    disposeUnreadSocket?.();
    window.CinemaAchievementNotice?.watchSocket(socket);
    window.CinemaNotifications?.watchSocket(socket);
    observedSocket=socket;
    function updatePresence() {
      if(observedSocket!==socket)return;
      presence.classList.toggle('is-online',socket.connected);
      presence.textContent=socket.connected?'В сети':'Не в сети';
    }
    updatePresence();
    const refresh=()=>{if(observedSocket===socket) refreshUnread()};
    const syncTheme=()=>{if(observedSocket===socket)refreshAppearance()};
    let firstConnect=true;
    const syncOnConnect=()=>{if(firstConnect){firstConnect=false;return;}syncTheme();};
    const listeners=[['section-visibility-changed',syncVisibility],['connect',syncVisibility],['connect',updatePresence],['disconnect',updatePresence],['connect',syncOnConnect],['appearance-changed',syncTheme],['connect',refresh],['direct-update',refresh],['direct-unread',refresh]];
    for(const [event,fn] of listeners)socket.on(event,fn);
    disposeUnreadSocket=()=>{for(const [event,fn] of listeners)socket.off(event,fn);};
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden && observedSocket?.connected) refreshUnread()});
  window.addEventListener('pageshow',event=>{
    if(event.persisted && observedSocket?.connected) refreshUnread();
  });

  window.CinemaNav={
    sectionVisible,visibilityReady:()=>visibility!==null,
    show,setOpen,setUser,setProfileTheme,watchUnread,setUnreadBadge,messageIcon:()=>icon('send'),
    setRoom(id) {
      setRoom(id);
      try {
        if(accountId){
          const key='remediumCinemaRoom:'+accountId;
          if(id) sessionStorage.setItem(key,id);else sessionStorage.removeItem(key);
        }
      } catch {}
    },
    clearUnread() { refreshId++; setUnread(0); }
  };
})();
