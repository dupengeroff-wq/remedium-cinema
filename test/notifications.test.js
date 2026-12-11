import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {io} from 'socket.io-client';
import {notificationFixture} from './notification-fixture.js';

const base='/api/notifications';
const hash=value=>createHash('sha256').update(value).digest('hex');

test('migration seeds the actionable inbox and preserves the source rows',async t=>{
  const dialog=randomUUID(),invite='qa-legacy-invite';
  const fixture=await notificationFixture({preMigration:async({db,alice,bob,eve})=>{
    await db.query("INSERT INTO friendships(user_a_id,user_b_id,requester_id,status) VALUES(least($1::uuid,$2),greatest($1,$2),$1,'pending')",[alice,eve]);
    await db.query("INSERT INTO user_achievements(user_id,achievement_id,earned_at,notified_at) VALUES($1,'first-frame','2026-01-02T00:00:00Z',NULL),($1,'closer','2026-01-03T00:00:00Z','2026-01-04T00:00:00Z')",[bob]);
    await db.query('INSERT INTO conversations(id,user_a_id,user_b_id) VALUES($1,least($2::uuid,$3),greatest($2,$3))',[dialog,alice,bob]);
    await db.query('INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3)',[dialog,alice,bob]);
    await db.query("INSERT INTO direct_messages(conversation_id,sender_id,client_id,body) VALUES($1,$2,$3,'old read'),($1,$2,$4,'unread')",[dialog,alice,randomUUID(),randomUUID()]);
    await db.query('UPDATE conversation_members SET last_read_id=1 WHERE conversation_id=$1 AND user_id=$2',[dialog,bob]);
    await db.query("INSERT INTO cinema_rooms(id,owner_id,invite_hash,invite_for,invite_expires_at,state) VALUES('qa-room',$1,$2,$3,now()+interval '1 hour','{\"title\":\"Фильм QA\"}')",[alice,hash(invite),bob]);
    await db.query("INSERT INTO direct_messages(conversation_id,sender_id,client_id,body,room_id,invite_code) VALUES($1,$2,$3,'invite','qa-room',$4),($1,$2,$5,'old invite','qa-room','expired')",[dialog,alice,randomUUID(),invite,randomUUID()]);
  }});
  t.after(fixture.close);
  const {db,bob,eve}=fixture;
  const {rows}=await db.query('SELECT recipient_id,kind,source_key,created_at,metadata FROM notifications ORDER BY kind');
  assert.deepEqual(rows.map(row=>[row.recipient_id,row.kind,row.source_key]),
    [[bob,'achievement','first-frame'],[eve,'friend_request',rows[1].source_key],[bob,'invite','3'],[bob,'message','2']]);
  assert.equal(new Date(rows[0].created_at).toISOString(),'2026-01-02T00:00:00.000Z');
  assert.deepEqual(rows[2].metadata,{film:'Фильм QA'});
  assert.equal((await db.query('SELECT count(*)::int AS n FROM direct_messages')).rows[0].n,4);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM user_achievements')).rows[0].n,2);
  assert.equal(Number((await db.query('SELECT last_read_id FROM conversation_members WHERE user_id=$1',[bob])).rows[0].last_read_id),1);
});

