import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {io} from 'socket.io-client';
import {hashRecoveryPassword} from '../src/server/modules/auth/index.js';
import {assertPrivateRoster} from '../src/server/db/pool.js';
import {notificationFixture} from './notification-fixture.js';

test('private roster: three independent logins, pair rooms and a denied fourth identity',{timeout:120000},async t=>{
  const f=await notificationFixture();
  const sockets=[];
  t.after(async()=>{for(const socket of sockets)socket.disconnect();await f.close();});
  const ids=[f.owner,f.alice,f.bob], names=['qa_owner','qa_alice','cinema_test'];
  const passwords=ids.map(()=>randomBytes(24).toString('base64url'));
  for(const [i,id] of ids.entries()){
    await f.db.query('UPDATE users SET login=$1,password_hash=$2,profile_badges_enabled=true WHERE id=$3',
      [names[i],await hashRecoveryPassword(passwords[i]),id]);
  }
  const outsider=await f.session(f.eve);
  const allow=id=>ids.includes(id);
  await assertPrivateRoster(f.db,allow,f.bob);
  for(const wrong of [f.owner,f.alice,f.eve,randomUUID()]){
    await assert.rejects(assertPrivateRoster(f.db,allow,wrong),/Private roster mismatch/);
  }
  const url='https://vkvideo.ru/video-10_20',embed='https://vkvideo.ru/video_ext.php?oid=-10&id=20';
  const {origin}=await f.start(undefined,undefined,{env:{
    REMEDIUM_PRIVATE_IDS:[f.owner,f.alice].join(','),REMEDIUM_PRIVATE_MEMBER_ID:f.bob,
    REMEDIUM_VK_REVIEWS:JSON.stringify({'-10_20':{rights:true,available:true,embed}})
  }});
  const cookies=[];
  async function call(i,path,status=200,body,method=body?'POST':'GET'){
    const r=await fetch(origin+path,{method,headers:{Origin:origin,Cookie:cookies[i]||'','Content-Type':'application/json'},
      body:body&&JSON.stringify(body)});
    assert.equal(r.status,status,method+' '+path+' as '+i);
    if(path==='/api/auth/login'&&status===200)cookies[i]=r.headers.get('set-cookie').split(';')[0];
    return r.headers.get('content-type')?.includes('application/json')?r.json():r.text();
  }
  for(const i of [0,1,2]){
    const {user}=await call(i,'/api/auth/login',200,{login:names[i],password:passwords[i]});
    assert.equal(user.id,ids[i]);
    assert.equal(user.role,i?'member':'creator');
    assert.equal(!!user.canControl,!i);
    await call(i,'/api/admin/session',i?403:200);
    await call(i,'/api/auth/register',403,{login:'fourth',password:passwords[i]});
    assert.match(await call(i,'/'),/class="star-heart"/);
    if(i){
      const profile=await call(i,'/api/profiles/'+ids[i]);
      assert.equal(profile.badges.enabled,true);
      assert.deepEqual(profile.history,[]);
      for(const path of ['/api/achievements','/api/friends','/api/dialogs','/api/notifications/settings','/catalog-posters.js']){
        await call(i,path);
      }
      for(const theme of ['zero-two','nefertiti','sakura-night','hello-kitty-pink','coraline','new-year-night','none']){
        await call(i,'/api/profile/theme',200,{theme},'PATCH');
      }
    }
  }
  cookies[3]=outsider.cookie;
  for(const i of [3,4]){
    await call(i,'/api/dialogs',401);
    await call(i,'/app.js',401);
    assert.doesNotMatch(await call(i,'/'),/id="cinemaContent"/);
  }
  await call(3,'/api/auth/login',401,{login:'qa_eve',password:passwords[1]});
  await call(2,'/api/auth/login',401,{login:names[2],password:passwords[1]});
  await call(2,'/api/profile/theme',409,{theme:'zero-two',userId:f.alice},'PATCH');
  await call(0,'/api/friends/'+f.alice,200,{});
  await call(1,'/api/friends/'+f.owner,200,{action:'accept'},'PATCH');
  const dialog=await call(1,'/api/dialogs',200,{userId:f.owner});
  await call(1,'/api/dialogs/'+dialog.id+'/messages',201,{clientId:randomUUID(),body:'Private fixture'});
  await call(2,'/api/dialogs/'+dialog.id+'/messages',404);
  assert.deepEqual((await call(2,'/api/dialogs')).dialogs,[]);

  const send=(s,event,data={})=>s.timeout(10000).emitWithAck(event,data);
  const receive=(s,event)=>once(s,event,{signal:AbortSignal.timeout(10000)}).then(([data])=>data);
  for(const i of [0,1,2,3]){
    const s=io(origin,{transports:['websocket'],reconnection:false,extraHeaders:{Origin:origin,Cookie:cookies[i]}});
    sockets.push(s);
    await receive(s,i===3?'connect_error':'connect');
  }
  const requested=new Set();
  for(const [a,b,c] of [[0,2,1],[0,1,2],[1,2,0],[2,0,1]]){
    await delay(1050); // Keep each pair within the real per-socket join limit.
    const host=sockets[a],guest=sockets[b],other=sockets[c];
    // Move the previous guest back to their own room before switching pairs.
    assert.equal((await send(other,'join')).isHost,true);
    const own=await send(host,'join');
    assert.equal(own.isHost,true);
    const invite=await send(host,'invite');
    assert.equal((await send(guest,'join',invite)).isHost,false);
    const fresh=await send(host,'invite');
    assert.match((await send(other,'join',fresh)).error,/второй участник/);
    const joined=await send(guest,'join',{room:invite.room});
    assert.equal(joined.state.users.length,2);
    assert.deepEqual(joined.state.messages,[]);
    assert.equal((await send(guest,'media',{url})).ok,false);
    const changed=receive(guest,'room-state');
    assert.equal((await send(host,'media',{url})).ok,true);
    const {mediaId,chatId,media}=await changed;
    assert.equal(media.embed,embed+'&js_api=1');
    const sync=async(time,playing,seek)=>{
      const state=receive(guest,'sync');
      host.emit('sync',{time,playing,seek,mediaId});
      const actual=await state;
      assert.equal(actual.playing,playing);
      assert.equal(actual.seek,seek);
      assert(Math.abs(actual.time-time)<1);
    };
    await sync(0,true,false);
    await sync(42,true,true);
    const pause=await send(guest,'pause-request',{mediaId,chatId});
    // The existing one-minute limit is per room, even after changing guests.
    if(requested.has(invite.room))assert.match(pause.error,/минуту/);
    else assert.equal(pause.ok,true);
    requested.add(invite.room);
    await sync(43,false,false);
    const message=receive(host,'chat');
    assert.equal((await send(guest,'chat',{room:invite.room,chatId,text:'Pair '+a+b,id:randomBytes(16).toString('hex')})).ok,true);
    assert.equal((await message).text,'Pair '+a+b);
    assert.equal((await send(guest,'set-badge',{symbol:'⭐',revision:joined.symbolRevision})).ok,true);
    const finish={mediaId};
    assert.equal((await send(guest,'watch-finish',finish)).ok,false);
    const closed=receive(guest,'room-state');
    const [first,retry]=await Promise.all([send(host,'watch-finish',finish),send(host,'watch-finish',finish)]);
    const idle=await closed;
    assert(first.ok&&retry.ok);
    assert.equal(idle.media,null);
    assert.equal(idle.chatId,retry.state.chatId);
    assert.notEqual(idle.chatId,chatId);
    assert.deepEqual(idle.messages,[]);
    const rows=(await f.db.query(`SELECT w.status,w.ended_at,p.user_id,p.credited_seconds
      FROM watch_sessions w JOIN watch_participants p ON p.watch_session_id=w.id
      WHERE w.playback_key=$1`,[mediaId])).rows;
    assert.deepEqual(rows.map(row=>row.user_id).sort(),[ids[a],ids[b]].sort());
    assert(rows.every(row=>row.ended_at&&row.status==='completed'&&row.credited_seconds===0));
    for(const i of [a,b]){
      const profile=await call(i,'/api/profiles/'+ids[i]);
      assert.equal(profile.personal.seconds,0);
      assert.equal(profile.history[0].status,'completed');
      assert.equal(profile.history[0].canRate,false);
    }
    t.diagnostic('pair '+a+' / '+b+' passed');
  }
  const {recoveryCodes}=await call(2,'/api/auth/recovery-codes',200,{password:passwords[2]});
  const password=randomBytes(24).toString('base64url');
  const reset={login:names[2],password,confirmation:password,code:recoveryCodes[0]};
  await call(4,'/api/auth/recover',200,reset);
  await call(4,'/api/auth/recover',403,reset);
  await call(2,'/api/auth/sessions',401);
  for(const i of [0,1])await call(i,'/api/auth/sessions');
  await call(2,'/api/auth/login',200,{login:names[2],password});
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM users')).rows[0].n,4);
});
