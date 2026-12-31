import {permitted} from '../config/private.js';
import {loadSymbols,saveSymbol,cacheSymbol,symbolFor} from './personal-symbols.js';
import {personalSymbols} from '../config/personal-symbols.js';
import {validatedZone,startAwards} from '../modules/achievements/index.js';
import {touchReturnActivity} from '../modules/auth/return-welcome.js';
import {query} from '../db/pool.js';
import {reviewSource,sourceReviews} from '../modules/playback/media.js';
import {authFor,sessionActive} from '../modules/auth/index.js';
import {HttpError,sameOrigin,uuid} from '../http/helpers.js';
import {ownRoom,getRoomRecord,admitGuest,newInvite,saveRoom} from '../modules/rooms/index.js';
import {openChat,changeChat,maintainChatLeases} from '../modules/room-chat/index.js';
import {playbackPresence} from '../modules/watch/presence.js';
import {createWatchTracker} from '../modules/watch/tracker.js';
import {catalogPoster,movieKey,posterUrl,sourcePoster} from '../modules/watch/media.js';
import {maxRooms,maxConnections,spinDuration,winnerIndex,reactions,uid,clean,isRecord,isRoom,isToken,channel} from '../config/room.js';
import {createRoomState,currentTime,snapshotRoom} from './room-state.js';
import {createRoomPersistence} from './room-persistence.js';
import {createRoomQueue} from './room-queue.js';
import {publicId,publicReactions,publicMessage,publicPoll,playbackState,sharedState,broadcast,inbox,sendInbox,roomHistory} from './room-view.js';
import {defaultTitle,makeCards} from './room-tools.js';

