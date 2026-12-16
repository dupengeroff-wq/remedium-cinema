(() => {
  const appearance = window.CinemaAppearance;
  if (!appearance) return;
  const show = (theme) => {
    if (appearance.normalize(theme) === 'new-year-night') appearance.reveal(theme);
  };
  if (parent !== window) {
    try { if (parent.location.origin === location.origin && parent.CinemaAppearance) {
      show(parent.CinemaAppearance.activeTheme()); return;
    } } catch {}
  }
  fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(6000)})
    .then(r=>r.ok?r.json():null).then(data=>show(data?.user?.theme)).catch(()=>{});
})();
