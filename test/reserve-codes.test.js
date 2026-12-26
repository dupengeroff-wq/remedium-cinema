import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {reserveFixture} from './reserve-fixture.js';

const random=()=>randomBytes(18).toString('base64url');
const digest=text=>createHash('sha256').update(text).digest('hex');
test('private pair · voluntary recovery up to schema 027',{timeout:90000},async t=>{
  const f=await reserveFixture();
  t.after(f.close);
  const {query,owner,member,outside,passwords,origin}=f;
  const [a,b]=[owner,member].sort(),conversation=randomUUID(),watch=randomUUID();
  await query("INSERT INTO profile_privacy(user_id,settings) VALUES($1,'{}'),($2,'{}')",[a,b]);
  await query("INSERT INTO user_achievements(user_id,achievement_id) VALUES($1,'sample'),($2,'sample')",[a,b]);
  await query('INSERT INTO conversations(id,user_a_id,user_b_id) VALUES($1,$2,$3)',[conversation,a,b]);
  await query('INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3)',[conversation,a,b]);
  await query("INSERT INTO direct_messages(conversation_id,sender_id,client_id,body) VALUES($1,$2,$3,'sample')",[conversation,a,randomUUID()]);
  await query("INSERT INTO cinema_rooms(id,owner_id,guest_id) VALUES('sample',$1,$2)",[owner,member]);
  await query(`INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,media_type,started_at,updated_at,status)
    VALUES($1,'sample','sample','sample','movie',now(),now(),'completed')`,[watch]);
  await query('INSERT INTO watch_participants(watch_session_id,user_id,credited_seconds) VALUES($1,$2,10),($1,$3,10)',[watch,a,b]);
  await query('INSERT INTO shared_watch_intervals VALUES($1,$2,$3,1)',[watch,a,b]);
  async function snapshot(){
    const out=[];
    out.push((await query('SELECT id,nickname,login,public_id,bio,friend_code,profile_theme,role FROM users ORDER BY id')).rows);
    for(const name of ['profile_privacy','direct_messages','watch_sessions','watch_participants','shared_watch_intervals','user_achievements'])
      out.push((await query('SELECT * FROM '+name+' ORDER BY 1,2')).rows);
    return digest(JSON.stringify(out));
  }
  const baseline=await snapshot();
  const hashes=async()=>digest(JSON.stringify((await query('SELECT password_hash FROM users ORDER BY id')).rows));
  const initial=await hashes();
  async function call(path,body,cookie='',from=origin){
    const response=await fetch(origin+'/api/'+path,{method:body?'POST':'GET',headers:{origin:from,cookie,'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined,redirect:'error'});
    assert.match(response.headers.get('cache-control')||'',/no-store/);
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const login=(i,password=passwords[i])=>call('auth/login',{login:'fixture_'+i,password});
  const issue=(cookie,password=passwords[1])=>call('auth/recovery-codes',{password},cookie);
  const sessions=cookie=>call('auth/sessions',undefined,cookie);
  const fresh=random();
  const reset=(code,i=1)=>call('auth/recover',{login:'fixture_'+i,code,password:fresh,confirmation:fresh});
  const codes=async()=> (await query('SELECT code_hash FROM recovery_codes WHERE user_id=$1',[member])).rows.map(r=>r.code_hash).sort();
  let first,second,old,current;
  await t.test('both accounts sign in without codes, invalid credentials and a third UUID fail',async()=>{
    assert.equal((await login(1,random())).status,401);
    assert.equal((await login(2)).status,401);
    const x=await login(0),y=await login(1);
    assert.equal(x.status,200);assert.equal(y.status,200);
    first=x.cookie;second=y.cookie;
    assert.equal(x.body.user.id,owner);assert.equal(y.body.user.id,member);
    assert(!x.body.recoveryCodes&&!y.body.recoveryCodes);
    assert.equal((await codes()).length,0);
  });
  await t.test('requires session, same origin and current password',async()=>{
    assert.equal((await issue('')).status,401);
    assert.equal((await call('auth/recovery-codes',{password:passwords[1]},second,'https://invalid.example')).status,403);
    assert.equal((await issue(second,random())).status,403);
    assert.equal((await codes()).length,0);
  });
  await t.test('eight unique codes, only hashes stored, neither password nor session rotated',async()=>{
    const r=await issue(second);assert.equal(r.status,200);
    old=r.body.recoveryCodes;
    assert.equal(new Set(old).size,8);
    assert(old.every(c=>/^[A-Za-z0-9_-]{24}$/.test(c)));
    assert((await codes()).join()===old.map(digest).sort().join());
    assert(initial===await hashes());
    for(const cookie of [first,second])assert.equal((await sessions(cookie)).status,200);
    assert.equal((await query("SELECT 1 FROM users WHERE password_hash LIKE '$argon2id$%'")).rowCount,3);
  });
  await t.test('session closed during verification cannot replace the existing set',async()=>{
    const spare=(await login(1)).cookie;
    f.beforeTransaction(async()=>{assert.equal((await call('auth/logout',{},spare)).status,200);});
    assert.equal((await issue(spare)).status,409);
    assert.equal((await issue(spare)).status,401);
    assert((await codes()).join()===old.map(digest).sort().join());
  });
  await t.test('replacement invalidates old set, wrong user and excluded UUID cannot redeem',async()=>{
    const r=await issue(second);assert.equal(r.status,200);current=r.body.recoveryCodes;
    assert((await codes()).join()===current.map(digest).sort().join());
    assert.equal((await reset(old[0])).status,403);
    assert.equal((await reset(current[0],0)).status,403);
    const excluded=random();
    await query('INSERT INTO recovery_codes VALUES($1,$2)',[outside,digest(excluded)]);
    assert.equal((await reset(excluded,2)).status,403);
    assert(initial===await hashes());
    assert.equal(await snapshot(),baseline);
  });
  await t.test('one redemption only, prior member session revoked, owner unaffected',async()=>{
    const results=await Promise.all([reset(current[0]),reset(current[0])]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,403]);
    assert.equal((await codes()).length,7);
    assert.equal((await sessions(second)).status,401);
    assert.equal((await sessions(first)).status,200);
    assert.equal(await snapshot(),baseline);
  });
  await t.test('rate limit applies to a burst, only the replacement password works after cooldown',async state=>{
    assert.equal((await login(1,fresh)).status,429);
    const now=Date.now;
    state.mock.method(Date,'now',()=>now()+61000);
    assert.equal((await login(1)).status,401);
    assert.equal((await login(1,fresh)).status,200);
    assert.equal(await snapshot(),baseline);
  });
  await t.test('assisted recovery off by default, owner and original browser required when enabled',async()=>{
    const ask=()=>call('auth/recovery-request',{login:'fixture_1'});
    const admin=(suffix,body,cookie=first)=>call('admin/recovery-requests'+suffix,body,cookie);
    const proof={password:passwords[0],confirm:true};
    assert.equal((await ask()).status,202);
    assert.equal((await admin('')).body.items.length,0);
    assert.equal((await admin('/settings',{...proof,enabled:true})).status,200);
    const original=await ask(),other=await ask();
    const id=(await admin('')).body.items[0].id;
    const approve={...proof,id,decision:'approve',identityConfirmed:true};
    assert.equal((await admin('/decision',approve,'')).status,401);
    assert.equal((await admin('/decision',{...approve,identityConfirmed:false})).status,409);
    const result=await admin('/decision',approve);
    assert.equal(result.status,200);
    const code=result.body.handoffCode,password=random();
    assert(typeof code==='string'&&code.length===16);
    const complete=(cookie,value)=>call('auth/recovery-complete',{login:'fixture_1',code:value,password,confirmation:password},cookie);
    assert.equal((await complete(other.cookie,code)).status,403);
    assert.equal((await complete(original.cookie,random())).status,403);
    assert.equal((await complete(original.cookie,code)).status,200);
    assert.equal((await complete(original.cookie,code)).status,403);
    assert.equal((await codes()).length,0);
    assert.equal((await sessions(first)).status,200);
    assert.equal(await snapshot(),baseline);
    const audit=JSON.stringify((await query('SELECT * FROM control_audit')).rows);
    assert(![...current,...old,...passwords,fresh,code,password].some(s=>audit.includes(s)));
  });
});
