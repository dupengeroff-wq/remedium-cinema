import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {io} from 'socket.io-client';
import {notificationFixture} from './notification-fixture.js';

test('a failed room close rolls back history and chat, and a delayed retry cannot affect the next film',
  {timeout:90000},async t=>{
  const f=await notificationFixture();
  const sockets=[];
  t.after(async()=>{for(const socket of sockets)socket.disconnect();await f.close();});
  const {origin}=await f.start(undefined,undefined,{env:{
    REMEDIUM_PRIVATE_IDS:[f.owner,f.alice].join(','),REMEDIUM_PRIVATE_MEMBER_ID:f.bob
  }});
  const send=(s,event,data={})=>s.timeout(10000).emitWithAck(event,data);
  const next=(s,event)=>once(s,event,{signal:AbortSignal.timeout(10000)}).then(([data])=>data);
  const connect=async user=>{
    const auth=await f.session(user);
    const socket=io(origin,{reconnection:false,transports:['websocket'],extraHeaders:{Origin:origin,Cookie:auth.cookie}});
    sockets.push(socket);
    await next(socket,'connect');
    return socket;
  };
  const host=await connect(f.bob),otherTab=await connect(f.bob),guest=await connect(f.alice);
  const {state:{room}}=await send(host,'join');
  await send(otherTab,'join',{room});
  const welcome=next(guest,'room-state');
  const joined=await send(guest,'join',await send(host,'invite'));
  assert.equal(joined.ok,true,joined.error);
  await welcome;
  const load=async id=>{
    const changed=next(guest,'room-state');
    const url='https://vkvideo.ru/video-10_'+id;
    assert.equal((await send(host,'media',{url,title:'Film '+id})).ok,true);
    return changed;
  };
  const {mediaId,chatId}=await load(20);
  const message={room,chatId,id:randomBytes(16).toString('hex'),text:'Only the first film'};
  const posted=await send(guest,'chat',message);
  assert.equal(posted.ok,true,posted.error);
  const saved=async()=> (await f.db.query(`SELECT state,chat_id,messages FROM cinema_rooms
    JOIN cinema_room_chats ON room_id=id WHERE id=$1`,[room])).rows[0];
  const history=async()=> (await f.db.query('SELECT status,ended_at,playback_key FROM watch_sessions WHERE room_id=$1',[room])).rows;
  // Fail the last step, after the room UPDATE. No partially committed state.
  await f.db.exec('ALTER TABLE closed_room_chats ADD CONSTRAINT fixture_failure CHECK(false) NOT VALID');
  assert.equal((await send(host,'watch-finish',{mediaId})).ok,false);
  const active=await saved();
  assert.equal(active.state.mediaId,mediaId);
  assert.equal(active.chat_id,chatId);
  assert.equal(active.messages[0].text,message.text);
  assert.deepEqual(await history(),[]);
  await f.db.exec('ALTER TABLE closed_room_chats DROP CONSTRAINT fixture_failure');
  const idle=next(guest,'room-state');
  const results=await Promise.all([host,otherTab,host].map(s=>send(s,'watch-finish',{mediaId})));
  const reset=await idle;
  assert(results.every(r=>r.ok&&r.state.chatId===reset.chatId));
  assert.deepEqual(reset.messages,[]);
  const persisted=await saved();
  assert.equal(persisted.state.lastFinishedMediaId,mediaId);
  for(const field of ['media','mediaId','playbackKey','watchPoster'])assert.equal(persisted.state[field],null);
  assert.equal(persisted.state.title,'');
  assert.equal(persisted.state.time,0);
  assert.deepEqual(persisted.messages,[]);
  assert.equal((await history()).length,1);
  assert.equal((await send(host,'media',{url:'https://vkvideo.ru/video-10_20',chatId})).ok,false);
  const second=await load(23);
  assert.deepEqual(second.messages,[]);
  assert.notEqual(second.chatId,chatId);
  assert.notEqual(second.mediaId,mediaId);
  assert.equal((await send(guest,'chat',message)).ok,false);
  host.emit('sync',{mediaId,playing:true,time:100});
  guest.emit('watch-heartbeat',{mediaId,playing:true,position:100});
  assert.equal((await send(otherTab,'watch-finish',{mediaId})).ok,false);
  const fresh=(await send(otherTab,'join',{room})).state;
  assert.equal(fresh.mediaId,second.mediaId);
  assert.equal(fresh.time,0);
  assert.equal(fresh.playing,false);
  assert.equal((await send(host,'watch-finish',{mediaId:second.mediaId})).ok,true);
  const rows=await history();
  assert.deepEqual(rows.map(row=>row.playback_key).sort(),[mediaId,second.mediaId].sort());
  assert(rows.every(row=>row.ended_at&&row.status==='completed'));
  for(const table of ['watch_credits','shared_watch_intervals','achievement_endings','achievement_finishes']){
    assert.deepEqual((await f.db.query('SELECT 1 FROM '+table)).rows,[]);
  }
});

