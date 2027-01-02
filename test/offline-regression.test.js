// Dependency-free unit tests of production modules. The store adapter below is
// deliberately NOT a PostgreSQL engine: native SQL, locking and transport still
// require the integration suites.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import catalog from '../src/server/modules/achievements/catalog.json' with {type:'json'};
import {evaluate} from '../src/server/modules/achievements/evaluate.js';
import {collection,claimNotifications,acknowledgeNotifications,BACKFILL_VERSION} from '../src/server/modules/achievements/store.js';
import {advanceEvidence} from '../src/server/modules/watch/evidence.js';
import {createRoomState,currentTime,snapshotRoom} from '../src/server/realtime/room-state.js';
import {createRoomQueue} from '../src/server/realtime/room-queue.js';
import {publicPoll,publicId,sharedState} from '../src/server/realtime/room-view.js';
import {parseMedia} from '../src/server/modules/playback/media.js';
import {sameOrigin,limiter,HttpError} from '../src/server/http/helpers.js';
import {themeChoices,legacyDisplay,themePreference,displayTheme} from '../src/server/modules/profiles/theme-contract.js';
import {migrationAllowed,migrationFiles} from '../src/server/db/migrations.js';

for(const card of catalog){
  test(`offline: ${card.id}: exact threshold and existing grant`,()=>{
    const basic=catalog.filter(x=>x.metric!=='otherAwards').map(x=>x.id);
    const result=(n,owned=false)=>evaluate({[card.metric]:n},[...(card.metric==='otherAwards'?basic.slice(0,n):[]),...(owned?[card.id]:[])]).find(x=>x.id===card.id);
    assert.equal(result(card.target-1).earned,false);
    assert.equal(result(card.target).earned,true);
    assert.equal(result(card.target+1).progress,card.target);
    assert.equal(result(0,true).earned,true);
    assert.equal(result(0,true).progress,card.target);
  });
}
function fixtureStore(){
  const metrics=new Map(),snapshots=new Map(),jobs=new Set(),awards=new Map(),leases=new Map();let scans=0,now=1000;
  const owned=id=>{if(!awards.has(id))awards.set(id,new Map());return awards.get(id);};
  const result=rows=>({rows,rowCount:rows.length});
  const db={async query(sql,args){
    const [id,a,b]=args;const q=sql.replace(/\s+/g,' ').trim();
    if(q.startsWith('SELECT pg_advisory_xact_lock'))return result([]);
    if(q==="SELECT metrics->'retained' AS carry FROM achievement_progress_snapshots WHERE user_id=$1")
      return result(snapshots.has(id)?[{carry:snapshots.get(id).metrics.retained??null}]:[]);
    if(q.startsWith('SELECT version,metrics'))return result(snapshots.has(id)?[snapshots.get(id)]:[]);
    if(q.startsWith('SELECT 1 FROM achievement_jobs'))return result(jobs.has(id)?[{}]:[]);
    if(q.startsWith('DELETE FROM achievement_jobs')){jobs.delete(id);return result([]);}
    if(q.startsWith('WITH intervals AS MATERIALIZED')){scans++;return result([{...metrics.get(id)}]);}
    if(q.startsWith('SELECT achievement_id,earned_at FROM user_achievements'))return result([...owned(id)].filter(([,v])=>!q.includes('notified_at IS NULL')||!v.notified_at).map(([achievement_id,v])=>({achievement_id,earned_at:v.earned_at})));
    if(q.startsWith('INSERT INTO user_achievements')){const rows=[];for(const key of a){if(!owned(id).has(key)){const v={earned_at:new Date(now++),notified_at:null};owned(id).set(key,v);rows.push({achievement_id:key,earned_at:v.earned_at});}}return result(rows);}
    if(q.startsWith('INSERT INTO achievement_progress_snapshots')){snapshots.set(id,{version:a,metrics:JSON.parse(b)});return result([]);}
    if(q.startsWith('SELECT token,achievement_ids')){const lease=leases.get(id);return result(lease&&(!q.includes('expires_at>now()')||lease.expires_at>now)?[lease]:[]);}
    if(q.startsWith('INSERT INTO achievement_notification_claims')){leases.set(id,{token:a,achievement_ids:b,expires_at:now+120000});return result([]);}
    if(q.startsWith('DELETE FROM achievement_notification_claims')){if(!a||leases.get(id)?.token===a)leases.delete(id);return result([]);}
    if(q.startsWith('SELECT achievement_id FROM user_achievements'))return result(a.filter(key=>owned(id).get(key)?.notified_at).map(achievement_id=>({achievement_id})));
    if(q.startsWith('UPDATE user_achievements SET notified_at')){for(const key of a){const v=owned(id).get(key);if(v)v.notified_at??=new Date(now++);}return result([]);}
    throw Error('Unexpected SQL contract: '+q);
  }};
  return {db,metrics,jobs,owned,snapshots,scans:()=>scans,advance:n=>{now+=n}};
}
test('offline store: retrospective snapshot, preservation, account isolation, due refresh',async()=>{
  const f=fixtureStore();f.metrics.set('old',{pairSeconds:10800});f.owned('old').set('first-frame',{earned_at:new Date(1),notified_at:null});
  const first=await collection(f.db,'old');assert.equal(first.items.length,20);assert.equal(first.items.find(x=>x.id==='first-frame').earnedAt.valueOf(),1);assert(first.items.find(x=>x.id==='closer').earnedAt);assert.equal(f.snapshots.get('old').version,BACKFILL_VERSION);
  const reads=f.scans();await collection(f.db,'old');assert.equal(f.scans(),reads);assert.equal((await collection(f.db,'new')).items.some(x=>x.earnedAt),false);
  f.metrics.set('old',{});f.jobs.add('old');const refreshed=await collection(f.db,'old');assert(refreshed.refreshed);assert.equal(refreshed.items.find(x=>x.id==='closer').progress,10800);assert(!f.jobs.has('old'));
});
test('offline store: retain personal totals exactly once across recalculations',async()=>{
  const f=fixtureStore(),retained={seconds:15,messages:2,friends:1};
  f.metrics.set('one',{seconds:'5'});
  f.snapshots.set('one',{version:BACKFILL_VERSION,metrics:{retained}});
  for(let n=0;n<2;n++){
    f.jobs.add('one');
    await collection(f.db,'one');
    assert.deepEqual(f.snapshots.get('one').metrics,{seconds:'20',messages:'2',friends:'1',retained});
  }
  await collection(f.db,'two');
  assert.deepEqual(f.snapshots.get('two').metrics,{});
  f.jobs.add('one');
  f.snapshots.get('one').metrics.retained={completed:1};
  await assert.rejects(collection(f.db,'one'),/Invalid historical total/);
});
test('offline store: competing claims, exact ACK, duplicate rejection, expiry and retry',async()=>{
  const f=fixtureStore();f.metrics.set('a',{completed:1,pairSeconds:10800});
  const first=await claimNotifications(f.db,'a','device-a');const ids=first.items.map(x=>x.id);assert(ids.includes('first-frame')&&ids.includes('closer'));
  assert.equal((await claimNotifications(f.db,'a','device-b')).busy,true);assert.equal((await claimNotifications(f.db,'b','device-b')).items.length,0);
  assert.equal(await acknowledgeNotifications(f.db,'b','device-a',ids),false);assert.equal(await acknowledgeNotifications(f.db,'a','device-b',ids),false);
  assert.equal(await acknowledgeNotifications(f.db,'a','device-a',ids.map(()=>ids[0])),false);
  f.owned('a').set('universe',{earned_at:new Date(3),notified_at:null});assert.deepEqual((await claimNotifications(f.db,'a','device-a')).items.map(x=>x.id),ids);
  f.advance(120001);assert.deepEqual((await claimNotifications(f.db,'a','device-b')).items.map(x=>x.id),[...ids,'universe']);assert.equal(await acknowledgeNotifications(f.db,'a','device-a',ids),false);
  assert.equal(await acknowledgeNotifications(f.db,'a','device-b',[...ids,'universe']),true);assert.equal(await acknowledgeNotifications(f.db,'a','device-b',[...ids,'universe']),true);assert.equal((await claimNotifications(f.db,'a','device-a')).items.length,0);
});
test('offline watch: complete five-second buckets, no pause, seek, gap or duplicate credit',()=>{
  const sample=(at,position,epoch=0,mediaId='a')=>({at,position,epoch,mediaId});
  let state=advanceEvidence(null,sample(0,0)).state;
  let result=advanceEvidence(state,sample(2500,2.5));assert.deepEqual(result.slots,[]);state=result.state;
  result=advanceEvidence(state,sample(5000,5));assert.deepEqual(result.slots,[0]);state=result.state;
  assert.deepEqual(advanceEvidence(state,sample(5100,5.1)).slots,[]);
  assert.deepEqual(advanceEvidence(state,sample(7500,5)).slots,[]);
  assert.deepEqual(advanceEvidence(state,sample(7500,100)).slots,[]);
  assert.deepEqual(advanceEvidence(state,sample(12000,12)).slots,[]);
  assert.deepEqual(advanceEvidence(state,sample(7500,7.5,1)).slots,[]);
  assert.deepEqual(advanceEvidence(state,sample(7500,7.5,0,'b')).slots,[]);
});
test('offline room: checkpoint, rehydrate without crediting offline playback, public identity',()=>{
  const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',key='c'.repeat(32);
  const record={id:'fixture',owner_id:a,guest_id:b,state:{media:{type:'vk',url:'https://vkvideo.ru/video-1_2'},mediaId:key,playbackKey:key,time:42,identityKey:'d'.repeat(32)},history:[]};
  const reviews={'-1_2':{rights:true,available:true,embed:'https://vkvideo.ru/video_ext.php?oid=-1&id=2'}};const first=createRoomState(reviews);const room=first.hydrateRoom(record);assert.equal(room.playing,false);assert.equal(currentTime(room),42);
  assert.equal(room.playbackKey,key);assert.equal(first.hydrateRoom(record),room);const publicToken=publicId(room,room.hostToken);assert.notEqual(publicToken,room.hostToken);
  assert.equal(sharedState(room).mediaId,key);const after=createRoomState(reviews).hydrateRoom({...record,state:snapshotRoom(room)});assert.equal(after.playbackKey,key);assert.equal(after.time,42);assert.equal(after.playing,false);assert.equal(publicId(after,after.hostToken),publicToken);
  const token=room.hostToken;const poll={id:key,options:['A','B'],votes:{[token]:0},finished:false};assert.equal(publicPoll(poll,token).counts,null);poll.finished=true;assert.deepEqual(publicPoll(poll,token).counts,[1,0]);
});
test('offline room queue: serial actions, saturation, failure recovery and cleanup',async()=>{
  const q=createRoomQueue({maxPending:2});const room={id:'fixture'};const order=[];let release;
  const gate=new Promise(r=>release=r);const first=q.inRoomOrder(room,async()=>{order.push('first');await gate;throw Error('fixture');});const second=q.inRoomOrder(room,()=>{order.push('second');return 2;});
  await assert.rejects(q.inRoomOrder(room,()=>3),e=>e.status===429);release();await assert.rejects(first,/fixture/);assert.equal(await second,2);assert.deepEqual(order,['first','second']);assert.equal(q.pendingCount(room.id),0);assert.equal(q.roomQueues.size,0);
});
test('offline security: same-origin, bounded rate, media schemes, migration guard',()=>{
  const old=process.env.APP_ORIGIN;try{process.env.APP_ORIGIN='https://cinema.example';assert(sameOrigin({headers:{origin:'https://cinema.example'}}));assert(!sameOrigin({headers:{origin:'https://other.example'}}));assert(!sameOrigin({headers:{}}));}finally{if(old===undefined)delete process.env.APP_ORIGIN;else process.env.APP_ORIGIN=old;}
  const rate=limiter(1,60000,r=>r.id);rate({id:'a'});assert.throws(()=>rate({id:'a'}),HttpError);rate({id:'b'});
  assert.equal(parseMedia('javascript:alert(1)'),null);assert.equal(parseMedia('https://user:pass@example.org/a.mp4'),null);assert.equal(parseMedia('https://example.org/a.mp4'),null);
  assert.equal(migrationAllowed({NODE_ENV:'production',REMEDIUM_RUN_MIGRATIONS:'1',DATABASE_URL:'postgres://localhost/test'}),false);assert.equal(migrationAllowed({NODE_ENV:'test',REMEDIUM_RUN_MIGRATIONS:'1',DATABASE_URL:'postgres://remote.example/test'}),false);assert(migrationAllowed({NODE_ENV:'test',REMEDIUM_RUN_MIGRATIONS:'1',DATABASE_URL:'postgres://127.0.0.1/test'}));assert.deepEqual(migrationFiles.slice(-7),['026_new_year_night_theme.sql','027_admin_recovery.sql','028_personal_symbols.sql','029_vk_source_reviews.sql','030_closed_room_chats.sql','031_wallet_cards.sql','032_cinema_invitations.sql']);
});
test('offline themes: active styles and persistent legacy keys',()=>{
  assert.equal(Object.keys(themeChoices).length,7);for(const key of Object.keys(themeChoices))assert.equal(displayTheme(key),key);for(const [old,expected] of Object.entries(legacyDisplay))assert.deepEqual(themePreference(old),{theme:expected,themeKey:old});assert.equal(displayTheme('__proto__'),'none');
});
test('offline reconnect controller: stale account verification cannot connect as another account',async()=>{
  const context={window:{},setTimeout,clearTimeout};runInNewContext(readFileSync(new URL('../public/js/core/reconnect.js',import.meta.url),'utf8'),context);
  let account={id:'a'},callback,resolve,connections=0,invalid=0,changed=0;
  const socket={connected:false,active:false,connect(){connections++;}};
  const controller=context.window.CinemaReconnect.create({socket,getAccount:()=>account,verify:()=>new Promise(r=>resolve=r),onInvalid:()=>invalid++,onChanged:()=>changed++,setTimer:fn=>(callback=fn,1),clearTimer:()=>{callback=null;}});
  controller.schedule();const check=callback();account={id:'b'};controller.suspend();resolve({user:{id:'a'}});await check;assert.equal(connections+invalid+changed,0);
  controller.resume();controller.schedule();const next=callback();resolve({user:{id:'a'}});await next;assert.equal(changed,1);assert.equal(connections,0);
});


