import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {generateRequestDetails,generateVAPIDKeys} from 'web-push';
import {notificationFixture} from './notification-fixture.js';
import {publicDestination,pushEndpoint,subscriptionKeys,pushConfiguration} from '../src/server/modules/push/transport.js';
import {pushRoute,pushCopy} from '../src/server/modules/push/index.js';

function device(label){
  const key=createECDH('prime256v1');key.generateKeys();
  return {endpoint:'https://fcm.googleapis.com/fcm/send/qa-'+label,expirationTime:null,
    keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
}
test('push validates provider, destination and subscription keys, with fixed same-origin routes',()=>{
  assert(pushEndpoint(device('phone').endpoint));
  assert(pushEndpoint('https://web.push.apple.com/QaFixture'));
  assert(pushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/fixture'));
  for(const endpoint of ['http://fcm.googleapis.com/fcm/send/qa-phone','https://fixture.invalid/token',
    'https://localhost/token','https://127.0.0.1/token','https://[::1]/token',
    'https://push.apple.com.fixture.invalid/token','https://fcm.googleapis.com:444/token',
    'https://fcm.googleapis.com/token#fragment','https://wrong@fcm.googleapis.com/token']){
    assert.equal(pushEndpoint(endpoint),null,endpoint);
  }
  for(const ip of ['127.0.0.1','169.254.169.254','10.20.30.40','192.168.10.1','100.64.0.1'])assert.equal(publicDestination(ip,4),false);
  for(const ip of ['::1','::ffff:127.0.0.1','fc00::1','fe80::1','2001:db8::1'])assert.equal(publicDestination(ip,6),false);
  assert(publicDestination('8.8.8.8',4));assert(publicDestination('2606:4700::1111',6));
  assert(subscriptionKeys(device('phone').keys));
  assert.equal(subscriptionKeys({p256dh:Buffer.alloc(65,4).toString('base64url'),auth:Buffer.alloc(16).toString('base64url')}),false);
  assert.equal(pushConfiguration({REMEDIUM_VAPID_PUBLIC:'wrong'}),null);
  assert.equal(pushRoute({kind:'message',message_exists:true,conversation_id:'//fixture.invalid'}),'/messages');
  assert.equal(pushRoute({kind:'system',url:'https://fixture.invalid'}),'/?notifications=1');
  const payload=JSON.stringify({id:randomUUID()});
  const encrypted=generateRequestDetails(device('crypto'),payload,{vapidDetails:{
    ...generateVAPIDKeys(),subject:'https://fixture.invalid/'
  },TTL:900});
  assert.equal(encrypted.headers['Content-Encoding'],'aes128gcm');
  assert.match(encrypted.headers.Authorization,/^vapid /i);
  assert(!encrypted.body.includes(payload));

});

test('native notification source, session-bound Web Push, retries, expiry and device/account isolation',{timeout:105000},async t=>{
  const f=await notificationFixture({preMigration:async({db,alice})=>{
    await db.query("INSERT INTO user_achievements(user_id,achievement_id) VALUES($1,'first-frame')",[alice]);
  }});
  const dir=await mkdtemp(join(tmpdir(),'rc-web-push-'));
  t.after(async()=>{try{await f.close();}finally{await rm(dir,{recursive:true,force:true});}});
  const file=join(dir,'received.jsonl');
  const keys=generateVAPIDKeys();
  const options={preload:fileURLToPath(new URL('./push-transport-fixture.js',import.meta.url)),env:{
    REMEDIUM_TEST_PUSH_LOG:file,REMEDIUM_VAPID_PUBLIC:keys.publicKey,
    REMEDIUM_VAPID_PRIVATE:keys.privateKey,REMEDIUM_VAPID_SUBJECT:'https://fixture.invalid/'
  }};
  let app=await f.start(undefined,undefined,options);
  const a=await f.session(f.alice),a2=await f.session(f.alice),b=await f.session(f.bob),o=await f.session(f.owner);
  const one=device('one'),two=device('two'),gone=device('gone'),busy=device('retry');
  async function req(path,user,{method='GET',body,status=200,origin=app.origin}={}){
    const res=await fetch(app.origin+path,{method,headers:{Origin:origin,Cookie:user?.cookie||'',
      ...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
    const result=await res.json();
    assert.equal(res.status,status,JSON.stringify({path,result}));
    return result;
  }
  const push='/api/push';
  const mutation=(path,user,body,status=200,method='POST')=>req(push+path,user,{method,status,body:{...body,accountId:user.id}});
  const subscribe=(u,subscription,status)=>mutation('/subscribe',u,{subscription},status);
  async function until(fn){
    for(let i=0;i<140;i++){const value=await fn();if(value)return value;await delay(200);}
    assert.fail('Timed out waiting for a delivery state');
  }
  const receiver=async()=>JSON.parse('['+(await readFile(file,'utf8').catch(()=>'' )).trim().split('\n').filter(Boolean).join(',')+']');
  const jobs=async()=>Number((await f.db.query('SELECT count(*) AS n FROM push_deliveries')).rows[0].n);
  const system=(recipient,key=randomUUID())=>req('/api/notifications/system',o,{method:'POST',
    body:{confirm:true,password:f.password,accountId:o.id,recipient,kind:'feature',key,title:'Тестовая новость',description:'QA'}});
  const fast=()=>f.db.query("UPDATE push_deliveries SET due_at=now() WHERE finished_at IS NULL");
  const sessionClose=u=>req('/api/auth/logout',u,{method:'POST'});

  await req(push+'/capability',null,{status:401});
  assert.equal((await req(push+'/capability',a)).available,true);
  await req(push+'/settings',null,{status:401});
  assert.equal((await req(push+'/settings',a)).publicKey,keys.publicKey);
  assert.equal((await req(push+'/settings',a)).settings.messagePreview,false);
  await subscribe(a,one);
  await subscribe(a2,two);
  await subscribe(a,one);
  await subscribe(b,one,409);
  await subscribe(a,{...one,endpoint:'https://fixture.invalid/qa'},400);
  await req(push+'/unsubscribe',a,{method:'POST',origin:'https://fixture.invalid',status:403,body:{accountId:a.id}});
  assert.equal(await jobs(),0);
  const key=randomUUID();
  await Promise.all([system(a.id,key),system(a.id,key)]);
  assert.equal(await jobs(),2);
  await fast();
  const received=await until(async()=>{const entries=await receiver();return entries.length===2&&entries;});
  assert.deepEqual(received.map(x=>x.device).sort(),['qa-one','qa-two']);
  const first=received.find(x=>x.device==='qa-one').id;
  const delivery=await req(push+'/deliver/'+first,a);
  assert.equal(delivery.title,'✨ Важное уведомление');
  assert.equal(delivery.body,'Для тебя появилась новая информация.');
  assert.equal(delivery.path,'/?notifications=1');
  assert.equal(delivery.show,true);
  await req(push+'/deliver/'+first,a2,{status:404});
  await req(push+'/deliver/'+first,b,{status:404});
  await mutation('/settings',a,{settings:{updates:false}},200,'PATCH');
  await system(a.id);
  assert.equal(await jobs(),2);
  await mutation('/settings',a,{settings:{updates:true}},200,'PATCH');

  await sessionClose(a);
  await req(push+'/deliver/'+first,a,{status:401});
  await subscribe(b,one);
  await req(push+'/deliver/'+first,b,{status:404});
  assert.equal((await req(push+'/settings',a2)).enabled,true);
  await mutation('/unsubscribe',b,{endpoint:one.endpoint});
  assert.equal((await req(push+'/settings',a2)).enabled,true);

  await subscribe(b,gone);
  await subscribe(b,busy);
  await system(b.id);
  await fast();
  await until(async()=>{
    const {rows}=await f.db.query(`SELECT p.endpoint,p.disabled_at,j.attempts,j.finished_at,j.lease
      FROM push_deliveries j JOIN push_subscriptions p ON p.id=j.subscription_id WHERE p.user_id=$1`,[b.id]);
    return rows.some(row=>row.endpoint===gone.endpoint&&row.disabled_at&&row.finished_at)&&
      rows.some(row=>row.endpoint===busy.endpoint&&row.attempts===1&&!row.finished_at&&!row.lease);
  });
  await app.stop();
  await f.db.query("UPDATE push_deliveries SET attempts=3,due_at=now() WHERE finished_at IS NULL");
  app=await f.start(undefined,undefined,options);
  await until(async()=>{
    const {rows:[row]}=await f.db.query(`SELECT j.attempts,j.finished_at FROM push_deliveries j
      JOIN push_subscriptions p ON p.id=j.subscription_id WHERE p.endpoint=$1`,[busy.endpoint]);
    return row?.attempts===4&&row.finished_at;
  });
  await req(push+'/deliver/'+first,b,{status:404});
  await req('/api/auth/register',a2,{method:'POST',status:403,body:{login:'qa_switch'}});
  await req('/api/auth/login',a2,{method:'POST',body:{login:'qa_owner',password:f.password}});
  assert.equal((await req(push+'/settings',a2)).enabled,false);
  await subscribe(a2,two,401);
  const before=await jobs();
  await system(a2.id);
  assert.equal(await jobs(),before);
  await f.db.query("UPDATE auth_sessions SET expires_at=now()-interval '1 second' WHERE user_id=$1",[a2.id]);
  await req(push+'/settings',a2,{status:401});
  const fresh=await f.session(f.alice);
  await subscribe(fresh,device('fresh'));
  await req('/api/friends/'+b.id,fresh,{method:'POST'});
  await req('/api/friends/'+fresh.id,b,{method:'PATCH',body:{action:'accept'}});
  const dialog=(await req('/api/dialogs',fresh,{method:'POST',body:{userId:b.id}})).id;
  const message={clientId:randomUUID(),body:'Приватный текст для теста'};
  for(let i=0;i<2;i++)await req('/api/dialogs/'+dialog+'/messages',fresh,{method:'POST',status:201,body:message});
  await req('/api/friends/'+b.id+'/invite',fresh,{method:'POST',status:201,body:{clientId:randomUUID()}});
  await f.db.query("INSERT INTO user_achievements(user_id,achievement_id) VALUES($1,'first-frame')",[b.id]);
  const {rows:[messageJob]}=await f.db.query(`SELECT p.id FROM push_deliveries p JOIN notifications n ON n.id=p.notification_id WHERE n.kind='message' AND n.recipient_id=$1`,[b.id]);
  const hidden=await req(push+'/deliver/'+messageJob.id,b);
  assert.equal(hidden.title,'Новое сообщение');
  await mutation('/settings',b,{settings:{messagePreview:true}},200,'PATCH');
  const preview=await req(push+'/deliver/'+messageJob.id,b);
  assert.equal(preview.title,'Алиса');
  assert.equal(preview.body,message.body);
  assert.equal(preview.compact,false);
  await mutation('/settings',b,{settings:{compactPush:true}},200,'PATCH');
  assert.equal((await req(push+'/deliver/'+messageJob.id,b)).compact,false);
  await mutation('/settings',b,{settings:{compactPush:false}},200,'PATCH');
  assert.equal((await req(push+'/deliver/'+messageJob.id,b)).compact,false);
  await req(push+'/deliver/'+messageJob.id,fresh,{status:404});
  await mutation('/settings',b,{settings:{messagePreview:false}},200,'PATCH');
  assert.equal((await req(push+'/deliver/'+messageJob.id,b)).title,'Новое сообщение');
  const {rows}=await f.db.query(`SELECT n.kind,count(*)::int AS total FROM push_deliveries p
    JOIN notifications n ON n.id=p.notification_id WHERE n.kind<>'system' GROUP BY n.kind`);
  assert.deepEqual(Object.fromEntries(rows.map(row=>[row.kind,row.total])),
    {friend_request:1,friend_accepted:1,message:1,invite:1,achievement:1});

});

test('seven push variants use public copy and the release has a fixed updates route',()=>{
  const kinds=['message','friend_request','friend_accepted','invite','achievement','system','system'];
  const icons=['Новое сообщение','👤','🤝','🍿','🏆','✨','✨'];
  const copies=kinds.map((kind,i)=>pushCopy({kind,source_key:i===6?'release:1.0.0':'other',nickname:'PRIVATE',metadata:{title:'PRIVATE'},body:'PRIVATE'}));
  assert.equal(new Set(copies.map(c=>c.title)).size,7);
  copies.forEach((c,i)=>{assert(c.title.startsWith(icons[i]));assert(c.body);assert(!JSON.stringify(c).includes('PRIVATE'));});
  assert.equal(copies[6].title,'✨ Что нового · 1.0.0');
  assert.equal(pushRoute({kind:'system',source_key:'release:1.0.0'}),'/?updates=1');
  assert.equal(pushCopy({kind:'constructor'}),null);
});

test('approved notification style, names only with opt-in, all achievements use trophy',()=>{
  const row={kind:'friend_request',show:true,incoming:true,sender_name:'Ева'};
  assert.deepEqual(pushCopy(row),{title:'👤 Заявка в друзья',body:'Тебя хотят добавить в друзья.'});
  assert.deepEqual(pushCopy({...row,event_preview:true}),{title:'👤 Заявка в друзья',body:'Ева хочет добавить тебя в друзья.'});
  assert.equal(pushCopy({...row,kind:'invite',message_exists:true,event_preview:true}).title,'🍿 Приглашение в кинозал');
  assert.equal(pushCopy({kind:'achievement',source_key:'first-frame'}).body,'Ты получил достижение «Первый кадр»!');
  assert.equal(pushCopy({kind:'achievement',source_key:'unknown'}).title,'🏆 Новое достижение');
  assert.equal(pushCopy({kind:'system',source_key:'release:1.2.0'}).title,'✨ Что нового · 1.2.0');
});
