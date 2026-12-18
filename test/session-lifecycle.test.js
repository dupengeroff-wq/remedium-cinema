import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {notificationFixture} from './notification-fixture.js';
import {limiter} from '../src/server/http/helpers.js';

test('registration, independent sessions, remote revocation, expiry and logout', {timeout:60000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const {origin}=await f.start();
  async function request(path,status,cookie='',data,method=data?'POST':'GET'){
    const r=await fetch(origin+'/api/auth/'+path,{method,headers:{Origin:origin,Cookie:cookie,
      'Content-Type':'application/json'},body:data&&JSON.stringify(data)});
    assert.equal(r.status,status);
    const header=r.headers.get('set-cookie')||'';
    const result=await r.json();
    return {result,header,cookie:header.split(';')[0]};
  }
  const login='qa_'+randomBytes(8).toString('hex'),password=randomBytes(24).toString('hex');
  const first=await request('register',201,'',{login,nickname:'QA',password,confirmation:password});
  for(const flag of ['Path=/','HttpOnly','Secure','SameSite=Lax','Max-Age=2592000']){
    assert.ok(first.header.split('; ').includes(flag),'missing cookie attribute '+flag);
  }
  assert.ok(first.cookie.startsWith('__Host-rc-session=') && !/;\s*Domain=/i.test(first.header));
  const id=first.result.user.id;
  const {rows:[row]}=await f.db.query(`SELECT password_hash,token_hash FROM users u
    JOIN auth_sessions s ON s.user_id=u.id WHERE u.id=$1`,[id]);
  assert.ok(row.password_hash.startsWith('$argon2id$')&&row.password_hash.includes('m=65536,t=3,p=1'));
  assert.ok(row.token_hash===createHash('sha256').update(first.cookie.split('=')[1]).digest('hex'));
  const second=await request('login',200,'',{login,password});
  assert.ok(first.cookie!==second.cookie);
  const {result:{sessions}}=await request('sessions',200,second.cookie);
  assert.equal(sessions.length,2);
  assert.equal(sessions.filter(s=>s.current).length,1);
  const target='sessions/'+sessions.find(s=>!s.current).id;
  await request(target,404,(await f.session(f.bob)).cookie,undefined,'DELETE');
  await request(target,200,second.cookie,undefined,'DELETE');
  await request('sessions',401,first.cookie);
  const outgoing=await request('logout',200,second.cookie,{});
  assert.ok(outgoing.cookie.endsWith('='));
  await request('sessions',401,second.cookie);
  const expiring=await f.session(f.alice);
  await f.db.query("UPDATE auth_sessions SET expires_at=now()-interval '1 second' WHERE user_id=$1",[f.alice]);
  await request('sessions',401,expiring.cookie);
});

test('request budgets are scoped per key and reset at the window boundary', t=>{
  let now=100;
  t.mock.method(Date,'now',()=>now);
  const allow=limiter(2,1000,req=>req.id);
  allow({id:'first'});
  allow({id:'first'});
  now+=999;
  assert.throws(()=>allow({id:'first'}),{status:429});
  allow({id:'second'});
  now++;
  allow({id:'first'});
});
