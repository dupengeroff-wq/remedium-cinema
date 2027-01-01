(() => {
  const {el,button,link,field,api,date,duration,codesPanel}=RC;
  const main=document.getElementById('socialMain');
  const modal=document.getElementById('socialDialog');
  const detail=document.getElementById('socialDialogContent');
  const segment=location.pathname.split('/').filter(Boolean);
  const options=new URLSearchParams(location.search);
  const localProfile=location.pathname==='/profile'&&['','?cards=1'].includes(location.search);
  let walletPage=segment[0]==='profile'&&!segment[1]&&options.get('cards')==='1';
  // Only the two canonical views share a document. Friend profiles, edit
  // links and modified clicks retain the normal document navigation.
  let changeProfileView,walletStyles;
  function loadWalletStyles(){
    return walletStyles??=new Promise((resolve,reject)=>{
      const css=el('link');
      css.rel='stylesheet';css.href='/wallet.css?v=171';
      css.onload=()=>resolve();
      css.onerror=()=>{
        css.remove();walletStyles=null;
        reject(Error('Не удалось загрузить оформление карт.'));
      };
      document.head.append(css);
    });
  }
  if(localProfile){
    main.addEventListener('click',event=>{
      const a=event.target.closest('a.profile-wallet-link,a.wallet-back');
      if(!a||!changeProfileView||!viewer||event.defaultPrevented||event.button||
          event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
      event.preventDefault();
      const next=a.classList.contains('profile-wallet-link');
      if(next===walletPage)return;
      if(next)history.pushState({fromOwnProfile:true},'',a.href);
      else if(history.state?.fromOwnProfile){history.back();return;}
      else history.replaceState(null,'',a.href);
      changeProfileView(next);
    });
    window.addEventListener('popstate',()=>{
      const next=location.search==='?cards=1';
      if(next!==walletPage){
        if(viewer&&changeProfileView)changeProfileView(next);
        else walletPage=next;
      }
    });
  }
  let viewer;
  let socket;
  let reconnect;
  let accountGeneration=0;
  let directRefresh;
  let refreshDialogList;
  let friendRefresh;
  let disposeDirectory;
  let disposeCollection;
  let profileId;
  let displayedProfile=null;
  window.addEventListener('cinema-appearance',event=>{
    const change=event.detail;
    if(!viewer || change.userId!==viewer.id)return;
    viewer.theme=change.theme;
    viewer.themeKey=change.themeKey;
    if(walletPage)applyProfileTheme(change.theme);
    // A preference update for the visitor must never change another owner's page.
    if(!displayedProfile || displayedProfile.person.id!==viewer.id)return;
    displayedProfile.theme=change.theme;
    displayedProfile.themeKey=change.themeKey;
    applyProfileTheme(displayedProfile.theme);
    const frame=main.querySelector('.profile-avatar-frame');
    if(frame)fillProfileAvatar(frame,displayedProfile.person,displayedProfile.theme);
    for(const choice of detail.querySelectorAll('.profile-theme-card')){
      const selected=choice.dataset.theme===displayedProfile.theme;
      choice.setAttribute('aria-pressed',String(selected));
      const marker=choice.querySelector('.profile-theme-marker');
      marker.replaceChildren();
      if(selected)marker.append(icon('check'),el('span','Выбрана'));
    }
  });
  let cancelCoverSearch;
  let openProfileHistory;
  let profileRender=0;

  const navigation=document.getElementById('socialNav');
  if(segment[0]==='messages'&&!segment[1]){
    const previous=document.referrer?new URL(document.referrer):null;
    const previousPage=previous?.pathname;
    const canReturn=previous?.origin===location.origin && (
      previousPage==='/' || previousPage==='/index.html' ||
      /^\/(profile|friends)(\/|$)/.test(previousPage) ||
      (segment[1] && previousPage==='/messages')
    );
    const back=canReturn?previousPage+previous.search:(segment[1]?'/messages':'/');
    navigation.dataset.backLabel='← Назад';
    navigation.append(link(navigation.dataset.backLabel,back,'social-back'));
  }

  const empty=text=>el('p',text,'social-note');
  const profileThemes=CinemaAppearance.choices;
  const sharedVideoPrefix='Видео из кинозала\n';
  function sharedVideoUrl(body) {
    if (!body.startsWith(sharedVideoPrefix)) return null;
    try {
      const url=new URL(body.slice(sharedVideoPrefix.length));
      if (['https:','http:'].includes(url.protocol) && !url.username && !url.password) return url;
    } catch {}
    return null;
  }
  const iconPaths={
    plus:'M12 4v16M4 12h16',
    wallet:'M20 9V7a2 2 0 0 0-2-2H5a2 2 0 0 1 0-4h12v4M3 3v15a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-3M21 9h-5a3 3 0 0 0 0 6h5zM16 12h.2',
    search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
    chat:'M21 11.5a9 8.5 0 0 1-9 8.5 10 10 0 0 1-4-.85L3 21l1.55-4.8A8.2 8.2 0 0 1 3 11.5a9 8.5 0 0 1 18 0ZM8 11.5h.1m3.9 0h.1m3.9 0h.1',
    more:'M12 5h.01M12 12h.01M12 19h.01',
    back:'m14 5-7 7 7 7',
    pen:'M13 5H5v15h15v-8M11 13l1-4 8-8 3 3-8 8-4 1Z',
    filmstrip:'M4 3h16v18H4zM8 3v18M16 3v18M4 8h4m-4 8h4m8-8h4m-4 8h4',
    cross:'m6 6 12 12M18 6 6 18',
    copy:'M8 8h12v13H8zM16 5V3H4v13h1',
    king:'M3 7l5 4 4-7 4 7 5-4-2 11H5L3 7zm2.5 14h13 M12 2v3 M10.5 3.5h3',
    queen:'M3 8l4 5 2-7 3 5 3-5 2 7 4-5-2.5 10h-13L3 8zm3 13h12 M11 3l1-1 1 1-1 1z',
    clock:'M12 7v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
    film:'M4 8h16v12H4zM4 8l-1-4 16-2 1 6M8 3l2 4m3-4 2 4',
    calendar:'M4 6h16v15H4zM8 3v5m8-5v5M4 11h16',
    people:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
    edit:'M14 5l5 5M4 20l1.1-5L16.5 3.6a2 2 0 0 1 2.8 0l1.1 1.1a2 2 0 0 1 0 2.8L9 19Z',
    brush:'M11.6 11.8C14.7 7.7 18.5 3.4 21 2.1c.8-.4 1.3.2.9 1.1-1.2 2.9-4.4 7.8-7.5 11.2Z M10.3 13.8c-2.3-.7-4.3.7-4.9 3.2-.4 1.8-1.4 3.3-3.4 3.9 4.3 1.4 8.9.6 10.1-2.2.7-1.7.1-3.4-1.8-4.9Z',
    settings:'M 18.652 9.245 L 18.867 9.835 L 21.101 9.646 L 21.211 10.126 L 21.211 13.874 L 21.101 14.354 L 18.867 14.165 L 18.652 14.755 L 18.386 15.325 L 20.099 16.771 L 19.839 17.188 L 17.188 19.839 L 16.771 20.099 L 15.325 18.386 L 14.755 18.652 L 14.165 18.867 L 14.354 21.101 L 13.874 21.211 L 10.126 21.211 L 9.646 21.101 L 9.835 18.867 L 9.245 18.652 L 8.675 18.386 L 7.229 20.099 L 6.812 19.839 L 4.161 17.188 L 3.901 16.771 L 5.614 15.325 L 5.348 14.755 L 5.133 14.165 L 2.899 14.354 L 2.789 13.874 L 2.789 10.126 L 2.899 9.646 L 5.133 9.835 L 5.348 9.245 L 5.614 8.675 L 3.901 7.229 L 4.161 6.812 L 6.812 4.161 L 7.229 3.901 L 8.675 5.614 L 9.245 5.348 L 9.835 5.133 L 9.646 2.899 L 10.126 2.789 L 13.874 2.789 L 14.354 2.899 L 14.165 5.133 L 14.755 5.348 L 15.325 5.614 L 16.771 3.901 L 17.188 4.161 L 19.839 6.812 L 20.099 7.229 L 18.386 8.675 Z M 15.5 12 A 3.5 3.5 0 1 1 8.5 12 A 3.5 3.5 0 1 1 15.5 12',
    bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4',
    bow:'M9 9.5 4.8 6.8A2.4 2.4 0 0 0 1 8.8v6.4a2.4 2.4 0 0 0 3.8 2L9 14.5m6-5 4.2-2.7a2.4 2.4 0 0 1 3.8 2v6.4a2.4 2.4 0 0 1-3.8 2L15 14.5M9 12a3 3 0 1 1 6 0 3 3 0 0 1-6 0Z',
    heart:'M12 20.5 3.8 12.3a4.8 4.8 0 0 1 6.8-6.8L12 7l1.4-1.5a4.8 4.8 0 0 1 6.8 6.8Z',
    check:'m5 12 4 4L19 6',
    trash:'M4 7h16m-10 4v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3',
    userPlus:'M14 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM3 21v-2a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v2M20 8v6m-3-3h6',
    lock:'M7 11V7a5 5 0 0 1 10 0v4M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 16v2',
    star:'M12 3 15 9l6.5 1-4.75 4.6L18 21l-6-3.1L6 21l1.25-6.4L2.5 10 9 9Z',
    chevron:'m9 6 6 6-6 6'
  };
  function icon(name) {
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('class','social-icon');
    svg.setAttribute('aria-hidden','true');
    const path=document.createElementNS(ns,'path');
    path.setAttribute('d',iconPaths[name]);
    path.setAttribute('fill','none');
    // All profile controls use the same clean outline treatment and inherit their color.
    path.setAttribute('stroke','currentColor');
    path.setAttribute('stroke-width','1.65');
    path.setAttribute('stroke-linecap','round');
    path.setAttribute('stroke-linejoin','round');
    svg.append(path);
    return svg;
  }
  function panel(title,cls='') {
    const node=el('section',null,('social-panel '+cls).trim());
    if(title) node.append(el('h2',title));
    return node;
  }
  // Keep the social page and its socket in place while composing a room wish.
  function setupWishComposer() {
    const trigger=document.getElementById('wishOpen');
    const panel=document.getElementById('wishCompose');
    const form=document.getElementById('wishForm');
    const text=document.getElementById('wishText');
    const status=document.getElementById('wishStatus');
    const submit=document.getElementById('wishSubmit');
    const notice=document.getElementById('wishNotice');
    let pending,noticeTimer,generation,room;

    function reset() {
      pending?.disconnect();
      pending=null;
      submit.disabled=false;
      form.reset();
      status.textContent='';
      trigger.setAttribute('aria-expanded','false');
    }
    trigger.addEventListener('click',()=>{
      if(!viewer || panel.open)return;
      CinemaNav.setOpen(false,true);
      reset();
      generation=accountGeneration;
      room=trigger.dataset.room;
      panel.showModal();
      form.scrollTop=0;
      trigger.setAttribute('aria-expanded','true');
    });
    for(const button of panel.querySelectorAll('[data-close-panel]')){
      button.onclick=()=>panel.close();
    }
    panel.addEventListener('click',event=>{
      if(event.target!==panel)return;
      const r=panel.getBoundingClientRect();
      if(event.clientX<r.left || event.clientX>=r.right ||
         event.clientY<r.top || event.clientY>=r.bottom)panel.close();
    });
    panel.addEventListener('close',()=>{if(!panel.open)reset()});
    window.addEventListener('pagehide',()=>{
      if(panel.open)panel.close();
      reset();
    });

    form.onsubmit=async event=>{
      event.preventDefault();
      const value=text.value.trim();
      if(!value || pending || !panel.open)return;
      if(!viewer || generation!==accountGeneration)return panel.close();
      // Join only on submit. Never move the page's long-lived socket into a room.
      const channel=io({forceNew:true,reconnection:false,timeout:10000,auth:{accountId:viewer.id}});
      pending=channel;
      const active=()=>panel.open && pending===channel && generation===accountGeneration;
      submit.disabled=true;
      status.textContent='Отправляем послание…';
      try {
        const joined=await channel.timeout(12000).emitWithAck('join',room?{room}:{});
        if(!active())return;
        if(!joined?.ok || !channel.connected){
          status.textContent=joined?.error||'Не удалось подключиться к комнате';
          return;
        }
        const result=await channel.timeout(7000).emitWithAck('wish',value);
        if(!active())return;
        if(!result?.ok){
          status.textContent=result?.error||'Не удалось отправить послание';
          return;
        }
        if(text.value.trim()!==value){
          status.textContent='Послание отправлено ✧';
          return;
        }
        panel.close();
        notice.textContent='Послание отправлено ✧';
        notice.hidden=false;
        clearTimeout(noticeTimer);
        noticeTimer=setTimeout(()=>{notice.hidden=true},3200);
      }catch{
        if(active())status.textContent='Не удалось подтвердить отправку. Проверь соединение.';
      }finally{
        channel.disconnect();
        if(pending===channel){pending=null;submit.disabled=false;}
      }
    };
  }
  setupWishComposer();

  let suspendedProfileTools=null;
  function suspendProfileTools() {
    if(suspendedProfileTools) return;
    const tools=main.querySelector('.profile-view .profile-tools');
    if(!tools?.isConnected) return;
    suspendedProfileTools={node:tools,parent:tools.parentNode,nextSibling:tools.nextSibling};
    if(tools.contains(document.activeElement)){
      suspendedProfileTools.trigger=document.activeElement;
      suspendedProfileTools.owner=displayedProfile?.person.id;
    }
    tools.remove();
  }
  function restoreProfileTools() {
    const saved=suspendedProfileTools;
    if(!saved) return;
    suspendedProfileTools=null;
    if(!saved.node.isConnected && saved.parent.isConnected){
      const before=saved.nextSibling?.parentNode===saved.parent?saved.nextSibling:null;
      saved.parent.insertBefore(saved.node,before);
    }
    if(!saved.trigger || document.querySelector('dialog[open]'))return;
    if(document.activeElement!==document.body && !modal.contains(document.activeElement))return;
    if(saved.owner!==displayedProfile?.person.id)return;
    // Saving the profile may already have rendered a fresh toolbar.
    const selector=saved.trigger.matches('.profile-theme-toggle')?'.profile-theme-toggle':'.profile-settings-action';
    const trigger=saved.trigger.isConnected?saved.trigger:main.querySelector(selector);
    trigger?.focus({preventScroll:true});
  }
  // Engines without overlay transitions remove a closed dialog from the
  // top layer immediately. Finish only manual, animated profile dismissals.
  let profileExit=null;
  function cancelProfileExit(){
    if(!profileExit)return;
    const animation=profileExit;
    profileExit=null;
    modal.inert=false;
    animation.cancel();
  }
  function dismissProfile(event){
    if(profileExit){event.preventDefault();return;}
    if(!modal.open || !event.cancelable || CSS.supports('overlay:auto') ||
       !detail.querySelector('.account-settings,.profile-theme-picker') ||
       typeof modal.animate!=='function' || matchMedia('(prefers-reduced-motion: reduce)').matches ||
       CinemaAppearance.quality()==='light')return;
    const style=getComputedStyle(modal);
    if(Number(style.opacity)===0)return;
    const animation=modal.animate([
      {opacity:style.opacity,transform:style.transform},
      {opacity:0,transform:'translateY(6px)'}
    ],{duration:180,easing:'cubic-bezier(.22,.8,.2,1)',fill:'forwards'});
    event.preventDefault();
    profileExit=animation;
    modal.inert=true;
    const finish=()=>{
      if(profileExit!==animation)return;
      if(modal.open)modal.close();
      cancelProfileExit();
    };
    animation.finished.then(finish,finish);
  }
  modal.addEventListener('cancel',dismissProfile);
  modal.querySelector('form[method="dialog"]').addEventListener('submit',dismissProfile);
  function showModal(title,content,{suspendProfileTools:hideProfileTools=false}={}) {
    cancelProfileExit();
    cancelCoverSearch?.();
    cancelCoverSearch=null;
    const heading=el('h2',title);
    heading.id='socialDialogTitle';
    // Focus the dialog title, not its first button (the close control).
    // This prevents a distracting focus ring from appearing on the close button
    // every time the settings dialog is opened, while preserving keyboard focus
    // indicators when the user tabs to an actual control.
    heading.tabIndex=-1;
    heading.autofocus=true;
    if(hideProfileTools) suspendProfileTools();
    detail.replaceChildren(heading,content);
    modal.scrollTop=0;
    if(!modal.open) modal.showModal();
    heading.focus({preventScroll:true});
  }
  modal.addEventListener('close',()=>{
    if(modal.open) return;
    cancelProfileExit();
    cancelCoverSearch?.();
    cancelCoverSearch=null;
    detail.querySelectorAll('input[type=password]').forEach(input=>{input.value='';});
    restoreProfileTools();
  });
  function failure(error,node=main) {
    if(error.status===401){
      accountGeneration++;profileRender++;
      reconnect?.suspend();
      displayedProfile=null;viewer=null;
      const previous=socket;socket=null;previous?.disconnect();
      disposeCollection?.();disposeCollection=null;
      disposeDirectory?.();disposeDirectory=null;
      directRefresh=refreshDialogList=friendRefresh=null;
      if(modal.open)modal.close();
      document.body.classList.remove('profile-page');
      applyProfileTheme('none');
      CinemaNav.show(false);
      CinemaNav.clearUnread();
      const form=panel('Войди в REMEDIUM CINEMA','social-auth');
      main.replaceChildren(form);
      RC.mount(form,start);
      return;
    }
    if(!displayedProfile && document.documentElement.hasAttribute('data-appearance-pending'))CinemaAppearance.reveal(CinemaAppearance.defaultTheme);
    node.replaceChildren(empty(error.message||'Действие не удалось.'));
    if(node===main)node.append(button('Повторить',initAccount));
  }
  function run(node,work,after) {
    return async ()=>{
      node.disabled=true;
      try { const result=await work(); if(after) await after(result); }
      catch(error){ showModal('Действие не выполнено',empty(error.message)); }
      finally { node.disabled=false; }
    };
  }
  function action(label,work,after) {
    const b=button(label);
    b.onclick=run(b,work,after);
    return b;
  }
  function avatar(person,large=false) {
    const node=el('span',null,'social-avatar'+(large?' large':''));
    if(person.avatar) {
      const image=el('img');
      image.alt='';image.decoding='async';if(!large)image.loading='lazy';
      image.src=person.avatar;
      image.onerror=()=>{node.replaceChildren(document.createTextNode(person.nickname.slice(0,1).toUpperCase()||'✦'))};
      node.append(image);
    } else node.textContent=person.nickname.slice(0,1).toUpperCase()||'✦';
    return node;
  }
  const profileLink=(person,label=person.nickname)=>link(label,'/profile/'+person.id,'');
  function personRow(person,tools=[]) {
    const row=el('div',null,'person-row');
    const desc=el('div',null,'grow');
    desc.append(profileLink(person),el('div','@'+person.login,'muted'));
    const photo=profileLink(person,'');
    photo.setAttribute('aria-label','Профиль '+person.nickname);
    photo.append(avatar(person));
    row.append(photo,desc);
    if(tools.length) {
      const controls=el('div',null,'row-actions');
      controls.append(...tools);
      row.append(controls);
    }
    return row;
  }

  const statLabels={seconds:'Время просмотра',films:'Фильмы',sessions:'Сеансы',days:'Дни просмотра',
    last:'Последний просмотр',shared_count:'Совместные сеансы',first:'Первый просмотр'};
  const statIcons={seconds:'clock',films:'film',sessions:'film',days:'calendar',last:'clock',shared_count:'people',first:'calendar'};
  const jointLabels={...statLabels,seconds:'Вместе',sessions:'Совместные сеансы'};
  const jointIcons={...statIcons,sessions:'people'};
  function stats(values,labels=statLabels,icons=statIcons) {
    const grid=el('div',null,'stat-grid');
    for(const [key,value] of Object.entries(values)){
      if(!labels[key])continue;
      const card=el('div',null,'stat');
      const formatted=key==='seconds'?duration(value).replace(/ (ч|мин|с)(?= |$)/g,'\u00a0$1')
        :['first','last'].includes(key)?date(value):String(value);
      const info=el('div',null,'grow');
      info.append(el('strong',formatted),el('span',labels[key]));
      card.append(icon(icons[key]),info);
      grid.append(card);
    }
    return grid;
  }

  function profileStats(values,joint=false) {
    const featured=joint?['seconds','films','sessions']:['seconds','films','sessions','days'];
    const primary={},secondary={};
    for(const [key,value] of Object.entries(values)){
      const group=featured.includes(key)?primary:secondary;
      group[key]=value;
    }
    const labels=joint?jointLabels:statLabels;
    const icons=joint?jointIcons:statIcons;
    if(!Object.keys(primary).length)return stats(values,labels,icons);
    const content=el('div',null,'profile-stat-group');
    content.append(stats(primary,labels,icons));
    if(Object.keys(secondary).length){
      const more=el('details',null,'profile-more-stats');
      more.append(el('summary','Другие показатели'),stats(secondary,labels,icons));
      content.append(more);
    }
    return content;
  }

  function profileBow(className) {
    const bow=el('span',null,className);
    bow.setAttribute('aria-hidden','true');
    bow.append(icon('bow'),el('span',null,'profile-theme-glyph'));
    return bow;
  }

  function profileHeading(title) {
    const heading=el('h2',title);
    heading.append(profileBow('profile-heading-ribbon'));
    return heading;
  }

  function applyProfileTheme(theme) {
    const selected=CinemaAppearance.normalize(theme);
    document.body.dataset.profileTheme=selected;
    CinemaNav.setProfileTheme(selected);
    document.body.classList.toggle('profile-themed',selected!=='none' && selected!=='zero-two' && selected!=='coraline');
    document.body.classList.toggle('profile-kitty',selected==='hello-kitty-pink');
  }

  function fillProfileAvatar(frame,person,theme) {
    // Theme portraits are presentation-only; never overwrite a stored personal avatar.
    const source=theme==='coraline'
      ? {...person,avatar:'/assets/profile-themes/coraline-avatar.webp'}
      : theme==='zero-two' && !person.avatar && person.zeroTwoThemeAvatar
        ? {...person,avatar:person.zeroTwoThemeAvatar}
        : person;
    frame.replaceChildren(avatar(source,true));
  }

  function showThemePicker(data,trigger) {
    const picker=el('div',null,'profile-theme-picker');
    const grid=el('div',null,'profile-theme-grid');
    const status=el('p',null,'form-status');
    status.setAttribute('role','status');
    const qualityLabel=el('label','Облегчённые эффекты на этом устройстве','glass-quality-option');
    const qualityToggle=el('input');qualityToggle.type='checkbox';qualityToggle.checked=CinemaAppearance.quality()==='light';
    qualityToggle.onchange=()=>CinemaAppearance.setGlassQuality(qualityToggle.checked?'light':'full');
    qualityLabel.append(qualityToggle);
    const tabs=el('div',null,'rc-appearance-tabs');
    const themes=el('div',null,'rc-theme-pane');
    themes.append(el('p','Выберите тему для своего профиля','profile-theme-description'),grid,status,qualityLabel);
    const badges=badgeSettings(data);
    const themeTab=button('Темы',()=>switchTab(false));
    const badgeTab=button('Значки',()=>switchTab(true));
    function switchTab(showBadges){
      if(saving)return;
      themes.hidden=showBadges;badges.hidden=!showBadges;
      themeTab.setAttribute('aria-pressed',String(!showBadges));
      badgeTab.setAttribute('aria-pressed',String(showBadges));
    }
    tabs.append(themeTab,badgeTab);picker.append(tabs,themes,badges);
    let saving=false;
    const choices=Object.entries(profileThemes).map(([theme,label])=>{
      const chosen=theme===(data.theme||'none');
      const option=button('',()=>save(theme));
      option.className='profile-theme-card';
      option.dataset.theme=theme;
      option.setAttribute('aria-pressed',String(chosen));
      const sample=el('span',null,'profile-theme-sample');
      sample.setAttribute('aria-hidden','true');
      sample.append(el('span',null,'profile-theme-glyph'));
      const marker=el('span',null,'profile-theme-marker');
      if(chosen) marker.append(icon('check'),el('span','Выбрана'));
      option.append(sample,el('strong',label),marker);
      return option;
    });

    async function save(theme) {
      if(saving) return;
      if(theme===(data.themeKey??data.theme??'none')){modal.close();return}
      saving=true;
      trigger.disabled=true;
      choices.forEach(choice=>choice.disabled=true);
      status.textContent='Сохраняем…';
      try {
        const ownerId=data.person.id;
        const saved=await api('/api/profile/theme',{method:'PATCH',body:{theme,userId:ownerId}});
        if(viewer?.id!==ownerId || displayedProfile!==data)return;
        data.theme=saved.theme;
        data.themeKey=saved.themeKey;
        viewer.theme=saved.theme;
        viewer.themeKey=saved.themeKey;
        CinemaNav.setUser(viewer);
        applyProfileTheme(saved.theme);
        const frame=main.querySelector('.profile-avatar-frame');
        if(frame) fillProfileAvatar(frame,data.person,saved.theme);
        if(modal.open&&picker.isConnected) modal.close();
      } catch(error) {
        status.textContent=historyRequestError(error);
      } finally {
        saving=false;
        trigger.disabled=false;
        choices.forEach(choice=>choice.disabled=false);
        if(!modal.open&&trigger.isConnected) trigger.focus({preventScroll:true});
      }
    }

    grid.addEventListener('keydown',event=>{
      const index=choices.indexOf(event.target);
      if(index<0)return;
      const target={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:choices.length-1}[event.key];
      if(target===undefined)return;
      event.preventDefault();
      choices[Math.max(0,Math.min(choices.length-1,target))].focus();
    });
    grid.append(...choices);
    switchTab(false);
    showModal('Оформление профиля',picker,{suspendProfileTools:true});
    const selected=choices.find(choice=>choice.getAttribute('aria-pressed')==='true');
    if(selected){
      grid.scrollLeft=selected.offsetLeft-(grid.clientWidth-selected.offsetWidth)/2;
      selected.focus({preventScroll:true});
    }
  }

  modal.addEventListener('click',event=>{
    if(event.target!==modal||!detail.querySelector('.profile-theme-picker')) return;
    const rect=modal.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom){
      dismissProfile(event);
      if(!event.defaultPrevented)modal.close();
    }
  });

  function displayMovieTitle(item) {
    const title=item.movie_title?.trim();
    return title&&!/^(?:youtube|vk видео|rutube|видео)$/i.test(title)?title:'';
  }

  function posterSource(key) {
    if(typeof key!=='string')return null;
    if(/^posters\/[a-z0-9-]+\.webp$/i.test(key))return '/'+key;
    try {
      const url=new URL(key);
      if(url.protocol==='https:'&&!url.username&&!url.password)return url.href;
    } catch {}
    return null;
  }

  function historyPoster(item,lazy=false) {
    const poster=el('div','✦','history-poster');
    const source=posterSource(item.poster_key);
    if(source){
      const img=el('img');
      img.alt='';
      img.loading=lazy?'lazy':'eager';img.decoding='async';
      img.referrerPolicy='no-referrer';
      img.src=source;
      img.onerror=()=>{poster.textContent='✦'};
      poster.replaceChildren(img);
    }
    poster.setAttribute('aria-hidden','true');
    return poster;
  }

  function personalCatalogCover(name) {
    try{
      const items=JSON.parse(localStorage.getItem('remediumCinemaPersonalWatchV1'));
      const key=name.toLocaleLowerCase('ru');
      const match=Array.isArray(items)&&items.find(entry=>typeof entry?.name==='string'&&entry.name.trim().toLocaleLowerCase('ru')===key&&posterSource(entry.poster));
      return match?{title:match.name,poster_key:match.poster}:null;
    }catch{return null}
  }

  function coverEditor(item,options,back) {
    const editor=el('div',null,'history-cover-editor');
    const status=el('p',null,'form-status');
    status.setAttribute('role','status');
    const results=el('div',null,'history-list');
    const initialTitle=displayMovieTitle(item);
    const title=field('Название фильма','title',{value:initialTitle,maxLength:120,required:true});
    const searchForm=el('form',null,'history-cover-form');
    const search=el('button','Найти фильм','btn');
    search.type='submit';
    searchForm.append(title.group,search);
    const manualForm=el('form',null,'history-cover-form');
    const initialAddress=item.custom_poster_url?.startsWith('https://')?item.custom_poster_url:'';
    const address=field('HTTPS-ссылка на обложку','poster',{type:'url',maxLength:1200,value:initialAddress});
    const saveManual=el('button','Сохранить обложку по ссылке','btn');
    saveManual.type='submit';
    manualForm.append(address.group,saveManual);
    const base='/api/watch-history/'+item.id;
    let saving=false;
    let searchRequest;
    const isOpen=()=>modal.open&&editor.isConnected;

    async function save(values,control) {
      if(saving)return;
      saving=true;
      control.disabled=true;
      status.textContent='Сохраняем…';
      let saved=false;
      try{
        await api(base+'/cover',{method:'PATCH',body:{revision:item.poster_revision??null,...values}});
        saved=true;
        await renderProfile(editor);
      }catch(error){
        if(isOpen()) status.textContent=saved?'Изменения сохранены. Не удалось обновить историю.':historyRequestError(error);
      }finally{
        saving=false;
        control.disabled=false;
      }
    }

    function filmRow(film,control) {
      const row=el('div',null,'history-row');
      const info=el('div',null,'grow');
      info.append(el('strong',film.title+(film.release_year?' ('+film.release_year+')':'')),control);
      row.append(historyPoster(film),info);
      return row;
    }

    function showFilms(films) {
      results.replaceChildren(...films.map(film=>filmRow(film,button('Выбрать',()=>{
        const confirm=button('Подтвердить фильм',()=>{
          const values=film.id?{filmId:film.id,title:title.input.value.trim()}:{poster:film.poster_key,title:film.title};
          save(values,confirm);
        },true);
        results.replaceChildren(filmRow(film,confirm),button('Назад к результатам',()=>showFilms(films)));
      }))));
    }

    searchForm.onsubmit=async event=>{
      event.preventDefault();
      const name=title.input.value.trim();
      if(name.length<2){status.textContent='Введи название фильма.';return}
      searchRequest?.abort();
      const request=new AbortController();
      searchRequest=request;
      search.disabled=true;
      status.textContent='Ищем фильм…';
      results.replaceChildren();
      const custom=personalCatalogCover(name);
      try {
        const signal=AbortSignal.any([request.signal,AbortSignal.timeout(18000)]);
        const {films}=await api(base+'/cover-search?title='+encodeURIComponent(name),{signal});
        if(request!==searchRequest||!isOpen())return;
        const candidates=custom?[custom,...films.filter(film=>film.poster_key!==custom.poster_key)]:films;
        showFilms(candidates);
        status.textContent=candidates.length?'':options.searchAvailable
          ?'Обложки не найдены.'
          :'В каталоге сайта обложка не найдена. Можно указать ссылку вручную.';
      }catch(error){
        if(request===searchRequest&&!request.signal.aborted&&isOpen()){
          if(custom)showFilms([custom]);
          status.textContent=historyRequestError(error);
        }
      }finally{
        if(request===searchRequest){
          searchRequest=null;
          search.disabled=false;
        }
      }
    };
    let searchTimer;
    title.input.addEventListener('input',()=>{
      clearTimeout(searchTimer);searchRequest?.abort();results.replaceChildren();
      if(title.input.value.trim().length>=2)searchTimer=setTimeout(()=>{if(isOpen())searchForm.requestSubmit();},650);
    });
    manualForm.onsubmit=event=>{
      event.preventDefault();
      const values={};
      const name=title.input.value.trim();
      const poster=address.input.value.trim();
      if(name&&name!==initialTitle) values.title=name;
      if(poster!==initialAddress||(!values.title&&!poster&&item.custom_poster_url)) values.poster=poster;
      if(!Object.keys(values).length){status.textContent='Укажи новое название или ссылку на обложку.';return}
      save(values,saveManual);
    };
    editor.append(button('Назад к истории',back),searchForm,results,manualForm,status);
    showModal('Обложка фильма',editor,{suspendProfileTools:true});
    cancelCoverSearch=()=>{clearTimeout(searchTimer);searchRequest?.abort();};
    title.input.focus();
  }

  function historyRequestError(error) {
    return error.name==='TimeoutError'?'Сервер не ответил вовремя. Попробуй снова.':error.message;
  }

  function confirmWatchDeletion(item,back) {
    const content=el('div',null,'history-delete-confirm');
    const actions=el('div',null,'history-delete-actions');
    const status=el('p',null,'form-status');
    status.setAttribute('role','status');
    let deleting=false,deleted=false;
    const confirm=button('Удалить',async ()=>{
      if(deleting)return;
      deleting=true;
      confirm.disabled=true;
      status.textContent=deleted?'Обновляем историю…':'Удаляем просмотр…';
      try{
        if(!deleted){
          await api('/api/watch-history/'+item.id,{method:'DELETE'});
          deleted=true;
        }
        await renderProfile(content);
      }catch(error){
        if(modal.open&&content.isConnected){
          status.textContent=deleted?'Просмотр удалён. Не удалось обновить историю.':historyRequestError(error);
          if(deleted)confirm.textContent='Обновить список';
        }
      }finally{
        deleting=false;
        confirm.disabled=false;
      }
    },true);
    actions.append(button('Отмена',back),confirm);
    content.append(el('p','Вы действительно хотите удалить эту запись из истории просмотров?'),actions,status);
    showModal('Удалить просмотр?',content);
    actions.firstElementChild.focus();
  }

  // Refresh only visible history blocks, through the same privacy-checked route
  // that supplied them. An open cover editor keeps its draft and original revision.
  function createHistoryReadBatch(fetcher) {
    const requests=new Map();
    // This map lives for one dispatch only. Never share a result across a later
    // event, account generation, or explicit user action.
    return path=>{
      if(!requests.has(path))requests.set(path,Promise.resolve().then(()=>fetcher(path)));
      return requests.get(path);
    };
  }
  function profileHistoryPath(id,query,offset=0,filters={},own=false){
    const params=new URLSearchParams(query);
    params.set('historyOnly','1');
    if(offset>0)params.set('offset',String(offset));
    if(filters.beforeWatch)params.set('beforeWatch',filters.beforeWatch);
    if(filters.q)params.set('q',filters.q);
    if(filters.status&&filters.status!=='all')params.set('status',filters.status);
    if(own&&filters.rated&&filters.rated!=='all')params.set('rated',filters.rated);
    return '/api/profiles/'+id+'?'+params;
  }
  function latestStoredMessage(stored){
    let latest=null,lastId=0n;
    for(const message of stored.values()){
      const id=BigInt(message.id);
      if(!latest||id>lastId){latest=message;lastId=id}
    }
    return latest;
  }
  function bindHistoryUpdates(node,items,load,draw) {
    node.classList.add('live-watch-history');
    let generation=0;
    node.addEventListener('watch-history-refresh',async event=>{
      if(event.detail?.id && !items.some(item=>item.id===event.detail.id))return;
      const account=accountGeneration;
      const request=++generation;
      try{
        const value=await load(event.detail?.read||api);
        if(account!==accountGeneration||request!==generation||!node.isConnected)return;
        items=value.history||[];
        draw(items,value);
      }catch(error){
        if(account===accountGeneration&&request===generation&&node.isConnected&&[401,403,404].includes(error.status))draw([]);
      }
    });
  }

  function refreshVisibleHistory(id=null) {
    const account=accountGeneration;
    const read=createHistoryReadBatch(path=>account===accountGeneration&&viewer?api(path):Promise.reject(new Error('Account changed')));
    for(const node of document.querySelectorAll('.live-watch-history')){
      const dialog=node.closest('dialog');
      if(dialog&&!dialog.open)continue;
      node.dispatchEvent(new CustomEvent('watch-history-refresh',{detail:{id,read}}));
    }
  }

  if(segment[0]==='profile'){
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden&&socket?.connected)refreshVisibleHistory();
    });
  }

  const decimalRating=value=>Number(value).toLocaleString('ru-RU',{maximumFractionDigits:1});
  function ratingBadge(item){
    return item.rating?.score==null?'Оценить фильм':decimalRating(item.rating.score)+' / 10 · Изменить оценку';
  }
  function ratingEditor(item,back) {
    const ownerId=viewer?.id;
    const content=el('div',null,'rating-editor');
    content.append(el('strong',displayMovieTitle(item)||'Без названия','rating-film-title'));
    content.append(el('p','Одна личная оценка на фильм. Повторные просмотры не создают новую оценку.','social-note'));
    let score=item.rating?.score??null;
    const scale=el('div',null,'rating-scale');scale.setAttribute('role','group');scale.setAttribute('aria-label','Оценка от 1 до 10');
    const value=el('p',score===null?'Выбери оценку':decimalRating(score)+' / 10','rating-value');value.setAttribute('aria-live','polite');
    const choices=[];
    for(let i=1;i<=10;i++){
      const choice=button(String(i),()=>{score=i;draw()});
      choice.setAttribute('aria-label',i+' из 10');choices.push(choice);scale.append(choice);
    }
    const share=el('input');share.type='checkbox';share.checked=item.rating?.shareWithPartners===true;
    const shareLabel=el('label',null,'rating-opt-in');shareLabel.append(share,el('span','Показывать совместную оценку с теми, с кем смотрели этот фильм'));
    const note=el('p','Только если оба поделились оценкой и настройки приватности разрешают историю и совместную статистику. По умолчанию оценка личная.','social-note');
    const status=el('p',null,'form-status');status.setAttribute('role','status');
    const actions=el('div',null,'rating-actions');
    let saving=false;
    function draw(){
      for(let i=0;i<choices.length;i++)choices[i].setAttribute('aria-pressed',String(score===i+1));
      value.textContent=score===null?'Без оценки':decimalRating(score)+' / 10';
      save.disabled=score===null||saving;share.disabled=score===null||saving;
    }
    const save=button('Сохранить оценку',()=>submit(score),true);
    const clear=button('Снять оценку',()=>submit(null));
    async function submit(next){
      if(saving||!viewer||viewer.id!==ownerId||!modal.open||!content.isConnected)return;
      saving=true;draw();clear.disabled=true;for(const b of choices)b.disabled=true;
      status.textContent='Сохраняем…';
      let persisted=false;
      try{
        await api('/api/watch-history/'+item.id+'/rating',{method:'PUT',body:{userId:ownerId,score:next,shareWithPartners:next!==null&&share.checked}});
        persisted=true;
        if(viewer?.id!==ownerId||!content.isConnected)return;
        await renderProfile(content);
      }catch(error){
        if(content.isConnected&&viewer?.id===ownerId)status.textContent=persisted?'Оценка сохранена. Не удалось обновить историю.':historyRequestError(error);
      }finally{saving=false;draw();clear.disabled=false;for(const b of choices)b.disabled=false}
    }
    actions.append(button('Назад',back));
    if(item.rating?.score!=null)actions.append(clear);
    actions.append(save);
    content.append(value,scale,shareLabel,note,actions,status);
    draw();showModal('Оценка фильма',content);
    choices[(score??1)-1]?.focus();
  }

  function ratingSummaryBlock(summary,shared=false){
    const box=el('div',null,'rating-summary');
    box.setAttribute('aria-label',shared?'Совместные оценки':'Личные оценки');
    const rated=Number(summary?.rated)||0;
    if(shared){
      const heading=el('div',null,'shared-heading');
      heading.append(icon('star'),el('strong','Совместные оценки'),el('strong',String(rated)));
      const caption=rated&&summary.average!=null
        ? decimalRating(summary.average)+' / 10 — средняя оценка'
        : 'Пока нет фильмов, оценённых обоими';
      box.append(heading,el('div',caption,'muted'));
      return box;
    }
    box.append(el('span','Оценки фильмов','rating-summary-label'));
    const values=el('div',null,'rating-summary-values');
    values.append(el('strong',rated?String(rated):'0'),el('span','из '+(Number(summary?.films)||0)+' доступных для оценки'));
    if(rated&&summary.average!=null)values.append(el('strong',decimalRating(summary.average)+' / 10'),el('span','средняя оценка'));
    else values.append(el('span','Пока нет оценок'));
    box.append(values);
    return box;
  }

  function sharedHistoryView(value,loadHistory,companion,sessions){
    const content=el('div',null,'history-list profile-history-details shared-sessions');
    if(companion){
      const card=profileLink(companion,'');
      card.className='person-row shared-profile-card';
      const info=el('div',null,'grow');
      info.append(el('strong',companion.nickname),el('div','Перейти в профиль','muted'));
      card.append(avatar(companion),info,icon('chevron'));
      content.append(card);
    }
    const heading=el('div',null,'shared-heading');
    const count=el('span');
    heading.append(el('strong','История сеансов'),count);
    let summary;
    function update(data){
      const shown=data.history?.length||0;
      // The shared history endpoint returns at most 50 rows.
      count.textContent=shown===50&&sessions>shown?'Показано '+shown+' из '+sessions:String(shown);
      const ratings=data.pairRatingSummary;
      summary?.remove();
      if(ratings){
        summary=ratingSummaryBlock(ratings,true);
        heading.before(summary);
      }
    }
    content.append(heading,historyList(value.history,null,loadHistory,update,true));
    update(value);
    return content;
  }

  function filmDetails(item,actions=null,back=null){
    const title=displayMovieTitle(item)||'Без названия';
    const content=el('div',null,'film-details');
    const poster=historyPoster(item);poster.classList.add('film-details-poster');
    const info=el('div',null,'film-details-info');
    const meta=el('p',item.release_year?String(item.release_year):'Год неизвестен','film-details-meta');
    const overview=el('p','Загружаем сведения о фильме…','film-details-overview');
    overview.setAttribute('role','status');
    const state={completed:'Завершён',interrupted:'Прерван',running:'Идёт'}[item.status];
    info.append(meta,el('h3','Описание'),overview,el('p',[state,'Учтено: '+duration(item.credited_seconds)].filter(Boolean).join(' · '),'muted'));
    const controls=el('div',null,'film-details-actions');
    if(actions&&item.can_edit_cover)controls.append(button('Изменить обложку',()=>actions.edit(item)));
    if(back)controls.append(button('Назад к истории',back));
    info.append(controls);content.append(poster,info);showModal(title,content);
    if(title==='Без названия'){overview.textContent='Укажи название фильма, чтобы найти описание.';return;}
    function renderFilm(film){
      if(!film)return;
      meta.textContent=[film.year||item.release_year,...(film.genres||[]),film.runtime?duration(film.runtime*60):null].filter(Boolean).join(' · ')||'Сведения недоступны';
      overview.textContent=film.overview||'Описание на русском языке пока недоступно.';
      if(!item.poster_key&&film.poster_key){
        const replacement=historyPoster(film);
        replacement.classList.add('film-details-poster');
        poster.replaceWith(replacement);
      }
    }
    renderFilm(item.film);
    if(item.film?.overview&&item.film.runtime&&item.film.year&&item.film.genres?.length)return;
    api('/api/film-details?title='+encodeURIComponent(title)+(item.release_year?'&year='+encodeURIComponent(item.release_year):''))
      .then(({film})=>{
        if(!content.isConnected)return;
        if(film)renderFilm(film);
        else if(!item.film)overview.textContent='Не удалось однозначно определить фильм. Уточни название или год.';
      }).catch(()=>{if(content.isConnected&&!item.film)overview.textContent='Сведения о фильме временно недоступны.';});
  }

  function historyList(items,actions=null,load=null,onUpdate=null,shared=false) {
    const list=el('div',null,'history-list');
    if(!items.length) list.append(empty('Пока нет просмотров.'));
    for(const item of items) {
      const row=el('div',null,'history-row');
      const info=el('div',null,'grow');
      const source={youtube:'YouTube',vk:'VK Видео',rutube:'Rutube',video:'MP4 / WebM'}[item.media_type];
      const state={running:'Идёт',interrupted:'Прерван',completed:'Завершён'}[item.status];
      const year=item.release_year?' ('+item.release_year+')':'';
      const title=el('strong',(displayMovieTitle(item)||'Без названия')+year);
      info.append(title);
      const controls=el('div',null,'history-item-actions');
      if(actions&&(item.can_edit_cover||item.credited_seconds===0)){
        const label=item.poster_key?'Заменить обложку':'Добавить обложку';
        const edit=button('',()=>actions.edit(item));
        edit.classList.add('history-cover-edit');
        edit.setAttribute('aria-label',label);
        edit.title=label;
        edit.append(icon('edit'));
        const remove=button('',()=>actions.remove(item));
        remove.classList.add('history-cover-edit','history-delete-button');
        remove.setAttribute('aria-label','Удалить просмотр');
        remove.title='Удалить просмотр';
        remove.append(icon('trash'));
        if(item.can_edit_cover)controls.append(edit);
        controls.append(remove);
      }
      if(item.started_at)info.append(el('div','С '+date(item.started_at),'muted'));
      if(item.ended_at)info.append(el('div','До '+date(item.ended_at),'muted'));
      if(shared){
        const meta=el('div',null,'shared-meta muted');
        meta.append(el('span',[source,duration(item.credited_seconds)].filter(Boolean).join(' · ')));
        if(state)meta.append(el('span',state,'shared-state '+item.status));
        info.append(meta);
      }else{
        const meta=el('div',null,'history-meta muted');
        const length=el('span',duration(item.credited_seconds));
        length.prepend(icon('clock'));
        if(source)meta.append(el('span',source));
        meta.append(length);
        if(state)meta.append(el('span',state,'history-state '+item.status));
        info.append(meta);
      }
      if(item.participants?.length){
        const together=el('div','Смотрели вместе: '+item.participants.map(p=>p.nickname).join(', '),'history-companions');
        together.prepend(icon('people'));
        info.append(together);
      }
      if(actions?.rate&&item.canRate){
        const rate=button(ratingBadge(item),()=>actions.rate(item));rate.classList.add('rating-history-button');
        rate.setAttribute('aria-haspopup','dialog');
        if(item.rating?.score!=null){
          rate.setAttribute('aria-label',ratingBadge(item));
          rate.replaceChildren(el('span',decimalRating(item.rating.score)+' / 10 · Изменить','short-rating'),
            el('span',ratingBadge(item),'full-rating'));
        }
        rate.prepend(icon('star'));
        controls.prepend(rate);
      }else if(actions?.rate&&item.rating?.score!=null){
        info.append(el('span','Личная оценка: '+decimalRating(item.rating.score)+' / 10','rating-history-badge'));
      }
      if(item.pairRating){
        info.append(el('span','Вместе: '+decimalRating(item.pairRating.average)+' / 10 · Ты '+item.pairRating.own+' · Партнёр '+item.pairRating.partner,'rating-history-badge'));
      }
      const posterButton=button('',()=>{const previous=detail.lastElementChild;const heading=detail.firstElementChild?.textContent||'История просмотров';filmDetails(item,actions,()=>showModal(heading,previous));});
      posterButton.classList.add('film-poster-button');posterButton.setAttribute('aria-label','О фильме: '+(displayMovieTitle(item)||'Без названия'));posterButton.append(historyPoster(item));
      row.append(posterButton,info);
      if(controls.childElementCount)row.append(controls);
      list.append(row);
    }
    if(load)bindHistoryUpdates(list,items,load,(rows,value)=>{
      list.replaceChildren(...historyList(rows,actions,null,null,shared).children);
      if(value)onUpdate?.(value);else onUpdate?.({});
    });
    return list;
  }

  function paginatedHistory(items,loadPage,actions,initial={}) {
    const content=el('div',null,'history-list profile-history-details personal-history');
    const filter=el('form',null,'history-filter');
    const search=el('input');search.className='field';search.type='search';search.maxLength=120;search.placeholder='По сохранённому названию';search.setAttribute('aria-label','Поиск фильма по сохранённому названию');
    const select=(label,choices)=>{
      const node=el('select');node.className='field';node.setAttribute('aria-label',label);
      for(const [key,caption] of choices){const opt=el('option',caption);opt.value=key;node.append(opt)}return node;
    };
    const status=select('Статус просмотра',[['all','Все сеансы'],['completed','Завершённые'],['interrupted','Прерванные'],['running','Текущие']]);
    const rated=actions?.rate?select('Наличие оценки',[['all','Все оценки'],['rated','Оценённые'],['unrated','Без оценки']]):null;
    const submit=el('button','Найти','btn primary');submit.type='submit';
    const searchBox=el('div',null,'history-search');
    searchBox.append(icon('search'),search);
    filter.append(searchBox,status);if(rated)filter.append(rated);filter.append(submit);
    const result=el('div',null,'history-filter-results');const notice=el('p',null,'form-status');notice.setAttribute('role','status');
    content.append(filter,notice,result);
    let generation=0,busy=false;
    let current={q:initial.q||'',status:initial.status||'all',rated:initial.rated||'all'};
    search.value=current.q;status.value=current.status;if(rated)rated.value=current.rated;
    function draw(rows,filters){
      result.replaceChildren();let offset=rows.length;
      const appendPage=(page,start)=>result.append(historyList(page,actions,read=>loadPage(start,filters,read)));
      if(rows.length)appendPage(rows,0);else result.append(empty(filters.q||filters.rated!=='all'||filters.status!=='all'?'Нет просмотров по фильтрам.':'Пока нет просмотров.'));
      if(offset===50){
        const more=button('Показать ещё');
        more.onclick=async()=>{
          if(more.disabled)return;more.disabled=true;
          try{const {history}=await loadPage(offset,filters);
            if(!more.isConnected)return;
            if(history?.length){const start=offset;offset+=history.length;result.insertBefore(historyList(history,actions,read=>loadPage(start,filters,read)),more)}
            if(history?.length!==50)more.remove();
          }catch(error){if(more.isConnected)notice.textContent=historyRequestError(error)}
          finally{more.disabled=false}
        };result.append(more);
      }
    }
    async function apply(){
      const request=++generation;busy=true;submit.disabled=true;notice.textContent='Ищем…';
      const filters={q:search.value.trim(),status:status.value,rated:rated?.value||'all'};
      try{const data=await loadPage(0,filters);
        if(request!==generation||!content.isConnected)return;
        current=filters;draw(data.history||[],filters);notice.textContent='';
      }catch(error){if(request===generation&&content.isConnected)notice.textContent=historyRequestError(error)}
      finally{if(request===generation){busy=false;submit.disabled=false}}
    }
    filter.onsubmit=event=>{event.preventDefault();if(!busy)apply()};
    if(current.q||current.status!=='all'||current.rated!=='all')queueMicrotask(apply);
    else draw(items,current);
    return content;
  }

  function profileHistory(items,loadPage,options,reopen) {
    const section=el('section',null,'profile-section');
    const title=profileHeading('История просмотров');
    const header=el('div',null,'profile-history-heading');
    const back=()=>openProfileHistory?.();
    const actions=options?{
      edit:item=>coverEditor(item,options,back),
      remove:item=>confirmWatchDeletion(item,back),
      rate:item=>ratingEditor(item,back)
    }:null;
    const showHistory=(filters={})=>{
      showModal('История просмотров',paginatedHistory(items,loadPage,actions,filters));
    };
    openProfileHistory=showHistory;
    if(!items.length){
      section.append(title,empty('Пока нет просмотров.'));
      if(reopen)showHistory();
      return section;
    }
    const all=button('Все',showHistory);
    all.setAttribute('aria-haspopup','dialog');
    all.setAttribute('aria-label','Вся история просмотров');
    all.append(icon('chevron'));
    header.append(title,all);
    const gallery=el('div',null,'profile-history-gallery');
    function makeTile(item,index){
      const label=displayMovieTitle(item)||'Обложка просмотра';
      const tile=button('',()=>filmDetails(item,actions));
      tile.className='profile-history-tile';
      tile.append(historyPoster(item,index>=4));
      const caption=el('div',null,'stage5-history-caption');
      caption.append(el('strong',label),el('span',duration(item.credited_seconds),'muted'));
      if(options&&item.rating?.score!=null)caption.append(el('span','Оценка '+decimalRating(item.rating.score)+' / 10','rating-history-badge'));
      tile.append(caption);
      tile.setAttribute('aria-haspopup','dialog');
      tile.setAttribute('aria-label','О фильме: '+label);
      return tile;
    }
    // The full-history dialog owns its own filters and offset. The strip
    // appends pages independently, so a swipe never replaces earlier tiles.
    const pageSize=50,account=accountGeneration;
    const listed=[];
    let more=false,loading=false,revision=0;
    const nextPage=(start,read)=>loadPage(0,{beforeWatch:listed[start-1].id},read);
    function drawPage(start,rows){
      const previous=listed.slice(start,start+pageSize);
      if(start===0)items=rows;
      if(previous.length && JSON.stringify(previous)===JSON.stringify(rows))return;
      const sameIds=rows.length>0&&previous.length===rows.length&&previous.every((row,i)=>row.id===rows[i].id);
      if(!sameIds){
        // A deletion or a new session invalidates subsequent page boundaries.
        ++revision;
        listed.length=start;
        while(gallery.childElementCount>start)gallery.lastChild.remove();
        more=rows.length===pageSize;
      }
      const tiles=rows.map((row,i)=>makeTile(row,start+i));
      if(sameIds)tiles.forEach((tile,i)=>gallery.children[start+i].replaceWith(tile));
      else gallery.append(...tiles);
      listed.splice(start,rows.length,...rows);
      // The first button of an appended page owns its refresh listener.
      // Removing that page also removes its subscription.
      if(start&&tiles.length)bindHistoryUpdates(tiles[0],rows,read=>nextPage(start,read),
        (fresh,data)=>data?.history?drawPage(start,fresh):drawPage(0,[]));
    }
    async function loadMore(){
      if(!more||loading||gallery.scrollWidth-gallery.scrollLeft>gallery.clientWidth*4)return;
      const start=listed.length,version=revision;
      const valid=()=>gallery.isConnected&&accountGeneration===account&&revision===version;
      loading=true;
      try{
        const data=await nextPage(start);
        if(!valid())return;
        if(!data.history)return drawPage(0,[]);
        drawPage(start,data.history);
      }catch(error){
        if(valid()&&[401,403,404].includes(error.status))drawPage(0,[]);
        // A transient failure leaves the existing cards usable. The next
        // swipe near the end retries through the same private profile API.
      }finally{loading=false;}
    }
    drawPage(0,items);
    bindHistoryUpdates(gallery,items,read=>loadPage(0,{},read),rows=>drawPage(0,rows));
    gallery.addEventListener('scroll',loadMore,{passive:true});
    section.append(header,gallery);
    if(reopen)showHistory();
    return section;
  }

  const sendFriendRequest=id=>api('/api/friends/'+id,{method:'POST'});
  const answerFriendRequest=(id,response)=>api('/api/friends/'+id,{method:'PATCH',body:{action:response}});

  function friendRequestButton(data) {
    const pending=data.relationship==='outgoing';
    const incoming=data.relationship==='incoming';
    const label=pending?'Заявка отправлена':incoming?'Принять заявку':'Добавить в друзья';
    const control=action(label,()=>incoming?answerFriendRequest(data.person.id,'accept'):sendFriendRequest(data.person.id),renderProfile);
    control.classList.add('primary');
    control.disabled=pending||data.preview;
    control.prepend(icon('userPlus'));
    return control;
  }

  function lastVisitLabel(value, now=new Date()) {
    if(!value) return 'Не в сети';
    const visit=new Date(value);
    if(!Number.isFinite(visit.getTime())) return 'Не в сети';
    const minutes=Math.max(0,Math.floor((now-visit)/60000));
    if(minutes<1) return 'Последний визит: только что';
    if(minutes<60) return 'Последний визит: '+minutes+' мин. назад';
    const time=visit.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
    if(visit.toDateString()===now.toDateString()) return 'Последний визит: сегодня в '+time;
    const yesterday=new Date(now); yesterday.setDate(yesterday.getDate()-1);
    if(visit.toDateString()===yesterday.toDateString()) return 'Последний визит: вчера в '+time;
    return 'Последний визит: '+visit.toLocaleDateString('ru-RU',{day:'numeric',month:'long',...(visit.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});
  }

  async function renderProfile(historyView=null) {
    const render=++profileRender;
    const id=profileId||viewer.id;
    const preview=options.get('view')==='friend';
    const friend=options.get('friend');
    const query=preview?'?view=friend'+(friend?'&friend='+encodeURIComponent(friend):''):'';
    const data=await api('/api/profiles/'+id+query);
    if(render!==profileRender || !viewer) return;
    if(localProfile&&!data.self){failure({status:401});return;}
    const reopenHistory=historyView instanceof Element&&modal.open&&
      (detail.contains(historyView)||detail.querySelector('.profile-history-details'));
    const {person}=data;
    displayedProfile=data;
    // Panel links also point to /, but their fragments never reach the server.
    // Mark only the two Home links, and only while viewing our own profile.
    const home=data.self&&!preview?'/?arrival=profile':'/';
    for(const link of document.querySelectorAll('#cinemaLandingLink, a.social-brand'))link.href=home;
    if(data.self){viewer.theme=data.theme;viewer.themeKey=data.themeKey;}
    applyProfileTheme(data.theme);
    const isFriend=data.preview?!!data.previewFriend:data.relationship==='friend';
    const isHidden=data.profileHidden===true;
    document.title=person.nickname+' · REMEDIUM CINEMA';
    const profile=el('div',null,'profile-view');
    const card=panel(null,'profile-card');
    const atmosphere=el('div',null,'zero-atmosphere');
    atmosphere.setAttribute('aria-hidden','true');
    profile.append(card,atmosphere);
    const header=el('section');
    const hero=el('div',null,'profile-hero');
    const info=el('div',null,'profile-details');
    const name=el('h1',person.nickname);
    if(person.crown){
      const crown=el('span',null,'profile-crown');
      crown.setAttribute('role','img');
      crown.setAttribute('aria-label',person.crown==='queen'?'Корона Евы':'Корона владельца');
      crown.append(icon(person.crown));
      name.append(crown);
    }
    const specialBadge=badgeImage(person.badge);if(specialBadge)name.append(specialBadge);
    const heart=el('span',null,'profile-name-heart');
    heart.setAttribute('aria-hidden','true');
    heart.append(icon('heart'));
    name.append(heart);
    info.append(name,el('p','@'+person.login,'muted'));
    if(Object.hasOwn(person,'online') || data.self){
      const connected=data.self ? socket?.connected : person.online;
      const presence=el('p',connected?'В сети':lastVisitLabel(person.lastSeenAt),'connection-state');
      presence.classList.toggle('is-online',Boolean(connected));
      if(data.self)presence.id='ownProfilePresence';
      info.append(presence);
    }
    if(person.registeredAt) info.append(el('p','С '+new Date(person.registeredAt).toLocaleDateString('ru-RU',{dateStyle:'long'}),'muted'));
    if(!data.self&&Number.isInteger(data.friendCount)){
      info.append(el('p','Друзья · '+data.friendCount,'muted'));
    }
    if(person.bio) info.append(el('p',person.bio));
    const avatarFrame=el('div',null,'profile-avatar-frame');
    fillProfileAvatar(avatarFrame,person,data.theme);
    hero.append(avatarFrame,info);
    header.append(hero);
    if(data.self){
      CinemaNav.setUser({...person,theme:data.theme,themeKey:data.themeKey});
      const tools=el('div',null,'profile-tools');
      const edit=button('',()=>settings(data));
      edit.className='profile-edit profile-settings-action';
      edit.setAttribute('aria-label','Настройки аккаунта');
      edit.setAttribute('aria-haspopup','dialog');
      edit.title='Настройки аккаунта';
      edit.append(icon('settings'));
      const theme=button('',()=>showThemePicker(data,theme));
      theme.className='profile-edit profile-theme-toggle';
      theme.setAttribute('aria-label','Выбор темы профиля');
      theme.setAttribute('aria-haspopup','dialog');
      theme.title='Выбор темы профиля';
      theme.append(icon('brush'));
      tools.append(edit,theme);
      card.classList.add('own-profile-card');
      header.append(tools);
    } else {
      const buttons=el('div',null,'profile-actions');
      buttons.append(isFriend?messageButton(person,data.preview):friendRequestButton(data));
      if(isFriend){
        let friends=el('span','В друзьях','btn');
        if(!isHidden){
          friends=data.canSeeFriends?button('Друзья',async()=>{
            try{
              const params=data.preview?'?view=friend'+(data.previewFriend?'&friend='+encodeURIComponent(data.previewFriend):''):'';
              const {friends:people}=await api('/api/profiles/'+person.id+'/friends'+params);
              if(displayedProfile!==data || !viewer)return;
              const list=el('div',null,'person-list');
              list.append(...(people.length?people.map(p=>personRow(p)):[empty('Общих друзей пока нет.')]));
              showModal('Общие друзья',list);
            }catch(error){
              if(displayedProfile!==data || !viewer)return;
              if(error.status===401)failure(error);
              else showModal('Друзья',empty(error.message||'Список недоступен.'));
            }
          }):friends;
        }
        friends.classList.add('profile-friend-status');
        friends.prepend(icon('userPlus'));
        buttons.append(friends);
      }
      buttons.classList.toggle('single',buttons.childElementCount===1);
      header.append(buttons);
    }
    if(data.preview) header.append(link('Вернуться в свой профиль','/profile','btn preview-return'));
    card.append(header,profileBow('profile-card-bow'));
    if(isHidden){
      const notice=panel(null,'profile-card profile-locked');
      const copy=el('div');
      copy.append(el('h2','Этот пользователь скрыл свой профиль'),
        empty('Информация, история просмотров и активность недоступны для просмотра'));
      notice.append(icon('lock'),copy);
      profile.append(notice);
      document.body.classList.add('profile-page');
      main.replaceChildren(profile);
      return;
    }
    if(data.self&&!preview){
      const wallet=link('Мои карты','/profile?cards=1','btn profile-wallet-link');
      wallet.prepend(icon('wallet'));wallet.append(icon('back'));
      profile.append(wallet);
    }
    if(data.mutualFriends?.length){
      const mutual=el('section',null,'profile-section mutual-friends');
      const list=el('div',null,'person-list');
      list.append(...data.mutualFriends.map(p=>personRow(p)));
      mutual.append(el('h2','Общие друзья'),list);
      profile.append(mutual);
    }
    if(data.personalHidden){profile.append(empty('Личная статистика скрыта'));}
    else if(Object.keys(data.personal).length) {
      const personal=el('section',null,'profile-section');
      personal.append(profileHeading('Личная статистика'),profileStats(data.personal));
      if(data.self&&data.ratingSummary){
        const widget=el('div',null,'rating-widget');
        function draw(summary){
          widget.replaceChildren(ratingSummaryBlock(summary));
          if(summary.films>0){
            const open=button('Мои оценки',()=>openProfileHistory?.({rated:'rated'}));
            open.setAttribute('aria-haspopup','dialog');widget.append(open);
          }
        }
        draw(data.ratingSummary);
        let serial=0;
        widget.classList.add('live-watch-history');
        widget.addEventListener('watch-history-refresh',async event=>{
          const request=++serial;
          try{
            const fresh=await (event.detail?.read||api)(profileHistoryPath(id,query,0,{},true));
            if(request===serial&&widget.isConnected&&viewer?.id===id&&fresh.self&&fresh.ratingSummary)draw(fresh.ratingSummary);
          }catch{}
        });
        personal.append(widget);
      }
      profile.append(personal);
    }
    if(data.shared!==null){
      const shared=el('section',null,'profile-section profile-shared');
      shared.append(profileHeading('Совместная статистика'));
      if(!data.shared.length && !data.sharedTotal?.sessions)shared.append(empty('Пока нет совместных просмотров.'));
      for(const {person:companion,...metrics} of data.shared) {
        const ownHistory=data.self||data.preview;
        const partner=ownHistory?companion.id:person.id;
        const historyPath=ownHistory?'/api/profile/shared/':'/api/shared/';
        const loadHistory=(read=api)=>read(historyPath+partner+(data.preview?'?view=friend':''));
        const inspect=action('Совместные сеансы',loadHistory,value=>
          showModal('Совместные сеансы',sharedHistoryView(value,loadHistory,companion,metrics.sessions)));
        inspect.classList.add('profile-shared-history');
        inspect.setAttribute('aria-label','Совместные сеансы');
        inspect.replaceChildren(icon('chevron'));
        shared.append(personRow(companion,[inspect]));
        if(data.self)shared.append(profileStats(metrics,true));
      }
      if(data.sharedTotal?.sessions)shared.append(profileStats(data.sharedTotal,true));
      profile.append(shared);
    }
    if(data.historyHidden){profile.append(empty('История просмотров скрыта'));}
    else if(data.history!==null){
      const loadPage=(offset,filters={},read=api)=>read(profileHistoryPath(id,query,offset,filters,data.self));
      profile.append(profileHistory(data.history,loadPage,data.coverEditor,Boolean(reopenHistory)));
    }
    document.body.classList.add('profile-page');
    main.replaceChildren(profile);
    if(options.get('edit')==='1'&&data.self&&!modal.open) settings(data);
  }

  function form(label,groups,submit,done) {
    const node=el('form',null,'settings-form');
    node.method='post';
    node.append(...groups);
    const go=el('button',label,'btn primary');
    go.type='submit';
    const status=el('p',null,'form-status');
    status.setAttribute('role','status');
    node.append(go,status);
    node.onsubmit=async event=>{
      event.preventDefault();
      if(go.disabled)return;
      go.disabled=true;
      status.textContent='';
      try {
        const body=Object.fromEntries(new FormData(node));
        node.querySelectorAll('input[type=password]').forEach(input=>{input.value='';});
        const result=await submit(body);
        if(result?.recoveryCodes&&(!node.isConnected||!modal.open)){
          result.recoveryCodes.length=0;
          return;
        }
        await done?.(result);
        status.textContent='Сохранено.';
      }
      catch(error){status.textContent=error.message}
      finally{go.disabled=false}
    };
    return node;
  }

  async function avatarImage(file) {
    if(file.size>25*1024*1024) throw new Error('Выбери фото размером до 25 МБ.');
    if(!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)){
      throw new Error('Выбери фото в формате JPEG, PNG, WebP или HEIC.');
    }
    const url=URL.createObjectURL(file);
    try{
      const image=new Image();
      image.src=url;
      try { await image.decode(); }
      catch { throw new Error('Не удалось открыть фото. Попробуй сохранить его как JPEG и выбери снова.'); }
      const side=Math.min(image.naturalWidth,image.naturalHeight);
      const canvas=el('canvas');
      canvas.width=canvas.height=512;
      const context=canvas.getContext('2d');
      if(!side || !context) throw new Error('Не удалось подготовить фото.');
      context.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,512,512);
      const result=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.9));
      if(!result) throw new Error('Не удалось подготовить фото.');
      return result;
    }finally{
      URL.revokeObjectURL(url);
    }
  }

  function avatarSettings(data,redraw) {
    const box=el('div',null,'settings-section');
    const controls=el('div',null,'avatar-tools');
    const picker=el('label',data.person.avatar?'Выбрать новое фото':'Добавить фото','btn avatar-picker');
    const photo=el('input',null,'avatar-file');
    photo.type='file';
    photo.accept='image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';
    photo.setAttribute('aria-label','Фото профиля');
    picker.append(photo);
    const filename=el('span',null,'avatar-name');
    const status=el('p',null,'form-status');
    status.setAttribute('role','status');
    const upload=button('Загрузить фото',async ()=>{
      const file=photo.files[0];
      if(!file) return;
      photo.disabled=upload.disabled=true;
      status.textContent='Загружаем фото…';
      try{
        const body=await avatarImage(file);
        await api('/api/profile/avatar',{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body});
        await redraw();
      }catch(error){
        status.textContent=error.message;
      }finally{
        photo.disabled=false;
        upload.disabled=!photo.files.length;
      }
    },true);
    upload.disabled=true;
    photo.onchange=()=>{
      upload.disabled=!photo.files.length;
      filename.textContent=photo.files[0]?.name||'';
      status.textContent='';
    };
    controls.append(picker,upload,filename);
    if(data.person.avatar) controls.append(action('Удалить фото',()=>api('/api/profile/avatar',{method:'DELETE'}),redraw));
    box.append(el('h3','Фото профиля'),controls,status);
    return box;
  }

  const badgeCatalog=Object.freeze({"crown": "Премиум", "infinity": "Верный зритель", "film": "Киноман", "star": "Исследователь", "hourglass": "Ценитель времени", "rings": "Партнёр", "heart": "Романтик", "lotus": "Эстет", "moon": "Ночной зритель", "feather": "Коллекционер", "planet": "Космонавт", "flame": "Легенда", "creator": "Создатель"});
  function badgeImage(key) {
    if(!Object.hasOwn(badgeCatalog,key))return null;
    const img=el('img',null,'rc-profile-badge');img.src='/assets/profile-badges/'+key+(key==='creator'?'.svg':'.png');img.alt=badgeCatalog[key];img.title=badgeCatalog[key];return img;
  }
  function badgeSettings(data) {
    const box=el('section',null,'rc-badge-settings');
    const person=data.person;
    let selected=data.badges?.selected??null;
    const creator=!!data.badges?.creator, enabled=!!data.badges?.enabled;
    const preview=el('div',null,'rc-badge-preview');
    const info=el('div',null,'rc-badge-preview-info');
    const name=el('strong',person.nickname,'rc-badge-preview-name');
    info.append(name,el('span','@'+person.login,'muted'));
    preview.append(avatar(person,true),info);
    const grid=el('div',null,'rc-badge-grid');
    const status=el('p',null,'form-status');status.setAttribute('role','status');
    const controls=[];
    const save=button('Сохранить',async()=>{
      save.disabled=true;controls.forEach(b=>b.disabled=true);status.textContent='Сохраняем…';
      try {
        await api('/api/profile/badge',{method:'PATCH',body:{badge:selected}});
        if(displayedProfile===data&&viewer?.id===person.id){
          if(box.isConnected&&modal.open)modal.close();
          await renderProfile();
        }
      }catch(error){status.textContent=error.message;controls.forEach(b=>b.disabled=!enabled);save.disabled=false;}
    });
    save.classList.add('rc-badge-save');
    function update(){
      name.replaceChildren(document.createTextNode(person.nickname));
      const img=badgeImage(creator?'creator':selected);if(img)name.append(img);
      controls.forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.badge||null)===selected)));
      save.disabled=!enabled||creator||selected===(data.badges?.selected??null);
    }
    box.append(el('p','Предпросмотр профиля','muted'),preview,el('h3','Выбор значка'));
    if(creator){box.append(el('p','Эксклюзивный значок создателя'));update();return box;}
    if(!enabled)box.append(el('p','Коллекция доступна с Premium.','muted'));
    for(const key of Object.keys(badgeCatalog).filter(k=>k!=='creator')){
      const b=button(badgeCatalog[key],()=>{selected=key;update()});
      b.dataset.badge=key;b.prepend(badgeImage(key));b.disabled=!enabled;controls.push(b);grid.append(b);
    }
    const hide=button('Без значка',()=>{selected=null;update()});hide.dataset.badge='';hide.disabled=!enabled;controls.push(hide);
    box.append(grid,hide,status,save);update();return box;
  }
  function settings(data) {
    const root=el('div',null,'profile-settings account-settings');
    const redraw=async()=>{await renderProfile();modal.close()};
    const screens={
      profile:()=> {
        const view=el('div',null,'account-settings-screen');
        view.append(avatarSettings(data,redraw));
        view.append(form('Сохранить профиль',[
          field('Ник','nickname',{required:true,maxLength:40,value:data.person.nickname}).group,
          field('Описание','bio',{multiline:true,maxLength:240,value:data.person.bio}).group
        ],body=>api('/api/profile',{method:'PATCH',body}),redraw));
        return view;
      },
      notifications:()=> {
        const view=el('div',null,'account-settings-screen');
        const notifications=window.CinemaNotifications?.settingsSection();
        const push=window.CinemaPwa?.settingsSection();
        if(notifications)view.append(notifications);
        if(push)view.append(push);
        if(!view.childElementCount)view.append(empty('Настройки уведомлений пока недоступны.'));
        return view;
      },
      privacy:()=> {
        const view=el('div',null,'account-settings-screen');
        const note=el('details');
        note.append(el('summary','Как хранятся мои данные'),
          el('p','Для входа хранятся логин, идентификатор, хеши пароля и кодов, сеансы и сведения о браузере. Для общения и статистики сохраняются профиль, настройки, сообщения, связи, приглашения, история, оценки, достижения и уведомления. При включении push сохраняется подписка.'),
          el('p','Сайт работает на Render в США. Для записей используется PostgreSQL, основная база Neon находится во Франкфурте, Германия. Для аватаров предусмотрено хранилище Supabase. Список фильмов и часть настроек находятся в этом браузере. Резервные копии и журналы могут сохраняться после удаления.'),
          el('p','При загрузке плеера VK получает сетевой адрес, сведения о браузере и запрошенном видео. Могут применяться cookies VK. Для подбора обложек названия фильмов могут передаваться сервису каталога, описания — переводчику Google. При загрузке внешних постеров и push участвуют их провайдеры.'),
          el('p','Чтобы прекратить использование, выйди на всех устройствах и отключи уведомления. Для исправления, выгрузки или удаления данных напиши владельцу в личные сообщения или свяжись с ним напрямую.'),
          link('Личные сообщения','/messages'));
        view.append(note);
        const toggles={watchTime:'Время просмотра',films:'Количество фильмов',sessions:'Количество сеансов',
          shared:'Совместная статистика',registration:'Дата регистрации',history:'История просмотров',
          friends:'Общие друзья',presence:'Статус присутствия и последний визит',hideStats:'Скрыть всю статистику',hideProfile:'Скрыть профиль целиком'};
        const inputs={};
        const controls=Object.entries(toggles).map(([key,label])=>{
          const row=el('label',label,'privacy-row');
          const input=el('input');input.type='checkbox';input.checked=!!data.privacy[key];inputs[key]=input;row.append(input);return row;
        });
        view.append(form('Сохранить приватность',[...controls],()=>api('/api/profile/privacy',{
          method:'PATCH',body:Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.checked]))
        }),({privacy})=>{data.privacy=privacy}),action('Посмотреть мой профиль глазами друга',()=>api('/api/profile/friend-preview'),({friends})=>{
          if(!friends.length){location.href='/profile?view=friend';return}
          const list=el('div',null,'person-list friend-preview-list');
          for(const friend of friends) {
            const card=link('','/profile?view=friend&friend='+friend.id,'person-row friend-preview-card');
            card.setAttribute('aria-label','Посмотреть глазами '+friend.nickname+' (@'+friend.login+')');
            const info=el('span',null,'grow');
            info.append(el('span',friend.nickname,'friend-preview-name'),el('span','@'+friend.login,'muted'));
            const arrow=el('span',null,'friend-preview-arrow');
            arrow.setAttribute('aria-hidden','true');
            card.append(avatar(friend),info,arrow);
            list.append(card);
          }
          showModal('Посмотреть глазами друга',list);
        }));
        return view;
      },
      security:()=> {
        const view=el('div',null,'account-settings-screen');
        view.append(form('Изменить пароль',[
          field('Текущий пароль','currentPassword',{type:'password',autocomplete:'current-password',required:true}).group,
          field('Новый пароль','password',{type:'password',autocomplete:'new-password',required:true}).group,
          field('Подтверждение нового пароля','confirmation',{type:'password',autocomplete:'new-password',required:true}).group
        ],body=>api('/api/auth/password',{method:'POST',body}),result=>{
          codesPanel(detail,result.recoveryCodes,()=>settings(data));
        }));
        view.append(form('Выпустить новые резервные коды',[
          el('p','Новые коды заменят прежние. Пароль и активные сеансы сохранятся.','muted'),
          field('Текущий пароль','password',{type:'password',autocomplete:'current-password',required:true}).group
        ],body=>api('/api/auth/recovery-codes',{method:'POST',body}),result=>{
          codesPanel(detail,result.recoveryCodes,()=>settings(data));
        }));
        view.append(action('Активные сеансы',()=>api('/api/auth/sessions'),({sessions})=>{
          const list=el('div',null,'person-list');
          for(const item of sessions){
            const row=el('div',null,'person-row');
            row.append(el('div',(item.current?'Текущий сеанс · ':'')+date(item.created_at)+' · '+(item.user_agent||'Браузер'),'grow'),
              action('Завершить',()=>api('/api/auth/sessions/'+item.id,{method:'DELETE'}),()=>item.current?location.reload():row.remove()));
            list.append(row);
          }
          showModal('Активные сеансы',list);
        }));
        view.append(link('Скачать мои данные','/api/export'));
        return view;
      }
    };
    const labels=[
      ['profile','edit','Редактирование профиля','Аватар, имя и описание'],
      ['notifications','bell','Уведомления','Сообщения и события'],
      ['security','lock','Безопасность аккаунта','Пароль, резервные коды и сеансы'],
      ['privacy','people','Приватность','Видимость профиля и статистики']
    ];
    function openSection(key,keyboard){
      const [,,title,description]=labels.find(item=>item[0]===key);
      const back=button('Настройки аккаунта',event=>showHome(event.detail===0?key:null));
      back.classList.add('account-settings-back');
      back.prepend(icon('back'));
      const heading=el('div',null,'account-settings-heading');
      heading.append(el('h3',title),el('p',description,'muted'));
      root.replaceChildren(back,heading,screens[key]());
      root.dataset.section=key;
      modal.scrollTop=0;
      if(keyboard)back.focus({preventScroll:true});
    }
    function showHome(returnKey){
      let previous;
      const menu=el('div',null,'account-settings-menu');
      for(const [key,iconName,title,description] of labels){
        const item=button('',event=>openSection(key,event.detail===0));
        if(key===returnKey)previous=item;
        item.classList.add('account-settings-item');
        item.append(icon(iconName));
        const copy=el('span',null,'account-settings-item-copy');
        copy.append(el('strong',title),el('small',description));
        item.append(copy);
        menu.append(item);
      }
      root.replaceChildren(menu);
      delete root.dataset.section;
      modal.scrollTop=0;
      previous?.focus({preventScroll:true});
    }
    showHome();
    showModal('Настройки аккаунта',root,{suspendProfileTools:true});
  }

  function messageButton(person,preview=false) {
    const control=action('Сообщение',()=>api('/api/dialogs',{method:'POST',body:{userId:person.id}}),
      ({id})=>{location.href='/messages/'+id});
    control.classList.add('primary');
    control.disabled=preview;
    control.prepend(CinemaNav.messageIcon());
    return control;
  }

  function directory(title,placeholder,footerText) {
    const section=el('section',null,'directory');
    const bar=el('label',null,'directory-search');
    const input=el('input');
    input.type='search';
    input.maxLength=80;
    input.autocomplete='off';
    input.placeholder=placeholder;
    input.setAttribute('aria-label',placeholder);
    bar.append(icon('search'),input);
    const list=el('div',null,'directory-list');
    const heading=el('div',null,'directory-heading');heading.append(el('h1',title));
    section.append(heading,bar,list,el('p',footerText,'directory-footer'));
    return {section,input,list,heading};
  }

  function iconControl(control,name,label) {
    control.className='directory-action';
    control.title=label;
    control.setAttribute('aria-label',label);
    control.replaceChildren(icon(name));
    return control;
  }

  // One menu geometry policy for friends and the direct header; no global button styles.
  function menuItem(control,name,label) {
    control.className='friend-menu-item';
    control.replaceChildren(icon(name),document.createTextNode(label));
    return control;
  }
  function bindActionMenu(menu,toggle,options) {
    function position(){
      if(!menu.open)return;
      options.style.removeProperty('--menu-shift');
      options.style.removeProperty('--menu-max');
      menu.classList.remove('opens-up');
      const view=window.visualViewport;
      const left=view?.offsetLeft||0,top=view?.offsetTop||0;
      const width=view?.width||innerWidth,height=view?.height||innerHeight;
      const anchor=toggle.getBoundingClientRect();
      const below=top+height-anchor.bottom-12,above=anchor.top-top-12;
      if(options.offsetHeight>below&&above>below)menu.classList.add('opens-up');
      options.style.setProperty('--menu-max',Math.max(44,menu.classList.contains('opens-up')?above:below)+'px');
      const r=options.getBoundingClientRect();
      const shift=Math.min(left+width-8-r.right,Math.max(left+8-r.left,0));
      options.style.setProperty('--menu-shift',shift+'px');
    }
    menu.addEventListener('toggle',()=>{if(menu.open)position()});
    toggle.addEventListener('click',()=>requestAnimationFrame(position));
    options.addEventListener('click',event=>{if(event.target.closest('a,button'))menu.open=false;});
    menu.onkeydown=event=>{if(event.key==='Escape'&&menu.open){menu.open=false;toggle.focus();event.preventDefault();}};
    return menu;
  }
  async function renderFriends() {
    const generation=accountGeneration;
    const {section,input,list,heading}=directory('Друзья','Найти пользователя','✧ Хорошие истории лучше смотреть вместе ✧');
    heading.append(iconControl(button('',()=>{buttons[0].click();input.focus();}),'userPlus','Добавить друга'));
    input.title='Поиск по имени, логину или коду друга';
    const active=()=>generation===accountGeneration && !!viewer && section.isConnected;
    const tabs=el('div',null,'friend-tabs');
    tabs.setAttribute('role','tablist');
    tabs.setAttribute('aria-label','Друзья');
    list.id='friend-list';
    list.setAttribute('role','tabpanel');
    list.tabIndex=0;
    section.insertBefore(tabs,list);
    main.replaceChildren(section);
    let people=[],selected=options.get('tab')==='requests'?1:0,revision=0,searchRevision=0,timer;
    const query=()=>input.value.trim().normalize('NFKC').replace(/^@/,'').toLowerCase();
    const remove=id=>api('/api/friends/'+id,{method:'DELETE'});

    function confirmRemoval(p,trigger) {
      trigger.open=false;
      trigger.querySelector('summary').focus();
      const content=el('div',null,'friend-confirm');
      const cancel=button('Отмена',()=>modal.close());
      const confirm=action('Удалить',()=>remove(p.id),()=>{
        if(!active())return;
        if(content.isConnected)modal.close();
        return refresh();
      });
      content.append(el('p','Удалить '+p.nickname+' (@'+p.login+') из друзей?'),cancel,confirm);
      showModal('Удаление из друзей',content);
      cancel.focus();
    }

    function requestInvite(id) {
      const clientId=crypto.randomUUID();
      return ()=>api('/api/friends/'+id+'/invite',{method:'POST',body:{clientId}});
    }

    function moreActions(p) {
      const menu=el('details',null,'friend-more');
      const toggle=iconControl(el('summary'),'more','Действия для '+p.nickname);
      const del=button('Удалить из друзей',()=>confirmRemoval(p,menu));
      const options=el('div',null,'friend-menu');
      const write=menuItem(messageButton(p),'chat','Написать сообщение');
      const invite=menuItem(action('',requestInvite(p.id),({id})=>{location.href='/messages/'+id}),'filmstrip','Пригласить в кинозал');
      menuItem(del,'trash','Удалить из друзей').classList.add('friend-remove');
      options.append(menuItem(profileLink(p,''),'people','Открыть профиль'),write,invite,del);
      menu.append(toggle,options);
      return bindActionMenu(menu,toggle,options);
    }
    function dismiss(event) {
      for(const menu of list.querySelectorAll('details[open]')){
        if(!menu.contains(event.target))menu.open=false;
      }
    }
    document.addEventListener('click',dismiss);
    document.addEventListener('focusin',dismiss);
    disposeDirectory=()=>{
      clearTimeout(timer);
      searchRevision++;revision++;
      document.removeEventListener('click',dismiss);
      document.removeEventListener('focusin',dismiss);
    };

    function friendRow(p) {
      const row=el('div',null,'friend-row');
      const profile=profileLink(p,'');
      profile.className='friend-profile';
      const text=el('span',null,'directory-text');
      text.append(el('strong',p.nickname),el('span','@'+p.login,'directory-secondary'));
      const photo=avatar(p);
      photo.setAttribute('aria-hidden','true');
      profile.append(photo,text);
      const controls=el('div',null,'friend-actions');
      const tool=(name,label,work)=>iconControl(action('',work,refresh),name,label+' · '+p.nickname);
      if(p.relationship==='friend'){
        const invite=action('',requestInvite(p.id),({id})=>{location.href='/messages/'+id});
        controls.append(iconControl(messageButton(p),'chat','Написать · '+p.nickname),
          iconControl(invite,'filmstrip','Пригласить в кинозал · '+p.nickname),moreActions(p));
      }else if(p.relationship==='incoming'){
        text.append(el('small','Входящая заявка'));
        controls.append(tool('check','Принять',()=>answerFriendRequest(p.id,'accept')),
          tool('cross','Отклонить',()=>answerFriendRequest(p.id,'decline')));
      }else if(p.relationship==='outgoing'){
        text.append(el('small','Заявка отправлена'));
        controls.append(tool('cross','Отменить заявку',()=>remove(p.id)));
      }else{
        controls.append(tool('userPlus','Добавить в друзья',()=>sendFriendRequest(p.id)));
      }
      row.append(profile,controls);
      return row;
    }

    function codePanel() {
      const box=el('div',null,'friend-code');
      const code=el('code',viewer.friendCode);
      const status=el('span',null,'directory-secondary');
      status.setAttribute('role','status');
      const copy=iconControl(button('',async()=>{
        try{
          await navigator.clipboard.writeText(code.textContent);
          status.textContent='Код скопирован';
        }catch{
          const range=document.createRange();
          range.selectNodeContents(code);
          const selection=window.getSelection();
          selection.removeAllRanges();selection.addRange(range);
          status.textContent='Скопируй выделенный код';
        }
      }),'copy','Скопировать код');
      box.append(code,copy,status);
      return box;
    }

    const labels=['Все друзья','Заявки','Мой код'];
    const buttons=labels.map((label,i)=>{
      const tab=button(label,()=>{input.value='';selected=i;paint()});
      tab.className='friend-tab';tab.id='friend-tab-'+i;
      tab.setAttribute('role','tab');tab.setAttribute('aria-controls',list.id);
      tab.onkeydown=event=>{
        const next={ArrowRight:(i+1)%3,ArrowLeft:(i+2)%3,Home:0,End:2}[event.key];
        if(next===undefined)return;
        event.preventDefault();buttons[next].click();buttons[next].focus();
      };
      tabs.append(tab);
      return tab;
    });

    function paint(delay=0) {
      clearTimeout(timer);
      const request=++searchRevision;
      const q=query();
      if(q)selected=0;
      const friends=people.filter(p=>p.relationship==='friend');
      const requests=people.filter(p=>p.relationship==='incoming'||p.relationship==='outgoing');
      const counts=[friends.length,requests.length,0];
      buttons.forEach((tab,i)=>{
        tab.textContent=labels[i]+(i===0||counts[i]?' · '+counts[i]:'');
        tab.tabIndex=i===selected?0:-1;
        tab.setAttribute('aria-selected',String(i===selected));
      });
      list.setAttribute('aria-labelledby',buttons[selected].id);
      if(selected===2){list.replaceChildren(codePanel());return}
      const show=(rows,note)=>list.replaceChildren(...(rows.length?rows.map(friendRow):[empty(note)]));
      if(!q){
        show(selected?requests:friends,selected?'Новых и отправленных заявок нет.':'Найди друзей по логину или коду.');
        return;
      }
      const local=people.filter(p=>[p.nickname,p.login].some(v=>v.normalize('NFKC').toLowerCase().includes(q)));
      const lookup=q.length>=2||/^\d$/.test(q);
      show(local,lookup?'Ищем…':'Введи ещё один символ для поиска пользователей.');
      if(!lookup)return;
      timer=setTimeout(async()=>{
        try{
          const {people:found}=await api('/api/people?q='+encodeURIComponent(q));
          if(!active()||request!==searchRevision)return;
          const combined=new Map([...local,...found].map(p=>[p.id,p]));
          show([...combined.values()],'Никого не нашли.');
        }catch(error){
          if(active()&&request===searchRevision)failure(error,list);
        }
      },delay);
    }
    async function refresh() {
      const request=++revision;
      try{
        const data=await api('/api/friends');
        if(!active()||request!==revision)return;
        people=data.people;
        paint();
      }catch(error){
        if(!active()||request!==revision)return;
        failure(error,list);
        if(active())list.append(button('Повторить',refresh));
      }
    }
    input.oninput=()=>paint(240);
    input.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing)paint()};
    list.append(empty('Загружаем…'));
    friendRefresh=refresh;
    await refresh();
  }

  const shortTime=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'});
  const shortDate=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short'});
  function dialogTime(value) {
    const at=new Date(value),today=new Date();
    const label=at.toDateString()===today.toDateString()?shortTime.format(at):
      at.getFullYear()===today.getFullYear()?shortDate.format(at):at.toLocaleDateString('ru-RU');
    const time=el('time',label);
    time.dateTime=at.toISOString();
    time.title=date(value);
    time.setAttribute('aria-label',time.title);
    return time;
  }

  function dialogRow(item,id) {
    const row=link('', '/messages/'+item.id,'dialog-row');
    if(item.id===id)row.setAttribute('aria-current','page');
    const text=el('span',null,'directory-text');
    const top=el('span',null,'dialog-line');
    top.append(el('strong',item.person.nickname));
    if(item.at)top.append(dialogTime(item.at));
    const bottom=el('span',null,'dialog-line directory-secondary');
    if(item.isInvite)bottom.append(icon('filmstrip'));
    bottom.append(el('span',item.preview||'Открыть диалог','dialog-preview'));
    if(item.unread){
      const badge=el('span',null,'unread');
      CinemaNav.setUnreadBadge(badge,item.unread);
      bottom.append(badge);
      row.classList.add('has-unread');
    }
    text.append(top,bottom);
    const photo=avatar(item.person);
    photo.setAttribute('aria-hidden','true');
    row.append(photo,text);
    return row;
  }

  async function renderMessages() {
    const generation=accountGeneration;
    const id=segment[1];
    const layout=el('div',null,'dialogs-layout'+(id?' open':''));
    const active=()=>generation===accountGeneration&&!!viewer&&layout.isConnected;
    const {section:left,input:search,list,heading}=directory('Сообщения','Поиск по диалогам','✧ Твои истории начинаются здесь ✧');
    const composeNew=iconControl(button('',async()=>{
      composeNew.disabled=true;
      try{
        const {people}=await api('/api/friends');if(!active())return;
        const choices=el('div',null,'new-dialog-choices');
        const friends=people.filter(p=>p.relationship==='friend');
        for(const p of friends){
          const pick=messageButton(p);pick.replaceChildren(avatar(p),el('span',p.nickname));choices.append(pick);
        }
        if(!friends.length)choices.append(empty('Сначала добавь друга.'),link('Найти друзей','/friends','btn'));
        showModal('Новый диалог',choices);
      }catch(error){if(active())showModal('Не удалось открыть список',empty(error.message));}
      finally{composeNew.disabled=false;}
    }),'pen','Новый диалог');heading.append(composeNew);
    left.classList.add('dialog-list');
    layout.append(left);
    main.replaceChildren(layout);
    let dialogListRequest=0,searchTimer,readTimer,onVisibility,closeChatMenu;
    async function dialogs() {
      clearTimeout(searchTimer);
      const request=++dialogListRequest;
      const q=search.value.trim().replace(/^@/,'');
      try{
        const {dialogs}=await api('/api/dialogs?q='+encodeURIComponent(q));
        if(request!==dialogListRequest||!active())return;
        list.replaceChildren(...(dialogs.length?dialogs.map(item=>dialogRow(item,id)):
          [empty(q?'Диалоги не найдены.':'Открой профиль друга, чтобы написать первое сообщение.')]));
      }catch(error){
        if(!active()||request!==dialogListRequest)return;
        failure(error,list);
        if(active())list.append(button('Повторить',dialogs));
      }
    }
    refreshDialogList=dialogs;
    disposeDirectory=()=>{
      dialogListRequest++;
      clearTimeout(searchTimer);clearTimeout(readTimer);
      if(onVisibility)document.removeEventListener('visibilitychange',onVisibility);
      if(closeChatMenu)document.removeEventListener('click',closeChatMenu);
    };
    search.oninput=()=>{
      dialogListRequest++;
      clearTimeout(searchTimer);
      searchTimer=setTimeout(dialogs,220);
    };
    directRefresh=dialogs;
    if(!id)return dialogs();
    const right=el('section',null,'direct-room');
    layout.append(right);
    const head=el('header',null,'direct-head');
    const stream=el('div',null,'direct-stream');
    stream.setAttribute('role','log');
    const composer=el('form',null,'direct-compose');
    composer.method='post';
    const input=el('textarea',null,'field');
    input.rows=1;
    input.maxLength=2000;
    input.placeholder='Написать сообщение…';
    input.setAttribute('aria-label','Сообщение');
    const submit=el('button',null,'btn direct-send');
    submit.type='submit';
    submit.setAttribute('aria-label','Отправить');
    submit.append(CinemaNav.messageIcon());
    composer.append(input,submit);
    const status=el('p',null,'form-status');
    status.setAttribute('role','status');
    const refreshStatus=el('div',null,'direct-refresh-status');refreshStatus.setAttribute('role','status');
    input.disabled=submit.disabled=true;
    right.append(head,stream,composer,status,refreshStatus);
    const stored=new Map();
    let canSend=false,readByOther='0',more=false,initial=true,marking=false,sending=false,pendingId,markedThrough=0n;
    const order=(a,b)=>BigInt(a.id)<BigInt(b.id)?-1:BigInt(a.id)>BigInt(b.id)?1:0;
    const nearBottom=()=>stream.scrollHeight-stream.scrollTop-stream.clientHeight<75;
    async function markRead(){
      if(!active()||!layout.isConnected)return;
      const last=latestStoredMessage(stored);
      if(!last || BigInt(last.id)<=markedThrough || marking || document.hidden || !stream.getClientRects().length || !nearBottom())return;
      marking=true;
      try {
        await api('/api/dialogs/'+id+'/read',{method:'POST',body:{through:last.id}});
        if(active())markedThrough=BigInt(last.id);
      }
      finally{marking=false}
      if(active()&&[...stored.keys()].some(messageId=>BigInt(messageId)>markedThrough)) await markRead();
    }
    function paint(scroll='keep'){
      if(!active()||!layout.isConnected)return;
      const position=stream.scrollTop, priorHeight=stream.scrollHeight;
      stream.replaceChildren();
      const ordered=[...stored.values()].sort(order);
      if(more&&ordered.length)stream.append(action('Ранее',()=>api('/api/dialogs/'+id+'/messages?before='+ordered[0].id),data=>{
        for(const m of data.messages)stored.set(m.id,m);
        more=data.more;
        paint('prepend');
      }));
      if(!ordered.length) stream.append(empty('Начало переписки.'));
      let previousDay='';
      for(const m of ordered){
        const day=new Date(m.createdAt).toDateString();
        if(day!==previousDay){stream.append(el('div',new Date(m.createdAt).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}),'direct-date'));previousDay=day;}
        const mine=m.senderId===viewer.id;
        const video=m.deleted||m.invite?null:sharedVideoUrl(m.body);
        const body=m.deleted?'Сообщение удалено':video?'Видео из кинозала':m.body;
        const bubble=el('article',body,'direct-bubble'+(mine?' mine':''));
        if(m.invite&&!m.deleted){
          const inviteBox=el('div',null,'direct-invite-card');
          const caption=el('span',null,'direct-invite-label');caption.append(icon('filmstrip'),el('span','Приглашение в кинозал'));
          const state=m.invite.status;
          const available=state==='member'||state==='available';
          inviteBox.append(caption,el('small',state==='expired'?'Срок приглашения истёк':state==='invalid'?'Приглашение больше не действует':state==='member'?'Доступ к кинозалу сохранён':state==='available'?'Приглашение активно':'Статус уточняется'));
          if(available){const join=link('Войти в кинозал','/?room='+encodeURIComponent(m.invite.room)+'&invite='+encodeURIComponent(m.invite.code),'btn direct-invite');inviteBox.append(join);}
          bubble.replaceChildren(inviteBox);
        }
        if(video){
          const open=link('Открыть видео · '+video.hostname,video.href);
          open.target='_blank';
          open.rel='noopener noreferrer';
          bubble.append(el('br'),open);
        }
        const meta=el('div',shortTime.format(new Date(m.createdAt))+(mine&&BigInt(readByOther)>=BigInt(m.id)?' · Прочитано':''),'direct-meta');
        meta.title=date(m.createdAt);
        bubble.append(meta);
        stream.append(bubble);
      }
      if(scroll==='bottom') stream.scrollTop=stream.scrollHeight;
      else if(scroll==='prepend') stream.scrollTop=position+stream.scrollHeight-priorHeight;
      else stream.scrollTop=position;
    }
    let messageRefresh=0;
    async function refresh(scroll=false){
      if(!active()||!layout.isConnected)return;
      const request=++messageRefresh;
      let data;
      try{data=await api('/api/dialogs/'+id+'/messages');}
      catch(error){
        if(!active()||request!==messageRefresh)return;
        if(error.status===401){failure(error);return;}
        refreshStatus.replaceChildren(el('span','Не удалось обновить переписку.'),button('Повторить',()=>refresh(true)));
        return;
      }
      if(!active()||!layout.isConnected||request!==messageRefresh)return;
      // The reader can move while this request is in flight.
      const stick=initial||scroll||nearBottom();
      refreshStatus.replaceChildren();
      if(initial){
        const title=el('div',null,'grow');
        title.append(profileLink(data.person),el('div','@'+data.person.login,'muted'));
        const back=iconControl(link('','/messages',''),'back','К списку диалогов');
        const photo=profileLink(data.person,'');photo.className='direct-profile-avatar';photo.setAttribute('aria-label','Профиль '+data.person.nickname);photo.append(avatar(data.person));
        const menu=el('details',null,'friend-more direct-more');
        const toggle=iconControl(el('summary'),'more','Меню диалога');
        const options=el('div',null,'friend-menu');
        options.append(menuItem(profileLink(data.person,''),'people','Открыть профиль'));
        menu.append(toggle,options);bindActionMenu(menu,toggle,options);
        closeChatMenu=e=>{if(!menu.contains(e.target))menu.open=false;};document.addEventListener('click',closeChatMenu);
        head.append(back,photo,title,menu);
        initial=false;
        more=data.more;
      }
      if(stored.size && data.more && !data.messages.some(m=>stored.has(m.id))) {
        stored.clear();
        more=true;
      }
      for(const m of data.messages)stored.set(m.id,m);
      canSend=data.canSend;
      readByOther=data.readByOther;
      input.disabled=!canSend;
      submit.disabled=!canSend||sending;
      input.placeholder=canSend?'Написать сообщение…':'Отправка доступна друзьям';
      paint(stick?'bottom':'keep');
      try{await markRead();}catch(error){if(active()&&error.status===401)failure(error);}
    }
    composer.onsubmit=async event=>{
      event.preventDefault();
      const body=input.value.trim();
      if(!active()||!layout.isConnected||!body||sending||!canSend)return;
      if(pendingId?.body!==body)pendingId={body,clientId:crypto.randomUUID()};
      sending=true;
      submit.disabled=true;
      status.textContent='';
      try{
        const result=await api('/api/dialogs/'+id+'/messages',{method:'POST',body:pendingId});
        if(!active()||!layout.isConnected)return;
        stored.set(result.message.id,result.message);
        if(input.value.trim()===body)input.value='';
        pendingId=null;
        paint('bottom');
      }catch(error){status.textContent=error.message}
      finally{sending=false;submit.disabled=!canSend}
    };
    stream.addEventListener('scroll',()=>{
      clearTimeout(readTimer);
      readTimer=setTimeout(()=>markRead().catch(()=>{}),140);
    },{passive:true});
    onVisibility=()=>{if(active()&&!document.hidden)refresh().catch(()=>{});};
    document.addEventListener('visibilitychange',onVisibility);
    directRefresh=async event=>{
      if(!event||event.conversationId===id) {
        const removed=stored.get(event?.deletedId);
        if(removed) stored.set(removed.id,{...removed,deleted:true,body:'',invite:null});
        await refresh();
      }
      await dialogs();
    };
    friendRefresh=()=>refresh();
    await Promise.all([dialogs(),refresh(true)]);
  }

  async function start(user) {
    const generation=++accountGeneration;
    profileRender++;
    reconnect?.suspend();
    const old=socket;socket=null;old?.disconnect();
    disposeCollection?.();disposeCollection=null;
    disposeDirectory?.();disposeDirectory=null;
    directRefresh=refreshDialogList=friendRefresh=null;
    displayedProfile=null;viewer=user;
    main.replaceChildren(empty('Загружаем…'));
    const onProfile=segment[0]==='profile';
    const current=io({autoConnect:false,auth:{accountId:user.id,...(onProfile?{historyProfile:segment[1]||user.id}:{})}});
    socket=current;
    const active=()=>socket===current && viewer?.id===user.id && accountGeneration===generation;
    reconnect=CinemaReconnect.create({
      socket:current,getAccount:()=>active()?viewer:null,verify:()=>api('/api/auth/me'),
      onInvalid:()=>{if(active())failure({status:401});},
      onChanged:()=>{if(active()){failure({status:401});location.reload();}}
    });
    CinemaNav.setUser(user,{invalidateOwner:onProfile});
    CinemaNav.show(true);
    CinemaNav.watchUnread(current);
    function refreshPresence(){
      if(!active())return;
      const status=document.getElementById('ownProfilePresence');
      if(!status)return;
      status.classList.toggle('is-online',current.connected);
      status.textContent=current.connected?'В сети':'Не в сети';
    }
    const handleError=error=>{if(active())failure(error)};
    current.on('connect',()=>{
      if(!active())return;
      reconnect.connected();
      refreshPresence();
      // Catch updates that arrived between the initial HTTP snapshot and the socket connection.
      if(directRefresh)directRefresh().catch(handleError);
      else if(segment[0]==='friends')friendRefresh?.();
    });
    if(onProfile){
      current.on('watch-history-updated',event=>{if(active())refreshVisibleHistory(event.id)});
      current.on('film-rating-updated',()=>{if(active()&&displayedProfile?.self)refreshVisibleHistory()});
      current.on('connect',()=>{if(active())refreshVisibleHistory()});
    }
    current.on('disconnect',()=>{if(active()){refreshPresence();reconnect.schedule()}});
    current.on('connect_error',()=>{if(active())reconnect.schedule()});
    current.on('direct-update',event=>{if(active())directRefresh?.(event).catch(handleError)});
    current.on('direct-read',event=>{if(active())directRefresh?.(event).catch(handleError)});
    current.on('direct-unread',()=>{if(active())refreshDialogList?.()});
    current.on('friends-update',()=>{if(active())friendRefresh?.()});
    current.connect();
    async function openWallet(){
      const render=++profileRender;
      const valid=()=>active()&&walletPage&&profileRender===render;
      // Do not miss a socket change while the initial snapshot is in flight.
      let dirty=false;
      const invalidate=()=>{dirty=true;};
      current.on('wallet-changed',invalidate);
      current.io.on('reconnect',invalidate);
      try{
        const [{mountWallet},data]=await Promise.all([
          import('/wallet.js?v=171'),api('/api/wallet?first=1'),loadWalletStyles()
        ]);
        if(!valid())return;
        if(data.owner!==user.id)return handleError({status:401});
        if(!Array.isArray(data.cards))throw Error('Карты временно недоступны.');
        document.body.classList.add('profile-page');
        disposeCollection=mountWallet(main,current,user.id,valid,handleError,icon,data.cards,dirty);
        applyProfileTheme(user.theme);
      }catch(error){if(valid())handleError(error);}
      finally{
        current.off('wallet-changed',invalidate);
        current.io.off('reconnect',invalidate);
      }
    }
    changeProfileView=async next=>{
      if(!active()||!localProfile)return;
      walletPage=next;
      CinemaAppearance.pending();
      if(modal.open)modal.close();
      disposeCollection?.();disposeCollection=null;
      displayedProfile=null;openProfileHistory=null;
      main.replaceChildren();
      window.scrollTo(0,0);
      if(next)return openWallet();
      const render=profileRender+1;
      try{await renderProfile();}
      catch(error){if(profileRender===render)handleError(error);}
    };
    try {
      if(walletPage)await openWallet();
      else if(segment[0]==='achievements'){
        const {mountCollection}=await import('/achievements.js');
        if(active())disposeCollection=mountCollection(main,current,user.id,active,handleError);
      }else if(segment[0]==='friends') await renderFriends();
      else if(segment[0]==='messages') await renderMessages();
      else { profileId=segment[1]; await renderProfile(); }
    }catch(error){handleError(error)}
  }

  window.addEventListener('pagehide',()=>{changeProfileView=null;profileRender++;disposeCollection?.();disposeCollection=null;
    disposeDirectory?.();disposeDirectory=null;reconnect?.suspend();socket?.disconnect()});
  window.addEventListener('pageshow',event=>{
    if(event.persisted){initAccount();}
  });
  async function initAccount(){
    CinemaAppearance.pending();
    if(localProfile)walletPage=location.search==='?cards=1';
    const generation=++accountGeneration;
    try{
      const {user}=await RC.initialAccount();
      if(generation!==accountGeneration)return;
      if(user)await start(user);else failure({status:401});
    }catch(error){
      if(generation!==accountGeneration)return;
      if(error.status===401)failure(error);
      else {
        accountGeneration++;profileRender++;reconnect?.suspend();
        displayedProfile=null;viewer=null;const previous=socket;socket=null;previous?.disconnect();
        disposeCollection?.();disposeCollection=null;
        disposeDirectory?.();disposeDirectory=null;
        directRefresh=refreshDialogList=friendRefresh=null;
        CinemaNav.show(false);CinemaNav.clearUnread();
        document.body.classList.remove('profile-page');applyProfileTheme('none');
        main.replaceChildren(empty(error.message||'Связь недоступна.'),button('Повторить',initAccount));
      }
    }
  }
  main.append(empty('Загружаем…'));
  initAccount();
})();
