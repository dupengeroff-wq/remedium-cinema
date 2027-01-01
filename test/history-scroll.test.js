import test from 'node:test';
import assert from 'node:assert/strict';
import {notificationFixture} from './notification-fixture.js';

test('history strip pages are stable across insertions and respect history ownership and visibility',{timeout:90000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const {db,alice,owner}=f;
  const [self,visitor]=await Promise.all([alice,owner].map(f.session));
  await db.query("INSERT INTO cinema_rooms(id,owner_id) VALUES('strip',$1)",[alice]);
  // Equal timestamps and titles must not collapse distinct viewings.
  await db.query(`INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,poster_key,started_at,updated_at,ended_at,status)
    SELECT gen_random_uuid(),'strip','movie','Фильм','video','posters/home-alone-771.webp',
    now()-interval '1 day',now(),now(),'completed' FROM generate_series(1,52)`);
  await db.query("INSERT INTO watch_participants(watch_session_id,user_id) SELECT id,$1 FROM watch_sessions WHERE room_id='strip'",[alice]);
  const {origin}=await f.start();
  async function get(user,id=alice,query='',status=200){
    const res=await fetch(origin+'/api/profiles/'+id+'?historyOnly=1'+query,{headers:{Cookie:user.cookie}});
    assert.equal(res.status,status);
    return (await res.json()).history;
  }
  const first=await get(self);
  assert.equal(first.length,50);
  const tail=await get(self,alice,'&offset=50');
  assert.equal(tail.length,2);
  const cursor='&beforeWatch='+first.at(-1).id;
  await db.query(`WITH latest AS (INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status)
    VALUES(gen_random_uuid(),'strip','new','Новый фильм','video',now(),now(),'completed') RETURNING id)
    INSERT INTO watch_participants(watch_session_id,user_id) SELECT id,$1 FROM latest`,[alice]);
  assert.deepEqual(await get(self,alice,cursor),tail);
  assert.deepEqual(await get(self,alice,'&beforeWatch='+tail.at(-1).id),[]);
  assert.deepEqual(await get(visitor,owner,cursor),[]);
  await get(self,alice,'&beforeWatch=invalid',400);
  await db.query(`INSERT INTO profile_privacy(user_id,settings) VALUES($1,'{"history":false}')
    ON CONFLICT(user_id) DO UPDATE SET settings=excluded.settings`,[alice]);
  assert.equal(await get(visitor,alice,cursor),null);
  assert.deepEqual(await get(self,alice,cursor),tail);
});
