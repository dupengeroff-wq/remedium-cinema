import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {once} from 'node:events';
import {io} from 'socket.io-client';
import {notificationFixture} from './notification-fixture.js';
import {assertPrivateRoster} from '../src/server/db/pool.js';
import {readRoster} from '../src/server/config/private.js';
import {parseMedia,reviewSource,unavailable,unsupported} from '../src/server/modules/playback/media.js';
import {createRoomState,snapshotRoom} from '../src/server/realtime/room-state.js';
import {sharedState,roomHistory} from '../src/server/realtime/room-view.js';

const page='https://vkvideo.ru/video-10_20';
const embed='https://vkvideo.ru/video_ext.php?oid=-10&id=20';
const reviews={'-10_20':{rights:true,available:true,embed},'-10_21':{available:false},'-10_22':{rights:false}};
const blocked=['https://youtube.com/video-10_20','https://rutube.ru/video-10_20',
  'https://vimeo.com/20','https://example.org/a.mp4','https://vk.com/a.m3u8',
  'https://vk.com.invalid/video-10_20','https://unlisted.vk.com/video-10_20',
  'https://vk.com@invalid.test/video-10_20','https://vk.com/away.php?to='+page,
  'https://vk.com/%76ideo-10_20','https://vk.com:443/video-10_20',embed,
  '<iframe src="'+page+'"></iframe>',page+'?id=1',page+'?from=x&from=y',
  page+'#redirect',page+'?from=https%3A%2F%2Fexample.org','http://vk.com/video-10_20',
  'https://vk.com/video0_0','https://vk.com/../video-10_20',null,{}];

