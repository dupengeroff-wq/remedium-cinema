import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mainHead,deployed} from '../src/server/modules/control/external.js';
import {diagnosticRows} from '../src/server/modules/control/diagnostics.js';

function setEnv(t,key,value){
  const before=process.env[key];
  const set=v=>{if(v===undefined)delete process.env[key];else process.env[key]=v;};
  t.after(()=>set(before));
  set(value);
}

test('private main uses a server-only credential for one fixed endpoint',async t=>{
  const secret=randomUUID();
  setEnv(t,'REMEDIUM_GITHUB_READ_TOKEN',secret);
  setEnv(t,'RENDER_GIT_COMMIT','1'.repeat(40));
  let seen;
  const remote='2'.repeat(40);
  const result=await mainHead(async(url,options)=>{
    seen={url,options};
    return new Response(remote+'\n');
  });
  assert.equal(result,remote);
  assert.notEqual(result,deployed());
  assert.equal(seen.url,'https://api.github.com/repos/dupengeroff-wq/remedium-cinema/commits/main');
  assert.equal(seen.options.redirect,'error');
  assert.equal(seen.options.headers.Authorization,'Bearer '+secret);
  assert.equal(seen.options.headers.Accept,'application/vnd.github.sha');
  assert.ok(seen.options.signal instanceof AbortSignal);
});

test('public main does not send an empty authorization header',async t=>{
  setEnv(t,'REMEDIUM_GITHUB_READ_TOKEN',undefined);
  let headers;
  assert.equal(await mainHead(async(_,options)=>{
    headers=new Headers(options.headers);
    return new Response('3'.repeat(40));
  }),'3'.repeat(40));
  assert.equal(headers.has('authorization'),false);
});

test('private main failure does not retry, disclose credentials or report deployed SHA as main',async t=>{
  const secret=randomUUID();
  setEnv(t,'REMEDIUM_GITHUB_READ_TOKEN',secret);
  setEnv(t,'RENDER_GIT_COMMIT','4'.repeat(40));
  for(const status of [200,302,401,403,404,429,500,0]){
    let calls=0;
    const result=await mainHead(async()=>{
      calls++;
      if(!status)throw new Error(secret);
      return new Response(secret,{status});
    });
    assert.equal(result,null);
    assert.equal(calls,1);
    assert.equal(deployed(),'4'.repeat(40));
    assert.ok(!JSON.stringify(diagnosticRows()).includes(secret));
  }
});
