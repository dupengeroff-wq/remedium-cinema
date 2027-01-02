const $=id=>document.getElementById(id);
const socket=io({autoConnect:false});
const video=$('video');
// The attached shell provides the approved inline/fullscreen controls. Only the
// platform's video-only fullscreen mode needs the native video controls.
function bindDirectVideoControls(video,doc){
  let nativeFullscreen=false;
  function sync(){
    const target=doc.fullscreenElement||doc.webkitFullscreenElement;
    video.controls=target===video||nativeFullscreen||video.webkitDisplayingFullscreen===true;
  }
  doc.addEventListener('fullscreenchange',sync);
  doc.addEventListener('webkitfullscreenchange',sync);
  video.addEventListener('webkitbeginfullscreen',()=>{nativeFullscreen=true;sync()});
  video.addEventListener('webkitendfullscreen',()=>{nativeFullscreen=false;sync()});
  sync();
  return sync;
}
const syncVideoControls=bindDirectVideoControls(video,document);
const cinemaMenu=$('cinemaMenu');
const sharedVideoPrefix='Видео из кинозала\n';
CinemaNav.watchUnread(socket);
let room = '', selfPublicId = '', isHost = false, inRoom = false;
let inviting = false;
let serverOffset = 0;
let media = null, mediaId = null, syncVersion = -1;
let vkPlayer = null, generation = 0;
let lastSync = 0, clock = 0, playingState = false, knownDuration = 0;
window.CinemaAchievementNotice?.setPlaybackGuard(()=>inRoom&&(playingState||getPlaying()||pendingAction?.playing===true||guestPlayback?.playing===true||document.fullscreenElement||video.webkitDisplayingFullscreen));
let muted = false, messages = [], chatId = null;
let mediaReady = false, mediaTimer = null, playbackTimer = null;
let pendingSync = null, pendingAction = null, pendingSeek = null;
let guestPlayback = null, autoplayMuted = false, playbackPrompt = '';
let vkPauseTime = null, vkRestoring = false;
let vkRecommendationsDismissed = false;
let chatAttempt = null, sendingChat = null;
const playerScripts = new Map();
const REACTIONS = ['🔥', '🥹', '😍', '🤤', '❤️'];
const params = new URLSearchParams(location.search);
const sessionStorageFallback = new Map();

function storageGet(key) {
  if (sessionStorageFallback.has(key)) return sessionStorageFallback.get(key);
  try { return localStorage.getItem(key); } catch { return null; }
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    sessionStorageFallback.delete(key);
    return true;
  } catch {
    sessionStorageFallback.set(key, value);
    return false;
  }
}

function randomKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

video.muted = false;
video.volume = 1;
function toast(text) {
  const message = $('toast');
  const container = document.querySelector('.cinema-tool[open]') || document.body;
  if (message.parentElement !== container) container.append(message);
  message.textContent = text;
  message.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('toast').style.display = 'none', 3200);
}
function playerStatus(text='') {
  $('playerStatus').textContent=text;
  $('playerStatus').classList.toggle('hidden',!text);
}
function setPlaybackPrompt(mode = '', hint = 'Нажми ▶ внутри плеера') {
  playbackPrompt = mode;
  const button = $('soundPrompt');
  button.classList.toggle('hidden', !['start','sound','retry'].includes(mode));
  button.textContent = mode === 'retry' ? 'Повторить подключение' :
    mode === 'sound' ? 'Включить звук' : isHost ? '▶ Запустить видео' : '▶ Присоединиться к просмотру';
  const nativeHint = $('nativePlaybackHint');
  nativeHint.textContent = mode === 'native' || mode === 'retry' ? hint : '';
  nativeHint.classList.toggle('hidden', !nativeHint.textContent);
}
function waitingForPlaybackTap() {
  return playbackPrompt === 'start' || playbackPrompt === 'native';
}
function refreshSoundButton(){window.CinemaUI.setMuted(muted || autoplayMuted)}
function applyVolume(){
  const silent = muted || autoplayMuted;
  video.muted=silent;video.volume=1;
  try {
    if(mediaReady&&media?.type==='vk'&&vkPlayer){
      if(silent)vkPlayer.mute();else{vkPlayer.unmute();vkPlayer.setVolume(1)}
    }
  }catch(e){console.warn('Volume:',e)}
  refreshSoundButton();
}
function retryGuestPlayer(){
  if(playbackPrompt!=='retry'||isHost||!inRoom||!socket.connected||mediaReady||!mediaId||media?.type!=='vk')return;
  // Only rebuild this viewer's frame. The room and the host keep playing.
  const state=guestPlayback||pendingSync;
  showMedia(media,state?.mediaId===mediaId && state.room===room ? {...state,seek:true} : null);
  socket.emit('request-sync');
}
function resumeLocalPlayback(){
  if(playbackPrompt==='retry')return retryGuestPlayer();
  if (!mediaReady || !inRoom) return;
  const shouldPlay = isHost ? waitingForPlaybackTap() || getPlaying() : guestPlayback?.playing;
  const needsStart = !getPlaying() || waitingForPlaybackTap();
  autoplayMuted = false;
  muted = false;
  setPlaybackPrompt();
  applyVolume();
  if (!shouldPlay || !needsStart) return;
  if (media?.type === 'vk' && !$('vkRecovery').hidden) {
    recoverVkPlayback(true);
    return;
  }
  if (!isHost) syncPlayerPosition(guestPlayback);
  // Playback must be requested directly in the tap handler.
  commandPlayback(true, true);
}
function loadPlayerScript(id,src,available){
  if(available())return Promise.resolve();
  if(playerScripts.has(id))return playerScripts.get(id);
  const promise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.id=id;script.src=src;
    const timeout=setTimeout(()=>fail(new Error('Player API timeout')),15000);
    function fail(error){clearTimeout(timeout);script.remove();playerScripts.delete(id);reject(error)}
    script.onerror=()=>fail(new Error('Player API unavailable'));
    script.onload=()=>{
      clearTimeout(timeout);available()?resolve():fail(new Error('Invalid player API'));
    };
    document.head.append(script);
  });
  playerScripts.set(id,promise);return promise;
}
// A recommendation is a different film. Only the room's selected link is allowed.
function closeUnverifiedPlayer(g,message=CinemaVK.unavailable){
  if(g!==generation)return;
  if(mediaReady)playbackEvent(false,g);
  showMedia(null);
  playerStatus(message);
}
async function loadVkApi(g){
  const load=()=>loadPlayerScript('vkapi','https://vkvideo.ru/js/api/videoplayer.js',()=>!!window.VK?.VideoPlayer);
  try{await load();}
  catch(error){
    if(isHost||g!==generation)throw error;
    await new Promise(resolve=>setTimeout(resolve,900));
    if(g!==generation||!inRoom||isHost)throw error;
    await load();
  }
}
function offerNativePlayback(g){
  if(g!==generation||mediaReady)return;
  clearTimeout(mediaTimer);
  playerStatus();
  setPlaybackPrompt(isHost?'native':'retry','Нажми ▶ внутри VK Видео. Синхронизация пока недоступна.');
}
function armPlayerTimeout(g) {
  clearTimeout(mediaTimer);
  mediaTimer=setTimeout(()=>offerNativePlayback(g),18000);
}

function playerReady(g) {
  if (g !== generation || mediaReady) return;
  mediaReady = true;
  clearTimeout(mediaTimer);
  playerStatus();
  setPlaybackPrompt();
  knownDuration = getDuration();
  applyVolume();
  updateHost();
  const snapshot = pendingSync;
  pendingSync = null;
  if (snapshot) applySync(snapshot);
  if (!isHost && inRoom && socket.connected) socket.emit('request-sync');
}

function playbackEvent(playing, g, ended=false, position=getTime()) {
  if (g !== generation || !mediaReady) return;
  if (!isHost && playing && guestPlayback?.playing === false) {
    if (pendingAction?.playing !== false) commandPlayback(false);
    return;
  }
  const starting = pendingAction?.playing === true;
  if (pendingAction?.playing === playing) clearPlaybackAttempt();
  playingState = playing;
  window.CinemaAchievementNotice?.playbackChanged();
  if (playing) {
    if (!isHost && guestPlayback?.playing && (waitingForPlaybackTap() || !starting)) {
      syncPlayerPosition(guestPlayback);
    }
    setPlaybackPrompt(autoplayMuted ? 'sound' : '');
    playerStatus();
  } else if (!isHost && inRoom && guestPlayback?.playing && !starting) {
    setPlaybackPrompt('start');
  }
  emitPlayback(position, playing, false, ended);
  if (!playing) reportWatch(false);
  updateTimeline();
}

let viewer=null;
let roomTarget={room:params.get('room')||undefined,invite:params.get('invite')||undefined};
let joinFlight=0,joinSequence=0,accountSequence=0;
const reconnect=CinemaReconnect.create({
  socket,getAccount:()=>viewer,verify:()=>RC.api('/api/auth/me'),
  onInvalid:()=>showAccountForm(),
  onChanged:()=>{showAccountForm();location.reload();},
  onStatus:text=>{if(!inRoom&&!joinFlight)showConnectionWait(text)}
});

function openCinemaPanel(panel) {
  const section=panel.classList.contains('watch-item-dialog')?'watchlist':panel.id;
  if(!CinemaNav.sectionVisible(section))return;
  if (panel.open) return;
  CinemaNav.setOpen(false, panel.id !== 'movieInvite');
  if (panel.id === 'wishCompose') {
    if (!inRoom) return toast('Сначала войди в комнату');
    $('wishText').value = '';
    $('wishStatus').textContent = '';
  }
  document.querySelector('.cinema-tool[open]')?.close();
  panel.showModal();
  panel.querySelector('.cinema-tool-body').scrollTop = 0;
  cinemaMenu.querySelector('[data-open-panel="'+panel.id+'"]')?.setAttribute('aria-expanded','true');
  if (panel.id === 'watchlist') { watchLoad(); watchRender(); reviewCollection(); }
  if (panel.id === 'roulettePanel') refreshRouletteView();
}

cinemaMenu.addEventListener('click', event => {
  const entry = event.target.closest('[data-open-panel]');
  if (!entry) return;
  event.preventDefault();
  openCinemaPanel($(entry.dataset.openPanel));
});

for (const panel of document.querySelectorAll('.cinema-tool')) {
  for (const button of panel.querySelectorAll('[data-close-panel]')) {
    button.onclick = () => dismissCinemaPanel(panel);
  }
  panel.addEventListener('click', event => {
    if (event.target !== panel) return;
    // The second click of a confirmation can land on the newly exposed backdrop.
    if (panel.id === 'watchlist' && event.detail > 1) return;
    const {left, right, top, bottom} = panel.getBoundingClientRect();
    if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) dismissCinemaPanel(panel);
  });
  panel.addEventListener('close', () => {
    if (panel.open) return;
    cinemaMenu.querySelector('[data-open-panel="'+panel.id+'"]')?.setAttribute('aria-expanded','false');
    const message = $('toast');
    if (message.parentElement === panel) document.body.append(message);
  });
}

let entryNoticeTimer=null;
function clearEntryNotice(){clearTimeout(entryNoticeTimer);entryNoticeTimer=null;}
function showConnectionWait(text){
  const status=$('entryStatus');
  status.textContent=text;
  status.append(document.createTextNode(' '),RC.button('Повторить',()=>{
    if(!viewer||inRoom||joinFlight)return;
    if(socket.connected)enterRoom();
    else {showConnectionWait('Подключаемся…');reconnect.schedule();}
  }));
  window.CinemaOpening?.recover(status);
}
function waitNotice(flight=0){
  clearEntryNotice();
  entryNoticeTimer=setTimeout(()=>{
    if(!viewer||inRoom||(flight&&joinFlight!==flight))return;
    if(flight)$('entryStatus').textContent='Комната отвечает медленнее обычного…';
    else showConnectionWait('Связь устанавливается медленнее обычного…');
  },4000);
}
function enterRoom() {
  if(!viewer || !socket.connected || inRoom || joinFlight) return;
  window.CinemaOpening?.waiting();
  const flight=++joinSequence;
  joinFlight=flight;
  const sent=Date.now();
  $('entry').dataset.entryPhase='connecting';
  $('entryStatus').textContent='Открываем кинозал…';
  waitNotice(flight);
  socket.timeout(12000).emit('join',roomTarget,(error,response)=>{
    if(joinFlight!==flight) return;
    clearEntryNotice();joinFlight=0;
    if(error || !response?.ok || typeof response.state?.room!=='string'){
      $('entry').classList.remove('hidden');
      $('entry').dataset.entryPhase='error';
      const status=$('entryStatus');
      status.textContent=response?.error||'Связь с комнатой не установилась.';
      status.append(document.createTextNode(' '),
        RC.button('Повторить',enterRoom));
      if(roomTarget.room) status.append(document.createTextNode(' '),
        RC.button('Открыть мой кинозал',()=>{roomTarget={};enterRoom();}));
      window.CinemaOpening?.recover(status);
      return;
    }
    const id=response.state?.room;
    if(typeof id!=='string') return;
    if(room!==id) resetRoomView();
    room=id;
    selfPublicId=response.id;
    symbolGroups=response.personalSymbols||[];
    symbolRevision=response.symbolRevision;
    isHost=!!response.isHost;
    inRoom=true;
    syncVersion=-1;
    roomTarget=isHost?{}:{room:id};
    if(Number.isFinite(response.state.serverTime)){
      serverOffset=response.state.serverTime-(sent+Date.now())/2;
    }
    CinemaNav.setRoom(isHost?null:id);
    history.replaceState(null,'',location.pathname+(isHost?'':'?room='+encodeURIComponent(id))+location.hash);
    $('entry').classList.add('hidden');
    $('roomInfo').textContent='КОМНАТА · '+id;
    $('status').textContent='Подключено';
    $('status').classList.add('is-online');
    wishMessages=response.inbox||[];
    renderWishInbox();
    applyRoomState(response.state,true);
    // A disconnect may have lost the command or only its acknowledgement.
    if(pendingFinish){
      const pending=pendingFinish;
      pendingFinish=null;
      if(isHost&&room===pending.room&&viewer?.id===pending.user&&mediaId===pending.id)
        submitFinish(pending);
    }
    window.CinemaOpening?.joined();
    if(personalDialog.open)updateSymbolSave();
    if(location.hash) openLinkedPanel();
  });
}

function clearAccountRoom() {
  clearEntryNotice();reconnect.suspend();
  inRoom=false;joinFlight=0;viewer=null;isHost=false;selfPublicId=null;
  socket.disconnect();
  room=null;
  roomTarget={room:params.get('room')||undefined,invite:params.get('invite')||undefined};
  resetRoomView();
  wishMessages=[];renderWishInbox();
  $('roomInfo').textContent='';
  $('status').textContent='Не подключено';
  $('status').classList.remove('is-online');
  updateHost();
}
function showAccountForm() {
  accountSequence++;
  document.querySelector('.cinema-tool[open]')?.close();
  clearAccountRoom();
  $('entry').classList.remove('hidden');
  $('entry').dataset.entryPhase='auth';
  CinemaNav.show(false);
  CinemaNav.clearUnread();
  CinemaNav.setRoom(null);
  $('entryStatus').textContent='';
  RC.mount($('accountEntry'),openAccount);
  window.CinemaOpening?.login();
}
function openAccount(user) {
  accountSequence++;
  if(viewer && viewer.id!==user.id)clearAccountRoom();
  reconnect.resume();
  viewer=user;
  socket.auth={accountId:user.id,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone};
  CinemaNav.setUser(user);
  $('accountEntry').replaceChildren();
  CinemaNav.show(true);
  if(!inRoom)$('entry').classList.remove('hidden');
  $('entry').dataset.entryPhase='connecting';
  $('entryStatus').textContent='Подключаемся…';
  waitNotice();
  if(socket.connected) enterRoom();
  else socket.connect();
}
async function initAccount() {
  window.CinemaOpening?.waiting();
  CinemaAppearance.pending();
  const sequence=++accountSequence;
  try {
    const {user}=await RC.initialAccount();
    if(sequence!==accountSequence)return;
    if(user) openAccount(user);
    else showAccountForm();
  } catch (error) {
    if(sequence!==accountSequence)return;
    if(viewer){clearAccountRoom();CinemaNav.show(false);}
    $('entry').classList.remove('hidden');
    CinemaAppearance.reveal(CinemaAppearance.defaultTheme);
    $('entry').dataset.entryPhase='error';
    $('entryStatus').textContent=error.message;
    $('entryStatus').append(RC.button('Повторить',initAccount));
    window.CinemaOpening?.recover($('entryStatus'));
  }
}

