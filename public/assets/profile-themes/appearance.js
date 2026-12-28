// No anonymous or cross-account first-paint cache. The server supplies the
// authenticated user's preference, or the owner of the currently displayed profile.
(() => {
  const contract=window.CinemaThemeContract || {defaultTheme:'none',choices:{none:'Default'},legacyDisplay:{}};
  const defaultTheme=contract.defaultTheme;
  const choices=Object.freeze({...contract.choices});
  const legacy=Object.freeze({...contract.legacyDisplay});
  function normalize(theme) {
    if(typeof theme!=='string')return defaultTheme;
    if(Object.hasOwn(choices,theme))return theme;
    return Object.hasOwn(legacy,theme)?legacy[theme]:defaultTheme;
  }
  function keyFor(userId) { return typeof userId==='string' && userId ? 'remediumAppearance:'+userId : null; }
  function remember(userId,theme) {
    const key=keyFor(userId);
    if(!key)return;
    // Synchronization hint only; never used as the source for painting.
    try { const value=normalize(theme);if(localStorage.getItem(key)!==value)localStorage.setItem(key,value); } catch {}
  }
  function apply(theme) {
    const selected=normalize(theme);
    const root=document.documentElement;
    if(selected==='new-year-night')root.dataset.winterTheme='';
    else delete root.dataset.winterTheme;
    if(selected===defaultTheme || selected==='new-year-night')delete root.dataset.siteTheme;
    else root.dataset.siteTheme=selected;
    return selected;
  }
  // The account or profile owner determines the theme. Artwork is never a UI barrier.
  let preview;
  const artUrl='/assets/profile-themes/zero-two-original.jpeg';
  function presentation(){if(typeof window.dispatchEvent==='function'&&typeof CustomEvent==='function')window.dispatchEvent(new CustomEvent('cinema-presentation'));}
  let deviceQuality='full',qualityLoaded=false;
  const qualityKey='remediumGlassQuality';
  function quality() {
    if(!qualityLoaded){
      qualityLoaded=true;
      try { deviceQuality=localStorage.getItem(qualityKey)==='light'?'light':'full'; } catch {}
    }
    return deviceQuality;
  }
  function setGlassQuality(value) {
    qualityLoaded=true;deviceQuality=value==='light'?'light':'full';
    if(deviceQuality==='light')document.documentElement.dataset.glassQuality='light';
    else delete document.documentElement.dataset.glassQuality;
    try{localStorage.setItem(qualityKey,deviceQuality)}catch{}
    presentation();
  }
  function syncQuality() {
    if(quality()==='light')document.documentElement.dataset.glassQuality='light';
    else delete document.documentElement.dataset.glassQuality;
  }
  function pending() {
    const root=document.documentElement;
    root.dataset.appearancePhase='identity';
    root.dataset.appearancePending='';
    window.CinemaBoot?.arm();
    presentation();
  }
  function activeTheme() {const root=document.documentElement;return Object.hasOwn(root.dataset,'winterTheme')?'new-year-night':(root.dataset.siteTheme||defaultTheme);}
  function prepare(theme) {
    if(normalize(theme)==='zero-two'&&!preview&&typeof Image==='function'){
      preview=new Image();
      preview.onerror=()=>{preview=null};
      preview.src=artUrl;
    }
  }
  function reveal(theme) {
    syncQuality();
    const root=document.documentElement;
    const selected=normalize(theme);
    apply(selected);
    delete root.dataset.appearancePending;
    delete root.dataset.appearancePhase;
    window.CinemaBoot?.finish();
    presentation();
    return selected;
  }
  function createPageState(isProfile) {
    let accountId=null, accountTheme=defaultTheme, ownerTheme=isProfile?defaultTheme:null;
    const effective=()=>ownerTheme??accountTheme;
    return {
      setAccount(user) {
        const next=user?.id||null;
        if(next!==accountId || !next)ownerTheme=isProfile?defaultTheme:null;
        accountId=next;
        accountTheme=next?normalize(user.theme):defaultTheme;
        if(next)remember(next,user.theme);
        return effective();
      },
      setOwner(theme) {ownerTheme=isProfile?(accountId?normalize(theme):defaultTheme):null;return effective();},
      effective
    };
  }
  apply(defaultTheme);
  window.CinemaAppearance=Object.freeze({defaultTheme,choices,activeTheme,normalize,keyFor,remember,apply,createPageState,pending,reveal,prepare,quality,setGlassQuality});
})();
