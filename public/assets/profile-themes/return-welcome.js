(() => {
  let user=null, attempted=null, busy=false, dialog=null;
  const root=document.documentElement;
  const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
  const dayWord=n=>n%100>=11&&n%100<=14?'дней':n%10===1?'день':n%10>=2&&n%10<=4?'дня':'дней';
  function show(data){
    dialog=make('dialog',null,'site-question return-welcome');
    dialog.setAttribute('aria-labelledby','returnWelcomeTitle');
    const close=make('button',null,'btn return-welcome-close rc-modal-close');close.type='button';close.setAttribute('aria-label','Закрыть');close.onclick=()=>dialog.close();
    const heart=make('div','❤️','return-welcome-heart');heart.setAttribute('aria-hidden','true');
    const title=make('h2','Привет, '+data.nickname+'!');title.id='returnWelcomeTitle';
    title.tabIndex=-1;title.autofocus=true;
    const next=make('button','Продолжить путешествие','btn primary return-welcome-next');next.type='button';next.onclick=()=>dialog.close();
    dialog.append(close,heart,make('small','С ВОЗВРАЩЕНИЕМ'),title,make('p','Давненько тебя не было. Мы уже успели соскучиться!'),make('p','Рады, что ты снова с нами. ❤️'),make('div',null,'return-welcome-line'),make('small','С последней встречи прошло'),make('strong',data.days+' '+dayWord(data.days),'return-welcome-days'),next,make('small','Твой REMEDIUM CINEMA'));
    document.body.append(dialog);dialog.addEventListener('close',()=>{dialog.remove();dialog=null;},{once:true});dialog.showModal();
  }
  async function check(){
    if(!user||busy||attempted===user.id||document.visibilityState!=='visible'||root.hasAttribute('data-appearance-pending'))return;
    const profile=location.pathname.split('/');if(profile[1]==='profile'&&profile[2]&&profile[2]!==user.id)return;
    if((root.dataset.siteTheme||CinemaAppearance.defaultTheme)!==CinemaAppearance.normalize(user.theme))return;
    if(document.querySelector('dialog[open]'))return;
    const id=user.id;busy=true;
    try{const data=await RC.api('/api/auth/return-welcome',{method:'POST'});if(user?.id!==id||data.userId!==id)return;attempted=id;if(Number.isInteger(data.days)&&data.days>=10)show(data);}
    catch(error){console.warn('Return welcome unavailable',error.status||error.name);}
    finally{busy=false;}
  }
  window.CinemaReturnWelcome={isBusy:()=>busy,setUser(next){if(user?.id!==next?.id){attempted=null;if(dialog?.open)dialog.close();}user=next;queueMicrotask(check);}};
  window.addEventListener('cinema-presentation',check);document.addEventListener('visibilitychange',check);document.addEventListener('close',check,true);
})();
