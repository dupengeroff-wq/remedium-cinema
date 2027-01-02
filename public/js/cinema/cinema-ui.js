/* Presentation and fullscreen only. Playback commands are owned by app.js. */
(() => {
  'use strict';
  const shell = document.getElementById('playerShell');
  if (!shell) return;
  const byId = id => document.getElementById(id);
  const controls = shell.querySelector('.controls');
  const actions = shell.querySelector('.movie-actions');
  const shareDialog = byId('movieInvite');
  const finishDialog = byId('finishMovieDialog');
  const icons = {
    play: '<path d="m9 5 11 7-11 7Z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    back: '<path d="M5 8H1.5V4.5M2 8a10 10 0 1 1-.3 7"/><text x="12" y="15.5" text-anchor="middle" stroke="none" fill="currentColor" font-family="Arial,sans-serif" font-size="9" font-weight="700">10</text>',
    forward: '<path d="M19 8h3.5V4.5M22 8a10 10 0 1 0 .3 7"/><text x="12" y="15.5" text-anchor="middle" stroke="none" fill="currentColor" font-family="Arial,sans-serif" font-size="9" font-weight="700">10</text>',
    sound: '<path d="m11 5-6 4H2v6h3l6 4V5ZM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
    muted: '<path d="m11 5-6 4H2v6h3l6 4V5ZM16 9l6 6M22 9l-6 6"/>',
    full: '<path d="M9 3H3v6M15 3h6v6M21 15v6h-6M9 21H3v-6"/>',
    exit: '<path d="M3 9h6V3M21 9h-6V3M15 21v-6h6M9 21v-6H3"/>'
  };
  function icon(id, name, label) {
    const button = byId(id);
    if (!button) return;
    if (button.dataset.icon !== name || !button.firstElementChild) {
      button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
      button.dataset.icon = name;
    }
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
  }
  let playing = false;
  let hideTimer;
  let savedScroll = 0;
  let pending = false;
  // Keep focus in the same attached shell, never reparent an active video/iframe.
  const fullscreenInert=new Set();
  function outsideInert(on){
    if(!on){for(const node of fullscreenInert)node.removeAttribute('inert');fullscreenInert.clear();return;}
    let child=shell;
    while(child&&child!==document.body){
      const parent=child.parentElement;if(!parent)break;
      for(const node of parent.children){
        if(node===child||node===shareDialog||node===finishDialog||node.hasAttribute('inert')||['SCRIPT','STYLE','LINK'].includes(node.tagName))continue;
        node.setAttribute('inert','');fullscreenInert.add(node);
      }
      child=parent;
    }
  }
  const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;
  const active = () => fullscreenElement() === shell || shell.classList.contains('is-fallback');
  // A sibling of the VK iframe inside the existing fullscreen shell. Only
  // new socket messages enter this queue, never a restored chat transcript.
  const caption=document.createElement('div');
  caption.id='cinemaCaption';
  caption.hidden=true;
  caption.setAttribute('aria-hidden','true');
  const line=document.createElement('span');
  const author=document.createElement('bdi');
  const body=document.createTextNode('');
  line.append(author,body);
  caption.append(line);
  shell.append(caption);
  const queue=[];
  let cue=null;
  function clearCaptions(){
    queue.length=0;
    cue?.cancel();
    cue=null;
    caption.hidden=true;
    author.textContent=body.data='';
  }
  function canCaption(){
    return !shell.ownerDocument.hidden && active() && (!fullscreenElement() || fullscreenElement()===shell);
  }
  function showNextCaption(){
    if(!queue.length || !canCaption())return clearCaptions();
    const item=queue.shift();
    author.textContent=item.name+': ';
    body.data=item.text;
    caption.hidden=false;
    // Fit long messages into successive, legible pages without clipping a
    // word or grapheme at the edge of a short landscape viewport.
    const limit=parseFloat(getComputedStyle(caption).lineHeight)*3+1;
    if(caption.offsetHeight>limit){
      const parts=typeof Intl.Segmenter==='function'
        ?Array.from(new Intl.Segmenter('ru').segment(item.text),part=>part.segment)
        :Array.from(item.text);
      let lo=1,hi=parts.length;
      while(lo<hi){
        const mid=Math.ceil((lo+hi)/2);
        body.data=parts.slice(0,mid).join('');
        if(caption.offsetHeight>limit)hi=mid-1;
        else lo=mid;
      }
      const space=parts.lastIndexOf(' ',lo);
      const end=space>lo*.65?space:lo;
      body.data=parts.slice(0,end).join('');
      const rest=parts.slice(end).join('').trimStart();
      if(rest)queue.unshift({name:item.name,text:rest});
    }
    const hold=Math.min(11000,Math.max(5000,body.length*55));
    const duration=hold+600;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animation=cue=caption.animate(reduced?[{opacity:1},{opacity:1}]:[
      {opacity:0},{opacity:1,offset:250/duration},{opacity:1,offset:1-350/duration},{opacity:0}
    ],reduced?hold:duration);
    animation.onfinish=()=>{
      if(cue!==animation)return;
      cue=null;
      showNextCaption();
    };
  }
  function incomingChat({name,text}){
    if(!canCaption())return;
    queue.push({name,text});
    if(!cue)showNextCaption();
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearCaptions();});
  if(window.ResizeObserver){
    new ResizeObserver(()=>{
      const height=controls.offsetHeight-parseFloat(getComputedStyle(controls).paddingTop);
      caption.style.setProperty('--control-height',height+'px');
    }).observe(controls);
  }
  // The two movie actions also exist inline and while paused. Keep their
  // inactivity timer independent of the playback clock and transport bar.
  let actionTimer;
  // WebKit can restore :focus-visible to the trigger after a touch on
  // a dialog. Only keep actions pinned for actual keyboard navigation.
  let keyboardNavigation = false;
  function showActions() {
    clearTimeout(actionTimer);
    actions.classList.remove('actions-idle');
    if (!shell.classList.contains('has-media') || shareDialog.open || finishDialog.open) return;
    actionTimer = setTimeout(() => {
      if (keyboardNavigation && actions.contains(document.activeElement)) return;
      if (!shareDialog.open && !finishDialog.open) actions.classList.add('actions-idle');
    }, 3000);
  }
  const actionChanges = new MutationObserver(showActions);
  for (const dialog of [shareDialog, finishDialog]) {
    actionChanges.observe(dialog, {attributes:true, attributeFilter:['open']});
  }
  actionChanges.observe(byId('vk'), {childList:true});
  byId('video').addEventListener('loadedmetadata', showActions);
  actions.addEventListener('focusout', showActions);
  // Cross-origin frame taps do not bubble. The CSS signal is generated on
  // the iframe element itself, so VK receives the original input unchanged.
  byId('vk').addEventListener('animationstart', event => {
    if (event.animationName === 'rc-frame-interaction' && event.target.tagName === 'IFRAME') showActions();
  });
  const revealControls = () => {
    clearTimeout(hideTimer);
    shell.classList.remove('controls-hidden');
    if (active() && playing) hideTimer = setTimeout(() => {
      // Keep keyboard controls visible while a keyboard user is operating them.
      if (controls.contains(document.activeElement) && document.activeElement.matches(':focus-visible')) return;
      shell.classList.add('controls-hidden');
    }, 3000);
  };
  function reveal() {
    revealControls();
    showActions();
  }
  function refreshFullscreen() {
    const on = active();
    if(!canCaption())clearCaptions();
    shell.classList.toggle('is-fullscreen', on);
    document.body.classList.toggle('cinema-open', on);
    outsideInert(on);
    window.CinemaViewport?.refresh();
    icon('full', on ? 'exit' : 'full', on ? 'Выйти из полного экрана' : 'На весь экран');
    byId('full').setAttribute('aria-pressed', String(on));
    if (on) window.CinemaNotifications?.closeForFullscreen();
    if (!on) {
      showActions();
      clearTimeout(hideTimer);
      shell.classList.remove('controls-hidden');
    } else reveal();
  }
  let rotated=false;
  function fallback(on) {
    if (on) {
      // Keep the iframe attached: moving it can reload an embedded video.
      savedScroll = window.scrollY;
      shell.classList.add('is-fallback');
    } else {
      rotated=false;
      shell.classList.remove('is-fallback');
    }
    refreshFullscreen();
    if (!on){window.scrollTo(0, savedScroll);byId('full').focus({preventScroll:true});}
  }
  async function toggleFullscreen() {
    if (pending) return;
    pending = true;
    try {
      if (shell.classList.contains('is-fallback')) {
        fallback(false);
      } else if (fullscreenElement()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) await exit.call(document);
      } else {
        const request = shell.requestFullscreen || shell.webkitRequestFullscreen;
        if (request) {
          try {
            await request.call(shell);
            refreshFullscreen();
          } catch {
            fallback(true);
          }
        } else fallback(true);
      }
    } finally {
      pending = false;
    }
  }
  // Rotation has no user activation for requestFullscreen on iPhone.
  // Use the existing viewport mode, leaving native VK fullscreen alone.
  const landscape=matchMedia('(orientation: landscape)');
  landscape.addEventListener('change',()=>{
    if(!landscape.matches){
      if(rotated)fallback(false);
      return;
    }
    if((!navigator.maxTouchPoints && !matchMedia('(pointer:coarse)').matches) || innerHeight>600 || document.hidden || pending ||
       active() || fullscreenElement() || !playing || !shell.classList.contains('has-media') ||
       document.querySelector('dialog[open]') ||
       document.activeElement?.closest('input,textarea,select,[contenteditable="true"]'))return;
    const rect=shell.getBoundingClientRect();
    if(rect.bottom<=0 || rect.top>=innerHeight)return;
    rotated=true;
    fallback(true);
  });
  window.CinemaUI = {
    incomingChat,clearCaptions,
    setPlaying(value) {
      const changed = playing !== !!value;
      playing = !!value;
      icon('play', playing ? 'pause' : 'play', playing ? 'Пауза' : 'Воспроизвести');
      byId('play').setAttribute('aria-pressed', String(playing));
      if (changed) reveal();
      else if (!playing) revealControls();
    },
    setMuted(value) {
      icon('sound', value ? 'muted' : 'sound', value ? 'Включить звук' : 'Выключить звук');
      byId('sound').setAttribute('aria-pressed', String(!!value));
    },
    refreshFullscreen,
    toggleFullscreen,
    reveal
  };
  icon('back', 'back', 'Назад на 10 секунд');
  icon('forward', 'forward', 'Вперёд на 10 секунд');
  window.CinemaUI.setPlaying(false);
  window.CinemaUI.setMuted(false);
  refreshFullscreen();
  byId('progress').setAttribute('aria-label', 'Позиция воспроизведения');
  byId('full').onclick = toggleFullscreen;
  const hotZone = document.createElement('div');
  hotZone.className = 'fullscreen-reveal';
  hotZone.setAttribute('aria-hidden', 'true');
  shell.append(hotZone);
  shell.addEventListener('pointermove', reveal, {passive: true});
  shell.addEventListener('pointerdown', () => {
    keyboardNavigation = false;
    reveal();
  }, {passive: true});
  shell.addEventListener('focusin', reveal);
  controls.addEventListener('pointerleave', reveal, {passive: true});
  document.addEventListener('fullscreenchange', refreshFullscreen);
  document.addEventListener('webkitfullscreenchange', refreshFullscreen);
  document.addEventListener('keydown', event => {
    if (event.key === 'Tab' || actions.contains(event.target)) keyboardNavigation = true;
    if (shareDialog.open || finishDialog.open) return;
    if (actions.contains(event.target)) showActions();
    if (event.key === 'Escape' && shell.classList.contains('is-fallback')) {
      event.preventDefault();
      fallback(false);
      byId('full').focus();
    }
    const target = event.target;
    const typing = target instanceof Element && target.closest('input,textarea,select,[contenteditable="true"]');
    if (!typing && !byId('finishMovieDialog')?.open && !event.repeat && event.code === 'KeyF' && !event.ctrlKey && !event.metaKey && !event.altKey && byId('entry').classList.contains('hidden')) {
      event.preventDefault();
      toggleFullscreen();
    }
    if (active()) {
      reveal();
      if(event.key==='Tab'){
        const focusable=[...shell.querySelectorAll('button:not([disabled]),input:not([disabled]),a[href],iframe,video[controls]')].filter(node=>!node.hidden&&node.getClientRects().length);
        const first=focusable[0],last=focusable.at(-1);
        if(first&&last&&(!shell.contains(document.activeElement)||(!event.shiftKey&&document.activeElement===last)||(event.shiftKey&&document.activeElement===first))){
          event.preventDefault();(event.shiftKey?last:first).focus({preventScroll:true});
        }
      }
    }
  });
})();
