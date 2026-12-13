import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {generateVAPIDKeys} from 'web-push';
import {notificationFixture} from './notification-fixture.js';
import {mainHead} from '../src/server/modules/control/external.js';
import {event,diagnosticRows} from '../src/server/modules/control/diagnostics.js';

test('control diagnostics reject raw data and GitHub failures never imply a release',async()=>{
  const canary='private-message-and-cookie';
  event(canary);event('database',canary);
  assert(!JSON.stringify(diagnosticRows()).includes(canary));
  assert.equal(await mainHead(async()=>{throw Error(canary);}),null);
  assert.equal(await mainHead(async()=>new Response(canary)),null);
  assert.equal(await mainHead(async(url,options)=>{
    assert.equal(options.redirect,'error');assert.equal(new URL(url).hostname,'api.github.com');
    return new Response('f'.repeat(40));
  }),'f'.repeat(40));
});

test('owner isolation, session expiry, audit, preview binding and transactional delivery',{timeout:120000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const {db,password}=f;
  const o=await f.session(f.owner),a=await f.session(f.alice),other=await f.session(f.owner);
  let app=await f.start();
  async function send(path,user=o,body,options={}){
    const headers={Origin:app.origin,Cookie:user?.cookie||'','Content-Type':'application/json',...options.headers};
    const r=await fetch(app.origin+path,{method:options.method||(body?'POST':'GET'),headers,body:body&&JSON.stringify(body)});
    assert.match(r.headers.get('cache-control')||'',/no-store/);
    const data=r.headers.get('content-type')?.includes('application/json')?await r.json():await r.text();
    return {status:r.status,data};
  }
  async function api(path,body,status=200,user=o,options){
    const result=await send('/api/admin/'+path,user,body,options);
    assert.equal(result.status,status,path+' '+JSON.stringify(result.data).slice(0,200));
    return result.data;
  }
  await db.query("UPDATE users SET nickname='Remedium' WHERE id=$1",[a.id]);
  for(const path of ['/admin','/admin/control.js','/api/admin/overview','/api/admin/users','/api/admin/audit','/api/admin/announcements']){
    assert.equal((await send(path,null)).status,401);
    assert.equal((await send(path,a,undefined,{headers:{'X-Role':'creator','X-Public-Id':'001'}})).status,403);
  }
  assert.equal((await send('/admin')).status,200);
  assert.equal((await send('/api/auth/me')).data.user.canControl,true);
  assert.equal((await send('/api/auth/me',a)).data.user.canControl,undefined);
  assert.equal((await api('overview')).compatible,true);
  assert.equal((await api('database')).migrations.at(-1).name,'025_remove_zero_two_white_theme.sql');
  assert.deepEqual(await api('backups'),{});
  assert.equal((await api('users?q='+encodeURIComponent("' OR 1=1 --"))).items.length,0);
  await api('users?sort=1%3BDELETE',undefined,400);
  const list=JSON.stringify(await api('users'));
  assert(!list.includes(f.owner)&&!list.includes('password')&&!list.includes('cookie'));
  await api('users/block',{id:o.id},404);
  await api('audit',{},404,o,{method:'DELETE'});
  const draft={id:randomUUID(),title:'<img src=x onerror=alert(1)>',description:'Новая тема',kind:'theme',href:'/profile',push:false,audience:'all'};
  const proof={password,confirm:true};
  await api('drafts',draft,403,a);
  await api('drafts',draft,403,o,{headers:{Origin:'https://invalid.example'}});
  for(const href of ['//evil.invalid','http://127.0.0.1','/admin','javascript:alert(1)'])await api('drafts',{...draft,href},400);
  await api('drafts',draft);await api('drafts',draft);
  await api('drafts',{...draft,title:'Подмена'},409);
  await api('preview',{id:randomUUID()},404);
  const p=await api('preview',draft);
  assert.equal(p.recipients,4);
  await api('publish',{...p,...proof},403,a);
  await api('publish',{...p,password},400);
  await api('publish',{...p,...proof,password:'incorrect-password'},403);
  await api('publish',{...p,...proof},409,other);
  await api('publish',{...p,...proof,expires:0},409);
  const jobs=async()=>Number((await db.query('SELECT count(*) AS n FROM push_deliveries')).rows[0].n);
  const count=async()=>Number((await db.query("SELECT count(*) AS n FROM notifications WHERE kind='system'")).rows[0].n);
  assert.equal(await count(),0);
  await db.query(`INSERT INTO push_subscriptions(user_id,session_id,endpoint,p256dh,auth_key)
    SELECT user_id,id,'https://invalid.example/'||id,repeat('A',87),repeat('A',22) FROM auth_sessions WHERE user_id IN ($1,$2)`,[a.id,o.id]);
  const sent=await Promise.all([1,2].map(()=>send('/api/admin/publish',o,{...p,...proof})));
  assert.deepEqual(sent.map(r=>r.status).sort(),[200,409]);
  assert.equal(await count(),4);assert.equal(await jobs(),0);
  assert.equal((await send('/api/notifications',a)).data.items.find(n=>n.kind==='system').href,'/profile');
  const push={...draft,id:randomUUID(),push:true,kind:'maintenance'};
  await api('drafts',push);await api('preview',push,409);
  await app.stop();
  const keys=generateVAPIDKeys();
  app=await f.start(undefined,undefined,{env:{REMEDIUM_VAPID_PUBLIC:keys.publicKey,REMEDIUM_VAPID_PRIVATE:keys.privateKey,REMEDIUM_VAPID_SUBJECT:'https://example.invalid/'}});
  const old=await api('preview',push);
  assert.equal(old.devices,3);
  await db.query("INSERT INTO push_preferences VALUES($1,'{\"updates\":false}')",[o.id]);
  await api('publish',{...old,...proof},409);
  assert.equal(await count(),4);
  const fresh=await api('preview',push);
  assert.equal(fresh.devices,1);
  assert.equal((await api('publish',{...fresh,...proof})).queued,1);
  assert.equal(await jobs(),1);
  await db.exec("UPDATE push_deliveries SET outcome='accepted',finished_at=now(); DELETE FROM push_deliveries;");
  await assert.rejects(db.exec("UPDATE control_announcements SET title='changed' WHERE sent_at IS NOT NULL"));
  const history=await api('announcements');
  assert.equal(history.items.find(x=>x.id===push.id).accepted,1);
  const log=await api('audit');
  assert(log.items.some(x=>x.action==='publish'&&x.result==='ok'));
  assert(!JSON.stringify(log).includes(password));
  await assert.rejects(db.exec("UPDATE control_audit SET result='ok'"));
  await assert.rejects(db.exec('TRUNCATE control_audit'));
  await db.exec('ALTER TABLE control_owner RENAME TO unavailable_owner');
  try{
    const failure=await api('overview',undefined,503);
    assert.deepEqual(Object.keys(failure),['error']);
    assert(!failure.error.includes('control_owner'));
  }finally{await db.exec('ALTER TABLE unavailable_owner RENAME TO control_owner');}
  assert.equal((await send('/api/auth/logout',other,{})).status,200);
  await api('session',undefined,401,other);
  await db.query('UPDATE auth_sessions SET expires_at=now() WHERE user_id=$1',[o.id]);
  await api('audit',undefined,401);
});
