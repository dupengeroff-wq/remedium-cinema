/* Mobile cinema composer: one viewport owner, no document scrollIntoView. */
(() => {
  const chat = document.getElementById('cinemaChat');
  const input = document.getElementById('message');
  const stream = document.getElementById('messages');
  const vv = window.visualViewport;
  if (!chat || !input || !stream || !vv) return;
  const mobile = matchMedia('(pointer: coarse) and (max-width: 899px)');
  let lock = null, frame = 0, releaseTimer = 0;
  const root = document.documentElement;
  function update() {
    frame = 0;
    if (!lock) return;
    if (!mobile.matches || Math.abs(vv.scale - 1) > .015 || chat.hidden) { release(); return; }
    const follow = stream.scrollHeight - stream.clientHeight - stream.scrollTop < 50;
    const available = Math.max(1, vv.height - 8);
    const top = Math.max(4, Math.min(lock.top, available - Math.min(190, available - 4)));
    const height = Math.max(1, Math.min(lock.height, available - top));
    chat.style.setProperty('--chat-anchor-top', `${vv.offsetTop + top}px`);
    chat.style.setProperty('--chat-anchor-left', `${lock.left}px`);
    chat.style.setProperty('--chat-anchor-width', `${lock.width}px`);
    chat.style.setProperty('--chat-anchor-height', `${height}px`);
    if (follow) stream.scrollTop = stream.scrollHeight;
  }
  function schedule() { if (lock && !frame) frame = requestAnimationFrame(update); }
  function acquire() {
    clearTimeout(releaseTimer);
    if (lock || !mobile.matches || Math.abs(vv.scale - 1) > .015 || chat.hidden) return;
    const r = chat.getBoundingClientRect();
    const placeholder = document.createElement('div');
    placeholder.setAttribute('aria-hidden', 'true');
    const style = getComputedStyle(chat);
    Object.assign(placeholder.style, {height: `${r.height}px`, width: '100%', gridColumn: style.gridColumn, gridRow: style.gridRow, margin: style.margin});
    chat.before(placeholder);
    lock = {top: r.top - vv.offsetTop, left: r.left, width: r.width, height: r.height, x: scrollX, y: scrollY, placeholder};
    root.style.setProperty('--chat-page-offset', `${-lock.y}px`);
    update();
    root.classList.add('cinema-chat-locked');
    schedule();
  }
  function release() {
    clearTimeout(releaseTimer);
    if (!lock) return;
    const old = lock; lock = null;
    if (frame) cancelAnimationFrame(frame); frame = 0;
    root.classList.remove('cinema-chat-locked');
    root.style.removeProperty('--chat-page-offset');
    for (const key of ['top','left','width','height']) chat.style.removeProperty(`--chat-anchor-${key}`);
    old.placeholder.remove();
    window.scrollTo({left: old.x, top: old.y, behavior: 'instant'});
  }
  input.addEventListener('focus', acquire);
  input.addEventListener('blur', () => {
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => { if (document.activeElement !== input) release(); }, 350);
  });
  vv.addEventListener('resize', schedule, {passive:true});
  vv.addEventListener('scroll', schedule, {passive:true});
  window.addEventListener('orientationchange', release);
  window.addEventListener('pagehide', release);
  mobile.addEventListener('change', release);
})();
