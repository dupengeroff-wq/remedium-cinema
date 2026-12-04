import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import sharp from 'sharp';
import catalog from '../src/server/modules/achievements/catalog.json' with {type:'json'};
import {calculate,evaluate} from '../src/server/modules/achievements/index.js';
import {confirmEnding} from '../src/server/modules/achievements/verification.js';
import {migrationFiles} from '../src/server/db/migrations.js';

test('catalog order, original checksums, decoded artwork, transparency and transcribed conditions',async()=>{
  assert.deepEqual(catalog.map(c=>c.order),Array.from({length:20},(_,i)=>i+1));
  assert.deepEqual(catalog.map(c=>c.rarity),[...Array(8).fill('silver'),...Array(7).fill('gold'),...Array(5).fill('diamond')]);
  const table=await readFile(new URL('../ACHIEVEMENTS_CATALOG.md',import.meta.url),'utf8');
  const hashes=new Set();
  for(const card of catalog){
    assert(table.includes('| '+card.order+' | '+card.rarity+' | '+card.title+' | '+card.description+' | '+card.metric+' · '+card.target+' '+card.unit));
    for(const side of ['front','back']){
      const original=card[side+'Original'];
      const bytes=await readFile(new URL('../public'+original,import.meta.url));
      const hash=createHash('sha256').update(bytes).digest('hex');
      assert(original.includes(hash.slice(0,12)));
      hashes.add(hash);
      for(const path of [original,card[side+'Image']]){
        const {info,data}=await sharp(new URL('../public'+path,import.meta.url).pathname).raw().toBuffer({resolveWithObject:true});
        assert.equal(info.width*3,info.height*2);
        assert.equal(info.channels,4);
        assert.equal(data[3],0);
      }
    }
  }
  assert.equal(hashes.size,40);
});

for(const card of catalog){
  test(card.title+' · exact threshold, saturation and permanent award',()=>{
    const basic=catalog.filter(c=>c.metric!=='otherAwards').map(c=>c.id);
    function check(value,already=false){
      const owned=card.metric==='otherAwards'?basic.slice(0,value):[];
      if(already)owned.push(card.id);
      return evaluate({[card.metric]:value},owned).find(c=>c.id===card.id);
    }
    for(const n of [0,Math.floor(card.target/2),card.target-1,card.target,card.target+1]){
      assert.equal(check(n).earned,n>=card.target);
      assert.equal(check(n).progress,Math.min(n,card.target));
    }
    assert.equal(check(0,true).progress,card.target);
  });
}

