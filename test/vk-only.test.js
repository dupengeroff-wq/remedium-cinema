import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {reserveFixture,transaction} from './reserve-fixture.js';

const page='https://vkvideo.ru/video-10_20';
const embed='https://vkvideo.ru/video_ext.php?oid=-10&id=20';
const approved={rights:true,available:true,embed};
const reviews={'-10_20':approved,'-10_21':{available:false},
  '-10_23':{...approved,embed:embed+'&id=23'},'-10_24':approved};

test('VK only · authenticated HTTP and shared watch accounting on schema 029',{timeout:90000},async t=>{
  let createWatchTracker;
  const f=await reserveFixture(null,{reviews,withVK:true,async setup(){
    ({createWatchTracker}=await import('../src/server/modules/watch/tracker.js'));
  }});
  t.after(f.close);
  const {reviewSource,unsupported,unavailable}=await import('../src/server/modules/playback/media.js');
  const {origin,owner,member,query}=f;
  const send=(path,body,cookie='',site=origin)=>fetch(origin+path,{
    method:'POST',headers:{Origin:site,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  const login=await send('/api/auth/login',{login:'fixture_1',password:f.passwords[1]});
  assert.equal(login.status,200);
  const session=login.headers.get('set-cookie').split(';')[0];
  const check=(body,cookie=session,site)=>send('/api/media/check',body,cookie,site);

  await t.test('only the server can approve the exact VK identity',async()=>{
    assert.equal((await check({url:page},'')).status,401);
    assert.equal((await check({url:page},session,'https://other.invalid')).status,403);
    for(const host of ['vk.com','m.vk.com','vkvideo.ru','m.vkvideo.ru']){
      const res=await check({url:'https://'+host+'/video-10_20?video_track_code=_0&from=search',
        embed:'https://other.invalid/',type:'file'});
      assert.equal(res.status,200);
      assert.deepEqual(await res.json(),{url:page});
    }
    assert.equal(reviewSource(page).media.embed,embed+'&js_api=1');
  });
  await t.test('single and batch decisions agree even with forged review flags',async()=>{
    const invalid=['https://youtu.be/example','https://rutube.ru/video/example','https://vimeo.com/2',
      'https://ok.ru/video/20','https://t.me/example/1','https://example.invalid/a.mp4',
      'https://vkvideo.ru/video-10_20.m3u8','https://m.vkvideo.ru.evil.invalid/video-10_20',
      'https://vkvideo.ru@other.invalid/video-10_20','https://vk.com/away.php?to='+page,
      page+'?from=abc&from=def',page+'?from=https%3A%2F%2Fother.invalid',page+'#x',
      'https://vk.com/%76ideo-10_20','https://vk.com:443/video-10_20','<iframe src="'+embed+'">',
      embed,'http://vkvideo.ru/video-10_20',null,{url:page},[page]];
    const cases=invalid.map(url=>[url,unsupported]);
    for(const [id,error] of [[21,unavailable],[23,unavailable],[24,unavailable]])
      cases.push(['https://vk.com/video-10_'+id,error]);
    for(const [url,error] of cases){
      const res=await check({url,...approved});
      assert.equal(res.status,422);
      assert.deepEqual(await res.json(),{error});
    }
    const batch=await check({urls:[page,...cases.map(([url])=>url)],...approved});
    assert.deepEqual((await batch.json()).results,[{url:page},...cases.map(([,error])=>({error}))]);
    assert.equal((await check({urls:Array(101).fill(page)})).status,413);
  });
  await t.test('direct links need no approval and only the owner can supply an optional VK embed',async()=>{
    const source='https://m.vkvideo.ru/video-10_42';
    const canonical='https://vkvideo.ru/video-10_42';
    const body={url:source,player:'https://vkvideo.ru/video_ext.php?oid=-10&id=42'};
    const endpoint='/api/media/player';
    const ownerLogin=await send('/api/auth/login',{login:'fixture_0',password:f.passwords[0]});
    assert.equal(ownerLogin.status,200);
    const cookie=ownerLogin.headers.get('set-cookie').split(';')[0];
    const approve=payload=>send(endpoint,payload,cookie);
    assert.equal((await send(endpoint,body)).status,401);
    assert.equal((await send(endpoint,{...body,canControl:true,role:'creator'},session)).status,403);
    assert.equal((await send(endpoint,body,cookie,'https://other.invalid')).status,403);
    assert.equal((await approve({url:source})).status,422);
    for(const url of ['https://other.invalid/video-10_42','https://vkvideo.ru/video-10_21',embed])
      assert.equal((await approve({...body,url})).status,422);
    for(const player of [embed,'https://example.invalid/video_ext.php?oid=-10&id=42',embed+'&id=42','<iframe>'])
      assert.equal((await approve({...body,player})).status,422);
    assert.equal((await check(body)).status,200);
    assert.equal((await query('SELECT video_key FROM vk_source_reviews')).rows.length,0);
    assert.deepEqual(await (await approve(body)).json(),{url:canonical});
    assert.deepEqual(await (await approve(body)).json(),{url:canonical});
    const aliases=['https://m.vk.com/video-10_42','https://vk.com/video-10_42?from=post',
      'https://vkvideo.ru/video-10_42?t=1m','https://m.vkvideo.ru/video-10_42/?list=abc'];
    assert.deepEqual(await (await check({urls:aliases})).json(),{results:aliases.map(()=>({url:canonical}))});
    assert.equal((await check({url:'https://vk.com/video-11_42'})).status,200);
    assert.equal((await check({url:'https://vk.com/video-10_43'})).status,200);
    const {sourceReviews}=await import('../src/server/modules/playback/media.js');
    const {createRoomState}=await import('../src/server/realtime/room-state.js');
    const read=async()=>createRoomState().hydrateRoom({id:'restored',owner_id:owner,state:{media:{url:source}}},null,
      await sourceReviews(query,[canonical])).media.embed;
    const base='https://vkvideo.ru/video_ext.php?oid=-10&id=42';
    assert.equal(await read(),base+'&js_api=1');
    assert.equal((await approve({...body,player:base+'&hash=example&hd=2'})).status,200);
    await check({url:source});
    assert.equal((await approve({url:source,player:''})).status,422);
    assert.equal(await read(),base+'&hash=example&hd=2&js_api=1');
    assert.equal((await query('SELECT video_key FROM vk_source_reviews')).rows.length,1);
  });
  await t.test('two viewers, pause, stale heartbeat, restored playback and one verified finish',async t=>{
    const {confirmEnding}=await import('../src/server/modules/achievements/verification.js');
    const {calculate}=await import('../src/server/modules/achievements/store.js');
    const tracker=createWatchTracker();
    const id=randomUUID(),key=id.replaceAll('-','');
    const start=Math.floor(Date.now()/5000)*5000-30000;
    let now=start;
    t.mock.method(Date,'now',()=>now);
    const room={id:'vk-fixture',media:reviewSource(page).media,mediaId:key,playbackKey:key,
      playing:true,time:0,updated:start,title:'Test'};
    await query('INSERT INTO cinema_rooms(id,owner_id,guest_id) VALUES($1,$2,$3)',[room.id,owner,member]);
    const peers=[owner,member].map(id=>({id:randomUUID(),data:{auth:{id}}}));
    const beat=async(ms,position,mediaId=key)=>{
      now=start+ms;
      for(const peer of peers)await tracker.report(peer,room,{position,playing:true,mediaId});
    };
    for(let ms=0;ms<=10000;ms+=2500)await beat(ms,ms/1000);
    room.playing=false;
    await tracker.suspend(room);
    await beat(12500,10);
    await beat(15000,10);
    Object.assign(room,{playing:true,updated:start+20000,time:10});
    await beat(17500,10,'previous');
    tracker.forget(peers[1]);peers[1].id=randomUUID();
    for(let ms=20000;ms<=30000;ms+=2500)await beat(ms,ms/1000-10);
    await tracker.finish(room,true,20);
    const rows=async sql=>(await query(sql)).rows;
    assert.deepEqual(await rows('SELECT id,media_type,source_id,status FROM watch_sessions'),
      [{id,media_type:'vk',source_id:'-10_20',status:'completed'}]);
    assert.deepEqual((await rows('SELECT credited_seconds FROM watch_participants')).map(r=>Number(r.credited_seconds)),[20,20]);
    assert.equal((await rows('SELECT slot FROM shared_watch_intervals')).length,4);
    assert.equal((await rows('SELECT slot FROM watch_credits')).length,8);
    assert.equal((await rows('SELECT 1 FROM achievement_finishes')).length,0);
    await transaction(db=>confirmEnding(db,id,20));
    await transaction(db=>confirmEnding(db,id,20));
    assert.equal((await rows('SELECT 1 FROM achievement_finishes')).length,1);
    for(const user of [owner,member]){
      const {items}=await transaction(db=>calculate(db,user));
      assert.ok(items.find(item=>item.id==='first-frame').earnedAt);
    }

    await t.test('cached film in history and catalog keeps individual credits and ignores case duplicates',async()=>{
      const film={id:'tt1234567',title:'Пример',genres:['Драма'],runtime:85,year:2024,overview:'Описание на русском.'};
      await query("UPDATE watch_sessions SET history_title='Example',history_release_year=2025 WHERE id=$1",[id]);
      await query("INSERT INTO film_metadata_cache(title,release_year,metadata) VALUES ('Example',2025,$1),('example',2025,$1)",[JSON.stringify(film)]);
      const {withHistoryCovers}=await import('../src/server/modules/covers/index.js');
      const [entry]=await withHistoryCovers([{movie_title:'Example',release_year:2025,credited_seconds:20,status:'completed',poster_key:'posters/demo.webp'}]);
      assert.equal(entry.film.overview,film.overview);
      assert.equal(entry.release_year,2024);
      assert.equal(entry.credited_seconds,20);
      for(const path of ['/api/film-details','/api/film-watch']){
        const url=origin+path+'?title=Example&year=2024';
        assert.equal((await fetch(url)).status,401);
        const response=await fetch(url,{headers:{Cookie:session}});
        assert.equal(response.status,200);
        const data=await response.json();
        if(data.watch)assert.deepEqual(data.watch,{status:'completed',seconds:20});
        else assert.equal(data.film.overview,film.overview);
      }
      assert.equal((await rows('SELECT 1 FROM achievement_finishes')).length,1);
      assert.equal((await rows('SELECT slot FROM watch_credits')).length,8);
    });
  });
});
