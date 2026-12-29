// Only loaded in an initial destination document, never in the worker or on internal links.
(()=>{
  'use strict';
  const html=document.documentElement;
  const panel=document.getElementById('rc-opening');
  if(!panel)return;
  const theme=document.querySelector('meta[name=theme-color]');
  const session=new AbortController(),options={signal:session.signal};
  const trouble=document.createElement('div');
  trouble.className='rc-recovery';
  trouble.hidden=true;
  panel.append(trouble);
  let joined=false,leaving=false,timer,fade,painted=false;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const frame=requestAnimationFrame(()=>{painted=true});
  function cleanup(){
    if(session.signal.aborted)return;
    session.abort();
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    panel.dispatchEvent(new Event('rc-release'));
    panel.remove();
    document.getElementById('rc-opening-style')?.remove();
    delete html.dataset.rcLaunch;
    if(theme?.dataset.rcOriginal)theme.content=theme.dataset.rcOriginal;
    else if(theme?.hasAttribute('data-rc-added'))theme.remove();
    delete window.CinemaOpening;
  }
  function finish(dialog){
    if(leaving)return;
    leaving=true;
    clearTimeout(timer);
    panel.dataset.leaving='';
    if(!painted||reduced.matches||!panel.animate||document.hidden)return cleanup();
    // A native modal occupies the top layer. Keep the whole scene together during its fade.
    if(dialog?.open)dialog.append(panel);
    fade=panel.animate([{opacity:1},{opacity:0}],{duration:190,easing:'ease-out',fill:'both'});
    fade.finished.then(cleanup,cleanup);
    timer=setTimeout(cleanup,420);
  }
  function check(){
    if(joined&&!html.hasAttribute('data-appearance-pending'))finish();
  }
  function recover(status){
    if(leaving)return;
    clearTimeout(timer);
    if(status){
      // Move the existing retry buttons with their callbacks intact.
      trouble.replaceChildren(...status.childNodes);
    }else{
      const retry=document.createElement('button');
      retry.type='button';
      retry.textContent='Повторить';
      retry.onclick=()=>location.reload();
      trouble.replaceChildren('Не удалось открыть кинозал.',retry);
    }
    trouble.hidden=false;
    panel.dataset.recovery='';
  }
  function waiting(){
    if(leaving)return;
    clearTimeout(timer);
    trouble.hidden=true;
    trouble.replaceChildren();
    delete panel.dataset.recovery;
    timer=setTimeout(()=>recover(),20000);
  }
  window.CinemaOpening=Object.freeze({
    waiting,recover,
    joined(){joined=true;check()},
    login(){finish(document.querySelector('.auth-universe[open]'))}
  });
  waiting();
  addEventListener('cinema-presentation',check,options);
  addEventListener('pagehide',cleanup,options);
  reduced.addEventListener('change',()=>{if(reduced.matches&&leaving)cleanup()},options);
  document.addEventListener('DOMContentLoaded',()=>{
    const login=document.querySelector('.auth-universe[open]');
    if(login)finish(login);
  },options);
})();
