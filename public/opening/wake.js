(()=>{
  'use strict';
  const origin=location.protocol==='http:' && ['localhost','127.0.0.1'].includes(location.hostname) ? location.origin : 'https://remedium-cinema-em75.onrender.com';
  const retry=document.getElementById('rc-again');
  let generation=0,timer,active;
  function stop(){
    ++generation;clearTimeout(timer);active?.abort();
  }
  function failed(){stop();document.documentElement?.classList.remove('depart');retry.hidden=false}
  function begin(){
    if(window.top!==window.self)return;
    stop();retry.hidden=true;document.documentElement?.classList.remove('depart');
    const id=generation, end=performance.now()+105000;
    let backoff=850;
    async function probe(){
      if(id!==generation)return;
      const left=end-performance.now();
      if(left<=0||!navigator.onLine)return failed();
      active=new AbortController();
      const request=active;
      const timeout=setTimeout(()=>request.abort(),Math.min(24000,left));
      try{
        const res=await fetch(origin+'/ready',{credentials:'omit',cache:'no-store',redirect:'error',
          referrerPolicy:'no-referrer',headers:{Accept:'application/json'},signal:active.signal});
        if(res.status===200&&/^application\/json(?:;|$)/i.test(res.headers.get('content-type')||'')&&
           (await res.json())?.ok===true&&id===generation&&performance.now()<end){
          stop();
          document.documentElement?.classList.add('depart');
          location.replace(origin+'/?arrival=2');
          return;
        }
      }catch{/* Offline, CORS errors and provider HTML never qualify as ready. */}
      finally{clearTimeout(timeout)}
      if(id!==generation)return;
      timer=setTimeout(probe,Math.max(0,Math.min(backoff,end-performance.now())));
      backoff=Math.min(4800,backoff*1.55);
    }
    probe();
  }
  retry.onclick=begin;
  addEventListener('offline',failed);
  addEventListener('pagehide',stop);
  addEventListener('pageshow',e=>{if(e.persisted)begin()});
  begin();
})();