async function request(event, data) {
  if (!inRoom || !socket.connected) return {ok: false, error: 'Соединение с комнатой восстанавливается'};
  const expectedRoom=room,expectedUser=viewer?.id,expectedSocket=socket.id;
  return new Promise(resolve => {
    socket.timeout(7000).emit(event, data, (error, result) => {
      if(!inRoom || room!==expectedRoom || viewer?.id!==expectedUser || socket.id!==expectedSocket)
        return resolve({ok:false,error:'Контекст комнаты изменился. Повтори действие после подключения.'});
      resolve(error ? {ok: false, error: 'Сервер не подтвердил действие. Попробуй ещё раз.'} : result || {ok: false});
    });
  });
}

$('invite').onclick = async () => {
  if (!inRoom || !isHost || inviting) return;
  inviting = true;
  updateHost();
  const id = room;
  const result = await request('invite', null);
  inviting = false;
  updateHost();
  if (id !== room) return;
  if (!result.ok) return toast(result.error || 'Не удалось создать приглашение');
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('room', id);
  url.searchParams.set('invite', result.invite);
  if (navigator.share) {
    try {
      await navigator.share({url: url.href});
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url.href);
    toast('Ссылка скопирована');
  } catch {
    await RC.question('input','Скопируй ссылку приглашения', url.href);
  }
};

const movieInvite = $('movieInvite');
const movieInviteStatus = $('movieInviteStatus');
const movieInviteFriends = $('movieInviteFriends');
let invitePickerVersion = 0;

$('shareMovie').onclick = async () => {
  if (!inRoom || !media || !mediaId) return;
  const version = ++invitePickerVersion;
  const selectedRoom = room;
  const selectedFilm = mediaId;
  const shareAsHost = isHost;
  const body = sharedVideoPrefix + media.url;
  $('movieInviteTitle').textContent = shareAsHost ? 'Пригласить друга на фильм' : 'Поделиться видео с другом';
  movieInviteStatus.textContent = 'Загружаем друзей…';
  movieInviteFriends.replaceChildren();
  openCinemaPanel(movieInvite);
  try {
    const {people} = await RC.api('/api/friends');
    if (!movieInvite.open || version !== invitePickerVersion) return;
    const friends = people.filter(person => person.relationship === 'friend');
    movieInviteStatus.textContent = friends.length ? '' : 'Пока нет друзей.';
    for (const person of friends) {
      const row = RC.el('div', null, 'movie-invite-friend');
      const identity = RC.el('div');
      identity.append(RC.el('strong', person.nickname), RC.el('small', '@' + person.login));
      const clientId = crypto.randomUUID();
      const send = RC.button('Отправить', async () => {
        if (!inRoom || room !== selectedRoom || isHost !== shareAsHost || mediaId !== selectedFilm) {
          movieInviteStatus.textContent = 'Фильм сменился. Открой приглашение заново.';
          return;
        }
        if (!shareAsHost && body.length > 2000) {
          movieInviteStatus.textContent = 'Ссылка слишком длинная для личного сообщения.';
          return;
        }
        const buttons = movieInviteFriends.querySelectorAll('button');
        for (const button of buttons) button.disabled = true;
        movieInviteStatus.textContent = 'Отправляем…';
        try {
          let dialog;
          if (shareAsHost) {
            dialog = await RC.api('/api/friends/' + encodeURIComponent(person.id) + '/invite', {method:'POST',body:{clientId}});
          } else {
            dialog = await RC.api('/api/dialogs', {method:'POST', body:{userId:person.id}});
            await RC.api('/api/dialogs/' + dialog.id + '/messages', {method:'POST', body:{body,clientId}});
          }
          const sent = shareAsHost ? 'Приглашение отправлено.' : 'Ссылка на видео отправлена.';
          toast(sent);
          if (!movieInvite.open || version !== invitePickerVersion) return;
          const openDialog = RC.link('Открыть диалог', '/messages/' + dialog.id, 'btn message-dialog-link');
          openDialog.prepend(CinemaNav.messageIcon());
          movieInviteStatus.replaceChildren(sent + ' ', openDialog);
          movieInviteFriends.replaceChildren();
        } catch (error) {
          if (!movieInvite.open || version !== invitePickerVersion) return;
          movieInviteStatus.textContent = error.message;
          for (const button of buttons) button.disabled = false;
        }
      });
      send.setAttribute('aria-label', (shareAsHost ? 'Отправить приглашение: ' : 'Отправить ссылку: ') + person.nickname);
      row.append(identity, send);
      movieInviteFriends.append(row);
    }
  } catch (error) {
    if (movieInvite.open && version === invitePickerVersion) movieInviteStatus.textContent = error.message;
  }
};

const finishDialog=$('finishMovieDialog');
let finishMediaId=null;
let finishingMovie=false;
let pendingFinish=null;

function playerIsFullscreen(){
  return Boolean(document.fullscreenElement||document.webkitFullscreenElement
    ||video.webkitDisplayingFullscreen||$('playerShell').classList.contains('is-fullscreen'));
}

function canFinishMovie(){
  return inRoom&&isHost&&Boolean(mediaId);
}

// Site fullscreen keeps our confirmation dialog available to the host.
// In a native video or third-party fullscreen the site cannot present it.
function outsidePlayerShellFullscreen(){
  const element=document.fullscreenElement||document.webkitFullscreenElement;
  return Boolean(video.webkitDisplayingFullscreen||(element&&element!==$('playerShell')));
}

$('finishMovie').onclick=()=>{
  if(!canFinishMovie()||outsidePlayerShellFullscreen()||finishingMovie||finishDialog.open) return;
  finishMediaId=mediaId;
  $('finishMovieStatus').textContent='';
  finishDialog.showModal();
};
$('continueMovie').onclick=()=>finishDialog.close();
$('finishMovieForm').onsubmit=async event=>{
  event.preventDefault();
  if(finishingMovie||!finishDialog.open||!canFinishMovie()||outsidePlayerShellFullscreen()||finishMediaId!==mediaId) return;
  await submitFinish({room,user:viewer.id,id:finishMediaId});
};
async function submitFinish(attempt) {
  finishingMovie=attempt;
  $('confirmFinishMovie').disabled=true;
  try {
    const response=await request('watch-finish',{mediaId:attempt.id});
    if(finishingMovie!==attempt || room!==attempt.room || mediaId!==attempt.id)return;
    if(response.ok){
      if(response.state)applyRoomState(response.state);
      finishDialog.close();
    }else if(inRoom){
      const error=response.error||'Не удалось завершить фильм.';
      if(finishDialog.open)$('finishMovieStatus').textContent=error;
      else toast(error);
    }
  } finally {
    if(finishingMovie===attempt){
      finishingMovie=false;
      $('confirmFinishMovie').disabled=false;
    }
  }
}
function closeFinishOnFullscreen(){
  if(finishDialog.open&&outsidePlayerShellFullscreen()) finishDialog.close();
}
document.addEventListener('fullscreenchange',closeFinishOnFullscreen);
document.addEventListener('webkitfullscreenchange',closeFinishOnFullscreen);
video.addEventListener('webkitbeginfullscreen',()=>finishDialog.close());

function updateHost() {
  const canControl = inRoom && isHost;
  document.body.classList.toggle('guest-view', !isHost);
  $('roomInviteActions').hidden = !isHost;
  $('movieSetup').hidden = !isHost;
  $('invite').disabled = !canControl || inviting;
  movieSourceToggle.disabled = !canControl;
  if (!isHost) { cancelMovieSourceAttempt(); closeMovieSource(false); }
  $('load').disabled = !canControl || !!sourceAttempt;
  $('url').disabled = !canControl || !!sourceAttempt;
  queueMicrotask(() => {syncMovieSourceButton(); refreshMovieSourceConfirmation();});
  const shareLabel = isHost ? 'Пригласить друга на фильм' : 'Поделиться видео с другом';
  $('shareMovie').hidden = !inRoom || !media;
  $('finishMovie').hidden = !canFinishMovie();
  if(finishDialog.open && (!canFinishMovie() || finishMediaId!==mediaId)) finishDialog.close();
  $('shareMovie').title = shareLabel;
  $('shareMovie').setAttribute('aria-label', shareLabel);
  $('playerShell').classList.toggle('has-media', !!media);
  for (const id of ['play', 'back', 'forward', 'progress']) {
    $(id).disabled = !canControl || !media || !mediaReady;
  }
  $('role').hidden = !inRoom || !viewer;
  $('roleName').textContent = viewer ? 'Вы: ' + viewer.nickname : '';
  $('roleCrown').hidden = !isHost;
  $('sound').disabled = !mediaReady || !inRoom;
  $('full').disabled = !media;
  $('message').disabled = !inRoom;
  $('send').disabled = !inRoom || !!sendingChat;
  updatePauseButton();
  syncVideoControls();
  refreshSoundButton();
  updateVkRecovery();
}

// Presentation of the existing source input; the room's media command is unchanged.
const movieSourceToggle = $('movieSourceToggle');
const movieSourcePanel = $('movieSourcePanel');
const movieSourceStatus = $('movieSourceStatus');
let sourceAttempt = null, sourcePositionFrame = 0;
function setMovieSourceStatus(text = '') {
  movieSourceStatus.textContent = text;
  movieSourceStatus.hidden = !text;
  if (!movieSourcePanel.hidden) {
    scheduleMovieSourcePosition();
    if(text)requestAnimationFrame(()=>{movieSourcePanel.scrollTop=movieSourcePanel.scrollHeight;});
  }
}
function syncMovieSourceButton() {
  const height = $('invite').getBoundingClientRect().height;
  const actions = $('roomInviteActions');
  const size = height + 'px';
  if (height > 0 && actions.style.getPropertyValue('--movie-source-size') !== size) actions.style.setProperty('--movie-source-size', size);
}
// The absolute panel and the player share the page's positioned container.
 // Scrolling moves both together, including WebKit's asynchronous scroll frames.