test('PostgreSQL evidence, calendar boundaries, pair isolation, chat, roulette, replays and historical grants',async t=>{
  const db=await PGlite.create();
  t.after(()=>db.close());
  const a='17cdc158-aac5-46b3-b7e4-fbc753a76481',b=randomUUID(),c=randomUUID(),d=randomUUID();
  const w=randomUUID(),v=randomUUID();
  for(const file of migrationFiles){
    await db.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
    if(file==='001_accounts.sql'){
      for(const id of [a,b,c,d])await db.query("INSERT INTO users(id,login,nickname,password_hash,friend_code) VALUES($1,$2,$2,'$argon2id$fixture',$2)",[id,id]);
      await db.query("INSERT INTO cinema_rooms(id,owner_id) VALUES('room',$1)",[a]);
      for(const id of [w,v])await db.query("INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status) VALUES($1,'room','same','Фильм','video',now(),now(),'completed')",[id]);
      await db.query('INSERT INTO shared_watch_intervals SELECT $1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),s FROM generate_series(0,2159) s',[w,a,b]);
    }
  }
  const get=async id=>(await calculate(db,id)).items;
  const metric=(items,key)=>items.find(item=>item.metric===key).current;
  const old=await get(a);
  assert.equal(metric(old,'pairSeconds'),10800);
  assert.equal(metric(old,'nightSeconds'),7200);
  assert.equal(metric(old,'completed'),0);
  assert(old[1].earnedAt);
  assert.equal((await get(a))[1].earnedAt.valueOf(),old[1].earnedAt.valueOf());
  assert.equal((await get(d))[1].earnedAt,null);
  assert.equal((await db.query("SELECT historical_zone FROM achievement_calendar")).rows[0].historical_zone,"Europe/Moscow");
  async function slots(id,partner,start,n){
    await db.query(`INSERT INTO shared_watch_intervals SELECT $1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),s
      FROM generate_series($4::bigint,$4::bigint+$5::bigint-1) s ON CONFLICT DO NOTHING`,[id,a,partner,start,n]);
  }
  await slots(w,c,8640,2160);
  assert.equal(metric(await get(a),'windowSeconds'),10800);
  await slots(w,c,2160,1440);
  await slots(w,c,2160,1440);
  assert.equal(metric(await get(a),'windowSeconds'),18000);
  for(let day=1;day<=30;day++){
    await slots(w,b,(day+5)*17280+3240,180);
    await slots(day<=3?w:v,b,(day+5)*17280+3420,180);
  }
  await slots(v,b,35*17280+3600,1);
  await slots(v,c,35*17280+3600,1);
  await db.query(`INSERT INTO watch_credits(user_id,slot,watch_session_id,watch_zone)
    SELECT DISTINCT ON (slot) $1,slot,watch_session_id,'UTC' FROM shared_watch_intervals WHERE slot>=17280`,[a]);
  const calendar=await get(a);
  assert.equal(metric(calendar,'nightSeconds'),61200);
  assert.equal(metric(calendar,'sessionStreak'),3);
  assert.equal(metric(calendar,'dayStreak'),30);
  assert.equal(metric(calendar,'seconds'),(2160+2160+1440+30*360+1)*5);
  assert.equal(metric(calendar,'pairSeconds'),(2160+30*360+1)*5);
  for(const peer of [b,c,d])await db.query(`INSERT INTO friendships(user_a_id,user_b_id,requester_id,status,accepted_at)
    VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid),$1,'accepted',now())`,[a,peer]);
  await db.exec('DELETE FROM friendships');
  assert.equal(metric(await get(a),'friends'),3);
  await db.query("UPDATE watch_sessions SET playback_key=CASE WHEN id=$1 THEN 'one' ELSE 'two' END",[w]);
  await db.query(`INSERT INTO achievement_chat VALUES($1,'m1','room','one',1),($1,'m2','room','two',1),($1,'m3','room','one',9999999)`,[a]);
  assert.equal(metric(await get(a),'messages'),1);
  assert.equal(metric(await get(b),'messages'),0);
  await db.exec("INSERT INTO achievement_spins VALUES('spin','room','same','Выбор',now(),'one')");
  for(const [id,start] of [[w,800000],[v,810000]]){
    await slots(id,b,start,12);
    for(const user of [a,b])await db.query(`INSERT INTO watch_credits(user_id,slot,watch_session_id,position_seconds)
      SELECT $1,$3::bigint+s,$2,(s+1)*5 FROM generate_series(0,11) s`,[user,id,start]);
    await db.query('INSERT INTO achievement_endings(watch_session_id,observed_at,reported_duration) VALUES($1,to_timestamp($2),60)',[id,(start+12)*5]);
    await confirmEnding(db,id,60);
    await confirmEnding(db,id,60);
  }
  await db.query("UPDATE watch_sessions SET movie_title='Переименован' WHERE id=$1",[v]);
  const mine=await get(a);
  assert.equal(metric(mine,'films'),1);
  assert.equal(metric(mine,'pairFilms'),1);
  assert.equal(metric(mine,'rouletteFilms'),1);
  assert.equal(metric(mine,'hosted'),2);
  assert.equal(metric(await get(b),'hosted'),0);
  assert.equal(metric(await get(c),'completed'),0);
  assert.equal((await get(d))[0].earned,false);
  const skip=randomUUID();
  await db.query("INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status) VALUES($1,'room','skip','Перемотка','video',now(),now(),'completed')",[skip]);
  await slots(skip,b,900000,1);
  for(const user of [a,b])await db.query('INSERT INTO watch_credits(user_id,slot,watch_session_id,position_seconds) VALUES($1,900000,$2,600)',[user,skip]);
  await db.query('INSERT INTO achievement_endings(watch_session_id,observed_at,reported_duration) VALUES($1,to_timestamp(4500005),600)',[skip]);
  await confirmEnding(db,skip,600);
  assert.equal(metric(await get(a),'films'),1);

  // Both occurrences of Berlin 02:30 in October count once each. In March
  // the missing hour contributes no synthetic slots. Moscow sees different hours.
  const beforeA=metric(await get(a),'nightSeconds');
  const beforeB=metric(await get(b),'nightSeconds');
  const instants=['2026-10-25T00:30:00Z','2026-10-25T01:30:00Z',
    '2026-03-29T00:59:55Z','2026-03-29T01:00:00Z',
    '2026-06-01T21:59:55Z','2026-06-01T22:00:00Z'];
  for(const instant of instants){
    const slot=Date.parse(instant)/5000;
    await slots(w,b,slot,1);
    for(const [id,zone] of [[a,'Europe/Berlin'],[b,'America/New_York']]){
      await db.query('INSERT INTO watch_credits(user_id,slot,watch_session_id,watch_zone) VALUES($1,$2,$3,$4)',[id,slot,w,zone]);
    }
  }
  assert.equal(metric(await get(a),'nightSeconds')-beforeA,25);
  assert.equal(metric(await get(b),'nightSeconds')-beforeB,0);
  const nextSlot=Date.parse('2026-06-02T10:00:00Z')/5000;
  await slots(w,b,nextSlot,1);
  await db.query("INSERT INTO watch_credits(user_id,slot,watch_session_id,watch_zone) VALUES($1,$2,$3,'Pacific/Honolulu')",[a,nextSlot,w]);
  assert.equal(metric(await get(a),'nightSeconds')-beforeA,30);
});
