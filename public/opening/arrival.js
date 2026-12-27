// Loaded only in the destination document selected by the real private gate.
(()=>{
  const sky=document.getElementById('rc-sky');
  if(!sky)return;
  if(document.getElementById('privateLogin')&&'serviceWorker' in navigator&&isSecureContext){
    navigator.serviceWorker.register('/remedium-sw.js',{scope:'/',updateViaCache:'none'}).catch(()=>{});
  }
  try{history.replaceState(history.state,'','/')}catch{}
  const removeSky=async()=>{
    try{await window.retireSky?.()}catch{}
    sky.remove();
    document.getElementById('rc-first-paint')?.remove();
  };
  let done=false;
  async function check(){
    if(done)return;
    const dialog=document.querySelector('dialog.auth-universe[open]');
    const room=document.getElementById('entry');
    if(dialog){
      // A modal lives above the document stacking contexts.
      if(sky.parentNode!==dialog)dialog.append(sky);
    }else if(!room||document.documentElement.hasAttribute('data-appearance-pending')||
      (!room.classList.contains('hidden')&&room.dataset.entryPhase!=='error'))return;
    done=true;
    observer.disconnect();
    if(dialog){
      const images=['moon','water','clouds'].map(name=>{
        const img=new Image();img.src='/assets/auth/'+name+'.webp';return img.decode();
      });
      await Promise.race([Promise.allSettled(images),new Promise(resolve=>setTimeout(resolve,2400))]);
    }
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    clearTimeout(deadline);
    await removeSky();
  }
  const deadline=setTimeout(()=>{
    observer.disconnect();done=true;
    void removeSky();
    if(!document.querySelector('dialog.auth-universe[open]')&&!document.querySelector('.appearance-retry')){
      const button=document.createElement('button');
      button.style.cssText='position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);min-height:48px;z-index:2147483647';
      button.id='rc-again';button.textContent='Повторить';button.onclick=()=>location.reload();
      document.body.append(button);
    }
  },25000);
  const observer=new MutationObserver(check);
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,
    attributeFilter:['data-appearance-pending','data-entry-phase','class','open']});
  check();
})();
