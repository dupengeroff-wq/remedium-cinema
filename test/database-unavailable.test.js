import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';

test('loss of the local database keeps liveness and fails readiness without diagnostics',{timeout:30000},async t=>{
  const unavailable=createServer(socket=>socket.destroy()).listen(0,'127.0.0.1');
  await once(unavailable,'listening');
  t.after(()=>unavailable.close());
  const reserve=createServer().listen(0,'127.0.0.1');
  await once(reserve,'listening');
  const port=reserve.address().port;
  await new Promise(resolve=>reserve.close(resolve));
  const origin='http://127.0.0.1:'+port;
  const child=spawn(process.execPath,['server.js'],{stdio:'ignore',env:{
    NODE_ENV:'test',APP_ORIGIN:origin,PORT:String(port),
    DATABASE_URL:'postgresql://fixture@127.0.0.1:'+unavailable.address().port+'/fixture'
  }});
  t.after(async()=>{
    if(child.exitCode!==null||child.signalCode!==null)return;
    const exited=once(child,'exit');
    child.kill('SIGTERM');
    if(!await Promise.race([exited.then(()=>true),delay(4000,false,{ref:false})])){
      child.kill('SIGKILL');
      await exited;
    }
  });
  const request=path=>fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(5000)});
  let health;
  for(let i=0;i<100&&!health;i++){
    try{health=await request('/health');}catch{await delay(80);}
  }
  assert.equal(health?.status,200);
  assert.deepEqual(await health.json(),{ok:true});
  for(let i=0;i<2;i++){
    const ready=await request('/ready');
    assert.equal(ready.status,503);
    assert.deepEqual(await ready.json(),{ok:false});
    const result=await request('/api/section-visibility');
    assert.equal(result.status,503);
    assert.deepEqual(await result.json(),{error:'Сервис временно недоступен. Попробуй ещё раз.'});
  }
  assert.equal((await request('/health')).status,200);
});
