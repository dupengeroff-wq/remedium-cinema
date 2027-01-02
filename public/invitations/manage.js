(()=>{
  const {request,format,showPoster,paint}=CinemaTicket;
  const $=id=>document.getElementById(id);
  const api='/api/invitations';
  const labels={accepted:'Принято',declined:'Отклонено',pending:'Ожидает ответа',expired:'Истекло',revoked:'Отозвано'};
  const local=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  const make=(tag,text,cls)=>{
    const node=document.createElement(tag);node.textContent=text;
    if(cls)node.className=cls;
    return node;
  };
  function button(label,fn){
    const b=make('button',label);
    b.type='button';
    b.onclick=async()=>{
      b.disabled=true;
      try{await fn();}catch(e){report(e);}finally{b.disabled=false;}
    };
    return b;
  }
  function report(e){
    $('notice').textContent=e?.message||'Проверь соединение и повтори попытку.';
    $('notice').hidden=false;
    panels.scrollTop=0;
  }
  $('leave').onclick=()=>{
    if(parent!==window)parent.postMessage('close-control',location.origin);
    else location.assign('/profile');
  };
  // An embedded document's visualViewport misses the iOS keyboard. Read
  // the same-origin host viewport without changing the host or its scroll.
  const panels=$('panels');
  const viewport=(window.frameElement?parent:window).visualViewport;
  let frame=0,sceneWidth=innerWidth,sceneHeight=innerHeight;
  function fit(){
    frame=0;
    const field=document.activeElement;
    const editing=panels.contains(field)&&field.matches('input,textarea,select');
    if(!editing||innerWidth!==sceneWidth||innerHeight>sceneHeight){
      sceneWidth=innerWidth;
      sceneHeight=innerHeight;
    }
    const style=document.body.style;
    style.setProperty('--scene-height',sceneHeight+'px');
    const visible=viewport&&viewport.scale===1;
    const top=visible?Math.max(0,Math.min(viewport.offsetTop,innerHeight-viewport.height)):0;
    const height=visible?Math.min(innerHeight-top,viewport.height):innerHeight;
    style.setProperty('--visible-top',top+'px');
    style.setProperty('--visible-height',height+'px');
    if(!editing)return;
    const area=panels.getBoundingClientRect(),box=field.getBoundingClientRect();
    if(box.top<area.top+8)panels.scrollTop+=box.top-area.top-8;
    else if(box.bottom>area.bottom-8)panels.scrollTop+=Math.min(box.top-area.top-8,box.bottom-area.bottom+8);
  }
  function scheduleFit(){
    if(!frame)frame=requestAnimationFrame(fit);
  }
  window.addEventListener('pageshow',()=>{
    viewport?.addEventListener('resize',scheduleFit);
    viewport?.addEventListener('scroll',scheduleFit);
    scheduleFit();
  });
  window.addEventListener('pagehide',()=>{
    viewport?.removeEventListener('resize',scheduleFit);
    viewport?.removeEventListener('scroll',scheduleFit);
    cancelAnimationFrame(frame);
    frame=0;
  });
  window.addEventListener('resize',scheduleFit);
  panels.addEventListener('focusin',scheduleFit);
  panels.addEventListener('focusout',scheduleFit);

  const date=new Date();
  date.setHours(20,0,0,0);
  if(date.getTime()<Date.now()+60000)date.setDate(date.getDate()+1);
  $('date').value=local(date);
  $('date').min=local(new Date());
  $('zone').textContent='Время на этом устройстве · '+Intl.DateTimeFormat().resolvedOptions().timeZone+'. Ссылка закроется не позднее начала сеанса.';
  let account,image=null,source=null,manual=false,loading=false,coverRev=0,searchRev=0,draft;
  request(api+'/recipients').then(data=>{
    account=data.account;
    $('recipient').replaceChildren(new Option('Выбери получателя',''),
      ...data.recipients.map(r=>new Option(r.nickname,r.id)));
    ready();
  }).catch(report);
  function ready(){
    $('preview').disabled=!account||loading;
  }
  function setImage(value,origin,custom){
    image=value;source=origin;manual=custom;
    showPoster($('cover'),image);
    $('clear').hidden=!image;
  }
  function reset(){
    coverRev++;
    loading=false;
    setImage(null,null,false);
    $('progress').textContent='';
    ready();
  }
  async function cover(payload,custom=false){
    const rev=++coverRev;
    loading=true;ready();
    $('progress').textContent='Загружаем обложку…';
    try{
      const data=await request(api+'/poster',payload);
      if(rev!==coverRev)return;
      setImage(data.image,payload.source||null,custom);
      $('progress').textContent='';
      $('url').value='';
      $('urlRow').hidden=true;
      $('link').setAttribute('aria-expanded','false');
    }catch(e){
      if(rev!==coverRev)return;
      $('progress').textContent=e.message+' Можно выбрать другую обложку или оставить звёзды.';
    }finally{
      if(rev===coverRev){loading=false;ready();}
    }
  }
  $('clear').onclick=reset;
  $('upload').onclick=()=>$('file').click();
  $('file').onchange=()=>{
    const file=$('file').files[0];
    $('file').value='';
    if(!file)return;
    const rev=++coverRev;
    loading=false;ready();
    if(file.size>6291456){$('progress').textContent='Выбери файл до 6 МБ.';return;}
    const reader=new FileReader();
    loading=true;ready();
    reader.onload=()=>{if(rev===coverRev)cover({image:reader.result.split(',')[1]},true);};
    reader.onerror=()=>{if(rev===coverRev){loading=false;ready();$('progress').textContent='Файл не читается.';}};
    reader.readAsDataURL(file);
  };
  $('link').onclick=()=>{
    const field=$('urlRow');
    field.hidden=!field.hidden;
    $('link').setAttribute('aria-expanded',String(!field.hidden));
    if(!field.hidden)$('url').focus();
  };
  $('fetch').onclick=()=>{
    const value=$('url').value.trim();
    if(!/^https:\/\//i.test(value)){$('progress').textContent='Вставь HTTPS-ссылку на изображение.';return;}
    cover({source:value},true);
  };
  function hideResults(){
    searchRev++;
    $('matches').hidden=true;
    $('matches').replaceChildren();
  }
  function select(film){
    hideResults();
    $('title').value=film.title.slice(0,160);
    reset();
    if(film.source)cover({source:film.source});
    else if(film.title.length>=2)search(true);
  }
  function options(films,offline=false,more=null){
    const list=$('matches');
    list.hidden=false;
    list.replaceChildren();
    for(const film of films){
      const option=button('',()=>select(film));
      if(/^posters\/[a-z\d-]+\.webp$/i.test(film.source)){
        const thumb=make('img','');thumb.alt='';thumb.loading='lazy';
        thumb.onerror=()=>thumb.remove();thumb.src='/'+film.source;
        option.append(thumb);
      }
      option.append(make('span',film.title+(film.year?' · '+film.year:'')));
      list.append(option);
    }
    if(!films.length)list.append(make('small',offline?'Каталог сейчас недоступен. Можно ввести название вручную.':'Фильмов не найдено. Можно ввести своё название.'));
    if(more)list.append(button('Ещё фильмы',more));
    list.append(button('Закрыть список',hideResults));
    list.scrollTop=0;
  }
  async function search(exactOnly=false){
    const term=$('title').value.trim();
    hideResults();
    if(term.length<2){$('progress').textContent='Введи хотя бы две буквы.';return;}
    const rev=searchRev,art=coverRev;
    $('progress').textContent='Ищем фильм…';
    try{
      const {films,offline}=await request(api+'/find?title='+encodeURIComponent(term));
      if(rev!==searchRev)return;
      $('progress').textContent='';
      if(exactOnly){
        const hit=films.find(f=>f.title.toLowerCase()===term.toLowerCase());
        if(hit&&!manual&&art===coverRev)await cover({source:hit.source});
        return;
      }
      if(films.length===1&&art===coverRev&&!manual){select(films[0]);return;}
      options(films,offline);
      const exact=films.find(f=>f.title.toLowerCase()===term.toLowerCase());
      if(exact&&!manual&&art===coverRev&&source!==exact.source)cover({source:exact.source});
    }catch(e){if(rev===searchRev)$('progress').textContent=e.message;}
  }
  async function historyPage(before){
    hideResults();
    const rev=searchRev;
    $('progress').textContent='Загружаем историю…';
    try{
      const data=await request('/api/profiles/'+account+'?historyOnly=1'+(before?'&beforeWatch='+before:''));
      if(rev!==searchRev)return;
      $('progress').textContent='';
      const rows=data.history||[];
      options(rows.filter(r=>r.movie_title).map(r=>({title:r.movie_title,year:r.release_year,source:r.poster_key})),
        false,rows.length===50?()=>historyPage(rows.at(-1).id):null);
    }catch(e){if(rev===searchRev)$('progress').textContent=e.message;}
  }
  $('title').oninput=()=>{hideResults();if(!manual)reset();else if(!loading)$('progress').textContent='';};
  $('title').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search();}};
  $('url').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('fetch').click();}};
  $('find').onclick=()=>search();
  $('history').onclick=()=>{if(account)historyPage();};
  $('builder').onsubmit=e=>{
    e.preventDefault();
    if(!account||loading)return;
    hideResults();
    const starts=new Date($('date').value);
    if(!(starts>Date.now())||starts-Date.now()>90*86400000){
      $('date').setCustomValidity('Выбери будущее время в пределах 90 дней.');
      $('date').reportValidity();return;
    }
    draft={title:$('title').value.trim(),recipient:$('recipient').value,note:$('note').value.trim(),image,
      startsAt:starts.toISOString(),hours:Number($('ttl').value)};
    if(!draft.title||!draft.note){report(new Error('Заполни название фильма и текст приглашения.'));return;}
    paint({...draft,name:$('recipient').selectedOptions[0].textContent});
    $('error').textContent='';
    $('modal').showModal();
    $('modal').scrollTop=0;
  };
  $('date').oninput=()=>$('date').setCustomValidity('');
  $('close').onclick=()=>$('modal').close();
  $('modal').oncancel=e=>{if($('create').disabled)e.preventDefault();};
  $('create').onclick=async()=>{
    $('close').disabled=$('create').disabled=true;
    try{
      const created=await request(api,draft);
      $('modal').close();
      share(created);
      show(true);
    }catch(e){$('error').textContent=e.message;}
    finally{$('close').disabled=$('create').disabled=false;}
  };

  let shared=null,revision=0,page=0;
  function clearLink(){
    $('address').value='';$('share').hidden=true;shared=null;
  }
  function share({id,token}){
    shared=id;
    $('share').hidden=false;
    $('address').value=location.origin+'/invitation#'+token;
    $('copied').textContent='';
    panels.scrollTop=0;
  }
  $('copy').onclick=async()=>{
    try{
      await navigator.clipboard.writeText($('address').value);
      $('copied').textContent='Ссылка скопирована.';
    }catch{
      $('address').focus();$('address').select();
      $('address').setSelectionRange(0,$('address').value.length);
      $('copied').textContent='Скопируй выделенную ссылку вручную.';
    }
  };
  function row(item){
    const card=make('article','','glass item');
    const line=make('div','','line');
    line.append(make('strong',item.nickname),make('span',labels[item.status],'status '+item.status));
    card.append(line,make('h3',item.title),make('time',format(item.starts_at)));
    if(item.status==='pending'){
      card.append(make('small','Ответ до '+format(item.expires_at)));
      const tools=make('div','','tools');
      for(const [text,op,question] of [['Новая ссылка','renew','Заменить ссылку? Старая перестанет работать.'],
        ['Отозвать','revoke','Отозвать приглашение? Ответить на него больше не получится.']]){
        tools.append(button(text,async()=>{
          if(!confirm(question))return;
          const data=await request(api+'/'+item.id+'/'+op,{});
          if(data.token)share({id:item.id,token:data.token});
          else if(shared===item.id)clearLink();
          await refresh();
        }));
      }
      card.append(tools);
    }
    return card;
  }
  async function refresh(next=false){
    const rev=++revision,target=next?page+1:0;
    try{
      const {items,more}=await request(api+'?page='+target);
      if(rev!==revision)return;
      page=target;
      if(!next)$('items').replaceChildren();
      $('items').append(...items.map(row));
      $('empty').hidden=!!$('items').childElementCount;
      $('more').hidden=!more;
      if(shared&&items.some(i=>i.id===shared&&i.status!=='pending'))clearLink();
    }catch(e){if(rev===revision)report(e);}
  }
  function show(sent){
    $('notice').hidden=true;
    $('new').setAttribute('aria-pressed',String(!sent));
    $('sent').setAttribute('aria-pressed',String(sent));
    $('outbox').hidden=!sent;
    $('builder').hidden=sent;
    panels.scrollTop=0;
    if(sent)refresh();
  }
  $('new').onclick=()=>show(false);
  $('sent').onclick=()=>show(true);
  $('more').onclick=()=>refresh(true);
  $('refreshInvites').onclick=()=>refresh();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('outbox').hidden)refresh();});
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  if(location.search==='?answers')show(true);
})();