function positionMovieSource() {
  sourcePositionFrame = 0;
  if (movieSourcePanel.hidden) return;
  const viewport = window.visualViewport;
  const vx = viewport?.offsetLeft || 0, vy = viewport?.offsetTop || 0;
  const vw = viewport?.width || document.documentElement.clientWidth;
  const vh = viewport?.height || window.innerHeight;
  const player = $('playerShell').getBoundingClientRect();
  const parent = movieSourcePanel.offsetParent;
  if (!parent || !player.width || !player.height) return;
  const origin = parent.getBoundingClientRect();
  const width = Math.max(1, Math.min(280, player.width - 24, vw - 16));
  // Preserve all child sizes. A short player/keyboard may require internal
  // scrolling, but never touches the player or the surrounding page layout.
  // On phones the status text must fit even if the player is shorter than the form.
  const maxHeight = Math.max(1, vh - 16);
  movieSourcePanel.style.width = width + 'px';
  movieSourcePanel.style.maxHeight = maxHeight + 'px';
  const panel = movieSourcePanel.getBoundingClientRect();
  const centeredLeft = player.left + (player.width - panel.width) / 2;
  const centeredTop = player.top + (player.height - panel.height) / 2;
  // Only adapt when the centered panel cannot fit in the visible viewport.
  // Normal geometry is exact and resumes automatically after viewport recovery.
  const left = Math.max(vx + 8, Math.min(centeredLeft, vx + vw - 8 - panel.width));
  const top = Math.max(vy + 8, Math.min(centeredTop, vy + vh - 8 - panel.height));
  movieSourcePanel.style.left = (left - origin.left - parent.clientLeft + parent.scrollLeft) + 'px';
  movieSourcePanel.style.top = (top - origin.top - parent.clientTop + parent.scrollTop) + 'px';
}
function scheduleMovieSourcePosition() {
  if (!movieSourcePanel.hidden && !sourcePositionFrame)
    sourcePositionFrame = requestAnimationFrame(positionMovieSource);
}
function closeMovieSource(restoreFocus = false) {
  if (movieSourcePanel.hidden) return;
  const hadFocus = movieSourcePanel.contains(document.activeElement);
  movieSourcePanel.hidden = true;
  movieSourceToggle.setAttribute('aria-expanded', 'false');
  if (sourcePositionFrame) cancelAnimationFrame(sourcePositionFrame);
  sourcePositionFrame = 0;
  if (restoreFocus && hadFocus && !movieSourceToggle.disabled)
    movieSourceToggle.focus({preventScroll:true});
}
movieSourceToggle.onclick = () => {
  if (!movieSourcePanel.hidden) return closeMovieSource(true);
  if (!inRoom || !isHost) return;
  movieSourcePanel.hidden = false;
  movieSourceToggle.setAttribute('aria-expanded', 'true');
  positionMovieSource(); // no autofocus, scroll lock, or document reflow
};
$('movieSourceClose').onclick = () => closeMovieSource(true);
document.addEventListener('pointerdown', event => {
  if (!movieSourcePanel.hidden && !movieSourcePanel.contains(event.target) &&
      !movieSourceToggle.contains(event.target)) closeMovieSource(false);
}, true);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !movieSourcePanel.hidden) {
    event.preventDefault(); event.stopPropagation(); closeMovieSource(true);
  }
}, true);
window.addEventListener('resize', () => {syncMovieSourceButton(); scheduleMovieSourcePosition();}, {passive:true});
window.addEventListener('scroll', scheduleMovieSourcePosition, {capture:true, passive:true});
window.visualViewport?.addEventListener('resize', scheduleMovieSourcePosition, {passive:true});
window.visualViewport?.addEventListener('scroll', scheduleMovieSourcePosition, {passive:true});
$('url').addEventListener('focus', scheduleMovieSourcePosition);
$('url').addEventListener('blur', scheduleMovieSourcePosition);
if (window.ResizeObserver) {
  // A size write inside the observer delivery can cause WebKit to deliver
  // another resize notification in the same frame. Keep the existing size
  // calculation, but coalesce writes in the next animation frame.
  let inviteResizeFrame = 0;
  new ResizeObserver(() => {
    if (inviteResizeFrame) return;
    inviteResizeFrame = requestAnimationFrame(() => {
      inviteResizeFrame = 0;
      syncMovieSourceButton(); scheduleMovieSourcePosition();
    });
  }).observe($('invite'));
}
if (window.ResizeObserver) {
  const sourceGeometryObserver = new ResizeObserver(scheduleMovieSourcePosition);
  sourceGeometryObserver.observe($('playerShell'));
  sourceGeometryObserver.observe(movieSourcePanel);
}
function cancelMovieSourceAttempt() {
  if (sourceAttempt) clearTimeout(sourceAttempt.timer);
  sourceAttempt = null;
}
// Never insert the supplied markup. Only the exact VK player address
// is sent to the server, where the domain and both IDs are checked again.
function vkPlayerInput(value){
  const pasted=value.trim();
  if(!pasted)return '';
  const src=/^<iframe\s+[^<>]*?\bsrc\s*=\s*(["'])([^"'<>]+)\1[^<>]*>\s*<\/iframe>$/i.exec(pasted);
  return (src?src[2]:pasted).replaceAll('&amp;','&');
}
function finishMovieSourceAttempt(attempt, error = '') {
  if (sourceAttempt !== attempt) return;
  cancelMovieSourceAttempt();
  setMovieSourceStatus(error);
  if(error&&attempt.accepted&&viewer?.canControl){
    // Optional recovery for videos where VK provides a specific embed code.
    const input=document.createElement('input');
    input.className='field';
    input.placeholder='Код плеера VK (необязательно)';
    input.setAttribute('aria-label',input.placeholder);
    input.maxLength=4096;
    input.autocomplete='off';
    const feedback=document.createElement('span');
    const retry=RC.button('Применить код VK',async()=>{
      const current=()=>input.isConnected&&!sourceAttempt&&inRoom&&isHost&&room===attempt.room&&$('url').value.trim()===attempt.url;
      if(!current()||retry.disabled)return;
      const player=vkPlayerInput(input.value);
      if(!player){input.focus();return;}
      retry.disabled=true;
      try{
        await RC.api('/api/media/player',{method:'POST',body:{url:attempt.url,player},signal:AbortSignal.timeout(15000)});
        if(current())$('load').click();
      }catch(reason){
        if(current())feedback.textContent=reason.message||'Не удалось применить код VK.';
      }finally{retry.disabled=false;}
    });
    movieSourceStatus.append(document.createElement('br'),input,retry,feedback);
    scheduleMovieSourcePosition();
  }
  updateHost();
  if (!error && $('url').value.trim() === attempt.url) closeMovieSource(true);
}
function refreshMovieSourceConfirmation() {
  const attempt = sourceAttempt;
  if (!attempt?.accepted || room !== attempt.room || !isHost) return;
  if (mediaId === attempt.previousMediaId || !mediaId) return;
  if (attempt.mediaId && attempt.mediaId !== mediaId)
    return finishMovieSourceAttempt(attempt, 'Фильм уже сменился. Проверь ссылку.');
  attempt.mediaId = mediaId;
  if (mediaReady) return finishMovieSourceAttempt(attempt);
  const error = $('playerStatus').textContent;
  if (error && error !== 'Загружаем видео…')
    return finishMovieSourceAttempt(attempt, error);
  const nativeHint = $('nativePlaybackHint');
  if (!nativeHint.classList.contains('hidden') && nativeHint.textContent)
    return finishMovieSourceAttempt(attempt, nativeHint.textContent);
}
const movieSourcePlaybackObserver = new MutationObserver(refreshMovieSourceConfirmation);
for (const id of ['playerStatus','nativePlaybackHint']) {
  movieSourcePlaybackObserver.observe($(id), {childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:['class']});
}
$('load').onclick = async () => {
  if (!inRoom || !isHost || sourceAttempt) return;
  const url = $('url').value.trim();
  if (!url) return setMovieSourceStatus('Вставь ссылку на видео');
  if(!CinemaVK.parse(url))return setMovieSourceStatus(CinemaVK.unsupported);
  const attempt = {url, room, previousMediaId:mediaId, accepted:false, mediaId:null};
  sourceAttempt = attempt;
  setMovieSourceStatus('Проверяем ссылку…');
  updateHost();
  try {
    const response = await request('media', {url,chatId});
    if (sourceAttempt !== attempt) return;
    if (!response.ok) return finishMovieSourceAttempt(attempt, response.error || 'Не удалось загрузить видео');
    attempt.accepted = true;
    setMovieSourceStatus('Источник принят. Открываем видео…');
    attempt.timer = setTimeout(() => {
      finishMovieSourceAttempt(attempt, 'Не удалось подтвердить готовность видео. Проверь ссылку или открой ролик в плеере.');
    }, 24000);
    refreshMovieSourceConfirmation();
  } catch {
    finishMovieSourceAttempt(attempt, 'Не удалось загрузить видео. Попробуй ещё раз.');
  }
};
$('url').addEventListener('input', () => {
  if (!sourceAttempt) setMovieSourceStatus();
});

function showMedia(m, recovery = null){
  hidePauseNotice();
  const g=++generation;
  mediaReady=false;pendingSync=recovery;pendingSeek=null;
  guestPlayback=isHost?null:recovery;
  if(!recovery)autoplayMuted=false;
  clearTimeout(mediaTimer);
  clearPlaybackAttempt();
  video.onloadedmetadata=null;video.oncanplay=null;video.onerror=null;
  try{video.pause()}catch{}
  try{vkPlayer?.destroy()}catch{}
  vkPlayer=null;
  video.removeAttribute('src');video.load();video.style.display='none';
  $('vk').style.display='none';
  $('vk').replaceChildren();
  knownDuration=0;playingState=false;
  clock=recovery?syncPosition(recovery):0;
  vkPauseTime=recovery?clock:null;
  vkRestoring=!!recovery;
  vkRecommendationsDismissed=recovery?.dismissed===true;
  refreshSoundButton();setPlaybackPrompt();
  $('placeholder').classList.toggle('hidden',!!m);
  updateHost();updateTimeline();playerStatus(m?'Загружаем видео…':'');
  if(!m)return;
  armPlayerTimeout(g);
  if(m.type==='vk'){
    const frame=document.createElement('iframe');
    const source=CinemaVK.parse(m.url);
    const embed=source&&CinemaVK.embed(m.embed,source.key);
    if(!embed){
      clearTimeout(mediaTimer);playerStatus(CinemaVK.unavailable);return;
    }
    const address=new URL(embed);
    if(!address.searchParams.has('hd')){
      address.searchParams.delete('js_api');
      address.searchParams.set('hd','2');
      address.searchParams.set('js_api','1');
    }
    const frameLoaded=new Promise(resolve=>frame.addEventListener('load',resolve,{once:true}));
    frame.src=address.href;frame.title='VK Видео';frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';
    $('vk').append(frame);$('vk').style.display='block';
    // VK sends init only once. If the WebKit fallback reached about:blank,
    // bind again on the real load, without reloading the film or losing sync.
    loadVkApi(g).then(()=>{
      if(g!==generation)return;
      const fallback=setTimeout(connect,1500);
      frameLoaded.then(()=>{clearTimeout(fallback);connect();});
    }).catch(()=>offerNativePlayback(g));
    function connect(){
      if(g!==generation||mediaReady||vkPlayer?.getState?.()==='error')return;
      try{
        vkPlayer?.destroy();
        vkPlayer=VK.VideoPlayer(frame);
        listen();
      }catch{offerNativePlayback(g);}
    }
    function listen(){
      // Event names are part of the public API. Do not look up lower-case
      // properties on Events: official SDK versions use upper-case keys.
      const observe=data=>{
        if(g!==generation)return;
        if(Number.isFinite(data?.duration))knownDuration=data.duration;
        if(Number.isFinite(data?.time)&&!pendingSeek)clock=data.time;
      };
      vkPlayer.on('inited',data=>{observe(data);playerReady(g)});
      vkPlayer.on('timeupdate',data=>{
        if(g!==generation)return;
        observe(data);
        if(!mediaReady&&data?.duration>0&&data.state==='playing')playerReady(g);
        updateTimeline();
      });
      vkPlayer.on('seeked',data=>{
        if(g!==generation)return;
        observe(data);
        if(vkPauseTime!==null && (!vkRestoring || getTime()>0))vkPauseTime=getTime();
        sendSync(true);
      });
      for(const event of ['started','resumed'])vkPlayer.on(event,data=>{
        if(g!==generation)return;
        observe(data);vkRecommendationsDismissed=false;
        if(!mediaReady)playerReady(g);
        // Some embeds defer seeking until playback starts.
        if(vkRestoring && (isHost || guestPlayback?.playing)){
          vkRestoring=false;
          pendingSeek=null;
          syncPlayerPosition(isHost?{time:vkPauseTime,seek:true}:guestPlayback);
        }
        vkPauseTime=null;
        playbackEvent(true,g);
      });
      for(const event of ['paused','ended'])vkPlayer.on(event,data=>{
        if(g!==generation)return;
        const previousTime=clock;
        observe(data);
        const time=getTime();
        const duration=getDuration();
        const ended=event==='ended'&&duration>0&&Math.max(time,previousTime)>=duration-2;
        if(playingState || vkPauseTime!==null){
          vkPauseTime=ended?0:(time || (pendingSeek?0:vkPauseTime??previousTime));
        }
        playbackEvent(false,g,ended,ended?duration:time);
      });
      vkPlayer.on('recommendationsLoaded',data=>{
        if(g!==generation || !mediaReady || getPlaying() || !data?.videos?.length)return;
        vkRecommendationsDismissed=false;
        vkPauseTime??=getTime();
        updateVkRecovery();
      });
      vkPlayer.on('volumechange',data=>{
        if(g!==generation||autoplayMuted||typeof data?.muted!=='boolean')return;
        muted=data.muted;refreshSoundButton();
      });
      vkPlayer.on('autoplaySoundProhibited',()=>{
        if (g === generation && !autoplayMuted && !muted) reportAutoplayBlocked();
      });
      vkPlayer.on('recommendationClicked',()=>closeUnverifiedPlayer(g,
        'Для смены фильма добавь проверенную ссылку VK Видео.'));
      vkPlayer.on('error',()=>{
        if(g!==generation)return;
        clearTimeout(mediaTimer);clearPlaybackAttempt();mediaReady=false;playingState=false;
        pendingSync=guestPlayback;
        updateHost();updateTimeline();
        if(!isHost){
          playerStatus();
          setPlaybackPrompt('retry','Ошибка VK Видео. Проверь доступ к ролику.');
          return;
        }
        setPlaybackPrompt();
        playerStatus('VK не может воспроизвести ролик. Проверь доступ к нему и разрешение на встраивание.');
      });
      // The SDK can be attached after the iframe has already initialized.
      // Its cached state is usable only after a real state/duration arrives.
      if(vkPlayer.getDuration?.()>0||['playing','paused','ended'].includes(vkPlayer.getState?.()))playerReady(g);
    }
  }
}
function finiteTime(value,fallback=0){return Number.isFinite(value)&&value>=0?value:fallback}
function getTime(){
  if(pendingSeek){
    if(Date.now()<pendingSeek.until)return pendingSeek.time;
    pendingSeek=null;
  }
  if(!mediaReady)return clock;
  try{
    if(media?.type==='vk')return finiteTime(vkPlayer?.getCurrentTime(),clock);
    if(media?.type==='video')return finiteTime(video.currentTime,clock);
  }catch{}
  return clock;
}
function getDuration(){
  if(!mediaReady)return knownDuration;
  try{
    let value=0;
    if(media?.type==='vk')value=vkPlayer?.getDuration();
    if(media?.type==='video')value=video.duration;
    return finiteTime(value,knownDuration)||knownDuration;
  }catch{return knownDuration}
}
function getPlaying(){
  if(!mediaReady)return playingState;
  try{
    if(media?.type==='vk'){
      const state=vkPlayer?.getState();
      return state==='playing'?true:['paused','ended','unstarted'].includes(state)?false:playingState;
    }
    if(media?.type==='video')return !video.paused&&!video.ended&&(video.readyState>=3||playingState);
  }catch{}
  return playingState;
}
function emitPlayback(time, playing, seek = false, ended = false) {
  if (!inRoom || !socket.connected || !isHost || !mediaId) return;
  socket.emit('sync', {mediaId, time:finiteTime(time),duration:getDuration(),playing,seek,ended});
  lastSync = Date.now();
}

function sendSync(seek = false) {
  if (!mediaReady || !isHost) return;
  clock = getTime();
  playingState = getPlaying();
  emitPlayback(clock, playingState, seek);
  updateTimeline();
}

function clearPlaybackAttempt() {
  clearTimeout(playbackTimer);
  pendingAction = null;
}

function reportAutoplayBlocked(action = pendingAction) {
  if (!mediaReady || !inRoom || (action && pendingAction !== action)) return;
  if (action?.playing === false || (!action && waitingForPlaybackTap()) || (!isHost && !guestPlayback?.playing)) return;
  if (action?.recoverVk) {
    // VK has no command to dismiss its recommendation screen. Recreate the same embed at the saved time.
    const state = isHost ? action.recoverVk : guestPlayback;
    showMedia(media, {...state, seek:true});
    return;
  }
  clearPlaybackAttempt();

  if (!isHost && !action?.fromTap && !muted && !autoplayMuted) {
    autoplayMuted = true;
    applyVolume();
    commandPlayback(true);
    return;
  }
  if (media.type === 'video' || !action?.fromTap) setPlaybackPrompt('start');
  else setPlaybackPrompt('native');
  if (isHost) sendSync();
  updateTimeline();
}

function commandPlayback(playing, fromTap = false, recoverVk = null) {
  const action = {playing, fromTap, recoverVk};
  clearPlaybackAttempt();
  pendingAction = action;
  playbackTimer = setTimeout(() => {
    if (pendingAction !== action) return;
    if (playing && !getPlaying()) {
      reportAutoplayBlocked(action);
      return;
    }
    clearPlaybackAttempt();
    if (playing) setPlaybackPrompt(autoplayMuted ? 'sound' : '');
    if (isHost) sendSync();
    updateTimeline();
  }, 4200);
  try {
    if (media.type === 'vk') {
      if (playing) vkPlayer.play();
      else vkPlayer.pause();
    }
  } catch (error) {
    console.warn('Playback:', error);
    if (playing) reportAutoplayBlocked(action);
    else clearPlaybackAttempt();
  }
}

function syncPosition(snapshot) {
  const {playing, serverTime} = snapshot;
  const elapsed = playing && Number.isFinite(serverTime)
    ? Math.max(0, Date.now() + serverOffset - serverTime) / 1000 : 0;
  return Math.min(finiteTime(snapshot.time) + elapsed, getDuration() || Infinity);
}

function syncPlayerPosition(snapshot) {
  const time = syncPosition(snapshot);
  const tolerance = snapshot.seek ? 0.05 : snapshot.playing ? 1.25 : 0.25;
  if (Math.abs(getTime() - time) > tolerance) {
    try {
      if (media.type === 'video') video.currentTime = time;
      if (media.type === 'vk') vkPlayer.seek(time);
      pendingSeek = {time, until: Date.now() + 800};
    } catch (error) {
      console.warn('Seek:', error);
    }
  }
  clock = time;
}

function applySync(snapshot) {
  if (!inRoom || snapshot?.room !== room || !media || snapshot.mediaId !== mediaId
      || snapshot.version < syncVersion) return;
  syncVersion = snapshot.version;
  if (!isHost) guestPlayback = snapshot;
  if (!mediaReady) {
    pendingSync = snapshot;
    clock = syncPosition(snapshot);
    updateTimeline();
    return;
  }
  const {playing} = snapshot;
  if (!playing && waitingForPlaybackTap()) setPlaybackPrompt(autoplayMuted ? 'sound' : '');
  const intended = pendingAction?.playing ?? getPlaying();
  const waiting = !isHost && playing && waitingForPlaybackTap();
  if (!waiting) {
    syncPlayerPosition(snapshot);
    if (intended !== playing) commandPlayback(playing);
  }
  updateTimeline();
}

function updateVkRecovery() {
  const show = inRoom && mediaReady && media?.type === 'vk' && vkPauseTime !== null
    && !(pendingAction?.playing ?? getPlaying());
  const canResume = isHost || guestPlayback?.playing;
  $('vkRecovery').hidden = !show || (vkRecommendationsDismissed && !canResume);
  $('vkDismiss').hidden = vkRecommendationsDismissed;
  $('vkContinue').hidden = !canResume;
}

function recoverVkPlayback(resume) {
  if ($('vkRecovery').hidden || (!isHost && !guestPlayback) || (resume && $('vkContinue').hidden)) return;
  const state = isHost
    ? {room, mediaId, version:syncVersion, time:vkPauseTime, playing:resume, seek:true}
    : {...guestPlayback, seek:true};
  if (resume) {
    setPlaybackPrompt();
    syncPlayerPosition(state);
    commandPlayback(true, true, state);
    updateTimeline();
  } else {
    showMedia(media, {...state, dismissed:true});
  }
}
$('vkDismiss').onclick = () => recoverVkPlayback(false);
$('vkContinue').onclick = () => recoverVkPlayback(true);

function formatTime(n){n=Math.max(0,Math.floor(Number(n)||0));const h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=n%60;return(h?h+':':'')+String(m).padStart(h?2:1,'0')+':'+String(s).padStart(2,'0')}
function updateTimeline(){
  const t=getTime(),d=getDuration(),playing=pendingAction?.playing??getPlaying();
  $('elapsed').textContent=formatTime(t);$('duration').textContent=formatTime(d);
  $('progress').max=d||100;$('progress').value=Math.min(d||100,t);
  window.CinemaUI.setPlaying(playing);
  if(!$('pauseNotice').hidden){if(playing)noticeWasPlaying=true;else if(noticeWasPlaying)hidePauseNotice();}
  updateVkRecovery();
}
function seekTo(t){
  if(!inRoom||!isHost||!media||!mediaReady)return;
  const duration=getDuration();t=Math.max(0,Math.min(duration||Infinity,finiteTime(Number(t))));
  try{
    if(media.type==='video')video.currentTime=t;
    if(media.type==='vk')vkPlayer.seek(t);
    clock=t;pendingSeek={time:t,until:Date.now()+800};
    emitPlayback(t,getPlaying(),true);updateTimeline();
  }catch(e){console.warn(e);toast('Плеер не смог перемотать видео. Попробуй ещё раз.')}
}
$('play').onclick=()=>{
  if(!inRoom||!isHost||!media||!mediaReady)return;
  const shouldPlay=!(pendingAction?.playing??getPlaying());
  commandPlayback(shouldPlay, true);
  updateTimeline();
};
$('back').onclick=()=>seekTo(getTime()-10);
$('forward').onclick=()=>seekTo(getTime()+10);
$('progress').onchange=e=>seekTo(Number(e.target.value));
for(const event of ['playing','pause','ended'])video.addEventListener(event,()=>{
  if(event==='pause'&&video.ended)return;
  if(media?.type==='video'&&mediaReady)playbackEvent(!video.paused&&!video.ended,generation,event==='ended');
});
video.addEventListener('seeked',()=>sendSync(true));
for(const event of ['seeking','waiting','stalled'])video.addEventListener(event,()=>reportWatch(false));
$('sound').onclick=()=>{
  if(!mediaReady)return;
  if (muted || autoplayMuted || waitingForPlaybackTap()) resumeLocalPlayback();
  else { muted = true; applyVolume(); }
};
$('soundPrompt').onclick=resumeLocalPlayback;
function isMine(msg){return !!selfPublicId&&msg.author===selfPublicId}
function badgeFor(msg){return msg.badge??(msg.isHost?'👑':'🎀')}
// Keep the dialog in the top layer through the exit on WebKit without overlay.
function dismissCinemaPanel(panel){
  if(panel!==personalDialog||!panel.open||CSS.supports('overlay:auto')||
     !panel.animate||matchMedia('(prefers-reduced-motion: reduce)').matches||
     CinemaAppearance.quality()==='light')return panel.close();
  if(panel.inert)return;
  const style=getComputedStyle(panel);
  const exit=panel.animate([{opacity:style.opacity,transform:style.transform},
    {opacity:0,transform:'translateY(6px)'}],
    {duration:180,easing:'cubic-bezier(.22,.8,.2,1)'});
  panel.inert=true;
  const finish=()=>{
    panel.inert=false;
    panel.close();
  };
  exit.finished.then(finish,finish);
}
let symbolGroups=[],symbolDraft='',symbolInitial='';
const personalDialog=$('personalSymbol');
personalDialog.addEventListener('cancel',event=>{
  event.preventDefault();
  dismissCinemaPanel(personalDialog);
});
function selectSymbol(value){
  symbolDraft=value;
  $('symbolPreview').textContent=value;
  const item=symbolGroups.flatMap(([,items])=>items).find(([symbol])=>symbol===value);
  $('symbolLabel').textContent=value?(item?.[1]||'Ваш символ'):'Без символа';
  for(const node of personalDialog.querySelectorAll('[data-symbol]')){
    node.setAttribute('aria-pressed',String(node.dataset.symbol===value));
  }
  updateSymbolSave();
}
function showSymbolGroup(group){
  for(const node of $('symbolGroups').children)node.setAttribute('aria-pressed',String(node.dataset.group===group));
  const grid=$('symbolGrid');
  grid.replaceChildren();
  for(const [name,items] of symbolGroups){
    if(group&&name!==group)continue;
    for(const [value,title] of items){
      const option=RC.button(value,()=>selectSymbol(value));
      option.className='symbol-option';
      option.dataset.symbol=value;
      option.setAttribute('aria-label',title);
      option.title=title;
      option.setAttribute('aria-pressed',String(value===symbolDraft));
      grid.append(option);
    }
  }
}
$('symbolClear').onclick=()=>selectSymbol('');
function openBadgePicker(msg,trigger){
  if(!isMine(msg)||personalDialog.open)return;
  if(savingSymbol)return toast('Сохраняем символ…');
  hideReactions();
  $('symbolName').textContent=msg.name;
  symbolInitial=badgeFor(msg);
  editingRevision=symbolRevision;
  const groups=$('symbolGroups');
  groups.replaceChildren();
  for(const name of ['',...symbolGroups.map(([label])=>label)]){
    const button=RC.button(name||'Все',()=>showSymbolGroup(name));
    button.className='symbol-category';
    button.dataset.group=name;
    groups.append(button);
  }
  selectSymbol(symbolInitial);
  showSymbolGroup('');
  personalDialog.showModal();
  personalDialog.querySelector('.cinema-tool-body').scrollTop=0;
  personalDialog.addEventListener('close',()=>{
    if(!personalDialog.open&&trigger.isConnected)trigger.focus({preventScroll:true});
  },{once:true});
}
let symbolRevision=0;
function refreshBadges(author,value,revision){
  if(author===selfPublicId){
    symbolRevision=revision;
    if(personalDialog.open&&!savingSymbol)updateSymbolSave();
  }
  for(const message of messages){
    if(message.author===author)message.badge=value;
  }
  for(const stack of $('messages').querySelectorAll('.name-stack')){
    if(stack.dataset.author===author)stack.querySelector('.badge-icon').textContent=value;
  }
}
socket.on('badge-update',update=>{
  if(inRoom&&update.room===room)refreshBadges(update.author,update.badge,update.revision);
});
let savingSymbol=false,editingRevision=0;
function updateSymbolSave(){
  const stale=editingRevision!==symbolRevision;
  $('symbolSave').disabled=savingSymbol||stale||symbolDraft===symbolInitial||!inRoom||!socket.connected;
  $('symbolStatus').textContent=savingSymbol?'Сохраняем…':
    !inRoom||!socket.connected?'Нет связи. Дождись подключения.':
    stale?'Символ изменён в другом окне. Открой коллекцию заново.':'';
}
$('symbolSave').onclick=async()=>{
  if(savingSymbol||!personalDialog.open||$('symbolSave').disabled)return;
  const owner=selfPublicId;
  savingSymbol=true;
  const body=personalDialog.querySelector('.cinema-tool-body');
  body.inert=true;
  $('symbolClear').disabled=true;
  updateSymbolSave();
  let result;
  try{
    result=await request('set-badge',{symbol:symbolDraft,revision:editingRevision});
  }finally{
    savingSymbol=false;
    body.inert=false;
    $('symbolClear').disabled=false;
    updateSymbolSave();
  }
  if(owner!==selfPublicId)return;
  if(result.ok){
    if(personalDialog.open)dismissCinemaPanel(personalDialog);
  }else if(personalDialog.open){
    $('symbolStatus').textContent=result.error||'Не удалось сохранить символ.';
  }else toast(result.error||'Не удалось сохранить символ.');
};
function nameElement(msg){
  const mine=isMine(msg);
  const stack=document.createElement(mine?'button':'div');
  stack.className='name-stack';
  stack.dataset.author=msg.author;
  const badge=RC.el('span',badgeFor(msg),'badge-icon');
  stack.append(badge,RC.el('span',msg.name,'msgname'));
  if(mine){
    stack.type='button';
    stack.setAttribute('aria-haspopup','dialog');
    stack.setAttribute('aria-controls','personalSymbol');
    stack.setAttribute('aria-label',msg.name+' · Изменить персональный символ');
    stack.addEventListener('click',()=>openBadgePicker(msg,stack));
  }
  return stack;
}
function renderReactions(msg,container){container.replaceChildren();for(const emoji of REACTIONS){const tokens=msg.reactions?.[emoji]||[];if(!tokens.length)continue;const b=document.createElement('button');b.type='button';b.className='reaction-pill'+(tokens.includes(selfPublicId)?' mine':'');b.textContent=emoji+' '+tokens.length;b.title='Изменить реакцию';b.onclick=()=>request('react',{id:msg.id,emoji}).then(res=>{if(!res.ok)toast(res.error||'Не удалось поставить реакцию')});container.append(b)}}
let reactionPanel=null,reactionAnchor=null;
function hideReactions(restore=false){
  reactionPanel?.remove();
  reactionAnchor?.setAttribute('aria-expanded','false');
  if(restore&&reactionAnchor?.isConnected)reactionAnchor.focus({preventScroll:true});
  reactionPanel=reactionAnchor=null;
}
function showReactions(anchor,msg){
  const same=anchor===reactionAnchor;
  hideReactions();
  if(same||!inRoom)return;
  reactionAnchor=anchor;
  reactionPanel=RC.el('div',null,'room-reactions');
  reactionPanel.setAttribute('role','group');
  reactionPanel.setAttribute('aria-label','Реакция на сообщение');
  for(const emoji of REACTIONS){
    const option=RC.button(emoji,async()=>{
      hideReactions(true);
      const result=await request('react',{id:msg.id,emoji});
      if(!result.ok)toast(result.error||'Не удалось поставить реакцию');
    });
    option.setAttribute('aria-pressed',String(!!msg.reactions?.[emoji]?.includes(selfPublicId)));
    reactionPanel.append(option);
  }
  const replyAction=RC.button("↩",()=>{hideReactions();selectReply(msg)});replyAction.title="Ответить";replyAction.setAttribute("aria-label","Ответить");reactionPanel.append(replyAction);
  document.body.append(reactionPanel);
  const box=anchor.getBoundingClientRect(),panel=reactionPanel.getBoundingClientRect();
  const v=window.visualViewport,top=v?.offsetTop||0,left=v?.offsetLeft||0;
  const right=left+(v?.width||innerWidth),bottom=top+(v?.height||innerHeight);
  reactionPanel.style.left=Math.max(left+8,Math.min(box.left,right-panel.width-8))+'px';
  reactionPanel.style.top=Math.max(top+8,Math.min(bottom-panel.height-8,
    box.top-panel.height-6>=top+8?box.top-panel.height-6:box.bottom+6))+'px';
  anchor.setAttribute('aria-expanded','true');
  reactionPanel.firstElementChild.focus({preventScroll:true});
}
document.addEventListener('pointerdown',event=>{
  if(reactionPanel&&!reactionPanel.contains(event.target)&&!reactionAnchor.contains(event.target))hideReactions();
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&reactionPanel)hideReactions(true)});
document.addEventListener('focusin',event=>{
  if(reactionPanel&&!reactionPanel.contains(event.target)&&!reactionAnchor.contains(event.target))hideReactions();
});
window.addEventListener('resize',()=>hideReactions());
window.visualViewport?.addEventListener('resize',()=>hideReactions());
document.addEventListener('scroll',()=>hideReactions(),{capture:true,passive:true});
let replyTarget=null,typingSent=0,typingStop,noticeTimer,pausePending=false;
const typingPeers=new Map(),eventIds=new Set(),roomEvents=[];
// The system font may not contain the bent reply arrow (U+21B3).
function replyLabel(target,msg){
  const ns='http://www.w3.org/2000/svg';
  const arrow=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  arrow.setAttribute('viewBox','0 0 16 16');
  arrow.setAttribute('width','1em');
  arrow.setAttribute('height','1em');
  arrow.setAttribute('aria-hidden','true');
  arrow.style.verticalAlign='-0.15em';
  path.setAttribute('d','M2 3v7h12m-4-4 4 4-4 4');
  path.setAttribute('fill','none');
  path.setAttribute('stroke','currentColor');
  path.setAttribute('stroke-width','1.5');
  path.setAttribute('stroke-linejoin','round');
  arrow.append(path);
  target.replaceChildren(arrow,' '+msg.name+': '+msg.text);
}
function selectReply(msg){
  replyTarget=msg||null;
  $('replyPreview').hidden=!msg;
  if(msg)replyLabel($('replyText'),msg);
  else $('replyText').replaceChildren();
  if(msg)$('message').focus({preventScroll:true});
}
$('cancelReply').onclick=()=>selectReply(null);
function stopTyping(){clearTimeout(typingStop);if(typingSent&&socket.connected&&inRoom)socket.emit('room-typing',{chatId,active:false});typingSent=0;}
$('message').addEventListener('input',()=>{
  if(!inRoom||!chatId)return;
  if(!$('message').value.trim())return stopTyping();
  if(Date.now()-typingSent>1200){typingSent=Date.now();socket.emit('room-typing',{chatId,active:true});}
  clearTimeout(typingStop);typingStop=setTimeout(stopTyping,1800);
});
function renderTyping(){
  const names=[...new Set([...typingPeers.values()].map(v=>v.name))];
  const text=names.length?names.join(', ')+(names.length===1?' печатает…':' печатают…'):'';
  const label=$('roomTypingLabel');
  if(label.textContent!==text)label.textContent=text;
  $('roomTyping').hidden=!names.length;
}
function clearTyping(){for(const v of typingPeers.values())clearTimeout(v.timer);typingPeers.clear();renderTyping();}
socket.on('room-typing',v=>{
  if(!inRoom||v.room!==room||v.chatId!==chatId||v.author===selfPublicId)return;
  clearTimeout(typingPeers.get(v.id)?.timer);typingPeers.delete(v.id);
  if(v.active)typingPeers.set(v.id,{name:v.name,timer:setTimeout(()=>{typingPeers.delete(v.id);renderTyping()},3500)});
  renderTyping();
});
let noticeAudio;
function unlockNoticeAudio(){try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;noticeAudio ||= new Audio();noticeAudio.resume().catch(()=>{});}catch{}}
document.addEventListener('pointerdown',unlockNoticeAudio);
function hidePauseNotice(){clearTimeout(noticeTimer);$('pauseNotice').hidden=true;}
let noticeWasPlaying=false;
function showPauseNotice(text){
  const n=$('pauseNotice');n.textContent=text;n.hidden=false;noticeWasPlaying=getPlaying();clearTimeout(noticeTimer);noticeTimer=setTimeout(hidePauseNotice,30000);
  try{if(noticeAudio?.state==='running'){const o=noticeAudio.createOscillator(),g=noticeAudio.createGain(),t=noticeAudio.currentTime;o.frequency.setValueAtTime(740,t);o.frequency.setValueAtTime(880,t+.38);g.gain.setValueAtTime(.001,t);g.gain.linearRampToValueAtTime(.22,t+.04);g.gain.exponentialRampToValueAtTime(.001,t+.32);g.gain.linearRampToValueAtTime(.22,t+.42);g.gain.exponentialRampToValueAtTime(.001,t+.85);o.connect(g);g.connect(noticeAudio.destination);o.start(t);o.stop(t+.86);}}catch{}
}
// WebKit can keep :focus-visible on the hand when a tap lands on the chat.
const pauseControl=$('askPause');
document.addEventListener('pointerdown',()=>{
  if(document.activeElement===pauseControl)pauseControl.setAttribute('data-pointer-return','');
},true);
function resetPauseFocus(){pauseControl.removeAttribute('data-pointer-return');}
pauseControl.addEventListener('keydown',resetPauseFocus);
pauseControl.addEventListener('blur',resetPauseFocus);
function updatePauseButton(){const b=$('askPause');b.hidden=!inRoom||isHost;b.disabled=pausePending||!socket.connected;}
$('askPause').onclick=async()=>{if(pausePending||!inRoom||isHost)return;if(!mediaId)return toast('Сначала включите фильм');const current=chatId;pausePending=true;updatePauseButton();
  try{
    const r=await request('pause-request',{chatId,mediaId});
    if(!r.ok&&current===chatId)toast(r.error||'Запрос не отправлен');
  }finally{if(current===chatId){pausePending=false;updatePauseButton();}}
};
socket.on('room-chat-event',v=>{
  if(!inRoom||v.room!==room||v.chatId!==chatId||eventIds.has(v.id))return;
  eventIds.add(v.id);if(eventIds.size>250)eventIds.delete(eventIds.values().next().value);
  roomEvents.push(v);if(roomEvents.length>100)roomEvents.shift();appendRoomEvent(v,true);const events=$('messages').querySelectorAll('.room-chat-event');if(events.length>100)events[0].remove();
  if(v.kind==='pause'&&isHost&&v.mediaId===mediaId&&Date.now()-v.at<30000)showPauseNotice(v.text);
});
function nearChatEnd(list){return list.scrollHeight-list.clientHeight-list.scrollTop<48;}
const roomEventIcons={
  join:'M10 17l5-5-5-5M15 12H3M14 3h6a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-6',
  leave:'M14 7l5 5-5 5M19 12H7M10 3H4a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h6',
  play:'M8 5l12 7-12 7Z',
  pause:'M9 5v14M15 5v14',
  finish:'M5 12l5 5L19 7',
  request:'M8 13V6a1.5 1.5 0 0 1 3 0v5M11 6V4a1.5 1.5 0 0 1 3 0v7M14 6a1.5 1.5 0 0 1 3 0v5M17 8a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-7 7c-3 0-5-2-7-5l-2-3a1.5 1.5 0 0 1 2.5-1.6L9 15',
  event:'M12 11v5M12 7h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z'
};
function roomEventIcon(v){
  const text=String(v.text||'');
  const kind=v.kind==='pause'?'request':
    text.endsWith(' присоединился(ась) к кинозалу')?'join':
    text.endsWith(' покинул(а) кинозал')?'leave':
    text==='Просмотр продолжен'||text.endsWith(' начал(а) просмотр фильма')?'play':
    text==='Просмотр приостановлен'?'pause':
    text==='Совместный просмотр завершён'?'finish':'event';
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');
  svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.65');
  svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
  svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
  path.setAttribute('d',roomEventIcons[kind]);svg.append(path);
  return svg;
}
function appendRoomEvent(v,animate=false){
  const list=$('messages'),follow=nearChatEnd(list);
  list.querySelector('.empty')?.remove();
  const row=RC.el('div',null,'room-chat-event');
  if(animate)row.classList.add('room-chat-new');
  row.append(roomEventIcon(v),RC.el('span',v.text,'room-chat-event-text'));
  list.append(row);
  if(follow)list.scrollTop=list.scrollHeight;
}
function messageBubble(msg){
  const bubble=RC.el('div',null,'bubble');
  // Construct links as DOM nodes so message text never becomes markup.
  for(const part of msg.text.split(/(https?:\/\/[^\s<>"']+)/ig)){
    if(!/^https?:\/\//i.test(part)){bubble.append(part);continue}
    try{
      const match=part.match(/^(.*?)([.,!?;:]*)$/);
      const url=new URL(match[1]);
      const link=RC.link(match[1],url.href,'room-chat-link');
      link.target='_blank';link.rel='noopener noreferrer';
      bubble.append(link,match[2]);
    }catch{bubble.append(part)}
  }
  bubble.tabIndex=0;
  bubble.setAttribute('role','button');
  bubble.setAttribute('aria-label',msg.text+' — выбрать реакцию');
  bubble.setAttribute('aria-expanded','false');
  bubble.addEventListener('click',event=>{if(!event.target.closest('a'))showReactions(bubble,msg)});
  bubble.addEventListener('keydown',event=>{
    if(event.target===bubble&&(event.key==='Enter'||event.key===' ')){
      event.preventDefault();showReactions(bubble,msg);
    }
  });
  let start=null,swiped=false;
  bubble.addEventListener('touchstart',e=>{start=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;swiped=false},{passive:true});
  bubble.addEventListener('touchend',e=>{if(!start)return;const t=e.changedTouches[0];if(Math.abs(t.clientX-start.x)>55&&Math.abs(t.clientY-start.y)<30){swiped=true;selectReply(msg)}start=null},{passive:true});
  bubble.addEventListener('click',e=>{if(swiped){e.stopImmediatePropagation();swiped=false}},true);
  return bubble;
}
function appendMessage(msg,animate=false){const list=$('messages'),follow=nearChatEnd(list)||isMine(msg);list.querySelector('.empty')?.remove();const row=document.createElement('div');row.className='msg '+(msg.isHost?'host':'guest')+(isMine(msg)?' mine':'');if(animate)row.classList.add('room-chat-new');row.dataset.messageId=msg.id||'';const content=document.createElement('div');content.className='msg-content';const bubble=messageBubble(msg);const reactionRow=document.createElement('div');reactionRow.className='reaction-row';renderReactions(msg,reactionRow);const time=document.createElement('div');time.className='msgtime';time.textContent=new Date(msg.at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});content.append(nameElement(msg));if(msg.reply){const quote=RC.button('',()=>{const target=[...list.children].find(n=>n.dataset.messageId===msg.reply.id);if(target)list.scrollTop+=target.getBoundingClientRect().top-list.getBoundingClientRect().top-list.clientHeight/2+target.clientHeight/2;else toast('Исходное сообщение вне истории чата')});replyLabel(quote,msg.reply);quote.classList.add('room-reply');content.append(quote);}content.append(bubble,reactionRow,time);row.append(content);list.append(row);if(follow)list.scrollTop=list.scrollHeight}
function renderAllMessages(){
  hideReactions();
  const list=$('messages');
  const follow=nearChatEnd(list),previous=list.scrollTop;
  list.replaceChildren();
  for(const item of [...messages,...roomEvents].sort((a,b)=>a.at-b.at)){if(item.kind)appendRoomEvent(item);else appendMessage(item);}
  if(!messages.length&&!roomEvents.length)list.append(RC.el('div','Чат очищается после завершения сеанса или смены видео.','empty'));
  list.scrollTop=follow?list.scrollHeight:previous;
}

function resetChat(nextId=null) {
  window.CinemaUI.clearCaptions();
  hideReactions();pausePending=false;stopTyping();clearTyping();selectReply(null);eventIds.clear();roomEvents.length=0;clearTimeout(noticeTimer);$('pauseNotice').hidden=true;
  $('pauseNotice').textContent='';
  chatId=nextId;
  messages=[];
  chatAttempt=sendingChat=null;
  $('message').value='';
  renderAllMessages();
}

$('chatForm').onsubmit = async event => {
  event.preventDefault();
  const input = $('message');
  const text = input.value.trim();
  if (!text || sendingChat) return;
  if (!inRoom || !socket.connected || !chatId) return toast('Дождись подключения чата');
  if (!chatAttempt || chatAttempt.chatId !== chatId || chatAttempt.text !== text || chatAttempt.replyTo !== (replyTarget?.id||null)) {
    chatAttempt = {room, chatId, text, replyTo:replyTarget?.id||null,id: randomKey()};
  }
  const attempt = chatAttempt;
  sendingChat = attempt;
  updateHost();
  const result = await request('chat', attempt);
  if(sendingChat!==attempt)return;
  sendingChat = null;
  updateHost();
  if (result.ok) {
    if (input.value.trim() === text) {input.value = '';stopTyping();if((replyTarget?.id||null)===attempt.replyTo)selectReply(null);}
    if (chatAttempt === attempt) chatAttempt = null;
  } else {
    toast(result.error || 'Сообщение осталось в поле. Отправь ещё раз.');
  }
};

socket.on('chat', message => {
  if (!inRoom || message.room !== room || message.chatId !== chatId || messages.some(item => item.id === message.id)) return;
  messages.push(message);
  appendMessage(message,true);
  if(mediaId && message.author!==selfPublicId)window.CinemaUI.incomingChat(message);
  if (messages.length > 250) {
    messages.shift();
    $('messages').querySelector('.msg')?.remove();
  }
});

socket.on('reaction-update', update => {
  if (!inRoom || update.room !== room || update.chatId !== chatId) return;
  const message = messages.find(item => item.id === update.id);
  if (!message) return;
  message.reactions = update.reactions;
  const row = [...$('messages').children].find(element => element.dataset.messageId === update.id);
  if (row) renderReactions(message, row.querySelector('.reaction-row'));
});

function clearMovieTools(){
  pendingFinish=null;
  finishingMovie=false;
  $('confirmFinishMovie').disabled=false;
  finishMediaId=null;
  $('finishMovieStatus').textContent='';
  ++invitePickerVersion;
  if(movieInvite.open)movieInvite.close();
  movieInviteFriends.replaceChildren();
  movieInviteStatus.textContent='';
  lastWatchReport=null;
  lastSync=0;
  if(playerIsFullscreen() && $('playerShell').classList.contains('is-fullscreen'))
    window.CinemaUI.toggleFullscreen().catch(()=>{});
  $('url').value='';
  cancelMovieSourceAttempt();
  closeMovieSource(false);
  setMovieSourceStatus();
}

function resetRoomView() {
  clearMovieTools();
  media = null;
  mediaId = null;
  syncVersion = -1;
  showMedia(null);
  resetChat();
  currentCinemaPoll = null;
  pollDraft = null;
  renderCinemaPoll();
  resetRoulette();
}

function applyRoomState(state, joinedNow = false) {
  if (!inRoom || state?.room !== room) return;
  if(!joinedNow && state.version<syncVersion)return;
  if(chatId!==state.chatId)resetChat(state.chatId);
  const users = state.users || [];
  const me = users.find(user => user.id === selfPublicId);
  isHost = !!me?.isHost;
  $('online').textContent = users.length + ' онлайн';
  $('online').classList.toggle('is-online',users.length>0);
  $('twinStars').classList.toggle('connected', users.length >= 2);
  $('starsLabel').textContent = users.length >= 2 ? 'Две звезды встретились ♡' : 'Ждём вторую звезду';
  if(state.mediaError&&!state.media)playerStatus(state.mediaError);
  const changed = mediaId !== state.mediaId;
  if (changed) {
    media = state.media;
    mediaId = state.mediaId;
    if(!media)clearMovieTools();
    showMedia(media);
    if (movieSourcePanel.hidden && !sourceAttempt) $('url').value = media?.url || '';
  }
  updateHost();
  if (Array.isArray(state.messages) && JSON.stringify(messages)!==JSON.stringify(state.messages)) {
    messages = state.messages;
    renderAllMessages();
  }
  if (media && (changed || joinedNow || (!isHost && state.version > syncVersion))) applySync(state);
  syncVersion=state.version;
  updatePauseButton();
  if (currentCinemaPoll?.id !== state.poll?.id) pollDraft = null;
  currentCinemaPoll = state.poll || null;
  renderCinemaPoll();
  renderRoulette(state.roulette);
}

socket.on('room-state', state => applyRoomState(state));
socket.on('sync', snapshot => {
  if (!isHost) {applySync(snapshot);updatePauseButton();}
});
socket.on('connect',()=>{reconnect.connected();enterRoom();});
socket.on('disconnect',()=>{
  window.CinemaUI.clearCaptions();
  if(inRoom && finishingMovie && finishingMovie.id===mediaId)pendingFinish=finishingMovie;
  inRoom=false;
  if(personalDialog.open)updateSymbolSave();
  stopTyping();clearTyping();clearTimeout(noticeTimer);$('pauseNotice').hidden=true;
  hideReactions();
  clearPlaybackAttempt();
  joinFlight=0;clearEntryNotice();
  if(viewer&&!$('entry').classList.contains('hidden'))showConnectionWait('Восстанавливаем соединение…');
  $('status').textContent='Переподключение…';
  $('status').classList.remove('is-online');
  $('online').textContent='0 онлайн';
  $('online').classList.remove('is-online');
  updateHost();
  renderCinemaPoll();
  reconnect.schedule();
});
window.addEventListener('pagehide',()=>{reconnect.suspend();socket.disconnect();});
window.addEventListener('pageshow',event=>{
  if(event.persisted){initAccount();}
});
socket.on('connect_error',()=>{
  clearEntryNotice();
  if(!inRoom&&!joinFlight)showConnectionWait('Связь с сервером пока недоступна.');
  reconnect.schedule();
});

let lastWatchReport;
let nextZoneCheck=0;
function reportWatch(check=true) {
  if(!inRoom || !socket.connected || !mediaId) { lastWatchReport=null; return; }
  if(Date.now()>=nextZoneCheck){
    nextZoneCheck=Date.now()+30000;
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    if(zone!==socket.auth.timeZone){
      socket.auth.timeZone=zone;
      socket.emit('watch-zone',zone);
    }
  }
  let position=null;
  if(check && !document.hidden && mediaReady && !pendingAction &&
     (!pendingSeek || Date.now()>=pendingSeek.until)){
    try {
      if(media.type==='video' && !video.paused && !video.ended && !video.seeking && video.readyState>=3 && video.playbackRate===1) position=video.currentTime;
      if(media.type==='vk' && vkPlayer.getState()==='playing') position=vkPlayer.getCurrentTime();
    } catch {}
  }
  const playing=Number.isFinite(position);
  if(playing || lastWatchReport?.playing || lastWatchReport?.mediaId!==mediaId) {
    socket.emit('watch-heartbeat',{mediaId,playing,position});
  }
  lastWatchReport={mediaId,playing};
}
setInterval(reportWatch,2500);
document.addEventListener('visibilitychange', () => {
  if(document.hidden) { reportWatch(false); return; }
  if (!inRoom || !socket.connected) return;
  if (isHost) sendSync();
  else socket.emit('request-sync');
});
setInterval(() => {
  if (!inRoom || !media) return;
  updateTimeline();
  if (isHost && mediaReady && getPlaying() && Date.now() - lastSync >= 5000) sendSync();
}, 1000);

// Decorative star field: one scheduler, 30Hz draw budget, no polling while hidden.
(()=>{
 const canvas=$('cosmos'),ctx=canvas.getContext('2d');if(!ctx)return;
 const root=document.documentElement,motion=matchMedia('(prefers-reduced-motion: reduce)');
 let w=0,h=0,dpr=1,stars=[],meteors=[],frame=0,last=0,nextMeteor=0;
 function mode(){
  if(document.hidden||root.dataset.siteTheme==='zero-two'||root.hasAttribute('data-appearance-pending')||document.querySelector('dialog[open]')||root.classList.contains('cinema-menu-open'))return 'off';
  return motion.matches||root.dataset.glassQuality==='light'?'static':'full';
 }
 function resize(){
  const nw=innerWidth,nh=innerHeight,nd=Math.min(devicePixelRatio||1,2);
  if(w===nw&&h===nh&&dpr===nd)return;
  w=nw;h=nh;dpr=nd;canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  canvas.style.width=w+'px';canvas.style.height=h+'px';ctx.setTransform(dpr,0,0,dpr,0,0);
  stars=Array.from({length:Math.min(200,Math.floor(w*h/5700))},()=>({x:Math.random()*w,y:Math.random()*h,r:.35+Math.random()*1.15,a:.18+Math.random()*.7,p:Math.random()*6.28,s:.0003+Math.random()*.001}));
  meteors=[];sync();
 }
 function draw(t,quiet,step=1){
  ctx.clearRect(0,0,w,h);
  for(const s of stars){const a=quiet?s.a:s.a*(.7+.3*Math.sin(t*s.s+s.p));ctx.fillStyle=`rgba(225,225,225,${a})`;ctx.beginPath();ctx.arc(s.x,s.y,s.r,0,Math.PI*2);ctx.fill()}
  if(quiet)return;
  if(t>nextMeteor){meteors.push({x:Math.random()*w*.8+w*.1,y:-40,v:4+Math.random()*3,len:75+Math.random()*110,a:1});nextMeteor=t+2500+Math.random()*5000}
  for(const m of meteors){m.x-=m.v*1.3*step;m.y+=m.v*step;m.a-=.007*step;const grad=ctx.createLinearGradient(m.x,m.y,m.x+m.len*.8,m.y-m.len*.6);grad.addColorStop(0,`rgba(245,245,245,${Math.max(0,m.a)})`);grad.addColorStop(1,'rgba(230,230,230,0)');ctx.strokeStyle=grad;ctx.lineWidth=1.7;ctx.beginPath();ctx.moveTo(m.x,m.y);ctx.lineTo(m.x+m.len*.8,m.y-m.len*.6);ctx.stroke()}
  meteors=meteors.filter(m=>m.a>0&&m.y<h+120);
 }
 function tick(t){
  frame=0;
  if(mode()!=='full')return;
  if(!last||t-last>=32){draw(t,false,last?Math.min(3,(t-last)/16.67):1);last=t;}
  frame=requestAnimationFrame(tick);
 }
 function sync(){
  if(frame){cancelAnimationFrame(frame);frame=0;}
  last=0;meteors=[];nextMeteor=performance.now()+2500;
  const active=mode();
  if(active==='full')frame=requestAnimationFrame(tick);
  else if(active==='static')draw(0,true);
 }
 const watch=new MutationObserver(sync);
 watch.observe(root,{attributes:true,attributeFilter:['data-site-theme','data-appearance-pending','data-glass-quality','class']});
 watch.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
 document.addEventListener('visibilitychange',sync);
 if(motion.addEventListener)motion.addEventListener('change',sync);else motion.addListener?.(sync);
 addEventListener('resize',resize,{passive:true});resize();
})();

// Personal movie list. Entirely local, not shared through Socket.IO.
const WATCH_KEY='remediumCinemaPersonalWatchV1';
const WATCH_DEFAULTS=[{"name":"Парни с тату","status":"done","category":"main"},{"name":"Ты умрешь через 6 часов","status":"done","category":"main"},{"name":"Гретель и Гензель","status":"done","category":"main"},{"name":"Платформа 1,2","status":"done","category":"main"},{"name":"Мы","status":"done","category":"main"},{"name":"Игра Джеральда","status":"done","category":"main"},{"name":"Уроки Фарси","status":"done","category":"main"},{"name":"Воровка книг","status":"done","category":"main"},{"name":"Дориан Грей","status":"done","category":"main"},{"name":"Магазинчик самоубийств","status":"done","category":"main"},{"name":"Коралина в Стране Кошмаров","status":"done","category":"main"},{"name":"Труп невесты","status":"done","category":"main"},{"name":"Глаза сердечки","status":"done","category":"main"},{"name":"Франкенвини","status":"done","category":"main"},{"name":"Пиноккио","status":"done","category":"main"},{"name":"Шрек 1","status":"done","category":"main"},{"name":"Шрек 2","status":"done","category":"main"},{"name":"Шрек 3","status":"done","category":"main"},{"name":"Шрек 4","status":"done","category":"main"},{"name":"Короткометражки Шрек","status":"done","category":"main"},{"name":"Носферату","status":"done","category":"main"},{"name":"Обезьяна","status":"done","category":"main"},{"name":"Сумерки все Сага","status":"done","category":"main"},{"name":"В поисках Аляски (сериал)","status":"done","category":"main"},{"name":"Осд (сериал) 1-3 сезоны, 4,5","status":"done","category":"main"},{"name":"Леденящие душу приключения Сабрины","status":"progress","category":"main"},{"name":"Джинни и Джорджия","status":"progress","category":"main"},{"name":"Конец ебаного мира","status":"done","category":"main"},{"name":"13 причин почему","status":"done","category":"main"},{"name":"scam (стыд) 1,2,3","status":"done","category":"main"},{"name":"Укрытие (сериал)","status":"done","category":"main"},{"name":"Эйфория","status":"done","category":"main"},{"name":"Тьма","status":"done","category":"main"},{"name":"Поделиться","status":"done","category":"main"},{"name":"Финес и Ферб","status":"done","category":"main"},{"name":"Эй, Арнольд!","status":"none","category":"main"},{"name":"Мне это не нравится","status":"none","category":"main"},{"name":"Острые козырьки","status":"no","category":"main"},{"name":"Гарри Поттер","status":"no","category":"main"},{"name":"Оно новая глава","status":"no","category":"main"},{"name":"Крик 1","status":"done","category":"main"},{"name":"Крик 2","status":"no","category":"main"},{"name":"Крик 3","status":"no","category":"main"},{"name":"Крик 4","status":"no","category":"main"},{"name":"Крик 5","status":"no","category":"main"},{"name":"Крик 6","status":"no","category":"main"},{"name":"Крик 7","status":"no","category":"main"},{"name":"Пророк А.С. Пушкин","status":"no","category":"main"},{"name":"Трилогия Гоголя","status":"no","category":"main"},{"name":"Анна Каренина","status":"no","category":"main"},{"name":"Компаньон","status":"no","category":"main"},{"name":"Чикатило","status":"no","category":"main"},{"name":"Фишер","status":"no","category":"main"},{"name":"Триггер","status":"no","category":"main"},{"name":"Холоп","status":"no","category":"main"},{"name":"Аватар 3","status":"no","category":"main"},{"name":"Один дома на НГ 🎄","status":"no","category":"main"},{"name":"Оно 1","status":"no","category":"main"},{"name":"Оно 2","status":"done","category":"main"},{"name":"Оно 3","status":"no","category":"main"},{"name":"Выбывшая","status":"done","category":"main"},{"name":"Ход королевы","status":"no","category":"main"},{"name":"Одни из нас","status":"no","category":"main"},{"name":"Озарк 1–4","status":"done","category":"main"},{"name":"Список смертников","status":"no","category":"main"},{"name":"Переходный возраст","status":"done","category":"main"},{"name":"Карма","status":"no","category":"main"},{"name":"Призраки дома на холме","status":"done","category":"main"},{"name":"Охотник за голова","status":"done","category":"main"},{"name":"Килербот","status":"done","category":"main"},{"name":"Во всем виновата она","status":"done","category":"main"},{"name":"Красные нити","status":"done","category":"main"},{"name":"Черное зеркало","status":"done","category":"main"},{"name":"Килербот","status":"done","category":"main"},{"name":"Декстер 1–7","status":"done","category":"main"},{"name":"Во все тяжкие","status":"done","category":"main"},{"name":"Периферийные устройства","status":"done","category":"main"},{"name":"Злой умысел","status":"done","category":"main"},{"name":"Добро пожаловать в Дерри","status":"done","category":"main"},{"name":"Одна из многих","status":"done","category":"main"},{"name":"Чудовище внутри меня","status":"done","category":"main"},{"name":"Оленёнок","status":"done","category":"main"},{"name":"Дорогой Санта","status":"done","category":"main"},{"name":"Настоящий детектив","status":"no","category":"main"},{"name":"Последний человек на земле","status":"no","category":"main"},{"name":"Фоллаут","status":"no","category":"main"},{"name":"Побег","status":"done","category":"main"},{"name":"Половое воспитание","status":"no","category":"main"},{"name":"Чернобыль","status":"no","category":"main"},{"name":"Слабый герой","status":"no","category":"main"},{"name":"Линкольн для адвоката","status":"no","category":"main"},{"name":"Школьные духи","status":"no","category":"main"},{"name":"Сделано в Кореи","status":"no","category":"main"},{"name":"Кросс","status":"no","category":"main"},{"name":"Ночной агент","status":"no","category":"main"},{"name":"Снова на воле","status":"no","category":"main"},{"name":"Больница Питт","status":"no","category":"main"},{"name":"Выход 8","status":"no","category":"main"},{"name":"Извне","status":"done","category":"main"},{"name":"Невидимая стороны","status":"no","category":"main"},{"name":"Волшебник Изумрудного города","status":"none","category":"moderation"},{"name":"Интерстеллар","status":"none","category":"moderation"},{"name":"Начальница","status":"no","category":"moderation"},{"name":"Лудермилк","status":"no","category":"moderation"},{"name":"Начальная школа Эбботт","status":"no","category":"moderation"},{"name":"Мег 2: Впадина","status":"no","category":"moderation"},{"name":"Уэйндвард Пайнс","status":"no","category":"moderation"},{"name":"Общество","status":"no","category":"moderation"},{"name":"Академия","status":"no","category":"moderation"},{"name":"Манифест","status":"no","category":"moderation"},{"name":"Архив 81","status":"done","category":"moderation"},{"name":"Зло","status":"no","category":"moderation"},{"name":"Лаки","status":"done","category":"moderation"},{"name":"Бороуз","status":"no","category":"moderation"},{"name":"Старьевщик","status":"done","category":"moderation"},{"name":"Люпен","status":"done","category":"moderation"},{"name":"Соник — 4 части","status":"none","category":"moderation"},{"name":"Мыс страха","status":"done","category":"moderation"},{"name":"Проект Гутенберг","status":"no","category":"moderation"},{"name":"Кэрри","status":"done","category":"moderation"},{"name":"Милые обманщицы","status":"no","category":"moderation"},{"name":"Элита","status":"no","category":"moderation"},{"name":"Молокососы","status":"no","category":"moderation"},{"name":"Деграсси","status":"no","category":"moderation"},{"name":"Ривердейл","status":"no","category":"moderation"}];
const watchStatus={none:'Без отметки',done:'✓ Просмотрено',no:'В планах',progress:'Смотрим'};
const watchId=()=>globalThis.crypto?.randomUUID?.()||String(Date.now())+'-'+Math.random().toString(36).slice(2);
const WATCH_SEED_FLAG='remediumCinemaBuiltInList20261109';
let watchItems=[],watchRaw=null,watchLoadError='',watchPriorCategory='main',watchMenuAnchor=null,watchFrame=0,watchBusy=false;
const watchPanel=$('watchlist'),watchMenu=$('watchActionMenu'),watchEditor=$('watchEditor');
// A second press on the backdrop can select the first word of the title.
watchPanel.addEventListener('mousedown',event=>{
 if(event.target!==watchPanel||event.detail<2||event.button!==0)return;
 const {left,right,top,bottom}=watchPanel.getBoundingClientRect();
 if(event.clientX<left||event.clientX>=right||event.clientY<top||event.clientY>=bottom)event.preventDefault();
});
const watchIcons={
  film:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 3v18M17 3v18M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  check:'<path d="m5 12 4 4 10-10"/>',
  eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="2.5"/>',
  link:'<path d="m10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m0 12a4 4 0 0 0 6 0l5-5a4 4 0 0 0-6-6l-1 1" transform="translate(1.16 1.15) scale(.9)"/>',
  more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  edit:'<path d="m15 4 5 5M4 20l5-1L21 7l-4-4L5 15Z"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3m3 0-1 14H7L6 7m4 4v6m4-6v6"/>'
};
function watchIcon(name){
 const template=document.createElement('template');
 template.innerHTML='<svg class="watch-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+watchIcons[name]+'</svg>';
 return template.content.firstElementChild;
}
function watchHttps(value,max=4000){
 if(typeof value!=='string'||value.length>max)return null;
 try{const u=new URL(value.trim());if(u.protocol==='https:'&&!u.username&&!u.password)return u.href}catch{}
 return null;
}
function customPoster(value){return watchHttps(value,1200)}
function watchNormalize(items,preserveIds=true){
 return items.filter(item=>item&&typeof item.name==='string'&&item.name.trim()).map(item=>({
  id:preserveIds&&typeof item.id==='string'&&item.id?item.id:watchId(),
  name:item.name.trim().slice(0,120),status:Object.hasOwn(watchStatus,item.status)?item.status:'none',
  category:item.category==='moderation'?'moderation':'main',
  source:CinemaVK.parse(item.source)?.url||'',poster:customPoster(item.poster)||''
 }));
}
// Keep original cards and exports intact. An import never grants playback.
const watchReview=new Map();
async function checkLinks(items){
 const links=[...new Set(items.map(x=>CinemaVK.parse(x.source)?.url).filter(Boolean))];
 for(let i=0;i<links.length;i+=100){
  const urls=links.slice(i,i+100);
  const {results}=await RC.api('/api/media/check',{method:'POST',body:{urls}});
  urls.forEach((url,n)=>watchReview.set(url,results[n]?.url===url?'':results[n]?.error||CinemaVK.unavailable));
 }
}
async function reviewCollection(){
 watchReview.clear();
 try{await checkLinks(watchItems)}catch{ /* Unknown sources stay blocked. */ }
}
function watchLoad(initialize=false){
 try{
  let raw=localStorage.getItem(WATCH_KEY);
  if(raw===null&&initialize&&localStorage.getItem(WATCH_SEED_FLAG)!=='yes'){
   const unique=new Set(),seed=[];
   for(const item of WATCH_DEFAULTS){const key=item.category+'|'+item.name.trim().toLocaleLowerCase('ru');if(!unique.has(key)){unique.add(key);seed.push({id:watchId(),...item})}}
   raw=JSON.stringify(seed);localStorage.setItem(WATCH_KEY,raw);
   try{localStorage.setItem(WATCH_SEED_FLAG,'yes')}catch{}
  }
  if(raw===null)throw Error('Сохранённый список недоступен. Проверь хранилище браузера. Не очищай данные сайта.');
  const items=JSON.parse(raw);
  if(!Array.isArray(items))throw Error('Формат сохранённой коллекции не распознан.');
  const ids=new Set();
  for(const item of items){
   if(!item||typeof item.id!=='string'||!item.id||ids.has(item.id)||typeof item.name!=='string'||!item.name.trim()||!Object.hasOwn(watchStatus,item.status)||!['main','moderation'].includes(item.category))throw Error('Коллекция содержит нестандартные записи. Исходные данные не изменены.');
   ids.add(item.id);
  }
  watchRaw=raw;watchItems=items;watchLoadError='';return true;
 }catch(error){watchLoadError=error.message||'Не удалось прочитать список. Исходные данные не изменены.';return false}
}
function watchSave(next,render=true){
 if(watchLoadError)return false;
 try{
  if(localStorage.getItem(WATCH_KEY)!==watchRaw){
   watchLoad();watchRender();toast('Список изменился в другой вкладке. Повтори действие.');return false;
  }
  const raw=JSON.stringify(next);localStorage.setItem(WATCH_KEY,raw);
  watchRaw=raw;watchItems=next;
 }catch{toast('Не удалось сохранить список. Предыдущие данные не изменены.');return false}
 if(render)watchRender();else watchStats();
 return true;
}
function watchChange(id,changes,render=true){
 if(!watchItems.some(x=>x.id===id))return false;
 return watchSave(watchItems.map(x=>x.id===id?{...x,...changes}:x),render);
}
function watchStats(){
 const stats=$('watchStats');stats.replaceChildren();
 $('watchCount').textContent=watchLoadError?'':String(watchItems.length);
 if(watchLoadError)return;
 for(const [name,value,label] of [['film',watchItems.length,'в коллекции'],['check',watchItems.filter(x=>x.status==='done').length,'просмотрено'],['eye',watchItems.filter(x=>x.status==='progress').length,'смотрим']]){
  const pill=document.createElement('span');pill.className='watch-stat';pill.append(watchIcon(name),document.createTextNode(value+' '+label));stats.append(pill);
 }
}
function posterEnqueue(item,holder){
 const key=String(item.name||'').trim().toLocaleLowerCase('ru');
 const local=Object.hasOwn(LOCAL_POSTERS,key)?LOCAL_POSTERS[key]:null;
 const url=customPoster(item.poster)||local;
 if(!url)return;
 const img=document.createElement('img');img.alt='Постер: '+item.name;img.decoding='async';img.loading='lazy';img.referrerPolicy='no-referrer';
 img.onerror=()=>{if(img.parentNode)holder.replaceChildren(watchIcon('film'))};
 holder.replaceChildren(img);img.src=new URL(url,location.origin+'/').href;
}
function watchButton(name,label,cls='watch-control'){
 const b=document.createElement('button');b.type='button';b.className=cls;b.title=label;b.setAttribute('aria-label',label);b.append(watchIcon(name));return b;
}
function watchCloseMenu(restore=false){
 if(watchMenuAnchor){watchMenuAnchor.setAttribute('aria-expanded','false');if(restore&&watchMenuAnchor.isConnected)watchMenuAnchor.focus({preventScroll:true})}
 watchMenuAnchor=null;watchMenu.hidden=true;watchMenu.replaceChildren();
}
function watchOpenMenu(id,anchor){
 if(watchMenuAnchor===anchor){watchCloseMenu(true);return}
 watchCloseMenu();
 const item=watchItems.find(x=>x.id===id);if(!item)return;
 watchMenuAnchor=anchor;anchor.setAttribute('aria-expanded','true');
 for(const [name,label,fn] of [
  ['edit','Редактировать фильм',()=>watchOpenAction('Edit',item)],
  ['link',item.source?'Изменить ссылку':'Указать ссылку',()=>watchOpenAction('Link',item)],
  ['trash','Удалить из коллекции',()=>watchOpenAction('Delete',item)]
 ]){
  const b=watchButton(name,label,'watch-menu-item'+(name==='trash'?' watch-danger':''));b.append(document.createTextNode(label));b.onclick=()=>{watchCloseMenu();fn()};watchMenu.append(b);
 }
 watchMenu.hidden=false;
 watchPositionMenu();
 if(!watchMenu.hidden)watchMenu.firstElementChild.focus({preventScroll:true});
}
function watchPositionMenu(){
 if(!watchMenuAnchor||watchMenu.hidden)return;
 if(!watchMenuAnchor.isConnected||!watchPanel.open){watchCloseMenu();return}
 const p=watchPanel.getBoundingClientRect(),r=watchMenuAnchor.getBoundingClientRect(),w=watchMenu.offsetWidth,h=watchMenu.offsetHeight;
 const body=watchPanel.querySelector('.watch-body').getBoundingClientRect();
 if(r.bottom<=body.top||r.top>=body.bottom){watchCloseMenu();return}
 watchMenu.style.left=Math.max(6,Math.min(p.width-w-6,r.right-p.left-w))+'px';
 const below=r.bottom-p.top+5,above=r.top-p.top-h-5;
 watchMenu.style.top=Math.max(6,Math.min(p.height-h-6,below+h<=p.height-6?below:above))+'px';
}
const watchLinkDialog=$('watchLinkDialog'), watchLinkManage=$('watchLinkManage');
const watchLinkDraft=$('watchLinkDraft'), watchBody=watchPanel.querySelector('.watch-body');
let watchAction=null;
function watchFilm(item){
 if(watchAction||watchBusy||watchLoadError)return;
 const dialog=$('watchFilmDialog'),info=$('watchFilmDetails'),time=$('watchFilmTime');
 const action=watchAction={dialog,id:item.id,raw:watchRaw,scroll:watchBody.scrollTop,pointer:false};
 const valid=()=>dialog.open&&watchAction===action;
 const parts=/^(.+?)\s+\(((?:19|20)\d{2})\)$/.exec(item.name.trim());
 const params=new URLSearchParams({title:parts?parts[1]:item.name.trim()});
 if(parts)params.set('year',parts[2]);
 $('watchFilmTitle').textContent=item.name;
 info.textContent='Загружаем сведения о фильме…';
 time.textContent=watchStatus[item.status];
 dialog.showModal();
 RC.api('/api/film-watch?'+params).then(({watch})=>{
  if(!valid())return;
  const state={completed:'Завершён',interrupted:'Прерван',running:'Идёт'};
  time.textContent=watch?state[watch.status]+' · Учтено: '+RC.duration(watch.seconds):watchStatus[item.status]+' · Нет данных о времени просмотра';
 }).catch(()=>{if(valid())time.textContent=watchStatus[item.status]+' · Время просмотра временно недоступно';});
 RC.api('/api/film-details?'+params).then(({film})=>{
  if(!valid())return;
  if(!film){info.textContent='Не удалось однозначно определить фильм. Уточни название или год.';return;}
  if(/[а-яё]/i.test(film.title))$('watchFilmTitle').textContent=film.title;
  const meta=[film.year,...film.genres,film.runtime?RC.duration(film.runtime*60):null].filter(Boolean).join(' · ');
  info.replaceChildren(RC.el('p',meta),RC.el('p',film.overview||'Описание на русском языке пока недоступно.'));
  const poster=RC.el('div',null,'watch-poster');
  posterEnqueue({...item,poster:item.poster||film.poster_key},poster);
  const image=poster.querySelector('img');
  if(image){image.width=88;image.onerror=()=>image.remove();info.prepend(image);}
 }).catch(()=>{if(valid())info.textContent='Сведения о фильме временно недоступны.';});
}
function watchOpenAction(kind,item=null){
 if(watchAction||watchBusy||watchLoadError)return;
 const dialog=$('watch'+kind+'Dialog');
 watchAction={dialog,id:item?.id,raw:watchRaw,scroll:watchBody.scrollTop,pointer:false};
 $('watch'+kind+'Error').textContent='';
 if(kind==='Edit'){
  $('watchEditName').value=item.name;
  $('watchEditPoster').value=item.poster||'';
 }else if(kind==='Delete'){
  $('watchDeleteName').textContent=item.name;
 }else{
  $('watchLinkName').textContent=item?item.name:($('watchName').value.trim()||'Новый фильм');
  watchLinkDraft.value=item?(item.source||''):$('watchSource').value;
  if(watchLinkDraft.value){
   const src=CinemaVK.parse(watchLinkDraft.value);
   $('watchLinkError').textContent=src?(watchReview.get(src.url)??'Проверка источника не завершена.'):CinemaVK.unsupported;
  }
 }
 dialog.showModal();
}
for(const dialog of document.querySelectorAll('.watch-item-dialog')){
 const cancel=()=>dialog.close();
 dialog.querySelector('.cinema-tool-close').onclick=cancel;
 dialog.querySelector('footer button').onclick=cancel;
 dialog.addEventListener('pointerdown',()=>{if(watchAction)watchAction.pointer=true});
 dialog.addEventListener('keydown',()=>{if(watchAction)watchAction.pointer=false});
 dialog.addEventListener('close',()=>{
  if(watchAction?.dialog!==dialog)return;
  const {id,scroll,pointer}=watchAction;
  watchAction=null;
  if(!watchPanel.open)return;
  const row=Array.from($('watchItems').children).find(el=>el.dataset.id===id);
  const target=id?(row?.querySelector(dialog.id==='watchFilmDialog'?'.watch-poster':'.watch-more')||$('watchlistTitle')):watchLinkManage;
  if(pointer){
   target.setAttribute('data-pointer-return','');
   const reset=()=>{
    target.removeAttribute('data-pointer-return');
    target.removeEventListener('keydown',reset);
    target.removeEventListener('blur',reset);
   };
   target.addEventListener('keydown',reset);
   target.addEventListener('blur',reset);
  }
  target.focus({preventScroll:true});
  watchBody.scrollTop=scroll;
 });
}
function watchCommitAction(kind,changes){
 const dialog=$('watch'+kind+'Dialog');
 if(watchAction?.dialog!==dialog||!dialog.open||!watchAction.id||watchBusy)return;
 const {id,raw}=watchAction;
 const error=$('watch'+kind+'Error');
 if(raw!==watchRaw){error.textContent='Список изменился. Повтори действие.';return}
 const ok=kind==='Delete'?watchSave(watchItems.filter(x=>x.id!==id)):watchChange(id,changes);
 if(ok)dialog.close();
 else error.textContent='Не удалось сохранить. Проверь состояние списка.';
}
$('watchEditForm').onsubmit=e=>{
 e.preventDefault();
 const name=$('watchEditName').value.trim(),poster=$('watchEditPoster').value.trim();
 const error=$('watchEditError');
 if(!name||name.length>120){error.textContent='Укажи название фильма или сериала.';return}
 if(poster&&!customPoster(poster)){error.textContent='Для постера нужна корректная ссылка HTTPS.';return}
 watchCommitAction('Edit',{name,poster});
};
$('watchDeleteConfirm').onclick=()=>watchCommitAction('Delete');
watchLinkManage.prepend(watchIcon('link'));
function watchLinkSummaryUpdate(){
 const source=$('watchSource').value;
 $('watchLinkLabel').textContent=source?'Изменить ссылку':'Добавить ссылку';
 $('watchLinkSummary').textContent=source||'Ссылка не добавлена';
}
watchLinkManage.onclick=()=>watchOpenAction('Link');
async function checkedWatchSource(raw){
 const expected=CinemaVK.parse(raw);
 if(!expected)throw Error(CinemaVK.unsupported);
 const result=await RC.api('/api/media/check',{method:'POST',body:{url:raw}});
 if(result?.url!==expected.url)throw Error(CinemaVK.unavailable);
 return expected.url;
}
$('watchLinkForm').onsubmit=async e=>{
 e.preventDefault();
 const raw=watchLinkDraft.value.trim(),action=watchAction;
 let value='';
 if(raw){
  if(!CinemaVK.parse(raw)){$('watchLinkError').textContent=CinemaVK.unsupported;watchLinkDraft.focus();return}
  const submit=e.currentTarget.querySelector('[type=submit]');
  if(submit.disabled)return;
  submit.disabled=true;
  try{value=await checkedWatchSource(raw)}
  catch(error){if(watchAction===action)$('watchLinkError').textContent=error.message;return}
  finally{submit.disabled=false}
  if(!watchLinkDialog.open||action!==watchAction||watchLinkDraft.value.trim()!==raw)return;
  watchReview.set(value,'');
 }
 if(watchAction?.id)return watchCommitAction('Link',{source:value});
 $('watchSource').value=value;
 watchLinkSummaryUpdate();
 watchLinkDialog.close();
};
function watchOpenEditor(){
 if(watchLoadError||watchBusy||watchAction)return;
 watchPriorCategory=$('watchNewCategory').value;
 $('watchFormStatus').textContent='';watchEditor.hidden=false;$('watchName').required=true;$('watchAdd').setAttribute('aria-expanded','true');
 watchLinkSummaryUpdate();
 $('watchName').focus();
}
let pendingWatchSave=null;
function watchCloseEditor(restore=true){
 pendingWatchSave=null;$('watchCommit').disabled=false;
 if(watchAction?.dialog.open)watchAction.dialog.close();
 watchEditor.hidden=true;$('watchName').required=false;
 $('watchName').value='';$('watchSource').value='';$('watchPoster').value='';$('watchFormStatus').textContent='';
 $('watchAdd').setAttribute('aria-expanded','false');if(restore)$('watchAdd').focus({preventScroll:true});
}
function watchRender(){
 watchStats();
 if(!watchPanel.open)return;
 watchCloseMenu();
 const list=$('watchItems'),q=$('watchSearch').value.trim().toLocaleLowerCase('ru'),cat=$('watchCategory').value;
 const status=$('watchStorageStatus');status.hidden=!watchLoadError;status.textContent=watchLoadError;
 $('watchAdd').disabled=$('watchImport').disabled=!!watchLoadError;$('watchNewCategory').disabled=!!watchLoadError;
 if(watchLoadError){watchCloseEditor(false);list.replaceChildren();return}
 const filtered=watchItems.filter(x=>(cat==='all'||x.category===cat)&&x.name.toLocaleLowerCase('ru').includes(q));
 const fragment=document.createDocumentFragment();
 for(const item of filtered){
  const row=document.createElement('article');row.className='watch-item';row.dataset.id=item.id;
  const poster=document.createElement('div');poster.className='watch-poster';poster.append(watchIcon('film'));
  poster.setAttribute('role','button');poster.tabIndex=0;
  poster.setAttribute('aria-label','О фильме: '+item.name);poster.setAttribute('aria-haspopup','dialog');
  poster.onclick=()=>watchFilm(item);
  poster.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();watchFilm(item);}};
  const info=document.createElement('div');info.className='watch-info';
  const title=document.createElement('div');title.className='watch-title';title.textContent=item.name;
  const subtitle=document.createElement('div');subtitle.className='watch-subtitle';subtitle.textContent=item.category==='moderation'?'НА МОДЕРАЦИИ':'НАША КОЛЛЕКЦИЯ';info.append(title,subtitle);
  const actions=document.createElement('div');actions.className='watch-actions';
  const select=document.createElement('select');select.className='watch-control';select.setAttribute('aria-label','Статус: '+item.name);
  for(const [value,label] of Object.entries(watchStatus)){const opt=document.createElement('option');opt.value=value;opt.textContent=label;select.append(opt)}select.value=item.status;
  select.onchange=()=>{if(!watchChange(item.id,{status:select.value},false)){select.value=watchItems.find(x=>x.id===item.id)?.status||item.status}};
  const more=watchButton('more','Действия: '+item.name,'watch-control watch-more');more.setAttribute('aria-expanded','false');more.setAttribute('aria-controls','watchActionMenu');more.onclick=()=>watchOpenMenu(item.id,more);
  actions.append(select,more);row.append(poster,info,actions);fragment.append(row);posterEnqueue(item,poster);
 }
 if(!filtered.length){const empty=document.createElement('p');empty.className='watch-note';empty.textContent=watchItems.length?'Ничего не найдено':'Коллекция пока пуста. Добавь первый фильм ✦';fragment.append(empty)}
 list.replaceChildren(fragment);
}
$('watchAdd').onclick=()=>{if(watchEditor.hidden)watchOpenEditor();else{$('watchNewCategory').value=watchPriorCategory;watchCloseEditor()}};
$('watchCancel').onclick=()=>{$('watchNewCategory').value=watchPriorCategory;watchCloseEditor()};
$('watchForm').onsubmit=async e=>{
 e.preventDefault();if(watchEditor.hidden||watchBusy||watchLoadError||pendingWatchSave)return;
 const name=$('watchName').value.trim(),source=$('watchSource').value.trim(),poster=$('watchPoster').value.trim(),category=$('watchNewCategory').value;
 const status=$('watchFormStatus');status.textContent='';
 if(!name||name.length>120)return void(status.textContent='Укажи название фильма или сериала.');
 if(source&&!CinemaVK.parse(source))return void(status.textContent=CinemaVK.unsupported);
 if(poster&&!customPoster(poster))return void(status.textContent='Для постера нужна корректная ссылка HTTPS.');
 if(!['main','moderation'].includes(category))return;
 const changes={name,category,source,poster};
 if(source){
  // Approval can change between the link dialog and the final save.
  pendingWatchSave=changes;$('watchCommit').disabled=true;
  const current=()=>pendingWatchSave===changes&&watchPanel.open&&!watchEditor.hidden&&
    !watchBusy&&!watchLoadError&&!watchAction&&$('watchSource').value.trim()===source&&
    $('watchName').value.trim()===name&&$('watchPoster').value.trim()===poster&&$('watchNewCategory').value===category;
  try{
   changes.source=await checkedWatchSource(source);
   if(!current())return;
   watchReview.set(changes.source,'');
  }catch(error){
   if(current()){watchReview.delete(CinemaVK.parse(source).url);status.textContent=error.message||CinemaVK.unavailable}
   return;
  }finally{
   if(pendingWatchSave===changes){pendingWatchSave=null;$('watchCommit').disabled=false}
  }
 }
 const ok=watchSave([...watchItems,{id:watchId(),...changes,status:'none'}]);
 if(ok)watchCloseEditor();else status.textContent='Не удалось сохранить. Проверь состояние списка.';
};
$('watchSearch').oninput=()=>{cancelAnimationFrame(watchFrame);watchFrame=requestAnimationFrame(watchRender)};
$('watchCategory').onchange=watchRender;
$('watchImport').onclick=()=>{if(!watchBusy&&!watchLoadError)$('watchFile').click()};
function watchParseLegacy(html){const results=[];for(const [variable,category] of [['initial','main'],['moderation','moderation']]){const section=html.match(new RegExp('const\\s+'+variable+'\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*\\.map'));if(!section)continue;const regex=/\[\s*("(?:\\.|[^"\\])*"|\x27(?:\\.|[^\x27\\])*\x27)\s*,\s*["\x27](done|no|progress|none)["\x27]\s*\]/g;for(const m of section[1].matchAll(regex)){let name;try{name=m[1][0]==='"'?JSON.parse(m[1]):m[1].slice(1,-1)}catch{continue}results.push({name,status:m[2],category})}}return results}

$('watchFile').onchange=async e=>{
 const file=e.target.files?.[0];if(!file||watchBusy||watchLoadError){e.target.value='';return}
 watchBusy=true;
 try{
  if(file.size>5e6)throw Error('Файл слишком большой');
  const raw=await file.text();let parsed;
  if(/\.html?$/i.test(file.name)||/^\s*<!doctype html/i.test(raw))parsed=watchParseLegacy(raw);
  else{const data=JSON.parse(raw);parsed=Array.isArray(data)?data:data?.items}
  if(!Array.isArray(parsed)||!parsed.length)throw Error('Не удалось найти фильмы в файле');
  const entries=watchNormalize(parsed,false);if(!entries.length)throw Error('Нет подходящих записей');
  const before=watchRaw;
  await checkLinks(entries);
  for(const entry of entries)if(entry.source&&watchReview.get(entry.source)!=='')entry.source='';
  if(await RC.question('confirm','Импортировать '+entries.length+' записей? Они будут добавлены к текущему списку.')){
   if(before!==watchRaw)throw Error('Список изменился. Повтори импорт.');
   if(watchSave([...watchItems,...entries]))toast('Импортировано: '+entries.length);
  }
 }catch(err){await RC.question('notice','Ошибка импорта: '+err.message)}
 finally{watchBusy=false;e.target.value=''}
};
$('watchExport').onclick=()=>{
 let content,name='remedium-cinema-watchlist.json';
 if(watchLoadError){try{content=localStorage.getItem(WATCH_KEY)}catch{}if(content==null)return toast('Не удалось прочитать данные для копии');name='remedium-cinema-watchlist-recovery.txt'}
 else content=JSON.stringify({version:1,items:watchItems},null,2);
 const blob=new Blob([content],{type:watchLoadError?'text/plain':'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
};
document.addEventListener('pointerdown',e=>{if(watchMenuAnchor&&!watchMenu.contains(e.target)&&!watchMenuAnchor.contains(e.target))watchCloseMenu()});
watchPanel.addEventListener('cancel',e=>{if(watchMenuAnchor){e.preventDefault();watchCloseMenu(true)}else if(!watchEditor.hidden){e.preventDefault();$('watchNewCategory').value=watchPriorCategory;watchCloseEditor()}});
watchPanel.addEventListener('close',()=>{watchCloseMenu();watchCloseEditor(false)});
watchPanel.querySelector('.watch-body').addEventListener('scroll',watchPositionMenu,{passive:true});
window.addEventListener('resize',watchPositionMenu,{passive:true});
window.addEventListener('storage',e=>{if(e.key===WATCH_KEY||e.key===null){watchLoad();watchCloseEditor(false);watchRender()}});
watchLoad(true);watchRender();

// Shared cinema features
let currentCinemaPoll = null;
let pollDraft = null;
let wishMessages = [];
let pollCreating = false, voting = false, pollFinishing = false;
let spinRequested = false, activeRoulette = null;

function safeText(tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

function showWish(id, data) {
  // The inbox update normally arrives before the acknowledgement and replaces the row.
  const letter = wishMessages.find(item => item.id === id);
  if (!letter || !data?.text) return;
  if (!letter.read) {
    letter.read = true;
    letter.text = data.text;
    renderWishInbox();
  }
  if (!$('wishInbox').open) return;
  const row = $('wishLetters').querySelector('[data-wish-id="' + CSS.escape(id) + '"]');
  if (!row) return;
  row.classList.add('is-new');
  row.scrollIntoView({block:'nearest'});
}

$('wishForm').onsubmit=async event=>{
  event.preventDefault();
  const wish=$('wishText').value.trim();
  const submit=$('wishSubmit');
  if(!wish || submit.disabled) return;
  submit.disabled=true;
  try {
    const result=await request('wish',wish);
    if(result.ok) {
      if ($('wishText').value.trim() === wish) $('wishCompose').close();
      toast('Послание отправлено ✧');
    } else $('wishStatus').textContent=result.error||'Не удалось отправить послание';
  } finally { submit.disabled=false; }
};

function openLinkedPanel() {
  if(!inRoom) return;
  const target = location.hash.slice(1);
  const panel = $(target === 'send-wish' ? 'wishCompose' : target);
  if (panel?.classList.contains('cinema-tool')) {
    if(!CinemaNav.visibilityReady()&&(!CinemaNav.sectionVisible(panel.id)||panel.classList.contains('watch-item-dialog')))return;
    history.replaceState(null, '', location.pathname + location.search);
    openCinemaPanel(panel);
  }
}
window.addEventListener('hashchange',openLinkedPanel);
window.addEventListener('cinema-visibility',()=>{
  if(!CinemaNav.sectionVisible('watchlist')){
    for(const d of document.querySelectorAll('.watch-item-dialog[open]'))d.close();
  }
  for(const id of ['watchlist','pollPanel','roulettePanel']){
    if(!CinemaNav.sectionVisible(id)&&$(id).open)$(id).close();
  }
  if(!CinemaNav.sectionVisible('roulettePanel'))$('cinemaMenuUpdate').hidden=true;
  if(location.hash)openLinkedPanel();
});

function renderWishInbox() {
  const unread = wishMessages.filter(item => !item.read).length;
  const badge = $('wishBadge');
  CinemaNav.setUnreadBadge(badge,unread);
  const list = $('wishLetters');
  list.replaceChildren();
  if (!wishMessages.length) {
    list.append(safeText('div', 'Пока нет посланий ✧'));
    return;
  }
  for (const item of wishMessages.slice().reverse()) {
    const row = document.createElement('div');
    row.className = 'feature-entry';
    if (item.read) {
      row.classList.add('wish-visual');
      row.dataset.wishId = item.id;
      const copy = document.createElement('span');
      copy.append(safeText('strong', item.name), safeText('span', item.text));
      row.append(copy);
    } else {
      row.append(safeText('span', '✉ Запечатанное послание от ' + item.name));
      const button = safeText('button', 'Открыть');
      button.className = 'btn';
      button.type = 'button';
      button.onclick = async () => {
        const id = room;
        button.disabled = true;
        const result = await request('wish-read', item.id);
        button.disabled = false;
        if (room !== id) return;
        if (result.ok) showWish(item.id, result);
        else toast(result.error || 'Не удалось открыть послание');
      };
      row.append(button);
    }
    list.append(row);
  }
}

socket.on('wish-inbox', payload => {
  if (!inRoom || payload.room !== room) return;
  wishMessages = payload.items;
  renderWishInbox();
});

$('pollCreate').onclick = async () => {
  if (!inRoom) return toast('Сначала войди в комнату');
  if (pollCreating) return;
  const input = $('pollOptions');
  const draft = input.value;
  const values = draft.split(/\r?\n/).map(value => value.trim()).filter(Boolean).slice(0, 8);
  if (new Set(values).size < 2) return toast('Нужно хотя бы два разных фильма');
  pollCreating = true;
  renderCinemaPoll();
  const id = room;
  const result = await request('poll-create', values);
  pollCreating = false;
  if (id === room && result.ok && input.value === draft) input.value = '';
  renderCinemaPoll();
  if (id === room) toast(result.ok ? 'Голосование создано' : result.error || 'Не удалось создать голосование');
};

$('pollFinish').onclick = async () => {
  if (!currentCinemaPoll || pollFinishing) return;
  pollFinishing = true;
  renderCinemaPoll();
  const result = await request('poll-finish', {id: currentCinemaPoll.id});
  pollFinishing = false;
  renderCinemaPoll();
  if (!result.ok) toast(result.error || 'Не удалось завершить голосование');
};

function renderCinemaPoll() {
  const target = $('pollResults');
  const finish = $('pollFinish');
  const poll = currentCinemaPoll;
  $('pollCreate').disabled = pollCreating || (!!poll && !poll.finished);
  finish.classList.toggle('hidden', !poll || poll.finished || !isHost);
  finish.disabled = pollFinishing || !inRoom;
  target.replaceChildren();
  if (!poll) {
    target.append(safeText('div', 'Пока нет голосования'));
    return;
  }
  const confirmedChoice = poll.myChoice ?? null;
  target.append(safeText('div', poll.finished ? '✦ Голосование завершено · результаты открыты'
    : '🔒 Голоса скрыты до завершения · проголосовало: ' + poll.voteCount));
  poll.options.forEach((option, index) => {
    const row = document.createElement('div');
    row.className = 'feature-entry poll-vote-row';
    row.append(safeText('span', option + (poll.finished ? ' · ' + (poll.counts?.[index] || 0) + ' голос(ов)' : '')));
    if (!poll.finished) {
      const label = pollDraft === index ? '✓ Мой выбор' : confirmedChoice === index ? '✓ Мой голос' : 'Выбрать';
      const button = safeText('button', label);
      button.type = 'button';
      button.className = 'btn';
      button.disabled = voting || !inRoom;
      button.onclick = () => {
        pollDraft = index;
        renderCinemaPoll();
      };
      row.append(button);
    }
    target.append(row);
  });
  if (poll.finished) return;
  const confirmVote = safeText('button', 'Подтвердить голос');
  confirmVote.type = 'button';
  confirmVote.className = 'btn primary';
  confirmVote.disabled = !inRoom || voting || pollDraft === null;
  confirmVote.onclick = async () => {
    voting = true;
    renderCinemaPoll();
    const result = await request('poll-vote', {id: poll.id, index: pollDraft});
    voting = false;
    if (result.ok && currentCinemaPoll?.id === poll.id) pollDraft = null;
    renderCinemaPoll();
    toast(result.ok ? 'Твой голос принят и скрыт' : result.error || 'Не удалось проголосовать');
  };
  target.append(confirmVote);
}

const serverNow = () => Date.now() + serverOffset;
const spinEase = 'cubic-bezier(.12,.76,.16,1)';

function renderRouletteButton() {
  $('rouletteSpin').disabled = spinRequested || (!!activeRoulette && !activeRoulette.finished);
}

function resetRoulette() {
  if (activeRoulette) {
    clearTimeout(activeRoulette.loadTimer);
    clearTimeout(activeRoulette.startTimer);
    clearTimeout(activeRoulette.finishTimer);
    activeRoulette.animation?.cancel();
  }
  activeRoulette = null;
  const track = $('rouletteTrack');
  track.classList.remove('spinning');
  track.style.transition = 'none';
  track.style.transform = 'translateX(0)';
  track.style.filter = '';
  track.replaceChildren(safeText('span', '✦ Готовы выбрать фильм?'));
  $('rouletteResult').textContent = '';
  $('cinemaMenuUpdate').hidden = true;
  renderRouletteButton();
}

function winnerPosition(spin) {
  const card = $('rouletteTrack').children[spin.cardIndex];
  if (!card) return 0;
  return card.offsetLeft + card.offsetWidth / 2 - $('rouletteStage').clientWidth / 2;
}

function finishRoulette(spin) {
  if (activeRoulette !== spin) return;
  spin.finished = true;
  clearTimeout(spin.loadTimer);clearTimeout(spin.startTimer);clearTimeout(spin.finishTimer);
  const track = $('rouletteTrack');
  track.style.filter = '';
  track.classList.remove('spinning');
  track.style.transition = 'none';
  track.style.transform = 'translateX(' + -winnerPosition(spin) + 'px)';
  spin.animation?.cancel();
  renderRouletteResult(spin);
  renderRouletteButton();
}

function renderRouletteResult(spin) {
  $('rouletteResult').textContent = '✦ Выпал фильм: ' + spin.winner.name + (spin.coversUnavailable ? ' · обложки не загрузились' : '');
}

function animateRoulette(spin) {
  if (!$('rouletteStage').clientWidth || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const elapsed = Math.max(0, serverNow() - spin.startedAt);
  if (elapsed >= spin.duration) return;
  const track = $('rouletteTrack');
  const position = winnerPosition(spin);
  const target = 'translateX(' + -position + 'px)';
  if (spin.animation && spin.target === target && spin.animation.playState === 'running') return;
  spin.animation?.cancel();
  spin.target = target;
  if (typeof track.animate === 'function') {
    spin.animation = track.animate([{transform: 'translateX(0)'}, {transform: target}], {
      duration: spin.duration, easing: spinEase, fill: 'both'
    });
    spin.animation.currentTime = elapsed;
  } else {
    track.style.transition = 'none';
    track.style.transform = 'translateX(' + (-position * elapsed / spin.duration) + 'px)';
    track.offsetWidth;
    track.style.transition = 'transform ' + (spin.duration - elapsed) + 'ms ' + spinEase;
    track.style.transform = target;
  }
}

function stopRouletteMotion(){
  const spin=activeRoulette;
  if(!spin||spin.finished)return;
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){refreshRouletteView();return;}
  spin.animation?.cancel();spin.animation=null;
  const track=$('rouletteTrack');track.style.transition='none';track.style.transform='translateX(0)';
}
window.addEventListener('cinema-presentation',stopRouletteMotion);
const rouletteMotion=matchMedia('(prefers-reduced-motion: reduce)');
if(rouletteMotion.addEventListener)rouletteMotion.addEventListener('change',stopRouletteMotion);
else rouletteMotion.addListener?.(stopRouletteMotion);

function scheduleRoulette(spin) {
  if (activeRoulette !== spin || !spin.ready || spin.startedAt === null || spin.scheduled) return;
  spin.scheduled = true;
  spin.startTimer = setTimeout(() => {
    if (activeRoulette !== spin) return;
    animateRoulette(spin);
    spin.finishTimer = setTimeout(() => finishRoulette(spin), Math.max(0, spin.startedAt + spin.duration - serverNow()));
  }, Math.max(0, spin.startedAt - serverNow()));
}

function posterSource(poster) {
  if (typeof poster !== 'string') return null;
  if (/^posters\/[a-z0-9-]+\.webp$/i.test(poster)) return '/' + poster;
  return /^https:\/\//i.test(poster) ? poster : null;
}

function rouletteEntries(candidates) {
  const encoder = new TextEncoder();
  const entries = candidates.map(item => ({name: item.name.slice(0, 120), poster: null}));
  let size = encoder.encode(JSON.stringify(entries)).length;
  for (const [index, item] of candidates.entries()) {
    if(item.source&&watchReview.get(CinemaVK.parse(item.source)?.url)===''){
      const extra=encoder.encode(JSON.stringify({source:item.source})).length;
      if(size+extra<=90000){entries[index].source=item.source;size+=extra;}
    }
    const key=item.name.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
    const poster = customPoster(item.poster) || (Object.hasOwn(LOCAL_POSTERS,key)?LOCAL_POSTERS[key]:null);
    if (!poster) continue;
    const extra = encoder.encode(JSON.stringify(poster)).length - 4;
    if (size + extra > 90000) continue;
    entries[index].poster = poster;
    size += extra;
  }
  return entries;
}

function buildRouletteCards(spin, cards, finished) {
  const track = $('rouletteTrack');
  track.replaceChildren();
  const pending = [];
  for (const [index,item] of cards.entries()) {
    const card = document.createElement('div');
    card.className = 'roulette-card';
    const source = posterSource(item.poster);
    const placeholder = safeText('span', '✦');
    placeholder.style.cssText = 'height:115px;display:grid;place-items:center;font-size:24px;opacity:.45';
    card.append(placeholder);
    if (source) {
      const image = document.createElement('img');
      image.alt = '';
      image.loading = 'eager';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      pending.push(new Promise(resolve => {
        image.onerror = () => {
          if (activeRoulette === spin && index === spin.cardIndex) {
            spin.coversUnavailable = true;
            if (spin.finished) renderRouletteResult(spin);
          }
          resolve();
        };
        image.onload = async () => {
          try { if (image.decode) await image.decode(); } catch {}
          if (activeRoulette === spin && image.naturalWidth) placeholder.replaceWith(image);
          resolve();
        };
        image.src = source;
      }));
    }
    card.append(safeText('span', item.name));
    track.append(card);
  }
  const markReady = () => {
    if (activeRoulette !== spin || spin.ready || spin.finished) return;
    clearTimeout(spin.loadTimer);
    spin.ready = true;
    if (finished || (spin.startedAt !== null && serverNow() >= spin.startedAt + spin.duration)) finishRoulette(spin);
    else scheduleRoulette(spin);
  };
  if (finished) markReady();
  else {
    spin.loadTimer = setTimeout(markReady, 700);
    Promise.allSettled(pending).then(markReady);
  }
}

function renderRoulette(data) {
  if (!data) {
    if (activeRoulette) resetRoulette();
    return;
  }
  if (activeRoulette?.id === data.id) {
    if (data.startedAt !== null) {
      activeRoulette.startedAt = data.startedAt;
      if(!activeRoulette.finished && serverNow() >= data.startedAt + data.duration)finishRoulette(activeRoulette);
      else scheduleRoulette(activeRoulette);
    }
    return;
  }
  const winner = data.cards?.[data.winnerIndex];
  if (!winner) return;
  resetRoulette();
  const finished = data.startedAt !== null && serverNow() >= data.startedAt + data.duration;
  const spin = {
    id: data.id, startedAt: data.startedAt, duration: data.duration,
    winner, cardIndex: finished ? 0 : data.winnerIndex, ready: false, finished: false, scheduled: false
  };
  activeRoulette = spin;
  if (!finished) {
    $('rouletteResult').textContent = '✦ Звёзды выбирают фильм…';
    $('cinemaMenuUpdate').hidden = !CinemaNav.sectionVisible('roulettePanel') || $('roulettePanel').open;
  }
  renderRouletteButton();
  buildRouletteCards(spin, finished ? [winner] : data.cards, finished);
}

function refreshRouletteView() {
  if (!$('roulettePanel').open || !activeRoulette) return;
  $('cinemaMenuUpdate').hidden = true;
  if (activeRoulette.finished || (activeRoulette.startedAt!==null &&
      serverNow()>=activeRoulette.startedAt+activeRoulette.duration)) finishRoulette(activeRoulette);
  else if (activeRoulette.scheduled && activeRoulette.startedAt <= serverNow()) animateRoulette(activeRoulette);
}

window.addEventListener('resize',refreshRouletteView,{passive:true});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshRouletteView()});

$('rouletteSpin').onclick = async () => {
  if (!inRoom) return toast('Сначала войди в комнату');
  if (spinRequested || (activeRoulette && !activeRoulette.finished)) return;
  const seen = new Set();
  if(!watchLoad())return toast('Личный список недоступен. Проверь хранилище браузера.');
  const candidates = watchItems.filter(item => {
    if (item.status !== 'no' && item.status !== 'none') return false;
    const key = item.name.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
    if (!key || seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, 180);
  if (!candidates.length) return toast('Нет фильмов в планах или без отметки');
  const entries = rouletteEntries(candidates);
  spinRequested = true;
  renderRouletteButton();
  const result = await request('roulette-spin', entries);
  spinRequested = false;
  renderRouletteButton();
  if (!result.ok) toast(result.error || 'Не удалось запустить рулетку');
};

socket.on('roulette', payload => {
  if (inRoom && payload.room === room) renderRoulette(payload.spin);
});

renderWishInbox();
renderCinemaPoll();

initAccount();
