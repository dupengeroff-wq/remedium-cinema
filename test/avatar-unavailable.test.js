import test from 'node:test';
import assert from 'node:assert/strict';
import {notificationFixture} from './notification-fixture.js';

test('unavailable avatar storage gives users actionable copy without configuration details', {timeout:60000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const {origin}=await f.start(undefined,undefined,{env:{SUPABASE_SERVICE_ROLE_KEY:''}});
  const path=origin+'/api/profile/avatar';
  const headers={Cookie:(await f.session(f.alice)).cookie,Origin:origin};
  const expected='Загрузка фото временно недоступна. Попробуй позже.';
  const current=await fetch(path,{headers});
  assert.equal(current.status,200);
  const info=await current.json();
  assert.equal(info.configured,false);
  assert.ok(info.error===expected,'expected the user-facing availability message');
  const upload=await fetch(path,{headers:{...headers,'Content-Type':'application/octet-stream'},method:'PUT',body:Buffer.from('fixture')});
  assert.equal(upload.status,503);
  assert.ok((await upload.json()).error===expected);
  assert.equal((await fetch(path)).status,401);
});
