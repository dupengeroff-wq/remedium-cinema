/* One authenticated, server-confirmed notification session per page. */
(()=>{
  const {el,button,api}=window.RC;
  const ownTheme=s=>window.CinemaAppearance.normalize(s.user.theme);
  const onOwnAppearance=s=>{const p=location.pathname.split('/');return !(p[1]==='profile'&&p[2]&&p[2]!==s.id)&&(document.documentElement.dataset.siteTheme||'none')===ownTheme(s);};
  let session=null,socket=null,guard=()=>false,hiddenPage=false;
  const events=['connect','achievements-changed','achievements-notified'];
  // Use a conservative monotonic deadline, shorter than the server's 120s lease.
  const leaseWindow=90000;
  function clearLease(s){clearTimeout(s.leaseTimer);s.leaseTimer=null;s.deadline=0;}
  function expireLease(s){clearLease(s);disposeView(s);s.claimed=false;schedule(s);}
  function renewLease(s,started){
    clearLease(s);s.deadline=started+leaseWindow;
    s.leaseTimer=setTimeout(()=>expireLease(s),Math.max(0,s.deadline-performance.now()));
  }
  const safe=()=>!hiddenPage&&!document.hidden&&!guard()&&!window.CinemaReturnWelcome?.isBusy?.()&&!document.documentElement.hasAttribute('data-appearance-pending');
  function disposeView(s){
    const d=s.dialog;s.dialog=null;s.ids=[];s.pendingAck=null;
    if(d){if(d.open)d.close();d.remove();}
  }
  function schedule(s,delay=0){
    if(session!==s||hiddenPage)return;
    clearTimeout(s.timer);s.timer=setTimeout(()=>check(s),delay);
  }
  function wake(){if(session)schedule(session);}
  function awardsChanged(){if(session){session.completed=false;wake();}}
  function release(s){
    // Best effort on leaving a page. An unclean disconnect is covered by the server lease.
    if(!s.claimed||s.acking)return;
    s.claimed=false;clearLease(s);
    s.releasing=fetch('/api/achievements/notifications/release',{method:'POST',credentials:'same-origin',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId:s.id,token:s.token})}).catch(()=>{}).finally(()=>{s.releasing=null;});
  }
  function request(s,path,extra={}){return api('/api/achievements/notifications/'+path,{method:'POST',body:{accountId:s.id,token:s.token,...extra}});}
  function display(s,items){
    disposeView(s);
    if(!safe()||document.querySelector('dialog[open]'))return;
    const d=el('dialog',null,'achievement-notice');s.dialog=d;s.ids=items.map(x=>x.id);d.dataset.noticeTheme=ownTheme(s);
    d.setAttribute('aria-labelledby','achievementNoticeTitle');
    const close=button('×',()=>ack(false));close.classList.add('an-close');close.setAttribute('aria-label','Закрыть');
    const emblem=el('div','✧','an-emblem');emblem.setAttribute('aria-hidden','true');
    const title=el('h2','Новые достижения!');title.id='achievementNoticeTitle';
    const sub=el('p','В твоей коллекции появились новые звёзды','an-sub');
    const grid=el('div',null,'an-grid');grid.setAttribute('aria-label','Новые награды: '+items.length);
    // Show one mystery card per newly earned award, up to three; do not reveal its identity or rarity.
    for(let i=0;i<Math.min(items.length,3);i++){
      const tile=el('div',null,'an-card');tile.setAttribute('aria-hidden','true');
      tile.append(el('span','✧','an-star an-star-top'),el('span','?','an-mystery'),el('span','✧','an-star an-star-bottom'));grid.append(tile);
    }
    const count=el('p',items.length>3?'Получено новых достижений: '+items.length:'','an-count');
    const status=el('p',null,'an-status');status.setAttribute('role','status');
    const view=button('Посмотреть достижения',()=>ack(true));view.classList.add('an-primary');
    const trophy=document.createElementNS('http://www.w3.org/2000/svg','svg');
    trophy.setAttribute('viewBox','0 0 24 24');trophy.setAttribute('aria-hidden','true');trophy.setAttribute('class','an-trophy');
    const stroke=document.createElementNS('http://www.w3.org/2000/svg','path');
    stroke.setAttribute('d','M8 3h8v6a4 4 0 0 1-8 0V3ZM8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4M12 13v5m-4 3h8m-6-3h4');
    stroke.setAttribute('fill','none');stroke.setAttribute('stroke','currentColor');stroke.setAttribute('stroke-width','1.6');stroke.setAttribute('stroke-linecap','round');stroke.setAttribute('stroke-linejoin','round');trophy.append(stroke);view.prepend(trophy);
    const stay=button('Продолжить путешествие',()=>ack(false));stay.classList.add('an-secondary');
    async function ack(navigate){
      if(session!==s||s.acking||!d.open)return;
      if(!s.claimed||performance.now()>=s.deadline){expireLease(s);return;}
      if(s.busy){
        // Preserve the click during a lease renewal rather than requiring a second tap.
        s.pendingAck=()=>ack(navigate);[close,view,stay].forEach(b=>b.disabled=true);
        status.textContent='Подтверждаем…';return;
      }
      s.acking=true;[close,view,stay].forEach(b=>b.disabled=true);status.textContent='';
      try{
        const data=await request(s,'ack',{ids:s.ids});
        if(session!==s)return;
        if(data.accountId!==s.id)throw Object.assign(Error('Аккаунт изменился.'),{status:401});
        s.claimed=false;s.completed=true;clearLease(s);disposeView(s);
        if(navigate&&location.pathname!='/achievements'){location.href='/achievements';return;}
      }catch(error){if(session===s){
        if(error.status===401){disposeView(s);clearLease(s);session=null;}
        else if(error.status===409){expireLease(s);}
        else status.textContent=error.message||'Не удалось подтвердить. Повтори попытку.';
      }}
      finally{s.acking=false;[close,view,stay].forEach(b=>b.disabled=false);schedule(s,s.dialog?4000:0);}
    }
    d.addEventListener('cancel',e=>{e.preventDefault();ack(false);});
    d.append(close,emblem,title,sub,grid,count,status,view,stay);document.body.append(d);d.showModal();stay.focus();
  }
  async function check(s){
    if(session!==s||hiddenPage||s.busy||s.acking||document.hidden)return;
    if(s.claimed&&performance.now()>=s.deadline){clearLease(s);disposeView(s);s.claimed=false;}
    if(navigator.onLine===false)return;
    if(s.completed){await checkInvitation(s);return;}
    s.busy=true;let delay=45000;
    try{
      if(s.releasing)await s.releasing;
      if(session!==s||hiddenPage||document.hidden)return;
      if(!s.prepared){const data=await request(s,'prepare');if(session!==s)return;if(data.accountId!==s.id)throw Object.assign(Error('Аккаунт изменился.'),{status:401});s.prepared=true;}
      if(!safe()||!onOwnAppearance(s)){disposeView(s);release(s);delay=5000;return;}
      if(!s.dialog&&document.querySelector('dialog[open]')){delay=3000;return;}
      const started=performance.now();
      const data=await request(s,'claim');if(data.accountId!==s.id)throw Object.assign(Error('Аккаунт изменился.'),{status:401});
      s.claimed=Boolean(data.items?.length);
      if(s.claimed)renewLease(s,started);else clearLease(s);
      if(session!==s||hiddenPage){release(s);return;}
      if(s.claimed&&performance.now()>=s.deadline){expireLease(s);delay=1000;return;}
      if(!safe()||!onOwnAppearance(s)){disposeView(s);release(s);delay=5000;return;}
      const items=data.items||[];
      if(!items.length){disposeView(s);if(data.busy)delay=5000;else{s.completed=true;delay=0;}return;}
      if(!s.dialog||s.ids.join('|')!==items.map(x=>x.id).join('|'))display(s,items);
      delay=s.dialog?40000:3000;
    }catch(error){if(session===s&&error.status===401){disposeView(s);clearLease(s);session=null;}else delay=15000;}
    finally{
      s.busy=false;const pending=s.pendingAck;s.pendingAck=null;
      if(pending&&session===s&&s.dialog?.open)pending();
      else schedule(s,delay);
    }
  }
  // The offer is separate from awards. Its decision is stored on the server,
  // and a theme is changed only by the explicit accept action.
  async function checkInvitation(s){
    if(session!==s||s.invitationDone||s.invitationBusy||s.dialog||ownTheme(s)!=='none')return;
    if(!safe()||!onOwnAppearance(s)||document.querySelector('dialog[open]')){schedule(s,3000);return;}
    s.invitationBusy=true;
    try{
      const data=await api('/api/profile/theme-invitation');
      if(session!==s||data.accountId!==s.id)return;
      if(!data.eligible){s.invitationDone=true;return;}
      if(!safe()||!onOwnAppearance(s)||ownTheme(s)!=='none'||document.querySelector('dialog[open]')){schedule(s,3000);return;}
      showInvitation(s);
    }catch(error){if(session===s&&error.status!==401)schedule(s,15000);}
    finally{s.invitationBusy=false;}
  }
  function showInvitation(s){
    const d=el('dialog',null,'achievement-notice an-invitation');s.dialog=d;d.dataset.noticeTheme='none';
    d.setAttribute('aria-labelledby','themeInvitationTitle');
    // Approved standalone theme-choice demo, mounted in the real authenticated dialog.
    // The markup is static; account fields are set with textContent.
    d.innerHTML="<div class=\"ti-identity\"><strong>Ева</strong><small>@tvoya_lubimaya</small></div><button type=\"button\" class=\"ti-close\" id=\"ti-close\" aria-label=\"Закрыть и оставить свою тему\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"m6 6 12 12M18 6 6 18\"/></svg></button>\n<svg class=\"ti-emblem\" viewBox=\"0 0 72 52\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.15\" aria-hidden=\"true\"><path d=\"M36 8q2 15 16 18-14 3-16 18-2-15-16-18 14-3 16-18Z\"/><path d=\"M25 47C8 42 5 25 14 12M47 47C64 42 67 25 58 12\"/><g fill=\"currentColor\" stroke=\"none\"><path d=\"M11 16q-7-4-7-11 7 3 7 11M11 25q-8-2-10-9 9 2 10 9M15 34q-9 0-13-7 9 0 13 7M21 42q-10 3-15-3 9-3 15 3M61 16q7-4 7-11-7 3-7 11M61 25q8-2 10-9-9 2-10 9M57 34q9 0 13-7-9 0-13 7M51 42q10 3 15-3-9-3-15 3\"/></g></svg>\n<h2 class=\"ti-title\" id=\"themeInvitationTitle\" tabindex=\"-1\" autofocus>Ева, хочешь стать ближе?</h2><p class=\"ti-sub\">Твоя тема сейчас — стандартная. Можно оставить её или выбрать тему Remedium_cavus.</p>\n<div class=\"ti-pair\"><article class=\"ti-card\"><h3>Твоя тема</h3><img class=\"ti-preview\" src=\"/assets/profile-themes/theme-invitation-default-v4.webp\" alt=\"Стандартная тема: серебристая луна над морем\"></article><svg class=\"ti-arrow\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 12h17m-6-6 6 6-6 6\"/></svg><article class=\"ti-card\"><h3>Тема Remedium_cavus</h3><img class=\"ti-preview\" src=\"/assets/profile-themes/theme-invitation-zero-v4.webp\" alt=\"Тема Zero Two: героиня протягивает руку на фоне красной луны\"></article></div>\n<div class=\"ti-actions\"><button type=\"button\" class=\"ti-accept\" id=\"ti-accept\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.4\" aria-hidden=\"true\"><path d=\"M12 2q1 8 10 10-9 2-10 10Q11 14 2 12 11 10 12 2Z\"/></svg>Выбрать тему Remedium</button><button type=\"button\" id=\"ti-keep\">Оставить свою</button></div><p class=\"ti-status\" role=\"status\"></p><p class=\"ti-note\">Настройка изменится только после подтверждения.</p>";
    const close=d.querySelector('#ti-close'),accept=d.querySelector('#ti-accept'),keep=d.querySelector('#ti-keep');
    const status=d.querySelector('.ti-status');
    d.querySelector('.ti-identity strong').textContent=s.user.nickname||'Ева';
    d.querySelector('.ti-identity small').textContent='@'+s.user.login;
    close.onclick=()=>choose('keep');accept.onclick=()=>choose('accept');keep.onclick=()=>choose('keep');
    async function choose(choice){
      if(session!==s||s.invitationBusy||!d.open)return;
      s.invitationBusy=true;[close,accept,keep].forEach(b=>b.disabled=true);status.textContent='';
      try{
        const data=await api('/api/profile/theme-invitation',{method:'POST',body:{accountId:s.id,choice}});
        if(session!==s||data.accountId!==s.id)return;
        s.invitationDone=true;disposeView(s);
        if(data.theme&&data.theme!==ownTheme(s)){
          const updated={...s.user,theme:data.theme,themeKey:data.themeKey};
          // Use the existing appearance controller, without reloading the cinema
          // or touching room membership/playback.
          window.CinemaNav?.setUser(updated);
          if(location.pathname.startsWith('/profile'))window.CinemaNav?.setProfileTheme(data.theme);
          window.dispatchEvent(new CustomEvent('cinema-appearance',{detail:{userId:s.id,theme:data.theme,themeKey:data.themeKey}}));
        }
      }catch(error){if(session===s)status.textContent=error.message||'Не удалось сохранить выбор. Повтори попытку.';}
      finally{s.invitationBusy=false;[close,accept,keep].forEach(b=>b.disabled=false);}
    }
    d.addEventListener('cancel',e=>{e.preventDefault();choose('keep');});
    document.body.append(d);d.showModal();d.querySelector('.ti-title').focus({preventScroll:true});
  }
  window.CinemaAchievementNotice={
    setUser(user){
      if(user?.id===session?.id&&session){const old=ownTheme(session);session.user=user;if(old!==ownTheme(session)&&session.dialog&&!session.acking&&!session.invitationBusy){disposeView(session);release(session);}wake();return;}
      if(session){clearTimeout(session.timer);release(session);clearLease(session);disposeView(session);}
      session=user?.id?{id:user.id,user,token:crypto.randomUUID(),ids:[],prepared:false}:null;wake();
    },
    watchSocket(next){if(socket===next)return;if(socket)events.forEach(e=>socket.off(e,e==='achievements-changed'?awardsChanged:wake));socket=next;if(socket)events.forEach(e=>socket.on(e,e==='achievements-changed'?awardsChanged:wake));},
    setPlaybackGuard(fn){guard=fn;wake();},
    playbackChanged(){if(session&&guard()&&!session.acking&&!session.invitationBusy){disposeView(session);release(session);}wake();}
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&session&&!session.acking&&!session.invitationBusy){disposeView(session);release(session);}wake();});window.addEventListener('online',wake);window.addEventListener('offline',()=>{if(session&&!session.acking&&!session.invitationBusy){disposeView(session);release(session);}});
  window.addEventListener('cinema-presentation',wake);document.addEventListener('close',e=>{if(e.target!==session?.dialog)wake();},true);
  window.addEventListener('pagehide',()=>{hiddenPage=true;if(session){clearTimeout(session.timer);release(session);clearLease(session);disposeView(session);}});
  window.addEventListener('pageshow',()=>{hiddenPage=false;wake();});
})();