test('notifications over authenticated HTTP and real Socket.IO, with independent devices and durable reads',{timeout:90000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const [a,b,b2,e,owner]=await Promise.all([f.alice,f.bob,f.bob,f.eve,f.owner].map(f.session));
  let app=await f.start();
  async function req(path,user,{method='GET',body,status=200,origin=app.origin}={}) {
    const res=await fetch(app.origin+path,{method,headers:{Origin:origin,Cookie:user?.cookie||'',
      ...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
    const result=await res.json();
    assert.equal(res.status,status,JSON.stringify({path,result}));
    return result;
  }
  const get=(user,path='')=>req(base+path,user);
  const post=(path,user,body={},status=200)=>req(base+path,user,{method:'POST',body:{...body,accountId:user.id},status});
  async function connect(account,overrides={}) {
    const socket=io(app.origin,{transports:['websocket'],reconnection:false,forceNew:true,
      extraHeaders:{Cookie:account.cookie,Origin:app.origin},auth:{accountId:account.id,...overrides}});
    t.after(()=>socket.disconnect());
    const [result]=await Promise.race([once(socket,'connect').then(()=>['ok']),once(socket,'connect_error')]);
    return [socket,result];
  }
  const [s1]=await connect(b),[s2]=await connect(b2),[unrelated]=await connect(e);
  const [,refused]=await connect(e,{accountId:b.id});
  assert.match(refused.message,/Аккаунт/);
  const counts={one:0,two:0,unrelated:0};
  for(const [socket,key] of [[s1,'one'],[s2,'two'],[unrelated,'unrelated']])socket.on('notifications-changed',()=>counts[key]++);
  async function until(fn){
    for(let i=0;i<80;i++){if(await fn())return;await delay(30);}
    assert.fail('Socket update not received');
  }
  await req(base,null,{status:401});
  await req(base+'?limit=999',a,{status:400});
  await req(base+'?before=invalid',a,{status:400});
  await req(base+'?view=wrong',a,{status:400});
  assert.equal((await get(a)).items.length,0);

  await req('/api/friends/'+b.id,a,{method:'POST'});
  await req('/api/friends/'+b.id,a,{method:'POST'});
  const request=(await get(b)).items[0];
  assert.equal(request.kind,'friend_request');
  assert.equal(request.href,'/friends?tab=requests');
  assert.equal((await get(b2)).unread,1);
  await post('/'+request.id+'/read',e,{},404);
  await req(base+'/'+request.id+'/read',b,{method:'POST',origin:'https://example.invalid',body:{accountId:b.id},status:403});
  await req('/api/friends/'+a.id,b,{method:'PATCH',body:{action:'accept'}});
  assert.equal((await get(a)).items[0].href,'/profile/'+b.id);
  assert.equal((await get(b)).items[0].description,'Заявка принята.');
  await post('/'+request.id+'/read',b);
  assert.equal((await get(b2)).unread,0);

  const dialog=(await req('/api/dialogs',a,{method:'POST',body:{userId:b.id}})).id;
  const messages='/api/dialogs/'+dialog;
  const send=(clientId=randomUUID())=>req(messages+'/messages',a,{method:'POST',body:{clientId,body:'<script>private</script>'},status:201});
  const clientId=randomUUID();
  await Promise.all([send(clientId),send(clientId),send()]);
  const group=(await get(b)).items[0];
  assert.equal(group.kind,'message');
  assert.equal(group.count,2);
  assert.equal(group.href,'/messages/'+dialog);
  assert(!JSON.stringify(await get(b)).includes('private'));
  assert.equal((await get(b,'/unread')).unread,1);
  const seen=(await get(b)).through;
  const [newMessage]=await Promise.all([send(),post('/read-all',b,{through:seen})]);
  assert.equal((await get(b2)).items[0].count,1);
  const latest=(await get(b)).items[0];
  await post('/'+latest.id+'/read',b);
  assert.equal((await req('/api/dialogs/unread',b)).unread,3);
  const afterRead=await send();
  await req(messages+'/read',b,{method:'POST',body:{through:afterRead.message.id}});
  assert.equal((await req('/api/dialogs/unread',b)).unread,0);
  assert.equal((await get(b)).unread,0);
  assert.notEqual(newMessage.message.id,afterRead.message.id);

  const inviteId=randomUUID();
  const invitations='/api/friends/'+b.id+'/invite';
  const invite=(await req(invitations,a,{method:'POST',body:{clientId:inviteId},status:201})).message;
  assert.equal((await req(invitations,a,{method:'POST',body:{clientId:inviteId},status:201})).message.id,invite.id);
  const invited=(await get(b)).items[0];
  assert.equal(invited.kind,'invite');
  assert.equal(invited.href,'/messages/'+dialog);
  assert(!JSON.stringify(invited).includes(invite.invite.code));
  await f.db.query("UPDATE cinema_rooms SET invite_expires_at=now()-interval '1 minute' WHERE id=$1",[invite.invite.room]);
  assert.match((await get(b)).items[0].description,/истёк/);

  await f.db.query("INSERT INTO user_achievements(user_id,achievement_id) VALUES($1,'first-frame') ON CONFLICT DO NOTHING",[b.id]);
  assert.equal((await get(b)).items.find(item=>item.kind==='achievement').title,'Первый кадр');
  const prepared=await req('/api/achievements/notifications/prepare',b,{method:'POST',body:{accountId:b.id,token:randomUUID()}});
  assert(prepared.pending>=1);

  const body={confirm:true,password:f.password,recipient:b.id,kind:'theme',key:randomUUID(),title:'<b>Новая тема</b>',description:'Коралина'};
  await post('/system',e,body,403);
  const previousSignals=counts.two;
  await post('/system',owner,body);
  await post('/system',owner,body);
  await until(()=>counts.two>previousSignals && counts.one>0);
  assert.equal(counts.unrelated,0);
  const all=await get(b);
  assert.equal(all.items.filter(item=>item.kind==='system').length,1);
  assert.equal(all.items.find(item=>item.kind==='system').href,undefined);
  assert.equal((await get(e)).items.length,0);

  assert.equal((await get(b,'/settings')).settings.updates,true);
  await req(base+'/settings',b,{method:'PATCH',body:{accountId:b.id,settings:{updates:false}}});
  assert.equal((await get(b2,'/settings')).settings.updates,false);
  assert.equal((await get(b2,'?view=unread')).items.some(item=>item.kind==='system'),false);
  assert.equal((await get(b2)).items.some(item=>item.kind==='system'),true);
  await req(base+'/settings',b,{method:'PATCH',body:{accountId:b.id,settings:{technical:false}},status:400});
  await req(base+'/settings',b,{method:'PATCH',body:{accountId:e.id,settings:{updates:true}},status:409});

  await f.db.query(`INSERT INTO notifications(recipient_id,kind,category,source_key,created_at,metadata)
    SELECT $1,'system','updates','qa-'||i,now()-interval '30 days','{"title":"QA history","description":"fixture"}' FROM generate_series(1,90) i`,[b.id]);
  let cursor='',pages=0;
  const ids=new Set();
  do {
    const page=await get(b2,'?limit=13'+(cursor?'&before='+cursor:''));
    assert(page.items.length<=13);
    for(const item of page.items){assert(!ids.has(item.id));ids.add(item.id);}
    cursor=page.next;pages++;
    assert(pages<20);
  } while(cursor);
  assert(ids.size>=94);

  await app.stop();
  s1.disconnect();s2.disconnect();
  app=await f.start();
  assert.equal((await get(b)).items.some(item=>item.kind==='system'),true);
  assert.equal((await get(b2,'/settings')).settings.updates,false);
  await req('/api/auth/logout',b,{method:'POST'});
  await req(base,b,{status:401});
  assert((await get(b2)).items.length);
});
