// Standalone integration run. Always create a disposable loopback cluster.
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {migrationFiles} from '../src/server/db/migrations.js';
import {fixtureMigration,fixtureMigrate} from '../test/fixture-migrations.js';

const directory=await mkdtemp(join(tmpdir(),'remedium-pg-'));
const server=net.createServer().listen(0,'127.0.0.1');
await once(server,'listening');
const {port}=server.address();
await new Promise(resolve=>server.close(resolve));
const owner=randomUUID(),partner=randomUUID(),watch=randomUUID();
const command=(name,...args)=>execFileSync(name,['-D',directory,...args],{stdio:'pipe'});
let started=false,pool,store;
try{
  command('initdb','-U','fixture','-A','trust','-E','UTF8','--locale=C');
  command('pg_ctl','-l',join(directory,'log'),'-o',"-h 127.0.0.1 -p "+port+" -c unix_socket_directories='' ", '-w','start');
  started=true;
  process.env.NODE_ENV='test';
  process.env.REMEDIUM_PRIVATE_IDS=[owner,partner].join(',');
  process.env.DATABASE_URL='postgresql://fixture@127.0.0.1:'+port+'/postgres';
  pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:10});
  store=await import('../src/server/db/pool.js');
  const {calculate,collection,claimNotifications,acknowledgeNotifications}=await import('../src/server/modules/achievements/index.js');
  await assert.rejects(fixtureMigrate(()=>pool,owner),/Owner UUID missing/);
  await pool.query(await fixtureMigration('001_accounts.sql',owner));
  for(const id of [owner,partner])await pool.query("INSERT INTO users(id,login,nickname,password_hash,friend_code) VALUES($1,$2,$2,'$argon2id$fixture',$2)",[id,id]);
  // Build the exact pre-019 schema with the real historical evidence present
  // before 018 and an existing earned award present before 019.
  await pool.query(`CREATE TABLE schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO schema_migrations(name) VALUES ('001_accounts.sql')`);
  await pool.query("INSERT INTO cinema_rooms(id,owner_id) VALUES('testroom',$1)",[owner]);
  await pool.query("INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status) VALUES($1,'testroom','historical','История','video',now(),now(),'completed')",[watch]);
  await pool.query(`INSERT INTO shared_watch_intervals
    SELECT $1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),slot FROM generate_series(1,2160) slot`,[watch,owner,partner]);
  const baseline=await pool.connect();
  try{
    await baseline.query('BEGIN');
    const boundary=migrationFiles.indexOf('019_achievement_notifications.sql');
    assert.ok(boundary>0);
    for(const name of migrationFiles.slice(1,boundary)){
      await baseline.query(await fixtureMigration(name,owner));
      await baseline.query('INSERT INTO schema_migrations(name) VALUES($1)',[name]);
    }
    const columns=await baseline.query(`SELECT column_name FROM information_schema.columns
      WHERE table_schema='public' AND table_name='user_achievements' AND column_name='notified_at'`);
    assert.equal(columns.rowCount,0,'expected the pre-019 schema');
    await baseline.query("INSERT INTO user_achievements(user_id,achievement_id,earned_at) VALUES($1,'first-frame','2026-01-01T00:00:00Z')",[owner]);
    await baseline.query('COMMIT');
  }catch(error){await baseline.query('ROLLBACK');throw error;}
  finally{baseline.release();}
  await Promise.all([fixtureMigrate(()=>pool,owner),fixtureMigrate(()=>pool,owner)]);
  assert.equal((await pool.query('SELECT name FROM schema_migrations')).rowCount,migrationFiles.length);
  const {rows:[preserved]}=await pool.query("SELECT earned_at,notified_at FROM user_achievements WHERE user_id=$1 AND achievement_id='first-frame'",[owner]);
  assert.equal(preserved.earned_at.toISOString(),'2026-01-01T00:00:00.000Z');
  assert.equal(preserved.notified_at,null);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM shared_watch_intervals WHERE watch_session_id=$1',[watch])).rows[0].n,2160);
  console.log('Migration 019 preserves pre-existing awards and evidence from before 018; concurrent migration calls succeed.');
  const results=await Promise.all(Array.from({length:12},()=>store.transaction(db=>calculate(db,owner))));
  const dates=results.map(result=>result.items[1].earnedAt.toISOString());
  assert.equal(new Set(dates).size,1);
  assert.equal((await pool.query('SELECT * FROM user_achievements WHERE achievement_id=$$closer$$')).rowCount,1);
  console.log('Owner guard, concurrent migrations and 12 concurrent grant transactions passed.');
  const tokens=Array.from({length:8},()=>randomUUID());
  const claims=await Promise.all(tokens.map(token=>store.transaction(db=>claimNotifications(db,owner,token))));
  const available=claims.map((claim,i)=>({claim,token:tokens[i]})).filter(x=>x.claim.items.length);
  assert.equal(available.length,1);
  assert.equal(claims.filter(claim=>claim.busy).length,7);
  const {claim,token}=available[0],ids=claim.items.map(x=>x.id);
  assert(ids.includes('closer')&&ids.includes('first-frame'));
  assert.equal(await store.transaction(db=>acknowledgeNotifications(db,partner,token,ids)),false);
  const confirmed=await Promise.all(Array.from({length:8},()=>store.transaction(db=>acknowledgeNotifications(db,owner,token,ids))));
  assert(confirmed.every(Boolean));
  assert.equal((await store.transaction(db=>claimNotifications(db,owner,randomUUID()))).items.length,0);
  const cached=await store.transaction(db=>collection(db,owner));
  assert.equal(cached.items.find(x=>x.id==='closer').earnedAt.toISOString(),dates[0]);
  console.log('Eight concurrent claims, cross-account ACK rejection and eight idempotent ACK transactions passed.');
  // The other historical participant receives the time award automatically,
  // without fabricating a completion from the old status field alone.
  const recovered=await store.transaction(db=>collection(db,partner));
  assert.equal(recovered.items.find(x=>x.id==='closer').current,10800);
  assert(recovered.items.find(x=>x.id==='closer').earnedAt);
  assert.equal(recovered.items.find(x=>x.id==='first-frame').earnedAt,null);
  console.log('Historical participant recovered from pre-018 shared time without inferred completion.');

  const {createWatchTracker}=await import('../src/server/modules/watch/tracker.js');
  const {createRoomState,snapshotRoom}=await import('../src/server/realtime/room-state.js');
  const mediaId=randomUUID().replaceAll('-','');
  let room={id:'testroom',mediaId,media:{type:'vk',key:'-10_20',url:'https://vkvideo.ru/video-10_20'},playing:true,time:0,updated:0};
  const clock=Date.now;
  let now=2000000000000;
  const sockets=[owner,partner,owner].map((id,i)=>({id:String(i),data:{auth:{id}}}));
  async function watchForTenSeconds(tracker,position){
    room.time=position;
    room.updated=now;
    room.playing=true;
    for(let i=0;i<=4;i++){
      for(const socket of sockets)await tracker.report(socket,room,{mediaId,position:position+2.5*i,playing:true});
      if(i<4)now+=2500;
    }
  }
  try{
    Date.now=()=>now;
    const tracker=createWatchTracker();
    await watchForTenSeconds(tracker,0);
    room.playing=false;
    await tracker.suspend(room);
    const saved=snapshotRoom({...room,badges:{},letters:[]});
    now+=7200000;
    room=createRoomState({'-10_20':{rights:true,available:true,embed:'https://vkvideo.ru/video_ext.php?oid=-10&id=20'}}).hydrateRoom({id:'testroom',owner_id:owner,guest_id:partner,state:saved});
    await watchForTenSeconds(createWatchTracker(),10);
  }finally{Date.now=clock;}
  assert.equal((await pool.query('SELECT id FROM watch_sessions WHERE playback_key=$1',[mediaId])).rowCount,1);
  assert.equal((await pool.query('SELECT * FROM watch_credits')).rowCount,8);
  assert.equal((await pool.query('SELECT * FROM shared_watch_intervals WHERE watch_session_id<>$1',[watch])).rowCount,4);
  console.log('Two accounts, duplicate tab, two-hour gap and room rehydration yielded four shared slots in one session.');
  await pool.query(`INSERT INTO shared_watch_intervals
    SELECT $1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),slot FROM generate_series(2161,180000) slot`,[watch,owner,partner]);
  const start=performance.now();
  const full=await store.transaction(db=>calculate(db,owner));
  assert(full.items.find(item=>item.id==='eternity').earned);
  console.log('180,004 shared slots, calculation in '+Math.round(performance.now()-start)+' ms.');
}finally{
  await store?.close();
  await pool?.end();
  // Let already-ended pg pools finish their TCP shutdown before stopping the
  // disposable cluster. Fast shutdown can emit 57P01 on a closing idle client.
  if(started)command('pg_ctl','-m','smart','-t','15','-w','stop');
  await rm(directory,{recursive:true,force:true});
}
