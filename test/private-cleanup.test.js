import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {notificationFixture} from './notification-fixture.js';

// Disposable local database only. Never accepts a URL, a login or a live session.
test('rehearse explicit session revocation and FK effects, preserve both principals',{timeout:90000},async t=>{
  assert.notEqual(process.env.REMEDIUM_TEST_NEON_QA,'1');
  const f=await notificationFixture();t.after(f.close);
  const {db,owner,alice,bob,eve}=f,extra=randomUUID();
  const pair=[owner,alice],others=[bob,eve,extra];
  await db.query("INSERT INTO users(id,login,nickname,password_hash,friend_code) VALUES ($1,'qa_test5','Test5','$argon2id$fixture','qa_test5')",[extra]);
  for(const id of [...pair,...others]){
    await db.query('INSERT INTO cinema_rooms(id,owner_id) VALUES ($1,$2)',[id.slice(0,12),id]);
    await db.query("INSERT INTO user_achievements(user_id,achievement_id) VALUES ($1,'sample')",[id]);
    await db.query('INSERT INTO profile_privacy(user_id) VALUES ($1) ON CONFLICT DO NOTHING',[id]);
  }
  const room=owner.slice(0,12),watch=randomUUID();
  await db.query("UPDATE cinema_rooms SET invite_for=$1,invite_hash='sample' WHERE id=$2",[bob,room]);
  await db.query(`INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status)
    VALUES ($1,$2,'1','QA','vk',now(),now(),'completed')`,[watch,room]);
  for(const peer of [alice,bob,extra]){
    const [a,b]=[owner,peer].sort(),dialog=randomUUID();
    await db.query('INSERT INTO shared_watch_intervals VALUES ($1,$2,$3,1)',[watch,a,b]);
    await db.query('INSERT INTO conversations(id,user_a_id,user_b_id) VALUES ($1,$2,$3)',[dialog,a,b]);
    for(const id of [a,b]){
      await db.query('INSERT INTO conversation_members(conversation_id,user_id) VALUES ($1,$2)',[dialog,id]);
      await db.query("INSERT INTO direct_messages(conversation_id,sender_id,client_id,body) VALUES ($1,$2,$3,'fixture')",[dialog,id,randomUUID()]);
    }
  }
  for(const user of [owner,owner,alice])await f.session(user);
  for(const user of [...Array(9).fill(bob),extra])await f.session(user);
  const ids=(await db.query('SELECT id FROM auth_sessions WHERE user_id=ANY($1)',[others])).rows.map(r=>r.id);
  // Recheck the approved UUID sets, owner and precise session set in the same statement.
  const revoke=async expected=>db.query(`WITH active AS (
      SELECT id FROM auth_sessions WHERE user_id=ANY($1::uuid[]) AND revoked_at IS NULL AND expires_at>now() FOR UPDATE
    ) UPDATE auth_sessions SET revoked_at=now(),push_detached_at=now()
      WHERE id IN (SELECT id FROM active) AND user_id=ANY($1::uuid[]) AND NOT user_id=ANY($2::uuid[])
      AND (SELECT count(*) FROM users)=5 AND (SELECT count(*) FROM users WHERE id=ANY($2::uuid[]))=2
      AND (SELECT count(*) FROM users WHERE id=ANY($1::uuid[]))=3 AND NOT ($1::uuid[] && $2::uuid[])
      AND (SELECT user_id FROM control_owner)=($2::uuid[])[1]
      AND (SELECT count(*) FROM active)=10 AND (SELECT count(*) FROM active WHERE id=ANY($3::uuid[]))=10
      AND cardinality($3::uuid[])=10 RETURNING id`,[others,pair,expected]);
  assert.equal((await revoke([...ids.slice(1),randomUUID()])).rows.length,0);
  assert.equal((await revoke(ids)).rows.length,10);
  assert.equal((await revoke(ids)).rows.length,0);
  const capture=async()=>Promise.all([
    'SELECT * FROM users WHERE id=ANY($1) ORDER BY id',
    'SELECT * FROM auth_sessions WHERE user_id=ANY($1) ORDER BY id',
    'SELECT * FROM profile_privacy WHERE user_id=ANY($1) ORDER BY user_id',
    'SELECT * FROM user_achievements WHERE user_id=ANY($1) ORDER BY user_id',
    'SELECT * FROM shared_watch_intervals WHERE user_a_id=ANY($1) AND user_b_id=ANY($1)',
    'SELECT d.* FROM direct_messages d JOIN conversations c ON c.id=d.conversation_id WHERE c.user_a_id=ANY($1) AND c.user_b_id=ANY($1) ORDER BY d.id'
  ].map(async sql=>(await db.query(sql,[pair])).rows));
  const before=await capture();
  assert.deepEqual(before.map(r=>r.length),[2,3,2,2,1,2]);
  await db.query('UPDATE cinema_rooms SET invite_for=NULL,invite_hash=NULL,invite_expires_at=NULL WHERE invite_for=ANY($1)',[others]);
  await db.query('DELETE FROM cinema_rooms WHERE owner_id=ANY($1)',[others]);
  await db.query('DELETE FROM users WHERE id=ANY($1)',[others]);
  assert.deepEqual(await capture(),before);
  for(const table of ['users','cinema_rooms','direct_messages'])assert.equal((await db.query('SELECT * FROM '+table)).rows.length,2);
  assert.equal((await db.query('SELECT * FROM auth_sessions WHERE revoked_at IS NULL')).rows.length,3);
});
