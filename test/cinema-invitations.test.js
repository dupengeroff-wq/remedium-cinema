import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import https from 'node:https';
import {Readable} from 'node:stream';
import {readFile} from 'node:fs/promises';
import {notificationFixture} from './notification-fixture.js';
import {publicAddress,poster} from '../src/server/modules/invitations/posters.js';

test('poster import rejects reserved networks, oversized or non-image content',async()=>{
  for(const ip of ['0.0.0.0','10.2.3.4','127.0.0.1','169.254.169.254','192.168.10.10','198.18.1.1','100.64.0.1','224.1.2.3'])
    assert.equal(publicAddress(ip),false);
  assert(publicAddress('8.8.8.8'));
  for(const source of ['http://example.org/a.jpg','file:///tmp/cover','https://127.0.0.1/a','posters/../a.webp','https://x:y@example.org/'])
    await assert.rejects(poster({source}));
  await assert.rejects(poster({image:Buffer.from('<svg/>').toString('base64')}));
  await assert.rejects(poster({image:'a'.repeat(8388609)}));
});

test('HTTPS poster import pins DNS and checks every redirect before connecting',async t=>{
  const image=await readFile(new URL('../public/posters/interstellar-157336.webp',import.meta.url));
  const connections=[];
  t.mock.method(dns,'lookup',async host=>({address:host==='private.example'?'10.0.0.1':'8.8.8.8'}));
  t.mock.method(https,'get',(options,ready)=>{
    connections.push(options);
    const redirect=options.path!=='/film.webp';
    const reply=Readable.from(redirect?[]:[image]);
    reply.statusCode=redirect?302:200;
    reply.headers=redirect?{location:options.path==='/bad'?'https://private.example/film.webp':'/film.webp'}:{'content-type':'image/webp'};
    ready(reply);
    return reply;
  });
  const result=await poster({source:'https://public.example/cover'});
  assert.equal(result.toString('ascii',8,12),'WEBP');
  await assert.rejects(poster({source:'https://public.example/bad'}));
  assert.deepEqual(connections.map(x=>x.path),['/cover','/film.webp','/bad']);
  for(const opts of connections){
    assert.equal(opts.hostname,'8.8.8.8');
    assert.equal(opts.servername,'public.example');
    assert.equal(opts.headers.Host,opts.servername);
    assert.equal(opts.headers.Cookie,undefined);
  }
});

test('one recipient, one immutable answer, one notification, no room access', {timeout:100000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const [admin,guest,other]=await Promise.all([f.owner,f.alice,f.bob].map(f.session));
  const options={env:{REMEDIUM_PRIVATE_IDS:f.owner+','+f.alice,REMEDIUM_PRIVATE_MEMBER_ID:f.bob}};
  let app=await f.start(undefined,undefined,options);
  const call=(user,path,body,origin=app.origin)=>fetch(app.origin+path,{method:body?'POST':'GET',
    headers:{Cookie:user?.cookie||'',Origin:origin,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  const base='/api/invitations',view='/api/invitation/view',vote='/api/invitation/answer';
  const form={title:'Один дома',recipient:f.alice,note:'Посмотрим вместе?',hours:1,startsAt:new Date(Date.now()+7200000).toISOString(),source:'posters/home-alone-771.webp'};
  async function create(extra={}){
    const res=await call(admin,base,{...form,...extra});
    const body=await res.json();
    assert.equal(res.status,201,body.error);
    return body;
  }
  for(const path of ['/invitations','/invitations/manage.js',base,base+'/recipients',base+'/find?title=abc']){
    assert.equal((await call(null,path)).status,401);
    assert.equal((await call(guest,path)).status,403);
  }
  assert.equal((await call(guest,base,form)).status,403);
  assert.equal((await call(admin,base,{...form,recipient:f.eve})).status,400);
  assert.equal((await call(admin,base,{...form,recipient:f.owner})).status,400);
  assert.equal((await call(admin,base,{...form,startsAt:new Date(0)})).status,400);
  assert.equal((await call(admin,base,form,'https://example.org')).status,403);
  const recipients=(await (await call(admin,base+'/recipients')).json()).recipients;
  assert.equal(recipients.length,2);
  assert(recipients.every(x=>!x.login));
  const first=await create(),body={token:first.token,accepted:true};
  assert.match(first.token,/^[\w-]{43}$/);
  const shell=await (await call(null,'/invitation')).text();
  assert(shell.includes('privateLogin')&&!shell.includes(form.title));
  assert.equal((await call(null,view,body)).status,401);
  assert.equal((await call(other,view,body)).status,404);
  assert.equal((await call(other,vote,body)).status,404);
  assert.equal((await call(guest,vote,{...body,accepted:'false'})).status,400);
  assert.equal((await call(guest,vote,body,'https://example.org')).status,403);
  for(let i=0;i<2;i++)assert.equal((await call(guest,view,body)).status,200);
  assert(!(await (await call(admin,base)).text()).includes(first.token));
  await app.stop();app=await f.start(undefined,undefined,options);
  const got=await (await call(guest,view,body)).json();
  assert.equal(got.title,form.title);
  assert.equal(Buffer.from(got.image,'base64').toString('ascii',8,12),'WEBP');
  const results=await Promise.all([true,false].map(accepted=>call(guest,vote,{...body,accepted})));
  assert.deepEqual(results.map(x=>x.status).sort(),[200,404]);
  assert.equal((await call(guest,view,body)).status,404);
  assert.equal((await call(guest,vote,body)).status,404);
  assert.equal((await call(admin,base+'/'+first.id+'/revoke',{})).status,409);
  const notices=(await (await call(admin,'/api/notifications')).json()).items.filter(i=>i.href==='/invitations?answers');
  assert.equal(notices.length,1);
  assert.equal(notices[0].title,results[0].ok?'Приглашение принято':'Приглашение отклонено');
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM cinema_rooms')).rows[0].n,0);
  const second=await create({recipient:f.bob,source:null});
  const replacement=await (await call(admin,base+'/'+second.id+'/renew',{})).json();
  assert(replacement.token&&replacement.token!==second.token);
  assert.equal((await call(other,view,second)).status,404);
  assert.equal((await call(other,vote,{...replacement,accepted:false})).status,200);
  const expired=await create();
  await f.db.query("UPDATE cinema_invitations SET created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' WHERE id=$1",[expired.id]);
  assert.equal((await call(guest,view,expired)).status,404);
  assert.equal((await call(guest,vote,{token:expired.token,accepted:true})).status,404);
  const revoked=await create();
  assert.equal((await call(admin,base+'/'+revoked.id+'/revoke',{})).status,200);
  assert.equal((await call(guest,vote,{token:revoked.token,accepted:true})).status,404);
  const list=(await (await call(admin,base)).json()).items;
  assert.deepEqual(list.map(i=>i.status),['revoked','declined',results[0].ok?'accepted':'declined','expired']);
  const third=await create();
  const race=await Promise.all([call(admin,base+'/'+third.id+'/revoke',{}),call(guest,vote,{token:third.token,accepted:true})]);
  assert.equal(race.filter(x=>x.ok).length,1);
});