test('offline fixture migration: production creator identifier is never inserted by QA',async()=>{
  const {fixtureMigration,fixtureMigrate}=await import('./fixture-migrations.js');
  const {randomUUID}=await import('node:crypto');
  const synthetic=randomUUID();
  const name='017_public_ids_owner.sql';
  const original=readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8');
  const adapted=await fixtureMigration(name,synthetic);
  assert.notEqual(adapted,original);
  assert.equal(adapted.split(synthetic).length-1,1);
  assert(adapted.endsWith(original));
  assert.doesNotMatch(original,/[a-f0-9-]{36}/i);
  assert.equal(original.split('remedium.bootstrap_owner_id').length-1,3);
  for(const file of migrationFiles.filter(file=>file!==name)){
    const source=readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8');
    const check=await fixtureMigration(file,synthetic);
    if(file==='002_room_chat_and_profile_visibility.sql'){
      assert.doesNotMatch(source,/\.login\s*=/);
      assert(check.endsWith(source));
      assert.match(check,/legacy_exclusion','none'/);
    }else assert.equal(check,source);
  }
  await assert.rejects(fixtureMigration(name,'not-a-uuid'),/synthetic v4 UUID/);
  const queries=[];let released=false;
  await fixtureMigrate(()=>({async connect(){return {async query(sql,...params){queries.push([sql,...params]);return {rowCount:0,rows:[]};},release(){released=true;}};}}),synthetic);
  assert(queries.some(([sql])=>sql===adapted));
  assert(!queries.some(([sql])=>sql===original));
  const safeExclusion=await fixtureMigration('002_room_chat_and_profile_visibility.sql',synthetic);
  const other=randomUUID();
  const pair=await fixtureMigration('002_room_chat_and_profile_visibility.sql',synthetic,[synthetic,other]);
  assert(pair.includes(synthetic)&&pair.includes(other)&&pair.includes("legacy_exclusion','pair'"));
  await assert.rejects(fixtureMigration('002_room_chat_and_profile_visibility.sql',synthetic,[synthetic,synthetic]));
  await assert.rejects(fixtureMigration('002_room_chat_and_profile_visibility.sql',synthetic,[synthetic,"malformed"]));
  assert(queries.some(([sql])=>sql===safeExclusion));
  assert(queries.some(([sql])=>sql==='SELECT pg_advisory_xact_lock(582031734)'));
  assert.equal(queries[0][0],'BEGIN');assert.equal(queries.at(-1)[0],'COMMIT');assert(released);
  assert.equal(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'),original);
});

test('offline security: patched Engine.IO and WebSocket dependency tree',()=>{
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
  const lock=JSON.parse(readFileSync(new URL('../package-lock.json',import.meta.url),'utf8'));
  const required={'engine.io':'6.6.13','socket.io-adapter':'2.5.9','ws':'8.23.1','cross-spawn':'7.1.1'};
  // GHSA-v775-f652-7rv6; GHSA-37g9-w4hg-h9qr.
  // The client still requests ~8.21.0; the override must cover every copy.
  for(const [name,version] of Object.entries(required)){
    assert.equal(pkg.overrides?.[name],version);
    const copies=Object.entries(lock.packages).filter(([location])=>location.endsWith('/node_modules/'+name)||location==='node_modules/'+name);
    assert(copies.length>0,`${name} missing from lock`);
    for(const [location,entry] of copies){
      assert.equal(entry.version,version,location);
      assert.equal(entry.resolved,`https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`);
      assert.match(entry.integrity,/^sha512-[A-Za-z0-9+/]+={0,2}$/);
    }
  }
});

test('offline security: isolated Neon integration refuses any unapproved database target',async()=>{
  const {isolatedNeonUrl}=await import('./native-postgres-fixture.js');
  const host='ep-holy-sunset-bg0p98bz.c-9.eu-central-1.aws.neon.tech';
  const fake=`postgresql://remedium_qa_owner:fixture-only@${host}/remedium_qa?options=-c%20search_path%3Dpublic&sslmode=disable`;
  const approved=isolatedNeonUrl(fake);
  assert.equal(approved.hostname,host);
  assert.equal(approved.pathname,'/remedium_qa');
  assert.equal(approved.searchParams.get('sslmode'),'verify-full');
  assert.equal(approved.searchParams.has('options'),false);
  for(const invalid of [undefined,'postgresql://someone:fixture-only@localhost/remedium_qa',fake.replace(host,'unapproved.example'),fake.replace('/remedium_qa?','/neondb?'),fake.replace('remedium_qa_owner:','other_role:'),fake.replace(host,host+':1234')]){
    assert.throws(()=>isolatedNeonUrl(invalid),/isolated QA|verified Neon QA/);
  }
});
