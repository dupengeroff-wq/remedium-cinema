import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {migrationFiles} from '../src/server/db/migrations.js';
import {fixtureMigration} from './fixture-migrations.js';
import {claimNotifications,acknowledgeNotifications,collection,BACKFILL_VERSION} from '../src/server/modules/achievements/index.js';
import {inviteStatus} from '../src/server/modules/messages/index.js';
import {hashToken} from '../src/server/modules/auth/index.js';

test('additive migration, historical collection and per-user durable notification claim',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  const a=randomUUID(),b=randomUUID(),c=randomUUID(),watch=randomUUID();
  for(const name of migrationFiles){
    if(name==='019_achievement_notifications.sql')await db.query("INSERT INTO user_achievements(user_id,achievement_id,earned_at) VALUES($1,'first-frame','2026-01-01T00:00:00Z')",[a]);
    await db.exec(await fixtureMigration(name,a));
    if(name==='001_accounts.sql'){
      for(const id of [a,b,c])await db.query("INSERT INTO users(id,login,nickname,password_hash,friend_code) VALUES($1,$2,$2,'$argon2id$fixture',$2)",[id,id]);
      await db.query("INSERT INTO cinema_rooms(id,owner_id) VALUES('history-fixture',$1)",[a]);
      await db.query("INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status) VALUES($1,'history-fixture','historic','История','video',now(),now(),'completed')",[watch]);
      await db.query('INSERT INTO shared_watch_intervals SELECT $1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),s FROM generate_series(0,2159) s',[watch,a,c]);
    }
  }
  const tx=async fn=>{await db.exec('BEGIN');try{const result=await fn();await db.exec('COMMIT');return result;}catch(e){await db.exec('ROLLBACK');throw e;}};
  const token=randomUUID(),other=randomUUID();
  const claim=(user,key)=>tx(()=>claimNotifications(db,user,key));
  const ack=(user,key,ids)=>tx(()=>acknowledgeNotifications(db,user,key,ids));
  const snapshot=await tx(()=>collection(db,a));
  assert.equal(snapshot.items.length,20);
  assert.equal(new Date(snapshot.items[0].earnedAt).toISOString(),'2026-01-01T00:00:00.000Z');
  assert.equal((await db.query('SELECT version FROM achievement_progress_snapshots WHERE user_id=$1',[a])).rows[0].version,BACKFILL_VERSION);
  const historical=await tx(()=>collection(db,c));
  assert.equal(historical.items.find(x=>x.id==='closer').current,10800);
  assert(historical.items.find(x=>x.id==='closer').earnedAt);
  assert.equal(historical.items.find(x=>x.id==='first-frame').earnedAt,null);
  const first=await claim(a,token);
  const firstIds=first.items.map(x=>x.id);
  assert(firstIds.includes('first-frame')&&firstIds.includes('closer'));
  assert.equal((await claim(a,other)).busy,true);
  assert.deepEqual((await claim(b,other)).items,[]);
  assert.equal(await ack(b,token,['first-frame']),false);
  assert.equal(await ack(a,other,firstIds),false);
  assert.equal(await ack(a,token,['closer']),false);
  assert.equal(await ack(a,token,firstIds.map(()=>firstIds[0])),false);
  const newId='universe';assert(!firstIds.includes(newId));
  await db.query('INSERT INTO user_achievements(user_id,achievement_id) VALUES($1,$2)',[a,newId]);
  assert.deepEqual((await claim(a,token)).items.map(x=>x.id),firstIds);
  assert.equal(await ack(a,token,firstIds),true);
  assert.equal(await ack(a,token,firstIds),true);
  assert.deepEqual((await claim(a,other)).items.map(x=>x.id),[newId]);
  await db.query("UPDATE achievement_notification_claims SET expires_at=now()-interval '1 second' WHERE user_id=$1",[a]);
  assert.deepEqual((await claim(a,token)).items.map(x=>x.id),[newId]);
  assert.equal(await ack(a,other,[newId]),false);
  assert.equal(await ack(a,token,[newId]),true);
  assert.deepEqual((await claim(a,other)).items,[]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM user_achievements WHERE user_id=$1 AND notified_at IS NOT NULL',[a])).rows[0].n,firstIds.length+1);
});

test('invite status never grants access from recipient-supplied data',()=>{
  const owner=randomUUID(),guest=randomUUID(),recipient=randomUUID();
  const row={room_owner:owner,room_guest:guest,room_invite_for:recipient,invite_code:'abcd',room_invite_hash:hashToken('abcd'),room_invite_expires_at:new Date(10000)};
  assert.equal(inviteStatus(row,recipient,9999),'available');
  assert.equal(inviteStatus(row,recipient,10000),'expired');
  assert.equal(inviteStatus(row,randomUUID(),0),'invalid');
  assert.equal(inviteStatus({...row,room_invite_hash:hashToken('other')},recipient,0),'invalid');
  assert.equal(inviteStatus(row,owner,10000),'member');
  assert.equal(inviteStatus(row,guest,10000),'member');
  assert.equal(inviteStatus({...row,room_owner:null},recipient,0),'invalid');
});
