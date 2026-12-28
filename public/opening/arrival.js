// The destination only retires the handoff marker. It never starts an animation.
(()=>{
  if(location.pathname==='/'&&/^\?arrival=[123]$/.test(location.search)){
    try{history.replaceState(history.state,'','/'+location.hash)}catch{}
  }
  if(document.getElementById('privateLogin')&&'serviceWorker' in navigator&&isSecureContext){
    navigator.serviceWorker.register('/remedium-sw.js',{scope:'/',updateViaCache:'none'}).catch(()=>{});
  }
})();