export function installRealtime(io,closeDatabase) {
const {rooms,hydrateRoom,roomFor,member} = createRoomState();
const tracker=createWatchTracker();
const stopAwards=startAwards(io);
const {dirtyRooms,flushSaves,saveSoon,isPending,persistBoundary}=createRoomPersistence({saveRoom,snapshotRoom,isShuttingDown:()=>shuttingDown});
function recordPlayback(room) {
  if(room.historyRecorded) return;
  room.history.push({room:room.id,id:room.mediaId,title:room.title,url:room.media.url,
    poster:room.watchPoster,at:new Date().toISOString()});
  room.history=room.history.slice(-100);
  room.historyRecorded=true;
  saveSoon(room);
  io.to(channel(room.id)).emit('cinema-history',{room:room.id,items:roomHistory(room)});
}

const {roomQueues,inRoomOrder}=createRoomQueue();
// A database-side revocation may have no corresponding logout event on this
// instance. Include idle subscribers, not just sockets sending a new command.
let checkingSessions=false;
const sessionTimer=setInterval(async()=>{
  if(checkingSessions||shuttingDown||!io.sockets.sockets.size)return;
  checkingSessions=true;
  const pending=[...io.sockets.sockets.values()];
  try{
    const ids=[...new Set(pending.map(s=>s.data.auth.session_id))];
    const {rows}=await query(`SELECT id,user_id FROM auth_sessions
      WHERE id=ANY($1::uuid[]) AND revoked_at IS NULL AND expires_at>now()`,[ids]);
    const live=new Map(rows.map(row=>[row.id,row.user_id]));
    for(const socket of pending){
      const {id,session_id}=socket.data.auth;
      if(socket.connected&&(!permitted(id)||live.get(session_id)!==id))socket.disconnect(true);
    }
  }catch{
    // Close the transport on loss of verification. Valid cookies can reconnect.
    for(const socket of pending)if(socket.connected)socket.conn.close();
  }finally{checkingSessions=false;}
},5000);
sessionTimer.unref();
const leaseTimer=setInterval(()=>{
  const active=[...rooms.values()].filter(r=>r.users.size).map(r=>r.id);
  const onlineUsers=[...new Set([...io.sockets.sockets.values()].map(socket=>socket.data.auth.id))];
  const sessions=[...new Set([...io.sockets.sockets.values()].map(socket=>socket.data.auth.session_id))];
  if(sessions.length) query(`UPDATE auth_sessions SET last_seen_at=now() WHERE id=ANY($1::uuid[]) AND revoked_at IS NULL AND expires_at>now()`,[sessions]).catch(error=>console.warn('Presence:',error.code||error.name));
  touchReturnActivity({query},onlineUsers).catch(error=>console.warn('Return activity:',error.code||error.name));
  maintainChatLeases(active,onlineUsers).catch(error=>console.warn('Chat expiry:',error.code||error.name));
},5*60*1000);
leaseTimer.unref();

function roomEvent(room,text,kind='event') {
  const event={room:room.id,chatId:room.chatId,id:uid(),kind,text,mediaId:room.mediaId,at:Date.now()};
  io.to(channel(room.id)).emit('room-chat-event',event);
}
// All three paths run in the room queue and close only the current playback.
function cancelGuestExit(room) {
  clearTimeout(room.guestExit);
  room.guestExit=null;
}
const hostAlone=room=>room.users.size>0 && [...room.users.values()].every(user=>user.isHost);
const reconnectGrace=12000;
function afterGuestExit(room,attempt=0) {
  if(shuttingDown || !room.media || !room.historyRecorded || !hostAlone(room))return;
  cancelGuestExit(room);
  const {mediaId,chatId}=room;
  const stillAlone=()=>!shuttingDown && room.guestExit===timer && room.mediaId===mediaId
    && room.chatId===chatId && hostAlone(room);
  const timer=room.guestExit=setTimeout(()=>{
    inRoomOrder(room,async()=>{
      if(!stillAlone())return;
      for(const {socket} of room.users.values()){
        if(!await sessionActive(socket.data.auth))continue;
        if(stillAlone() && member(socket)?.isHost)return completeViewing(room);
      }
    }).catch(error=>{
      console.warn('Room completion:',error.code||error.name);
      if(stillAlone() && attempt<2)afterGuestExit(room,attempt+1);
    }).finally(()=>{
      if(room.guestExit===timer)room.guestExit=null;
    });
  },attempt?3000:reconnectGrace);
  timer.unref();
}

async function completeViewing(room,naturalDuration=null) {
  const id=room.mediaId;
  const cleared={lastFinishedMediaId:id,media:null,mediaId:null,quarantine:null,
    playbackKey:null,playbackDuration:0,title:'',watchPoster:null,historyRecorded:false,
    viewers:new Set(),time:0,playing:false,lastCheckpoint:0};
  room.finishing=persistBoundary(async()=>{
    const participants=await tracker.finish(room,true,naturalDuration,async db=>{
      const state=snapshotRoom({...room,...cleared});
      const saved=await db.query(`UPDATE cinema_rooms SET state=$2,history=$3,updated_at=now()
        WHERE id=$1 AND state->>'mediaId'=$4 AND coalesce(state->>'playbackKey',state->>'mediaId')=$5`,
        [room.id,JSON.stringify(state),JSON.stringify(room.history),id,room.playbackKey||id]);
      if(!saved.rowCount)throw new HttpError(409,'Состояние зала изменилось. Обнови страницу.');
      const next={id:room.id,mediaId:null};
      await openChat(next,room.guestId,{client:db,renew:true});
      cleared.chatId=next.chatId;
      cleared.messages=next.messages;
    });
    cancelGuestExit(room);
    Object.assign(room,cleared,{updated:Date.now(),syncVersion:room.syncVersion+1});
    playbackPresence(room);
    broadcast(room,true);
    for(const {user_id} of participants)io.to('user:'+user_id).emit('watch-history-updated',{});
  });
  try{await room.finishing;}finally{room.finishing=null;}
}
function leave(socket,explicit=false) {
  tracker.forget(socket);
  const room=roomFor(socket);
  if(!room) return;
  const departing=room.users.get(socket.id);
  room.users.delete(socket.id);
  if(departing&&! [...room.users.values()].some(u=>u.accountId===departing.accountId)){
    roomEvent(room,departing.name+' покинул(а) кинозал');
    // Network failures, revocation and server shutdown do not mean "finished".
    if(explicit && !departing.isHost)afterGuestExit(room);
  }
  socket.to(channel(room.id)).emit('room-typing',{room:room.id,chatId:room.chatId,id:socket.id,active:false});
  socket.data.room=null;
  socket.leave(channel(room.id));
  if(!room.users.size){
    if(room.playing) room.time=currentTime(room);
    room.playing=false;
    room.updated=Date.now();
    room.syncVersion++;
    tracker.suspend(room);
    playbackPresence(room);
    saveSoon(room);
  }
  broadcast(room);
}

let shuttingDown=false;
io.use(async (socket,next)=>{
  try{
    if(shuttingDown || io.sockets.sockets.size>=maxConnections) return next(new Error('Сервер занят.'));
    if(!sameOrigin(socket.request,false)) return next(new Error('Стороннее подключение.'));
    const auth=await authFor(socket.request);
    if(!auth) return next(new Error('Войди в аккаунт.'));
    // Prevent an automatically reconnected old page from operating as a new account.
    if(socket.handshake.auth?.accountId!==undefined && socket.handshake.auth.accountId!==auth.id)
      return next(new Error('Аккаунт изменился. Обнови страницу.'));
    socket.data.watchZone=await validatedZone(socket.handshake.auth?.timeZone);
    socket.data.auth=auth;
    next();
  }catch { next(new Error('Сервис временно недоступен.')); }
});

io.on('connection', socket => {
  const rate = new Map();
  let joining = false;
  const touchPresence=()=>query('UPDATE auth_sessions SET last_seen_at=now() WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()',[socket.data.auth.session_id]).catch(error=>console.warn('Presence:',error.code||error.name));
  touchPresence();
  socket.join('user:'+socket.data.auth.id);
  socket.join('session:'+socket.data.auth.session_id);
  const profile=socket.handshake.auth?.historyProfile;
  if(uuid(profile)&&permitted(profile)) socket.join('history-profile:'+profile.toLowerCase());
  let expiry;
  function scheduleExpiry() {
    const remaining=new Date(socket.data.auth.expires_at).getTime()-Date.now();
    if(remaining<=0) socket.disconnect(true);
    else {
      expiry=setTimeout(scheduleExpiry,Math.min(remaining,2147483647));
      expiry.unref();
    }
  }
  scheduleExpiry();

  function on(event, perSecond, handle) {
    socket.on(event, async (...args) => {
      const callback = typeof args.at(-1) === 'function' ? args.pop() : null;
      let replied = false;
      const reply = result => {
        if (!replied && callback) callback(result);
        replied = true;
      };
      const fail = error => reply({ok: false, error});
      const now = Date.now();
      let bucket = rate.get(event);
      if (!bucket || now - bucket.since >= 1000) {
        bucket = {since: now, count: 0};
        rate.set(event, bucket);
      }
      if (shuttingDown) return fail('Сервер перезапускается');
      if (++bucket.count > perSecond) return fail('Слишком много действий. Попробуй чуть позже.');
      try {
        const auth=socket.data.auth;
        if (now>=new Date(auth.expires_at).getTime()) return socket.disconnect(true);
        if(!await sessionActive(auth)){fail('Войди в аккаунт.');return socket.disconnect(true);}
        if (socket.connected) await handle(args[0], reply, fail);
      } catch (error) {
        if(error instanceof HttpError) return fail(error.message);
        console.warn('Cinema event '+event+':',error.code||error.name);
        fail('Сервис временно недоступен. Попробуй ещё раз.');
      }
    });
  }

  function onSession(event,limit,handle){
    on(event,limit,(payload,reply,fail)=>{
      const room=roomFor(socket);
      if(!room)return fail('Сначала войди в комнату');
      return inRoomOrder(room,()=>{
        if(!socket.connected||roomFor(socket)!==room||!member(socket))return fail('Комната сменилась');
        return handle(payload,reply,fail);
      });
    });
  }

  on('join', 5, async (payload, reply, fail) => {
    if (joining) return fail('Вход уже выполняется');
    const auth=socket.data.auth;
    if (payload?.room && !isRoom(payload.room)) return fail('Ссылка на комнату некорректна');
    joining=true;
    try {
      const record=payload?.room?await getRoomRecord(payload.room):await ownRoom(auth);
      if(!permitted(record?.owner_id)) return fail('Комната не найдена. Попроси создателя прислать ссылку.');
      if(rooms.size>=maxRooms && !rooms.has(record.id)) {
        const free=[...rooms.values()].find(r=>!r.users.size&&!isPending(r)&&!roomQueues.has(r.id));
        if(free) rooms.delete(free.id);
        else return fail('Сервер пока не может открыть ещё одну комнату.');
      }
      const recent=Array.isArray(record.history)?record.history.slice(-100).map(item=>item?.url):[];
      const approvals=await sourceReviews(query,[record.state?.media?.url,...recent]);
      const room=hydrateRoom(record,record.owner_id===auth.id?auth.nickname:null,approvals);
      await inRoomOrder(room,async ()=>{
        const access=await admitGuest(record.id,auth.id,payload?.invite,
          ()=>[...room.users.values()].some(user=>!user.isHost && user.accountId!==auth.id));
        if(!socket.connected)return;
        room.sourceReviews={...approvals,...room.sourceReviews};
        await openChat(room,access.guest_id);
        if(!socket.connected)return;
        const isHost=access.owner_id===auth.id;
        room.guestId=access.guest_id;
        room.guestToken=access.guest_id?.replaceAll('-','')||null;
        for(const guest of room.users.values()) {
          if(!guest.isHost && guest.accountId!==room.guestId) leave(guest.socket);
        }
        await loadSymbols(query,room);
        if(!socket.connected)return;
        if(isHost) room.hostName=auth.nickname;
        const token=isHost?room.hostToken:room.guestToken;
        if(socket.data.room!==room.id) leave(socket,true);
        socket.data.room=room.id;
        socket.join(channel(room.id));
        if(!isHost)cancelGuestExit(room);
        const firstPresence=![...room.users.values()].some(u=>u.accountId===auth.id);
        room.users.set(socket.id,{socket,name:auth.nickname,token,isHost,accountId:auth.id});
        playbackPresence(room);
        if(room.media&&!room.viewers.has(auth.id)){
          room.viewers.add(auth.id);
          saveSoon(room);
        }
        reply({ok:true,id:publicId(room,token),isHost,personalSymbols,symbolRevision:room.symbols.get(token)?.revision??0,
          state:{...sharedState(room,true),poll:publicPoll(room.poll,token)},inbox:inbox(room,token),history:roomHistory(room)});
        broadcast(room);
        if(firstPresence)roomEvent(room,auth.nickname+' присоединился(ась) к кинозалу');
      });
    } finally { joining=false; }
  });

  on('invite', 4, async (_, reply, fail) => {
    const room=roomFor(socket);
    if(!room || !member(socket)?.isHost) return fail('Пригласить может создатель комнаты');
    reply({ok:true,...await newInvite(socket.data.auth)});
  });

  on('watch-zone',1,async zone=>{
    const valid=await validatedZone(zone);
    if(valid)socket.data.watchZone=valid;
  });

  on('watch-heartbeat', 4, async payload=>{
    const room=roomFor(socket);
    if(member(socket)&&!room.finishing) await tracker.report(socket,room,payload);
  });

  onSession('media', 4, async (payload, reply, fail) => {
    const room = roomFor(socket);
    if (!member(socket)?.isHost) return fail('Менять фильм может только создатель');
    if(room.finishing) return fail('Завершаем текущий фильм.');
    if(payload?.chatId!==undefined && payload.chatId!==room.chatId)return fail('Сеанс уже сменился.');
    const reviews=await sourceReviews(query,[payload?.url]);
    const {media,error}=reviewSource(payload?.url,reviews);
    if(error)return fail(error);
    // Choosing another film while the last guest is leaving confirms the boundary.
    if(room.guestExit && hostAlone(room))await completeViewing(room);
    const nextMediaId=uid();
    await openChat(room,room.guestId,{mediaId:nextMediaId,renew:true});
    tracker.finish(room).catch(error=>console.warn('Watch close:',error.code||error.name));
    if(room.roulette){
      await query(`UPDATE achievement_spins SET playback_key=$1
        WHERE id=$2 AND room_id=$3 AND movie_id=$4 AND playback_key IS NULL AND available_at<=now()`,
        [nextMediaId,room.roulette.id,room.id,movieKey(media)]);
    }
    cancelGuestExit(room);
    room.viewers=new Set([...room.users.values()].map(user=>user.accountId));
    room.playbackKey=nextMediaId;
    room.quarantine=null;
    room.sourceReviews={...room.sourceReviews,...reviews};
    room.media = media;
    room.mediaId = nextMediaId;
    room.title = clean(payload?.title, 120) || defaultTitle(media);
    room.watchPoster=posterUrl(payload?.poster)||catalogPoster(room.title)||sourcePoster(media);
    room.historyRecorded = false;
    room.time = 0;
    room.playing = false;
    room.playbackDuration = 0;
    playbackPresence(room);
    room.updated = Date.now();
    room.syncVersion++;
    saveSoon(room);
    await flushSaves();
    broadcast(room,true);
    reply({ok: true});
  });

  onSession('watch-finish', 5, async (payload,reply,fail)=>{
    const room=roomFor(socket);
    if(!member(socket)?.isHost)
      return fail('Завершить фильм может только владелец комнаты.');
    const id=payload?.mediaId;
    const duplicate=!room.media && isToken(id) && id===room.lastFinishedMediaId;
    if(!duplicate){
      if(!room.media || id!==room.mediaId)return fail('Фильм уже сменился.');
      await completeViewing(room);
    }
    reply({ok:true,state:{...sharedState(room,true),poll:publicPoll(room.poll,member(socket)?.token)}});
  });

  onSession('sync', 18, async payload => {
    const room = roomFor(socket);
    if (!member(socket)?.isHost || !room.media || room.finishing || payload?.mediaId !== room.mediaId) return;
    const time = payload.time;
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0 || time > 43200
        || typeof payload.playing !== 'boolean') return;
    const seek = payload.seek === true;
    const changed = room.playing !== payload.playing;
    if (changed || seek || Math.abs(time-currentTime(room))>4) tracker.invalidate(room);
    const duration=payload.duration;
    const validDuration=Number.isFinite(duration) && duration>0 && duration<=43200;
    if(validDuration && !payload.ended && time<=duration+1.5) room.playbackDuration=duration;
    const completed=payload.ended===true && !payload.playing && !seek && room.watchId
      && validDuration && Math.abs(room.playbackDuration-duration)<=1.5 && Math.abs(time-duration)<=1.5
      && Date.now()-room.updated<=10000 && Math.abs(currentTime(room)-duration)<=5;
    if(completed){
      return completeViewing(room,duration);
    }
    room.time = time;
    room.playing = payload.playing;
    playbackPresence(room);
    room.updated = Date.now();
    room.syncVersion++;
    socket.to(channel(room.id)).emit('sync', playbackState(room, seek));
    if(changed)roomEvent(room,room.playing?(room.historyRecorded?'Просмотр продолжен':member(socket).name+' начал(а) просмотр фильма'):'Просмотр приостановлен');
    if (room.playing && !room.historyRecorded) {
      recordPlayback(room);
      saveSoon(room);
    }
    if (changed || seek || Date.now() - room.lastCheckpoint > 15000) {
      room.lastCheckpoint = Date.now();
      saveSoon(room);
    }
  });

  on('request-sync', 6, () => {
    if (member(socket)) socket.emit('sync', playbackState(roomFor(socket)));
  });

  onSession('room-typing',4,(payload,reply,fail)=>{
    const room=roomFor(socket),user=member(socket);
    if(payload?.chatId!==room.chatId||typeof payload.active!=='boolean')return fail('Чат изменился');
    socket.to(channel(room.id)).emit('room-typing',{room:room.id,chatId:room.chatId,id:socket.id,author:publicId(room,user.token),name:user.name,active:payload.active});
    reply({ok:true});
  });
  onSession('pause-request',2,(payload,reply,fail)=>{
    const room=roomFor(socket),user=member(socket);
    if(user.isHost||!room.media||!room.playing||payload?.chatId!==room.chatId||payload?.mediaId!==room.mediaId)return fail('Запрос сейчас недоступен');
    const hosts=[...room.users.values()].filter(u=>u.isHost);
    if(!hosts.length)return fail('Владелец не в сети');
    if(room.pauseRequestAt&&Date.now()-room.pauseRequestAt<60000)return fail('Повтори запрос через минуту');
    room.pauseRequestAt=Date.now();
    const text=user.name+' просит сделать паузу';
    roomEvent(room,text,'pause');
    reply({ok:true});
  });
  onSession('chat',8,async (payload,reply,fail)=>{
    const room=roomFor(socket),user=member(socket);
    if(payload?.room!==room.id||payload.chatId!==room.chatId)return fail('Чат зала обновился. Напиши сообщение заново.');
    const text=clean(payload.text,1000);
    if(!text||!isToken(payload.id))return fail('Сообщение не отправлено');
    const message=await changeChat(room,messages=>{
      if(messages.some(item=>item.author===user.token&&item.clientId===payload.id))return null;
      const target=payload.replyTo?messages.find(item=>item.id===payload.replyTo):null;
      if(payload.replyTo&&!target)throw new HttpError(404,'Исходное сообщение недоступно');
      const item={reply:target?{id:target.id,name:target.name,text:target.text.slice(0,200)}:null,id:uid(),clientId:payload.id,name:user.name,author:user.token,isHost:user.isHost,
        badge:symbolFor(room,user.token,user.isHost),text,at:Date.now(),reactions:{}};
      messages.push(item);
      return item;
    },user.accountId);
    if(message)io.to(channel(room.id)).emit('chat',{room:room.id,chatId:room.chatId,...publicMessage(room,message)});
    reply({ok:true});
  });

  onSession('set-badge', 4, async (payload,reply)=>{
    const auth=socket.data.auth;
    const saved=await saveSymbol(query,auth,payload);
    // Each room has its own public author ids. Do not rebroadcast playback or history.
    for(const target of rooms.values()){
      const token=target.ownerId===auth.id?target.hostToken:target.guestId===auth.id?target.guestToken:null;
      if(!cacheSymbol(target,token,saved))continue;
      io.to(channel(target.id)).emit('badge-update',{
        room:target.id,author:publicId(target,token),badge:saved.value,revision:saved.revision
      });
    }
    reply({ok:true});
  });

  onSession('react',12,async (payload,reply,fail)=>{
    const user=member(socket),room=roomFor(socket);
    if(!reactions.has(payload?.emoji))return fail('Реакция недоступна');
    const updated=await changeChat(room,messages=>{
      const message=messages.find(item=>item.id===payload.id);
      if(!message)throw new HttpError(404,'Сообщение недоступно');
      const current=message.reactions;
      const selected=current[payload.emoji]?.includes(user.token);
      for(const emoji of Object.keys(current))current[emoji]=current[emoji].filter(token=>token!==user.token);
      if(!selected)(current[payload.emoji]||=[]).push(user.token);
      return current;
    });
    io.to(channel(room.id)).emit('reaction-update',{room:room.id,chatId:room.chatId,
      id:payload.id,reactions:publicReactions(room,updated)});
    reply({ok:true});
  });

  on('wish', 4, (value, reply, fail) => {
    const user = member(socket);
    if (!user) return fail('Сначала войди в комнату');
    const room = roomFor(socket);
    const text = clean(value, 140);
    const to = user.isHost ? room.guestToken : room.hostToken;
    if (!text || !to) return fail('В комнате пока нет второго участника');
    room.letters.push({id: uid(), to, name: user.name, text, read: false, at: Date.now()});
    if (room.letters.length > 200) room.letters.shift();
    sendInbox(room, to);
    saveSoon(room);
    reply({ok: true});
  });

  on('wish-read', 8, (id, reply, fail) => {
    const user = member(socket);
    if (!user) return fail('Сначала войди в комнату');
    const room = roomFor(socket);
    const letter = room.letters.find(item => item.id === id && item.to === user.token);
    if (!letter) return fail('Послание недоступно');
    if (!letter.read) {
      letter.read = true;
      sendInbox(room, user.token);
      saveSoon(room);
    }
    reply({ok: true, name: letter.name, text: letter.text});
  });

  on('poll-create', 4, (values, reply, fail) => {
    const room = roomFor(socket);
    if (!member(socket) || !Array.isArray(values)) return fail('Сначала войди в комнату');
    if (room.poll && !room.poll.finished) return fail('Сначала завершите текущее голосование');
    const options = [...new Set(values.slice(0, 8).map(value => clean(value, 100)).filter(Boolean))];
    if (options.length < 2) return fail('Нужно хотя бы два разных фильма');
    room.poll = {id: uid(), options, votes: Object.create(null), finished: false};
    broadcast(room);
    saveSoon(room);
    reply({ok: true});
  });

  on('poll-vote', 8, (payload, reply, fail) => {
    const user = member(socket);
    const room = roomFor(socket);
    const poll = room?.poll;
    const index = payload?.index;
    if (!user || !poll || poll.finished || payload?.id !== poll.id
        || !Number.isInteger(index) || index < 0 || index >= poll.options.length) {
      return fail('Голосование изменилось или завершилось');
    }
    poll.votes[user.token] = index;
    broadcast(room);
    saveSoon(room);
    reply({ok: true});
  });

  on('poll-finish', 4, (payload, reply, fail) => {
    const room=roomFor(socket);
    const poll = room?.poll;
    if (!member(socket)?.isHost) return fail('Завершить может только создатель');
    if (!poll || poll.id !== payload?.id) return fail('Голосование уже изменилось');
    poll.finished = true;
    broadcast(roomFor(socket));
    saveSoon(room);
    reply({ok: true});
  });

  onSession('roulette-spin', 3, async (entries, reply, fail) => {
    const room = roomFor(socket);
    if (!member(socket) || !Array.isArray(entries)) return fail('Сначала войди в комнату');
    if (room.roulette?.startedAt != null
        && Date.now() < room.roulette.startedAt + room.roulette.duration) {
      return fail('Рулетка уже крутится');
    }
    const reviews=await sourceReviews(query,entries.slice(0,180).map(item=>item?.source));
    const items = entries.slice(0, 180)
      .filter(isRecord)
      .map(item => {
        const name=clean(item.name,120);
        const source=reviewSource(item.source,reviews).media;
        return {name,poster:posterUrl(item.poster)||catalogPoster(name),movie:source?movieKey(source):null};
      })
      .filter(item => item.name);
    if (!items.length) return fail('В списке нет фильмов для рулетки');
    const spin={id:uid(),cards:makeCards(items),winnerIndex,startedAt:Date.now(),duration:spinDuration};
    const winner=spin.cards[winnerIndex];
    if(winner.movie){
      await query(`INSERT INTO achievement_spins(id,room_id,movie_id,winner,available_at)
        VALUES($1,$2,$3,$4,$5)`,[spin.id,room.id,winner.movie,winner.name,new Date(spin.startedAt+spinDuration)]);
    }
    room.roulette=spin;
    io.to(channel(room.id)).emit('roulette', {room: room.id, spin: room.roulette});
    saveSoon(room);
    reply({ok: true});
  });

  socket.on('disconnect', reason => {
    touchPresence();
    if(new Date(socket.data.auth.expires_at).getTime()>Date.now())
      query('SELECT 1 FROM auth_sessions WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()',[socket.data.auth.session_id]).then(result=>{if(result.rowCount)return touchReturnActivity({query},[socket.data.auth.id],true)}).catch(()=>{});
    clearTimeout(expiry);
    leave(socket,reason==='client namespace disconnect');
  });
});

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  stopAwards();
  clearInterval(sessionTimer);
  clearInterval(leaseTimer);
  await Promise.allSettled([...roomQueues.values()]);
  for(const room of rooms.values()) {
    cancelGuestExit(room);
    await room.finishing?.catch(()=>{});
    await tracker.suspend(room);
    dirtyRooms.add(room);
  }
  let saved=await flushSaves();
  if(!saved&&dirtyRooms.size)saved=await flushSaves();
  if(!saved)console.warn('Room checkpoint incomplete at shutdown');
  io.close(async ()=>{
    try{await closeDatabase();process.exit(saved?0:1)}
    catch{process.exit(1)}
  });
}

return {shutdown};
}
