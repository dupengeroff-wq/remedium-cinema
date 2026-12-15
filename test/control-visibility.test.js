import test from 'node:test';
import assert from 'node:assert/strict';
import {notificationFixture} from './notification-fixture.js';

test('global section visibility, authorization and restart',{timeout:120000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const admin=await f.session(f.owner),user=await f.session(f.alice);
  let app=await f.start();
  async function send(session,body,status=200,path='/api/admin/section-visibility'){
    const r=await fetch(app.origin+path,{method:body?'POST':'GET',
      headers:{Cookie:session?.cookie||'',Origin:app.origin,'Content-Type':'application/json'},
      body:body&&JSON.stringify(body)});
    assert.equal(r.status,status);
    assert.match(r.headers.get('cache-control')||'',/no-store/);
    return r.json();
  }
  const read=session=>send(session,null,200,'/api/section-visibility');
  const state={poll:true,roulette:true,watchlist:true};
  assert.deepEqual(await read(user),state);
  const change={section:'poll',enabled:false};
  await send(null,change,401);
  await send(user,change,403);
  await send(admin,{...change,enabled:0},400);
  await send(admin,{...change,section:'admin'},400);
  assert.deepEqual(await read(admin),state);
  for(const mask of [6,4,5,1,3,2,0,7]){
    for(const [index,section] of Object.keys(state).entries()){
      const enabled=Boolean(mask & (1<<index));
      if(enabled===state[section])continue;
      state[section]=enabled;
      assert.deepEqual(await send(admin,{section,enabled}),state);
    }
    assert.deepEqual(await read(user),state);
    assert.deepEqual(await send(admin),state);
    if(!mask){
      await app.stop();app=await f.start();
      assert.deepEqual(await read(await f.session(f.bob)),state);
    }
  }
});
