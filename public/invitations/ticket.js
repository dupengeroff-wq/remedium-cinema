(()=>{
  const $=id=>document.getElementById(id);
  async function request(url,body){
    const res=await fetch(url,{cache:'no-store',credentials:'same-origin',referrerPolicy:'no-referrer',
      ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    const data=await res.json().catch(()=>null);
    if(!res.ok||!data)throw Object.assign(new Error(data?.error||'Не удалось получить ответ. Попробуй ещё раз.'),{status:res.status});
    return data;
  }
  const format=value=>new Date(value).toLocaleString('ru-RU',{weekday:'short',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',timeZoneName:'short'});
  function showPoster(parent,image){
    const img=parent.querySelector('img');
    img.onerror=()=>{img.hidden=true;};
    if(image)img.src='data:image/webp;base64,'+image;
    else img.removeAttribute('src');
    img.hidden=!image;
  }
  function paint({title,name,startsAt,note,image}){
    $('greeting').textContent=name+', пойдёшь со мной в кино?';
    $('film').textContent=title;
    $('when').dateTime=startsAt;
    $('when').textContent=format(startsAt);
    $('message').textContent=note;
    showPoster(document.querySelector('.ticket .poster'),image);
  }
  if($('builder')){
    $('yes').disabled=$('no').disabled=true;
    window.CinemaTicket={request,format,showPoster,paint};
    return;
  }
  let revision=0,expiry;
  function result(heading,text){
    $('card').hidden=true;
    $('result').hidden=false;
    $('result').querySelector('h1').textContent=heading;
    $('result').querySelector('p').textContent=text;
    clearTimeout(expiry);
  }
  function unavailable(error){
    if(error.status===401)return location.reload();
    result('Приглашение недоступно',error.status===404?
      'Возможно, ответ уже получен, ссылка отозвана или открыта в другом аккаунте.':'Проверь соединение и открой ссылку ещё раз.');
  }
  async function load(){
    const token=location.hash.slice(1),rev=++revision;
    result('Приглашение в кино','Проверяем приглашение…');
    try{
      const data=await request('/api/invitation/view',{token});
      if(rev!==revision)return;
      paint(data);
      $('response').textContent='';
      $('result').hidden=true;
      $('card').hidden=false;
      $('yes').disabled=$('no').disabled=false;
      const check=()=>{
        const left=Date.parse(data.expiresAt)-Date.now();
        if(left>0)expiry=setTimeout(check,Math.min(left,2147483647));
        else result('Время вышло','Срок действия приглашения истёк.');
      };
      check();
      async function answer(accepted){
        if(rev!==revision||$('yes').disabled)return;
        $('yes').disabled=$('no').disabled=true;
        $('response').textContent='Отправляем ответ…';
        try{
          await request('/api/invitation/answer',{token,accepted});
          if(rev!==revision)return;
          result(accepted?'До встречи ♡':'Спасибо за ответ',accepted?'Приглашение принято. '+format(data.startsAt):'Приглашение отклонено.');
          history.replaceState(null,'',location.pathname);
        }catch(e){
          if(rev!==revision)return;
          if(e.status===404||e.status===401)return unavailable(e);
          $('response').textContent='Не удалось подтвердить ответ. Попробуй ещё раз.';
          $('yes').disabled=$('no').disabled=false;
        }
      }
      $('yes').onclick=()=>answer(true);
      $('no').onclick=()=>answer(false);
    }catch(e){if(rev===revision)unavailable(e);}
  }
  window.addEventListener('hashchange',load);
  window.addEventListener('pageshow',e=>{if(e.persisted)load();});
  window.addEventListener('pagehide',()=>{revision++;clearTimeout(expiry);$('card').hidden=true;});
  load();
})();
