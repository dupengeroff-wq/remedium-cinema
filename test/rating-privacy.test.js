import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {notificationFixture} from './notification-fixture.js';
import {pairedRatings,personalRatingSummary} from '../src/server/modules/ratings/core.js';

test('ratings require a credited viewing and both partners must opt in', {timeout:60000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const {db,alice,bob,eve}=f;
  const id=randomUUID();
  await db.query("INSERT INTO cinema_rooms(id,owner_id) VALUES('qa', $1)",[alice]);
  await db.query(`INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status)
    VALUES($1,'qa','fixture','Film','video',now(),now(),'completed')`,[id]);
  await db.query('INSERT INTO watch_participants(watch_session_id,user_id,credited_seconds) VALUES($1,$2,5),($1,$3,5)',[id,alice,bob]);
  await db.query(`INSERT INTO shared_watch_intervals VALUES($1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),320000000)`,[id,alice,bob]);
  const {origin}=await f.start();
  const [a,b,c]=await Promise.all([alice,bob,eve].map(f.session));
  async function rate(user,score,shareWithPartners,status=200){
    const res=await fetch(origin+'/api/watch-history/'+id+'/rating',{method:'PUT',
      headers:{'Content-Type':'application/json',Origin:origin,Cookie:user.cookie},
      body:JSON.stringify({userId:user.id,score,shareWithPartners})});
    assert.equal(res.status,status);
    return res.json();
  }
  const pair=()=>pairedRatings(db,alice,bob,[{movie_id:'fixture'}]);
  await rate(c,5,true,404);
  await rate(a,11,false,400);
  await rate(a,8,true);
  await rate(b,6,false);
  assert.equal((await pair()).history[0].pairRating,undefined);
  await rate(b,6,true);
  assert.deepEqual((await pair()).history[0].pairRating,{own:8,partner:6,average:7});
  await rate(a,10,true);
  assert.deepEqual(await personalRatingSummary(db,alice),{films:1,rated:1,average:10});
  assert.equal((await pair()).pairRatingSummary.average,8);
  assert.deepEqual((await rate(a,null,true)).rating,{score:null,shareWithPartners:false});
  assert.equal((await pair()).pairRatingSummary.rated,0);
});
