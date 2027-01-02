import test from 'node:test';
import assert from 'node:assert/strict';
import {notificationFixture} from './notification-fixture.js';
import {releases,releaseKey,releaseFor} from '../src/server/modules/notifications/releases.js';

test('release catalog has unique descending immutable version identifiers and public content',()=>{
  assert(releases.length>0);
  assert.equal(new Set(releases.map(r=>r.version)).size,releases.length);
  const versions=releases.map(r=>r.version);
  assert.deepEqual(versions,[...versions].sort((a,b)=>b.localeCompare(a,'en',{numeric:true})));
  for(const r of releases){
    assert.match(r.version,/^\d+\.\d+\.\d+$/);
    assert.match(r.date,/^\d{4}-\d{2}-\d{2}$/);
    assert(r.title&&r.summary);
    assert(Buffer.byteLength(JSON.stringify({title:'Что нового · '+r.version,description:r.summary,releaseVersion:r.version,push:true}))<2048);
    assert.equal(releaseFor(releaseKey(r.version)),r);
    for(const entry of [...r.features,...r.improvements]){
      assert(entry.title&&entry.description);
      assert(!entry.demo||['winter','chat','pause','recovery','push-style','private','opening','caption','wallet','history','sidebar','rsvp','player-actions'].includes(entry.demo));
    }
  }
  assert.equal(releaseFor('control:unrelated'),undefined);
});

test('release notifications reach all four accounts, respect read state and preferences and survive restart',{timeout:90000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const users=await Promise.all([f.owner,f.alice,f.bob,f.eve].map(f.session));
  // A subscribed device receives exactly one release delivery; another opted out.
  for(const user of users.slice(0,2))await f.db.query(`INSERT INTO push_subscriptions(user_id,session_id,endpoint,p256dh,auth_key)
    SELECT user_id,id,$2,$3,$4 FROM auth_sessions WHERE user_id=$1`,[user.id,'https://fcm.googleapis.com/fcm/send/qa-release-'+user.id,'A'.repeat(87),'B'.repeat(22)]);
  await f.db.query("INSERT INTO push_preferences(user_id,settings) VALUES($1,'{\"updates\":false}')",[users[1].id]);
  const options={env:{REMEDIUM_TEST_RELEASE_NOTICES:'1'}};
  let app=await f.start(undefined,undefined,options);
  const base='/api/notifications';
  async function req(path,user,method='GET',body,status=200){
    const res=await fetch(app.origin+base+path,{method,headers:{Origin:app.origin,Cookie:user?.cookie||'',
      ...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
    assert.equal(res.status,status);
    return res.json();
  }
  // A full release history can span multiple 20-item notification pages.
  async function releaseItems(user){
    const items=[];
    let path='';
    do{
      const page=await req(path,user);
      assert.equal(page.items.length,Math.min(20,releases.length-items.length));
      items.push(...page.items);
      if(page.next===null)break;
      assert.ok(page.next && items.length<releases.length);
      path='?before='+encodeURIComponent(page.next);
    }while(true);
    assert.deepEqual(items.map(i=>i.releaseVersion).sort(),releases.map(r=>r.version).sort());
    return items;
  }
  await req('/releases',null,'GET',undefined,401);
  for(const user of users){
    const history=await req('/releases',user);
    assert.equal(history.accountId,user.id);
    assert.deepEqual(history.releases,releases);
    const first=await req('/unread',user);
    assert.equal(first.unread,releases.length);
    const items=await releaseItems(user);
    assert.equal(new Set(items.map(i=>i.id)).size,releases.length);
    assert(items.every(i=>i.kind==='system'&&i.title.startsWith('Что нового')));
  }
  const [a,b]=users;
  const [page1,page2]=await Promise.all([req('',a),req('',a)]);
  assert.deepEqual(page1.items.map(i=>i.id),page2.items.map(i=>i.id));
  const id=page1.items[0].id;
  await req('/'+id+'/read',b,'POST',{accountId:b.id},404);
  await req('/'+id+'/read',a,'POST',{accountId:a.id});
  assert.equal((await req('/unread',a)).unread,releases.length-1);
  assert.equal((await req('/unread',b)).unread,releases.length);
  await req('/settings',b,'PATCH',{accountId:b.id,settings:{updates:false}});
  assert.equal((await req('/unread',b)).unread,0);
  await releaseItems(b);
  assert.equal(Number((await f.db.query("SELECT count(*) AS n FROM notifications WHERE source_key LIKE 'release:%'")).rows[0].n),4*releases.length);
  assert.equal(Number((await f.db.query('SELECT count(*) AS n FROM push_deliveries')).rows[0].n),releases.length);
  await app.stop();
  app=await f.start(undefined,undefined,options);
  assert.equal((await req('/unread',a)).unread,releases.length-1);
  assert.equal((await req('/unread',b)).unread,0);
});
