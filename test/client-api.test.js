import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const client=readFileSync(new URL('../public/js/core/account.js',import.meta.url),'utf8');

test('client rejects malformed responses before notifying other tabs and retains HTTP status',async()=>{
  let response,changes=0;
  const window={BroadcastChannel:class {
    postMessage(){changes++;}
    close(){}
  }};
  runInNewContext(client,{window,Headers,Blob,AbortController,setTimeout,clearTimeout,fetch:async()=>response,
    BroadcastChannel:window.BroadcastChannel});
  const save=()=>window.RC.api('/api/auth/password',{method:'POST',body:{}});
  for(const body of ['','not json','null','false']){
    response=new Response(body);
    await assert.rejects(save(),/ответ/i);
    assert.equal(changes,0);
  }
  for(const body of ['null','not json']){
    response=new Response(body,{status:503});
    await assert.rejects(save(),error=>error.status===503);
  }
  response=Response.json({error:'fixture'},{status:403});
  await assert.rejects(save(),{message:'fixture',status:403});
  assert.equal(changes,0);
  response=Response.json({ok:true});
  assert.equal((await save()).ok,true);
  assert.equal(changes,1);
});

test('voluntary code issuance keeps other tabs active, password resets notify them',async()=>{
  let changes=0;
  const window={BroadcastChannel:class {
    postMessage(){changes++;}
    close(){}
  }};
  runInNewContext(client,{window,Headers,Blob,AbortController,setTimeout,clearTimeout,
    fetch:async()=>Response.json({ok:true}),BroadcastChannel:window.BroadcastChannel});
  const send=path=>window.RC.api('/api/auth/'+path,{method:'POST',body:{}});
  for(const path of ['recovery-codes','recovery-status','recovery-request'])await send(path);
  assert.equal(changes,0);
  for(const path of ['recover','recovery-complete','login','password','logout','sessions/example'])await send(path);
  assert.equal(changes,6);
});