test('the original pair and at most one separately pinned UUID are required',()=>{
  const a=randomUUID(),b=randomUUID();
  for(const value of ['',a,a+','+a,a+','+b+','+randomUUID(),a+',name'])assert.deepEqual(readRoster(value),[]);
  const pair=a+','+b,c=randomUUID();
  assert.deepEqual(readRoster(pair),[a,b]);
  assert.deepEqual(readRoster(pair,c.toUpperCase()),[a,b,c]);
  for(const extra of [a,b.toUpperCase(),' ',null,'Test',c+','+randomUUID()]){
    assert.deepEqual(readRoster(pair,extra),[]);
  }
  assert.deepEqual(readRoster(a,c),[]);
  assert.deepEqual(readRoster(pair+','+c,randomUUID()),[]);
});
test('VK normalization, review, availability and embed binding',()=>{
  for(const host of ['vk.com','m.vk.com','vkvideo.ru','m.vkvideo.ru']){
    const value='https://'+host+'/video-10_20?search_track_code=abc&from=search';
    assert.equal(parseMedia(value).url,page);
    assert.equal(reviewSource(value,reviews).media.embed,embed+'&js_api=1');
  }
  for(const value of blocked)assert.equal(reviewSource(value,reviews).error,unsupported);
  assert.equal(reviewSource(page,{}).media.embed,embed+'&js_api=1');
  assert.equal(reviewSource('https://m.vkvideo.ru/video-100000000_400000001',{}).media.embed,
    'https://vkvideo.ru/video_ext.php?oid=-100000000&id=400000001&js_api=1');
  assert.equal(reviewSource('https://vk.com/video-10_21',reviews).error,unavailable);
  for(const invalid of [embed+'0',embed+'&id=20',page,'https://other.test/',embed+'&redirect=bad'])
    assert.equal(reviewSource(page,{'-10_20':{rights:true,available:true,embed:invalid}}).error,unavailable);
});
test('quarantine survives a room save without returning an old iframe or damaging history',()=>{
  const media={url:page,type:'vk',embed:'https://invalid.test/'};
  const record={id:'old',owner_id:randomUUID(),state:{media,title:'Сеанс'},history:[{title:'Сеанс',url:page}]};
  const room=createRoomState({'-10_20':{rights:false}}).hydrateRoom(record);
  assert.equal(sharedState(room).media,null);
  assert.equal(roomHistory(room)[0].url,undefined);
  assert.equal(roomHistory(room)[0].title,'Сеанс');
  assert.deepEqual(snapshotRoom(room).media,media);
  assert.deepEqual(room.history,record.history);
  assert.equal(createRoomState(reviews).hydrateRoom(record).media.embed,embed+'&js_api=1');
  const direct=createRoomState({}).hydrateRoom(record);
  assert.equal(direct.media.embed,embed+'&js_api=1');
  assert.equal(roomHistory(direct)[0].url,page);
});
test('production pair policy on synthetic PostgreSQL, private documents, invite, recovery and old sessions',{timeout:120000},async t=>{
  const f=await notificationFixture();t.after(f.close);
  await f.db.query('UPDATE users SET password_hash=(SELECT password_hash FROM users WHERE id=$1)',[f.owner]);
  const old=await f.session(f.bob);
  await assertPrivateRoster(f.db,id=>[f.alice,f.owner].includes(id));
  for(const approved of [[f.owner,f.bob],[f.alice,f.eve],[]]){
    await assert.rejects(assertPrivateRoster(f.db,id=>approved.includes(id)),/Private roster mismatch/);
  }
  const {origin}=await f.start(undefined,undefined,{env:{REMEDIUM_PRIVATE_IDS:[f.owner,f.alice].join(','),REMEDIUM_VK_REVIEWS:JSON.stringify(reviews)}});
  const call=(path,cookie='',body)=>fetch(origin+path,{method:body?'POST':'GET',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  for(const route of ['/','/profile','/messages','/friends','/achievements','/?room=old']){
    const response=await call(route);
    assert.match(response.headers.get('x-robots-tag'),/noindex/);
    const html=await response.text();assert.match(html,/privateLogin/);assert.doesNotMatch(html,/cinemaContent|app.js|qa_owner/);
  }
  for(const url of ['/admin','/api/admin/users','/api/section-visibility','/api/dialogs','/api/avatars/'+f.alice,'/app.js','/catalog-posters.js','/posters/a.webp','/assets/profile-themes/zero-two-original.jpeg']){
    for(const token of ['',old.cookie])assert.equal((await call(url,token)).status,401,url);
  }
  const login=name=>call('/api/auth/login','',{login:name,password:f.password});
  const owner=await login('qa_owner'),peer=await login('qa_alice');
  assert.equal(owner.status,200);assert.equal(peer.status,200);
  const a=owner.headers.get('set-cookie').split(';')[0],b=peer.headers.get('set-cookie').split(';')[0];
  assert.equal((await login('qa_bob')).status,401);
  assert.equal((await call('/api/profile/theme-invitation',a)).status,200);
  assert.equal((await (await call('/api/profile/theme-invitation',a)).json()).eligible,false);
  assert.equal((await (await call('/api/profile/theme-invitation',b)).json()).eligible,true);
  assert.equal((await call('/api/profile/theme-invitation',a,{accountId:f.alice,choice:'keep'})).status,403);
  assert.equal((await call('/api/auth/me',old.cookie)).status,200);
  assert.equal((await (await call('/api/auth/me',old.cookie)).json()).user,null);
  assert.equal((await call('/api/auth/recover','',{login:'qa_bob',password:f.password,confirmation:f.password,code:'x'.repeat(24)})).status,403);
  for(const route of ['/api/auth/register','/register','/api/register','/api/admin/register','/api/auth/signup','/api/admin/users','/api/invites/register','/api/auth/register/']){
    const res=await call(route,a,{login:'blocked',nickname:'QA',password:f.password,confirmation:f.password});
    assert([403,404].includes(res.status),route);
  }
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM users')).rows[0].n,4);
  await f.db.query("UPDATE users SET nickname='Renamed' WHERE id=$1",[f.alice]);
  assert.equal((await (await call('/api/auth/me',b)).json()).user.nickname,'Renamed');
  assert.match(await (await call('/',b)).text(),/cinemaContent/);
  for(const path of ['/profile','/app.js','/assets/profile-themes/site.css','/assets/profile-themes/zero-two-original.jpeg']){
    const response=await call(path,b);
    assert.equal(response.status,200,path);
    assert.match(response.headers.get('cache-control'),/private, no-store/,path);
    await response.body.cancel();
  }
  assert.equal((await call('/api/media/check',a,{url:page})).status,200);
  const batch=await call('/api/media/check',b,{urls:[page,blocked[0],'https://vk.com/video-10_22']});
  assert.deepEqual((await batch.json()).results,[{url:page},{error:unsupported},{error:unavailable}]);
  for(const url of [...blocked,'https://vk.com/video-10_21','https://vk.com/video-10_22'])
    assert.equal((await call('/api/media/check',a,{url,rights:true,embed})).status,422);
  function socket(cookie){
    const s=io(origin,{transports:['websocket'],reconnection:false,extraHeaders:{Origin:origin,Cookie:cookie}});
    t.after(()=>s.disconnect());return s;
  }
  for(const token of ['',old.cookie])await once(socket(token),'connect_error');
  const host=socket(a);await once(host,'connect');
  const guest=socket(b);await once(guest,'connect');
  const send=(s,event,data={})=>s.timeout(7500).emitWithAck(event,data);
  const room=(await send(host,'join')).state.room;
  assert.equal((await send(guest,'join',{room})).ok,false);
  const invite=await send(host,'invite');
  assert.equal((await send(guest,'join',invite)).ok,true);
  for(const [url,error] of [[blocked[0],unsupported],['https://vk.com/video-10_22',unavailable],['https://vk.com/video-10_21',unavailable]])
    assert.equal((await send(host,'media',{url,rights:true,embed})).error,error);
  const event=once(guest,'room-state');
  assert.equal((await send(host,'media',{url:page})).ok,true);
  assert.equal((await event)[0].media.embed,embed+'&js_api=1');
  // Simulate revocation from a separate connection. The subscriber sends no events.
  const idle=await f.session(f.alice),subscriber=socket(idle.cookie);
  await once(subscriber,'connect');
  const dropped=once(subscriber,'disconnect',{signal:AbortSignal.timeout(15000)});
  await f.db.query('UPDATE auth_sessions SET revoked_at=now() WHERE id IN (SELECT id FROM auth_sessions WHERE user_id=$1 AND token_hash=$2)',
    [f.alice,createHash('sha256').update(idle.cookie.split('=')[1]).digest('hex')]);
  await dropped;
  assert.equal((await call('/api/auth/sessions',idle.cookie)).status,401);
  await once(socket(idle.cookie),'connect_error');
  assert(host.connected&&guest.connected);
  const disconnected=once(guest,'disconnect');
  assert.equal((await call('/api/auth/logout',b,{})).status,200);await disconnected;
  assert.equal((await call('/api/dialogs',b)).status,401);await once(socket(b),'connect_error');
  const fresh=await login('qa_alice'),session=fresh.headers.get('set-cookie').split(';')[0];
  const issued=await call('/api/auth/recovery-codes',session,{password:f.password});
  assert.equal(issued.status,200);
  const {recoveryCodes}=await issued.json();
  assert.equal(recoveryCodes.length,8);
  const password=randomUUID()+'a1';
  const reset={login:'qa_alice',password,confirmation:password,code:recoveryCodes[0]};
  assert.equal((await call('/api/auth/recover','',reset)).status,200);
  assert.equal((await call('/api/auth/recover','',reset)).status,403);
  assert.equal((await call('/api/auth/sessions',session)).status,401);
  assert.equal((await call('/api/auth/login','',{login:'qa_alice',password})).status,200);
  assert.equal((await call('/api/auth/sessions',a)).status,200);
});

test('legacy imports require a reviewed exclusion and an explicit, existing creator UUID',async t=>{
  const {PGlite}=await import('@electric-sql/pglite');
  const {readFile}=await import('node:fs/promises');
  const {fixtureMigration}=await import('./fixture-migrations.js');
  const db=await PGlite.create();t.after(()=>db.close());
  const sql=name=>readFile(new URL('../migrations/'+name,import.meta.url),'utf8');
  const a=randomUUID(),b=randomUUID();
  await db.exec(await sql('001_accounts.sql'));
  for(const id of [a,b])await db.query("INSERT INTO users(id,login,nickname,password_hash,friend_code) VALUES($1,$2,$2,'$argon2id$fixture',$2)",[id,id]);
  const step='002_room_chat_and_profile_visibility.sql',owner='017_public_ids_owner.sql';
  await assert.rejects(db.exec(await sql(step)),/Review legacy profile exclusion/);
  await assert.rejects(db.exec(await fixtureMigration(step,a,[a,randomUUID()])),/foreign key/);
  await db.exec(await fixtureMigration(step,a,[a,b]));
  assert.deepEqual((await db.query('SELECT profile_id,partner_id FROM profile_watch_exclusions')).rows,[{profile_id:a,partner_id:b}]);
  await assert.rejects(db.exec(await sql(owner)),/Owner UUID missing/);
  await assert.rejects(db.exec(await fixtureMigration(owner,randomUUID())),/Owner UUID missing/);
  await db.exec(await fixtureMigration(owner,a));
  assert.deepEqual((await db.query("SELECT id FROM users WHERE role='creator'")).rows,[{id:a}]);
});

test('login shell and both account clients omit registration and creator codes',()=>{
  for(const name of ['public/login.html','public/js/core/account.js','account.js']){
    const client=readFileSync(new URL('../'+name,import.meta.url),'utf8');
    assert.doesNotMatch(client,/register|signup|creatorCode|созда(ть|йте) аккаунт|регистраци/iu,name);
  }
});