test('only a sustained last guest exit after playback closes the film for every host tab',
  {timeout:100000},async t=>{
  const f=await notificationFixture();
  const sockets=[];
  t.after(async()=>{for(const socket of sockets)socket.disconnect();await f.close();});
  const {origin}=await f.start(undefined,undefined,{env:{
    REMEDIUM_PRIVATE_IDS:[f.owner,f.alice].join(','),REMEDIUM_PRIVATE_MEMBER_ID:f.bob
  }});
  const send=(s,event,data={})=>s.timeout(10000).emitWithAck(event,data);
  const event=(s,key)=>once(s,key,{signal:AbortSignal.timeout(25000)}).then(([data])=>data);
  const join=async (user,target)=>{
    const auth=await f.session(user);
    const socket=io(origin,{reconnection:false,transports:['websocket'],extraHeaders:{Origin:origin,Cookie:auth.cookie}});
    sockets.push(socket);
    await event(socket,'connect');
    const ready=event(socket,'room-state');
    const result=await send(socket,'join',target);
    assert(result.ok,result.error);
    await ready;
    return socket;
  };
  const host=await join(f.alice),tab=await join(f.alice);
  const invite=await send(host,'invite');
  const room=invite.room;
  const guest=await join(f.bob,invite);
  const changed=event(guest,'room-state');
  assert((await send(host,'media',{url:'https://vkvideo.ru/video-10_20',title:'Together'})).ok);
  const {mediaId,chatId}=await changed;
  const playing=event(guest,'sync');
  host.emit('sync',{mediaId,time:0,duration:3600,playing:true});
  assert.equal((await playing).playing,true);
  const paused=event(guest,'sync');
  host.emit('sync',{mediaId,time:1234,duration:3600,playing:false,seek:true});
  assert.equal((await paused).playing,false);
  assert((await send(guest,'chat',{room,chatId,text:'Before leaving',id:randomBytes(16).toString('hex')})).ok);
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const checkActive=async()=>{
    const {state}=await send(host,'join');
    assert.equal(state.mediaId,mediaId);
    assert.equal(state.chatId,chatId);
    assert.equal(state.messages.length,1);
  };
  // Closing one tab and reloading the other must not end the session.
  const second=await join(f.bob,{room});
  guest.disconnect();
  await wait(12500);
  await checkActive();
  second.disconnect();
  await wait(400);
  const returned=await join(f.bob,{room});
  await wait(12500);
  await checkActive();
  // A raw transport failure carries no explicit intention to leave.
  returned.io.engine.close();
  await wait(12500);
  await checkActive();
  const last=await join(f.bob,{room});
  const closed=s=>new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Room never became idle')),23000);
    s.on('room-state',state=>{
      if(!state.mediaId){clearTimeout(timeout);resolve(state);}
    });
  });
  const result=Promise.all([closed(host),closed(tab)]);
  last.disconnect();
  for(const state of await result){
    assert.equal(state.users.length,1);
    assert.equal(state.media,null);
    assert.equal(state.title,'');
    assert.equal(state.time,0);
    assert.equal(state.playing,false);
    assert.notEqual(state.chatId,chatId);
    assert.deepEqual(state.messages,[]);
  }
  const {rows}=await f.db.query(`SELECT w.status,w.ended_at,p.credited_seconds,p.user_id
    FROM watch_sessions w JOIN watch_participants p ON p.watch_session_id=w.id WHERE playback_key=$1`,[mediaId]);
  assert.deepEqual(rows.map(row=>row.user_id).sort(),[f.alice,f.bob].sort());
  assert(rows.every(row=>row.status==='completed' && row.ended_at && row.credited_seconds===0));
  assert.equal((await f.db.query('SELECT 1 FROM closed_room_chats WHERE room_id=$1 AND chat_id=$2',[room,chatId])).rows.length,1);
  assert.equal((await send(host,'watch-finish',{mediaId})).ok,true);
  assert.equal((await send(host,'join')).state.media,null);
});
