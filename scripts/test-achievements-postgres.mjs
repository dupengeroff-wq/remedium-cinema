// Standalone integration run. Always create a disposable loopback cluster.
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {migrate,migrationFiles} from '../src/server/db/migrations.js';

const directory=await mkdtemp(join(tmpdir(),'remedium-pg-'));
const server=net.createServer().listen(0,'127.0.0.1');
await once(server,'listening');
const {port}=server.address();
await new Promise(resolve=>server.close(resolve));
const owner='17cdc158-aac5-46b3-b7e4-fbc753a76481',partner=randomUUID(),watch=randomUUID();
const command=(name,...args)=>execFileSync(name,['-D',directory,...args],{stdio:'pipe'});
let started=false,pool,store;
try{
  command('initdb','-U','fixture','-A','trust','-E','UTF8','--locale=C');
  command('pg_ctl','-l',join(directory,'log'),'-o',"-h 127.0.0.1 -p "+port+" -c unix_socket_directories='' ", '-w','start');
  started=true;
  process.env.NODE_ENV='test';
  process.env.DATABASE_URL='postgresql://fixture@127.0.0.1:'+port+'/postgres';
  pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:10});
  store=await import('../src/server/db/pool.js');
  const {calculate}=await import('../src/server/modules/achievements/index.js');
  await assert.rejects(migrate(()=>pool),/Owner UUID missing/);
  await pool.query(await readFile(new URL('../migrations/001_accounts.sql',import.meta.url),'utf8'));
  for(const id of [owner,partner])await pool.query("INSERT INTO users(id,login,nickname,password_hash,friend_code) VALUES($1,$2,$2,'$argon2id$fixture',$2)",[id,id]);
  await Promise.all([migrate(()=>pool),migrate(()=>pool)]);
  assert.equal((await pool.query('SELECT name FROM schema_migrations')).rowCount,migrationFiles.length);
  await pool.query("INSERT INTO cinema_rooms(id,owner_id) VALUES('testroom',$1)",[owner]);
  await pool.query("INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status) VALUES($1,'testroom','historical','История','video',now(),now(),'completed')",[watch]);
  await pool.query(`INSERT INTO shared_watch_intervals
    SELECT $1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),slot FROM generate_series(1,2160) slot`,[watch,owner,partner]);
  const results=await Promise.all(Array.from({length:12},()=>store.transaction(db=>calculate(db,owner))));
  const dates=results.map(result=>result.items[1].earnedAt.toISOString());
  assert.equal(new Set(dates).size,1);
  assert.equal((await pool.query('SELECT * FROM user_achievements WHERE achievement_id=$$closer$$')).rowCount,1);
  console.log('Owner guard, concurrent migrations and 12 concurrent grant transactions passed.');
  const {createWatchTracker}=await import('../src/server/modules/watch/tracker.js');
  const {createRoomState,snapshotRoom}=await import('../src/server/realtime/room-state.js');
  const mediaId=randomUUID().replaceAll('-','');
  let room={id:'testroom',mediaId,media:{type:'video',url:'https://example.org/one.mp4'},playing:true,time:0,updated:0};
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
    room=createRoomState().hydrateRoom({id:'testroom',owner_id:owner,guest_id:partner,state:saved});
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
  if(started)command('pg_ctl','-m','fast','-w','stop');
  await rm(directory,{recursive:true,force:true});
}
