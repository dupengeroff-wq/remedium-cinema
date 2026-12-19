import test from 'node:test';
import assert from 'node:assert/strict';
import {notificationFixture} from './notification-fixture.js';

test('unavailable avatar storage has a public error for settings and uploads',async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const {cookie}=await f.session(f.alice);
  const {origin}=await f.start(undefined,undefined,{env:{SUPABASE_SERVICE_ROLE_KEY:''}});
  for(const [method,status] of [['GET',200],['PUT',503]]){
    const r=await fetch(origin+'/api/profile/avatar',{method,headers:{Origin:origin,Cookie:cookie}});
    assert.equal(r.status,status);
    const data=await r.json();
    if(method==='GET')assert.equal(data.configured,false);
    assert.equal(data.error,'Хранилище аватаров временно недоступно. Попробуй позже.');
  }
});
