/* Match the page artwork's lower edge to the actual profile shell. */
(() => {
  const body = document.body;
  const main = document.getElementById('socialMain');
  if (!body || !main) return;
  const mobile = matchMedia('(max-width:1199px)');
  let frame = null, pending = 0;
  function update() {
    pending = 0;
    if (!mobile.matches || !body.classList.contains('profile-page') || !frame?.isConnected) {
      body.style.removeProperty('--profile-page-art-clip');
      return;
    }
    const b = body.getBoundingClientRect(), f = frame.getBoundingClientRect();
    const w = b.width, h = f.bottom - b.top;
    const l = Math.max(0, f.left - b.left), r = Math.min(w, f.right - b.left);
    // Only the edge-to-edge shell (1px page gutters) bounds the artwork.
    // On wider layouts the scenery continues beside the centered card.
    if (l > 1 || w - r > 1) {
      body.style.removeProperty('--profile-page-art-clip');
      return;
    }
    const radius = Math.min(parseFloat(getComputedStyle(frame).borderBottomLeftRadius) || 0, (r-l)/2, h/2);
    if (!(w > 0 && h > 0 && r > l)) return;
    const n = v => Math.round(v*1000)/1000;
    const q = n(radius), y = n(h-radius), bottom = n(h), left = n(l), right = n(r), width = n(w);
    // All content above the lower corners remains untouched, including the avatar.
    const path = `path("M0 0 H${width} V${y} H${right} A${q} ${q} 0 0 1 ${n(r-radius)} ${bottom} H${n(l+radius)} A${q} ${q} 0 0 1 ${left} ${y} H0 Z")`;
    body.style.setProperty('--profile-page-art-clip',path);
  }
  function schedule() { if (!pending) pending = requestAnimationFrame(update); }
  const observer = new ResizeObserver(schedule);
  observer.observe(body);
  observer.observe(main);
  function sync() {
    const next = main.querySelector(':scope > .profile-view');
    if (frame !== next) {
      if (frame) observer.unobserve(frame);
      frame = next;
      if (frame) observer.observe(frame);
    }
    schedule();
  }
  new MutationObserver(sync).observe(main,{childList:true});
  new MutationObserver(schedule).observe(body,{attributes:true,attributeFilter:['class']});
  mobile.addEventListener('change',schedule);
  window.addEventListener('resize',schedule,{passive:true});
  sync();
})();
