import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {notificationFixture} from './notification-fixture.js';

// Actual site, routes, owner guard, SQL migrations and Argon2id.
// Independent identity verifier replaced ONLY by the local synthetic fixture.
test('isolated browser recovery: independent proof, approval, binding, one-time redemption, expiry and shutdown',{timeout:120000},async t=>{
  if(process.env.REMEDIUM_TEST_NEON_QA==='1')throw Error('Run only with the disposable local fixture');
  const f=await notificationFixture();t.after(f.close);
  const dir=await mkdtemp(join(tmpdir(),'rc-recovery-fixture-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const keys=generateKeyPairSync('ed25519'),owner=await f.session(f.owner),alice=await f.session(f.alice),bob=await f.session(f.bob);
  const app=await f.start(undefined,undefined,{preload:fileURLToPath(new URL('./recovery-provider-fixture.js',import.meta.url)),env:{
    REMEDIUM_RECOVERY_REQUESTS:'1',REMEDIUM_RECOVERY_IDENTITY_MODE:'independent',REMEDIUM_RECOVERY_BROWSER_KEY:randomBytes(32).toString('base64url'),REMEDIUM_RECOVERY_PROVIDER_ORIGIN:'https://recovery-provider.example.invalid',REMEDIUM_RECOVERY_PROVIDER_KEY:randomBytes(32).toString('hex'),
    REMEDIUM_RECOVERY_PROVIDER_PUBLIC_KEY:keys.publicKey.export({type:'spki',format:'pem'}),RC_RECOVERY_FIXTURE_PRIVATE_KEY:keys.privateKey.export({type:'pkcs8',format:'pem'}),RC_RECOVERY_FIXTURE_DIR:dir,RC_RECOVERY_FIXTURE_USERS:[f.alice,f.bob].join(',')}});
  const proof={confirm:true,password:f.password};
  async function send(path,body,user,origin=app.origin){
    const r=await fetch(app.origin+path,{method:body?'POST':'GET',headers:{Origin:origin,Cookie:user?.cookie||'','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    assert.match(r.headers.get('cache-control')||'',/no-store/);return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')};
  }
  async function control(s,body,status=200,user=owner){const r=await send('/api/admin/recovery-requests'+s,body,user);assert.equal(r.status,status,JSON.stringify(r.data));return r.data;}
  const request=login=>send('/api/auth/recovery-request',{login});
  const decide=(id,decision,status=200,extra={})=>control('/decision',{id,decision,...proof,...extra},status);
  const reset=(login,password,browser)=>send('/api/auth/recovery-complete',{login,password,confirmation:password},browser);
  const status=(login,browser)=>send('/api/auth/recovery-status',{login},browser);
  function browserFrom(r){for(const attribute of [/HttpOnly/i,/Secure/i,/SameSite=Strict/i,/Path=\//i])assert.match(r.cookie,attribute);assert(!/Domain=/i.test(r.cookie));return {cookie:r.cookie.split(';')[0]};}
  await control('',undefined,403,alice);
  assert.equal((await control('')).enabled,false);
  await request('qa_alice');assert.equal((await control('')).items.length,0);
  await control('/settings',{enabled:true,...proof});
  assert.equal((await send('/api/auth/recovery-request',{login:'qa_alice'},null,'https://invalid.example')).status,403);
  const original=await request('qa_alice');assert.equal(original.status,202);const aBrowser=browserFrom(original);
  const missing=await request('qa_missing'),duplicate=await request('qa_alice'),wrongBrowser=browserFrom(duplicate);
  assert.deepEqual(missing.data,original.data);assert.deepEqual(duplicate.data,original.data);assert.notEqual(wrongBrowser.cookie,aBrowser.cookie);
  let list=await control('');assert.equal(list.items.length,1);
  const a=list.items[0];assert.equal(a.login,'qa_alice');assert.equal(a.status,'pending_identity');
  assert(!JSON.stringify(list).includes('browser_hash'));
  assert.deepEqual((await status('qa_alice',aBrowser)).data,{ready:false});
  await decide(a.id,'approve',409,{identityConfirmed:true});
  await decide(a.id,'challenge',403,{password:'wrong-current-password'});
  await decide(a.id,'challenge');await decide(a.id,'approve',409,{identityConfirmed:true});
  const challenge=JSON.parse(await readFile(join(dir,a.id+'.challenge'),'utf8'));
  assert.equal(challenge.accountId,f.alice);
  // Synthetic independent verifier, never via administrative API.
  await writeFile(join(dir,a.id+'.verified'),JSON.stringify({...challenge,browserBinding:'0'.repeat(64)}),{mode:0o600});
  await decide(a.id,'approve',409);
  await writeFile(join(dir,a.id+'.verified'),JSON.stringify(challenge),{mode:0o600});
  assert.deepEqual(await decide(a.id,'approve'),{ok:true,status:'approved'});
  assert.equal((await status('qa_alice',aBrowser)).data.ready,true);
  assert.deepEqual((await status('qa_alice',wrongBrowser)).data,{ready:false});
  assert.deepEqual((await status('qa_bob',aBrowser)).data,{ready:false});
  const {rows:[issued]}=await f.db.query('SELECT browser_hash,grant_expires_at,decided_at FROM admin_recovery_requests WHERE id=$1',[a.id]);
  assert.equal(issued.browser_hash,challenge.browserBinding);
  assert(!JSON.stringify(await control('')).includes(issued.browser_hash));
  assert(Math.abs(new Date(issued.grant_expires_at)-new Date(issued.decided_at)-1800000)<10000);
  const before=(await f.db.query('SELECT id,nickname,login,public_id,friend_code,profile_theme,bio FROM users WHERE id=$1',[f.alice])).rows[0];
  const secret=randomBytes(24).toString('hex');
  await f.db.query('INSERT INTO recovery_codes(user_id,code_hash) VALUES($1,$2)',[f.alice,'fixture-old-code']);
  assert.equal((await reset('qa_alice',secret,wrongBrowser)).status,403);
  assert.equal((await reset('qa_bob',secret,aBrowser)).status,403);
  // Independent proof can be revoked after approval.
  await unlink(join(dir,a.id+'.verified'));
  assert.equal((await reset('qa_alice',secret,aBrowser)).status,409);
  await writeFile(join(dir,a.id+'.verified'),JSON.stringify(challenge),{mode:0o600});
  const resets=await Promise.all([reset('qa_alice',secret,aBrowser),reset('qa_alice',secret,aBrowser)]);
  assert.deepEqual(resets.map(r=>r.status).sort(),[200,403]);
  assert.match(resets.find(r=>r.status===200).cookie,/Expires=Thu, 01 Jan 1970/i);
  assert.deepEqual((await f.db.query('SELECT id,nickname,login,public_id,friend_code,profile_theme,bio FROM users WHERE id=$1',[f.alice])).rows[0],before);
  assert.equal((await f.db.query('SELECT 1 FROM recovery_codes WHERE user_id=$1',[f.alice])).rows.length,0);
  assert.equal((await send('/api/auth/me',undefined,alice)).data.user,null);
  assert.equal((await send('/api/auth/me',undefined,bob)).data.user.login,'qa_bob');
  assert.equal((await send('/api/auth/login',{login:'qa_alice',password:secret})).status,200);
  assert.equal((await reset('qa_alice',secret,aBrowser)).status,403);
  assert.equal((await control('')).items.find(x=>x.id===a.id).status,'completed');
  const bResponse=await request('qa_bob');assert.equal(bResponse.status,202);const bBrowser=browserFrom(bResponse);
  const b=(await control('')).items.find(x=>x.login==='qa_bob');await decide(b.id,'challenge');
  await writeFile(join(dir,b.id+'.verified'),await readFile(join(dir,b.id+'.challenge')),{mode:0o600});await decide(b.id,'approve');
  await f.db.query("UPDATE admin_recovery_requests SET grant_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[b.id]);
  assert.equal((await status('qa_bob',bBrowser)).data.ready,false);
  assert.equal((await reset('qa_bob',secret,bBrowser)).status,403);
  await control('/settings',{enabled:false,...proof});
  assert.equal((await control('')).enabled,false);assert.equal((await reset('qa_bob',secret,bBrowser)).status,403);
  assert.equal((await f.db.query('SELECT browser_hash FROM admin_recovery_requests WHERE id=$1',[b.id])).rows[0].browser_hash,null);
  const audit=(await f.db.query("SELECT action,target,result,reason FROM control_audit WHERE action LIKE 'recovery_%' ")).rows;
  for(const action of ['recovery_challenge','recovery_approve','recovery_completed','recovery_disable'])assert(audit.some(r=>r.action===action&&r.result==='ok'));
  const log=JSON.stringify(audit);for(const value of [aBrowser.cookie,bBrowser.cookie,issued.browser_hash,secret,f.password])assert(!log.includes(value));
});


// Real HTTP + SQL integration, explicit trusted-owner/known-contact policy.
// This exercises the same production routes without the independent provider.
test('isolated trusted-contact recovery: owner approval, private code, browser, one-time redemption, rejection and shutdown',{timeout:120000},async t=>{
  if(process.env.REMEDIUM_TEST_NEON_QA==='1')throw Error('Run only with the disposable local fixture');
  const f=await notificationFixture();t.after(f.close);
  const owner=await f.session(f.owner),alice=await f.session(f.alice),bob=await f.session(f.bob);
  const app=await f.start(undefined,undefined,{env:{REMEDIUM_RECOVERY_REQUESTS:'1',REMEDIUM_RECOVERY_IDENTITY_MODE:'trusted-contact',REMEDIUM_RECOVERY_BROWSER_KEY:randomBytes(32).toString('base64url'),REMEDIUM_RECOVERY_PROVIDER_ORIGIN:'',REMEDIUM_RECOVERY_PROVIDER_KEY:'',REMEDIUM_RECOVERY_PROVIDER_PUBLIC_KEY:''}});
  const proof={confirm:true,password:f.password};
  async function send(path,body,user){
    const r=await fetch(app.origin+path,{method:body?'POST':'GET',headers:{Origin:app.origin,Cookie:user?.cookie||'','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    assert.match(r.headers.get('cache-control')||'',/no-store/);
    return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')};
  }
  async function control(s,body,status=200,user=owner){const r=await send('/api/admin/recovery-requests'+s,body,user);assert.equal(r.status,status,JSON.stringify(r.data));return r.data;}
  const request=login=>send('/api/auth/recovery-request',{login});
  const browserFrom=r=>({cookie:r.cookie.split(';')[0]});
  const status=(login,browser)=>send('/api/auth/recovery-status',{login},browser);
  const decide=(id,decision,status=200,extra={})=>control('/decision',{id,decision,...proof,...extra},status);
  const password=randomBytes(24).toString('hex');
  const reset=(login,browser,code)=>send('/api/auth/recovery-complete',{login,password,confirmation:password,code},browser);
  assert.equal((await control('')).enabled,false);
  await control('/settings',{enabled:true,...proof});
  assert.equal((await control('')).identityMode,'trusted-contact');
  const original=await request('qa_alice'),missing=await request('qa_missing'),duplicate=await request('qa_alice');
  assert.deepEqual(original.data,missing.data);assert.deepEqual(original.data,duplicate.data);
  const originalBrowser=browserFrom(original),otherBrowser=browserFrom(duplicate);
  const a=(await control('')).items[0];assert.equal(a.login,'qa_alice');assert.equal(a.status,'pending_identity');
  await control('/decision',{id:a.id,decision:'approve',...proof,identityConfirmed:true},403,bob);
  await decide(a.id,'approve',403,{identityConfirmed:true,password:'wrong-current-password'});
  await decide(a.id,'approve',409);
  await decide(a.id,'challenge',409);
  const approval=await decide(a.id,'approve',200,{identityConfirmed:true});
  const code=approval.handoffCode;assert.match(code,/^[A-Za-z0-9_-]{16}$/);
  await decide(a.id,'approve',409,{identityConfirmed:true});
  const {rows:[row]}=await f.db.query('SELECT binding_id FROM admin_recovery_requests WHERE id=$1',[a.id]);
  assert.match(row.binding_id,/^contact-v1:[a-f0-9]{64}$/);assert(!row.binding_id.includes(code));
  assert(!JSON.stringify(await control('')).includes(code));
  const ready=await status('qa_alice',originalBrowser);assert.equal(ready.data.ready,true);assert.equal(ready.data.requiresCode,true);assert(!JSON.stringify(ready).includes(code));
  assert.deepEqual((await status('qa_alice',otherBrowser)).data,{ready:false});
  assert.equal((await reset('qa_alice',originalBrowser,undefined)).status,403);
  assert.equal((await reset('qa_alice',originalBrowser,randomBytes(12).toString('base64url'))).status,403);
  assert.equal((await reset('qa_alice',otherBrowser,code)).status,403);
  assert.equal((await reset('qa_bob',originalBrowser,code)).status,403);
  const before=(await f.db.query('SELECT id,nickname,login,public_id,friend_code,profile_theme,bio FROM users WHERE id=$1',[f.alice])).rows[0];
  const concurrent=await Promise.all([reset('qa_alice',originalBrowser,code),reset('qa_alice',originalBrowser,code)]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,403]);
  assert.equal((await reset('qa_alice',originalBrowser,code)).status,403);
  assert.deepEqual((await f.db.query('SELECT id,nickname,login,public_id,friend_code,profile_theme,bio FROM users WHERE id=$1',[f.alice])).rows[0],before);
  assert.equal((await send('/api/auth/me',undefined,alice)).data.user,null);
  assert.equal((await send('/api/auth/me',undefined,bob)).data.user.login,'qa_bob');
  assert.equal((await send('/api/auth/login',{login:'qa_alice',password})).status,200);
  assert.equal((await f.db.query('SELECT binding_id FROM admin_recovery_requests WHERE id=$1',[a.id])).rows[0].binding_id,null);
  const bResponse=await request('qa_bob'),bBrowser=browserFrom(bResponse);
  const b=(await control('')).items.find(x=>x.login==='qa_bob');
  const bCode=(await decide(b.id,'approve',200,{identityConfirmed:true})).handoffCode;
  await decide(b.id,'deny');assert.deepEqual((await status('qa_bob',bBrowser)).data,{ready:false});
  await control('/settings',{enabled:false,...proof});
  assert.equal((await reset('qa_bob',bBrowser,bCode)).status,403);
  assert.equal((await control('')).enabled,false);
  const audit=(await f.db.query("SELECT action,target,result,reason FROM control_audit WHERE action LIKE 'recovery_%' ")).rows;
  for(const value of [code,bCode,originalBrowser.cookie,row.binding_id,password,f.password])assert(!JSON.stringify(audit).includes(value));
});
