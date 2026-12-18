(() => {
  const {el,api}=RC;
  const mode=matchMedia('(display-mode: standalone)');
  const standalone=()=>Boolean(navigator.standalone || mode.matches);
  const appleMobile=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
  let installPrompt, user, registration;
  let badgeTask=Promise.resolve(),badgeRevision=0;
  let currentSettings;

  if('serviceWorker' in navigator&&isSecureContext){
    registration=navigator.serviceWorker.register('/remedium-sw.js',{scope:'/',updateViaCache:'none'}).then(reg=>{reg.update().catch(()=>{});return reg;}).catch(()=>null);
  }

  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    installPrompt=event;
  });
  window.addEventListener('appinstalled',()=>{installPrompt=null;});

  function tool(label,handler,style='btn') {
    const node=el('button',label,style);
    node.type='button';
    node.addEventListener('click',handler);
    return node;
  }

  function install(returnFocus){
    if(standalone())return;
    if(installPrompt){
      const prompt=installPrompt;
      installPrompt=null;
      prompt.prompt().catch(()=>instructions(returnFocus));
      return;
    }
    instructions(returnFocus);
  }

  function instructions(returnFocus) {
    const dialog=el('dialog',null,'cinema-tool rc-app-install');
    dialog.setAttribute('aria-labelledby','rcAppInstallTitle');
    const header=el('header',null,'cinema-tool-head');
    const title=el('h2','Установить приложение');
    title.id='rcAppInstallTitle';
    title.tabIndex=-1;
    title.autofocus=true;
    const close=tool('',()=>dialog.close(),'cinema-tool-close rc-modal-close');
    close.setAttribute('aria-label','Закрыть инструкцию');
    header.append(title,close);
    const body=el('div',null,'cinema-tool-body rc-app-install-body');
    const image=el('img');image.src='/assets/pwa/remedium-192-v1.png';image.alt='';
    body.append(image);
    const steps=el('ol');
    const help=appleMobile?[
      'Открой REMEDIUM CINEMA в Safari.',
      'Нажми «Поделиться» и выбери «На экран Домой».',
      'Включи «Открыть как веб-приложение», если есть такой переключатель, и нажми «Добавить».'
    ]:[
      'Открой меню браузера или кнопку установки в адресной строке.',
      'Выбери «Установить приложение» или «Добавить на главный экран», если доступно.'
    ];
    for(const step of help)steps.append(el('li',step));
    body.append(steps);
    dialog.append(header,body);
    document.body.append(dialog);
    dialog.addEventListener('close',()=>{dialog.remove();returnFocus?.focus({preventScroll:true});},{once:true});
    dialog.showModal();
  }

  function badge(count) {
    if(!('setAppBadge' in navigator))return;
    const turn=++badgeRevision;
    badgeTask=badgeTask.catch(()=>{}).then(async()=>{
      if(turn!==badgeRevision)return;
      if(user&&count>0)await navigator.setAppBadge(count);
      else if(navigator.clearAppBadge)await navigator.clearAppBadge();
      else await navigator.setAppBadge(0);
    }).catch(()=>{});
  }

  function setUser(next){
    const wasKnown=user!==undefined;
    const id=next?.id||null;
    if(id===user)return;
    const changing=wasKnown||!id;
    user=id;
    if(changing){
      badge(0);
      registration?.then(async reg=>{
        for(const notice of await reg?.getNotifications?.()||[])if(notice.tag.startsWith('rc-app-'))notice.close();
      }).catch(()=>{});
    }
    currentSettings?.reset();
  }

  const categoryLabels={messages:'Личные сообщения',invites:'Приглашения',friends:'Друзья',achievements:'Достижения',updates:'Новости сайта',messagePreview:'Показывать имя и текст личных сообщений',eventPreview:'Показывать имена в заявках и приглашениях',compactPush:'Компактные push (эксперимент)'};
  function settingsSection() {
    const root=el('details',null,'settings-section rc-push-settings');
    root.append(el('summary','Push-уведомления'));
    const info=el('p',null,'rc-push-help');
    const state=el('p',null,'form-status');
    state.setAttribute('role','status');
    const enable=tool('Включить уведомления на устройстве',enablePush);
    const disable=tool('Отключить на этом устройстве',disablePush);
    const fields=el('div');
    root.append(info,enable,disable,fields,state);
    const inputs=new Map();
    for(const [key,label] of Object.entries(categoryLabels)){
      const row=el('label',label,'privacy-row'), input=el('input');
      input.type='checkbox';
      input.addEventListener('change',()=>save(key,input.checked));
      inputs.set(key,input);row.append(input);fields.append(row);
    }
    fields.append(el('p','При включении предпросмотра имена и текст сообщений могут быть видны на заблокированном экране всех твоих устройств.','rc-push-help'));
    fields.append(el('p','Компактный режим проверяет оформление без отдельного заголовка. Строку источника определяет iOS. Выключи режим, чтобы вернуть обычный вид; настройка действует на все твои устройства.','rc-push-help'));
    let busy=false,version=0,config,device,local,changed=false;
    const capable=()=>Boolean(registration&&'Notification' in window&&(!appleMobile||standalone()));

    function draw(){
      const granted=capable()&&Notification.permission==='granted';
      const denied=capable()&&Notification.permission==='denied';
      const enabled=Boolean(config?.enabled&&local);
      info.textContent=appleMobile&&!standalone()?'На iPhone и iPad сначала добавь приложение на экран «Домой» и открой его оттуда.':
        !capable()?'Системные уведомления недоступны в этом браузере.':
        denied?'Разрешение отключено. Его можно изменить в системных настройках уведомлений или разрешениях сайта.':
        enabled?'Уведомления включены на этом устройстве. Категории применяются ко всем твоим устройствам.':
        'Выбери, о каких событиях получать системные уведомления.';
      enable.hidden=!capable()||denied||(enabled&&granted);
      enable.disabled=busy||!config?.publicKey||!device?.pushManager;
      disable.hidden=!capable()||!config?.enabled;
      disable.disabled=busy;
      fields.hidden=!config?.publicKey||!capable();
      for(const [key,input] of inputs){
        input.checked=config?.settings?.[key]===true;
        input.disabled=busy||!config;
      }
    }

    async function read(id,part){
      const result=await api('/api/push/settings');
      if(!root.isConnected||id!==user||part!==version||result.accountId!==id)return false;
      config=result;
      device=await registration;
      if(device&&!device.active)device=await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(()=>resolve(null),5000))]);
      local=await device?.pushManager?.getSubscription();
      return id===user&&part===version;
    }

    async function run(action){
      if(busy||!user)return;
      busy=true;
      const id=user,part=++version;
      state.textContent='';
      try{
        const result=await action(id,part);
        if(id===user&&part===version&&result)state.textContent=result;
      }catch(error){
        if(id===user&&part===version)state.textContent=error.status===401?'Сеанс завершён. Войди снова.':error.message||'Попробуй ещё раз.';
      }finally{
        busy=false;
        if(root.isConnected)draw();
        if(changed){changed=false;refresh();}
      }
    }
    function refresh(){
      if(!root.open||!root.isConnected)return;
      if(busy){changed=true;return;}
      draw();
      if(capable())run(async(id,part)=>{
        if(await read(id,part)&&(!config.publicKey||!device?.pushManager))return 'Системные уведомления временно недоступны.';
      });
    }
    function enablePush(){
      if(busy||!user||!config?.publicKey||!device?.pushManager)return;
      // Safari requires the permission call inside the direct button gesture.
      const asked=Notification.requestPermission();
      run(async(id,part)=>{
        draw();
        if(await asked!=='granted')return 'Разрешение не предоставлено.';
        if(id!==user||part!==version)return;
        const key=Uint8Array.from(atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
        let subscription=await device.pushManager.getSubscription();
        if(subscription?.options.applicationServerKey){
          const existing=new Uint8Array(subscription.options.applicationServerKey);
          if(existing.length!==key.length||existing.some((byte,i)=>byte!==key[i])){
            await subscription.unsubscribe();subscription=null;
          }
        }
        subscription||=await device.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        if(id!==user||part!==version)return;
        const result=await api('/api/push/subscribe',{method:'POST',body:{accountId:id,subscription:subscription.toJSON()}});
        if(result.accountId!==id||id!==user||part!==version)return;
        local=subscription;config.enabled=true;
        return 'Уведомления включены.';
      });
    }
    function disablePush(){
      run(async(id,part)=>{
        draw();
        const active=local;
        await api('/api/push/unsubscribe',{method:'POST',body:{accountId:id,endpoint:active?.endpoint}});
        if(id!==user||part!==version)return;
        local=null;config.enabled=false;
        if(active)await active.unsubscribe();
        return 'Уведомления отключены на этом устройстве.';
      });
    }
    function save(key,value){
      if(busy||!config)return;
      const previous=config.settings;
      config.settings={...previous,[key]:value};
      run(async(id,part)=>{
        try{
          const result=await api('/api/push/settings',{method:'PATCH',body:{accountId:id,settings:{[key]:value}}});
          if(id!==user||part!==version||result.accountId!==id)return;
          config.settings=result.settings;
          return 'Сохранено.';
        }catch(error){
          if(id===user&&part===version)config.settings=previous;
          throw error;
        }
      });
      draw();
    }
    root.addEventListener('toggle',refresh);
    currentSettings={refresh,reset(){
      version++;config=null;local=null;
      state.textContent='';draw();
    }};
    draw();
    return root;
  }

  function themeColor(){
    const root=document.documentElement;
    const styles=getComputedStyle(root);
    const color=(styles.getPropertyValue('--theme-base')||styles.getPropertyValue('--bg')).trim();
    if(/^#[0-9a-f]{3,8}$/i.test(color))document.querySelector('meta[name=theme-color]')?.setAttribute('content',color);
  }
  new MutationObserver(themeColor).observe(document.documentElement,{attributes:true,attributeFilter:['data-site-theme']});
  themeColor();
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)currentSettings?.refresh();
  });

  window.CinemaPwa={standalone,install,setUser,badge,settingsSection};
})();
