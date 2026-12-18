import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {registerHttp} from '../src/server/http/app.js';
import {notificationFixture} from './notification-fixture.js';

test('local API routes return private JSON and enforce their anonymous contract', {timeout:80000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const {origin}=await f.start();
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const app=express();
  registerHttp(app,{},express);
  const publicStatus=new Map([
    ['GET /api/auth/me',200],['GET /api/push/capability',200],['GET /api/section-visibility',200],
    ['POST /api/auth/register',400],['POST /api/auth/login',400],['POST /api/auth/recover',400],
    ['POST /api/auth/recovery-request',400],['POST /api/auth/recovery-status',200],
    ['POST /api/auth/recovery-complete',400]
  ]);
  const checked=new Set();
  for(const {route} of app._router.stack){
    if(!route)continue;
    for(const pattern of [route.path].flat()){
      if(!pattern.startsWith('/api/'))continue;
      for(const verb of Object.keys(route.methods)){
        const method=verb.toUpperCase(),key=method+' '+pattern;
        assert.ok(!checked.has(key),key);
        checked.add(key);
        const path=pattern.replace(':section','overview').replace(':id',f.alice).replace(':message','1');
        const res=await fetch(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json'},
          redirect:'error',signal:AbortSignal.timeout(6000),body:method==='GET'?undefined:'{}'});
        assert.equal(res.status,publicStatus.get(key)??401,key);
        assert.match(res.headers.get('content-type'),/^application\/json/,key);
        assert.match(res.headers.get('cache-control')||'',/no-store/,key);
        const data=await res.json();
        if(res.status>=400)assert.equal(typeof data.error,'string',key);
        assert.ok(!('stack' in data || 'password_hash' in data || 'token_hash' in data),key);
      }
    }
  }
  assert.equal(checked.size,78);
  t.diagnostic('API method/path contracts: '+checked.size);
  const {cookie}=await f.session(f.alice);
  for(const [text,status] of [['{',400],[JSON.stringify({bio:'a'.repeat(26000)}),413]]){
    const res=await fetch(origin+'/api/profile',{method:'PATCH',body:text,
      headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'}});
    assert.equal(res.status,status);
    assert.deepEqual(Object.keys(await res.json()),['error']);
  }
});

test('owner session, release of notices and credential rotation on an isolated account',{timeout:80000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const {origin}=await f.start();
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const {cookie}=await f.session(f.owner);
  async function request(path,body,status=200){
    const res=await fetch(origin+'/api/'+path,{
      headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},
      method:body?'POST':'GET',body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)
    });
    assert.equal(res.status,status,path);
    return res.json();
  }
  assert.ok((await request('admin/session')).expires);
  assert.equal((await request('auth/return-welcome',{})).userId,f.owner);
  const claim={accountId:f.owner,token:crypto.randomUUID()};
  await request('achievements/notifications/claim',claim);
  for(let i=0;i<2;i++)assert.equal((await request('achievements/notifications/release',claim)).ok,true);
  const old=await request('auth/recovery-codes',{password:f.password});
  assert.ok(old.recoveryCodes.length>0);
  const password=crypto.randomUUID();
  const next=await request('auth/password',{currentPassword:f.password,password,confirmation:password});
  assert.equal(next.ok,true);
  assert.equal(next.recoveryCodes.length,old.recoveryCodes.length);
  assert.equal(next.recoveryCodes.some(code=>old.recoveryCodes.includes(code)),false);
  await request('admin/session',undefined,401);
});
