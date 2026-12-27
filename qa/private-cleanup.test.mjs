import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {mkdtemp,cp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
import {nativePostgresFixture} from '../test/native-postgres-fixture.js';
import {migrationFiles} from '../src/server/db/migrations.js';
import {fixtureMigration} from '../test/fixture-migrations.js';
import {calculate} from '../src/server/modules/achievements/store.js';
import {rehearse} from '../scripts/private-cleanup/rehearse.mjs';

async function preTransitionReference(t){
  const dir=await mkdtemp(join(tmpdir(),'rc-counter-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const folder='src/server/modules/achievements';
  await cp(new URL('../'+folder,import.meta.url),join(dir,folder),{recursive:true});
  await writeFile(join(dir,'package.json'),'{"type":"module"}');
  const patch=fileURLToPath(new URL('../scripts/private-cleanup/preserve-progress.patch',import.meta.url));
  execFileSync('git',['apply','--reverse',patch],{cwd:dir,stdio:'pipe'});
  return (await import(pathToFileURL(join(dir,folder,'store.js')))).calculate;
}

async function seed(db,ids){
  const q=db.query.bind(db);
  const [owner,peer,third,fourth,fifth]=ids;
  await q('CREATE TABLE schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const end=migrationFiles.indexOf('028_personal_symbols.sql');
  assert(end>0);
  for(const name of migrationFiles.slice(0,end+1)){
    assert(Number(name.slice(0,3))<=28);
    await q(await fixtureMigration(name,owner));
    await q('INSERT INTO schema_migrations(name) VALUES($1)',[name]);
    if(name==='001_accounts.sql'){
      for(const [i,id] of ids.entries())await q(`INSERT INTO users(id,login,nickname,password_hash,friend_code,created_at)
        VALUES($1,$2,'identical nickname','$argon2id$synthetic',$2,now()-$3::int*interval '1 minute')`,[id,'fixture_'+i,5-i]);
    }
  }
  for(const [i,id] of ids.entries()){
    await q('INSERT INTO cinema_rooms(id,owner_id) VALUES($1,$2)',['room'+i,id]);
    await q("INSERT INTO profile_privacy(user_id,settings) VALUES($1,'{}') ON CONFLICT DO NOTHING",[id]);
    await q("INSERT INTO notification_preferences(user_id,settings) VALUES($1,'{}')",[id]);
    await q("INSERT INTO push_preferences(user_id,settings) VALUES($1,'{}')",[id]);
    await q("INSERT INTO film_ratings(user_id,movie_id,score) VALUES($1,'fixture',9)",[id]);
    await q("INSERT INTO user_achievements(user_id,achievement_id) VALUES($1,'synthetic')",[id]);
    await q('INSERT INTO recovery_codes(user_id,code_hash) VALUES ($1,$2)',[id,randomBytes(32).toString('hex')]);
    const sid=randomUUID();
    await q(`INSERT INTO auth_sessions(id,user_id,token_hash,expires_at,revoked_at)
      VALUES($1,$2,$3,now()+interval '1 day',CASE WHEN $4 THEN now() END)`,[sid,id,randomBytes(32).toString('hex'),i>=2]);
    await q(`INSERT INTO push_subscriptions(user_id,session_id,endpoint,p256dh,auth_key)
      VALUES($1,$2,$3,repeat('a',87),repeat('b',22))`,[id,sid,'https://push.invalid/'+i]);
  }
  await q(`INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')`,
    [randomUUID(),owner,randomBytes(32).toString('hex')]);
  await q("UPDATE users SET avatar_key='fixture' WHERE id=$1",[fourth]);
  const key=id=>id.replaceAll('-','');
  await q(`UPDATE cinema_rooms SET state=$1,guest_id=$2,invite_for=$3,invite_hash='synthetic',
    invite_expires_at=now()+interval '1 hour' WHERE id='room0'`,
    [JSON.stringify({badges:{[key(peer)]:'heart',[key(third)]:'planet'},letters:[{to:key(peer),text:'sample'}]}),third,fifth]);
  await q("INSERT INTO watch_room_movie_details(room_id,movie_id,poster_url,revision) VALUES('room2','m','fixture',$1)",[randomUUID()]);
  await q(`INSERT INTO cinema_room_chats(room_id,chat_id,guest_id,expires_at) VALUES('room1','c',$1,now()+interval '1 hour')`,[owner]);
  const watch=randomUUID();
  await q(`INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status)
    VALUES($1,'room0','m','synthetic','vk',now(),now(),'completed')`,[watch]);
  for(const [i,id] of ids.entries()){
    await q('INSERT INTO watch_participants(watch_session_id,user_id,credited_seconds) VALUES($1,$2,150)',[watch,id]);
    await q('INSERT INTO watch_credits(user_id,slot,watch_session_id) VALUES($1,$2,$3)',[id,10000+i,watch]);
  }
  for(const [i,other] of [peer,third,fifth].entries()){
    const [a,b]=[owner,other].sort(),dialog=randomUUID();
    await q("INSERT INTO friendships(user_a_id,user_b_id,requester_id,status,accepted_at) VALUES($1,$2,$1,'accepted',now())",[a,b]);
    await q('INSERT INTO conversations(id,user_a_id,user_b_id) VALUES($1,$2,$3)',[dialog,a,b]);
    await q('INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3)',[dialog,a,b]);
    for(const id of [owner,other])await q("INSERT INTO direct_messages(conversation_id,sender_id,client_id,body) VALUES($1,$2,$3,'sample')",[dialog,id,randomUUID()]);
    if(i)await q('INSERT INTO profile_watch_exclusions VALUES($1,$2)',[owner,other]);
    // Synthetic intervals on separate days so no peak or streak depends on outside accounts.
    await q('INSERT INTO shared_watch_intervals SELECT $1,$2,$3,$4::bigint+n FROM generate_series(1,$5::int)n',
      [watch,a,b,10000+i*17280,[30,7,6][i]]);
  }
  for(let i=1;i<=4;i++)await q("INSERT INTO achievement_chat(user_id,client_id,room_id,slot) VALUES($1,$2,'room0',$3)",[owner,randomUUID(),27280+i]);
  const request=randomUUID();
  await q("INSERT INTO admin_recovery_requests(id,user_id,credential_epoch,status) VALUES($1,$2,0,'denied')",[request,fourth]);
  await q("INSERT INTO control_audit(request_id,actor,action,target,result) VALUES($1,$2,'recovery_deny',$3,'ok')",[randomUUID(),owner,request]);
  return watch;
}

test('PC.09 · loopback PostgreSQL, no remote fixture or real identity', {timeout:100000},async t=>{
  assert.notEqual(process.env.REMEDIUM_TEST_NEON_QA,'1');
  const original=await preTransitionReference(t);
  const fixture=await nativePostgresFixture();
  const db=new pg.Client({connectionString:fixture.database,ssl:false});
  let connected=false;
  t.after(async()=>{try{if(connected)await db.end();}finally{await fixture.close();}});
  await db.connect();
  connected=true;
  const ids=Array.from({length:5},()=>randomUUID());
  const [owner,peer,third]=ids;
  const q=db.query.bind(db);
  const watch=await seed(db,ids);
  const stats=async fn=>Promise.all([owner,peer].map(async id=>(await fn(db,id)).items));
  const baseline=await stats(original);
  assert.deepEqual(await stats(calculate),baseline);
  const count=async table=>(await q('SELECT count(*)::int AS n FROM '+table)).rows[0].n;
  let plan;
  await t.test('predicted survivors and aggregate offsets, no changes after rehearsal',async()=>{
    plan=await rehearse(db,ids,null,async(db,result)=>{
      assert.equal(await count('users'),2);
      assert.equal(await count('auth_sessions'),3);
      assert.equal(await count('direct_messages'),2);
      assert.equal(await count('control_audit'),1);
      assert.equal(await count('admin_recovery_requests'),0);
      assert.equal(await count('push_subscriptions'),2);
      assert.equal(await count('shared_watch_intervals'),30);
      assert.deepEqual(result.updated,{cinema_rooms:1,achievement_progress_snapshots:1});
      assert.equal(result.removed.direct_messages,4);
      assert.equal(result.removed.film_ratings,3);
      assert(result.removed.push_deliveries>0);
      const {rows:[r]}=await q("SELECT guest_id,invite_hash,state FROM cinema_rooms WHERE id='room0'");
      assert(!r.guest_id&&!r.invite_hash);
      assert.deepEqual(Object.keys(r.state.badges),[peer.replaceAll('-','')]);
      assert.equal(r.state.letters.length,1);
      assert.deepEqual(result.retained,[{friends:2,messages:4,seconds:65},{}]);
    });
    assert.equal(await count('users'),5);
    assert.equal(await count('direct_messages'),6);
    assert.equal(await count('admin_recovery_requests'),1);
  });
  await t.test('repeat recalculation and new watch increments without recrediting old totals',async()=>{
    assert(plan);
    await rehearse(db,ids,plan,async()=>{
      assert.deepEqual(await stats(calculate),baseline);
      assert.deepEqual(await stats(calculate),baseline);
      const [a,b]=[owner,peer].sort();
      await q('INSERT INTO shared_watch_intervals VALUES($1,$2,$3,10031)',[watch,a,b]);
      const after=await stats(calculate);
      const seconds=list=>list.find(x=>x.metric==='seconds').current;
      for(const i of [0,1])assert.equal(seconds(after[i]),seconds(baseline[i])+5);
    });
  });
  await t.test('wrong identity, duplicate, swapped owner, wrong endpoint, sixth account',async()=>{
    await assert.rejects(rehearse({host:'invalid.example'},ids),/Local fixture/);
    await assert.rejects(rehearse(db,[owner,peer,peer,...ids.slice(3)]),/Invalid reviewed/);
    await assert.rejects(rehearse(db,[peer,owner,...ids.slice(2)]),/Roster/);
    await assert.rejects(rehearse(db,[owner,third,peer,...ids.slice(3)]),/Roster/);
    const extra=randomUUID();
    await q("INSERT INTO users(id,login,nickname,password_hash,friend_code) VALUES($1,'extra','extra','$argon2id$fixture','extra')",[extra]);
    await assert.rejects(rehearse(db,ids),/Roster/);
    await q('DELETE FROM users WHERE id=$1',[extra]);
  });
  await t.test('a newly active session blocks deletion',async()=>{
    const sid=randomUUID();
    await q("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,'new',now()+interval '1 hour')",[sid,third]);
    await assert.rejects(rehearse(db,ids),/Active extra/);
    await q('DELETE FROM auth_sessions WHERE id=$1',[sid]);
  });
  await t.test('changed content with unchanged row count invalidates the plan',async()=>{
    assert(plan);
    await q("UPDATE direct_messages SET body='changed' WHERE sender_id=$1",[third]);
    await assert.rejects(rehearse(db,ids,plan),/Reviewed data changed/);
    await q("UPDATE direct_messages SET body='sample' WHERE sender_id=$1",[third]);
  });
  await t.test('room with history and unexpected chat references are protected',async()=>{
    await q("UPDATE watch_sessions SET room_id='room2' WHERE id=$1",[watch]);
    await assert.rejects(rehearse(db,ids),/Protected room/);
    await q("UPDATE watch_sessions SET room_id='room0' WHERE id=$1",[watch]);
    await q("UPDATE cinema_room_chats SET messages=$1",[JSON.stringify([{author:third.replaceAll('-','')}])]);
    await assert.rejects(rehearse(db,ids),/embedded reference/);
    await q("UPDATE cinema_room_chats SET messages='[]'");
    assert.equal(await count('users'),5);
  });
  await t.test('fail closed on changed profile statistics and unreviewed schema',async()=>{
    await q('DELETE FROM profile_watch_exclusions WHERE profile_id=$1 AND partner_id=$2',[owner,third]);
    await assert.rejects(rehearse(db,ids),/Visible shared history/);
    await q('INSERT INTO profile_watch_exclusions VALUES($1,$2)',[owner,third]);
    await q('CREATE TABLE additional_private_data(id int)');
    await assert.rejects(rehearse(db,ids),/Schema drift/);
    await q('DROP TABLE additional_private_data');
  });
  await t.test('concurrent writer prevents start',async()=>{
    const writer=new pg.Client({connectionString:fixture.database,ssl:false});
    await writer.connect();
    try{
      await writer.query('BEGIN; LOCK TABLE users IN ROW EXCLUSIVE MODE');
      await assert.rejects(rehearse(db,ids),{code:'55P03'});
    }finally{await writer.query('ROLLBACK');await writer.end();}
  });
  await t.test('unexpected cascade affecting a protected profile is detected and rolled back',async()=>{
    await q(`CREATE FUNCTION damage() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE users SET bio='changed' WHERE public_id=1;RETURN OLD;END $$;
      CREATE TRIGGER unwanted AFTER DELETE ON users FOR EACH ROW EXECUTE FUNCTION damage()`);
    await assert.rejects(rehearse(db,ids),/Survivor mismatch: users/);
    assert.equal((await q('SELECT bio FROM users WHERE public_id=1')).rows[0].bio,'');
    await q('DROP TRIGGER unwanted ON users; DROP FUNCTION damage()');
  });
  await t.test('fault after deletion restores the exact reviewed state',async()=>{
    assert(plan);
    await assert.rejects(rehearse(db,ids,plan,()=>{throw Error('simulated interruption');}),/simulated interruption/);
    assert.deepEqual(await rehearse(db,ids,plan),plan);
  });
  await t.test('block a live recovery grant, shared avatar and unbound invitation',async()=>{
    await q("UPDATE admin_recovery_requests SET status='pending_identity',browser_hash=repeat('a',64)");
    await assert.rejects(rehearse(db,ids),/Live recovery/);
    await q("UPDATE admin_recovery_requests SET status='denied',browser_hash=NULL");
    await q("UPDATE users SET avatar_key='fixture' WHERE public_id=1");
    await assert.rejects(rehearse(db,ids),/Shared avatar/);
    await q("UPDATE users SET avatar_key=NULL WHERE public_id=1");
    await q("UPDATE cinema_rooms SET invite_hash='sample',invite_expires_at=now()+interval '1 minute' WHERE id='room1'");
    await assert.rejects(rehearse(db,ids),/Pending invitation/);
    await q("UPDATE cinema_rooms SET invite_hash=NULL,invite_expires_at=NULL WHERE id='room1'");
  });
  await t.test('reject a new foreign key outside the reviewed schema',async()=>{
    await q('CREATE SCHEMA other; CREATE TABLE other.notes(owner uuid REFERENCES public.users ON DELETE CASCADE)');
    await assert.rejects(rehearse(db,ids),/External dependency/);
    await q('DROP TABLE other.notes; DROP SCHEMA other');
  });
  await t.test('reject inconsistent counter history or a different approval',async()=>{
    assert(plan);
    await assert.rejects(rehearse(db,ids,{...plan,removed:{...plan.removed,direct_messages:0}}),/Effect changed/);
    await q(`UPDATE achievement_progress_snapshots SET metrics=metrics||'{"retained":{"friends":1}}'::jsonb WHERE user_id=$1`,[owner]);
    await assert.rejects(rehearse(db,ids),/Historical counters already present/);
    await q("UPDATE achievement_progress_snapshots SET metrics=metrics-'retained' WHERE user_id=$1",[owner]);
    assert.deepEqual(await rehearse(db,ids,plan),plan);
  });
  await t.test('recover a disposable backup to a second blank PostgreSQL server and verify all rows',async()=>{
    assert(plan);
    const restore=await nativePostgresFixture();
    const copy=new pg.Client({connectionString:restore.database,ssl:false});
    const options={stdio:'pipe',env:{PATH:process.env.PATH,LD_LIBRARY_PATH:process.env.LD_LIBRARY_PATH}};
    try{
      assert.equal(new URL(restore.database).hostname,'127.0.0.1');
      assert.notEqual(restore.database,fixture.database);
      const dump=execFileSync('pg_dump',['--format=custom','--no-owner','--no-privileges',fixture.database],options);
      execFileSync('pg_restore',['--exit-on-error','--single-transaction','--no-owner','--no-privileges',
        '--dbname='+restore.database],{...options,input:dump});
      await copy.connect();
      assert.deepEqual(await rehearse(copy,ids,plan),plan);
    }finally{
      try{await copy.end();}finally{await restore.close();}
    }
  });
});
