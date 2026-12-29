import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
const code=fs.readFileSync(new URL('../public/opening/wake.js',import.meta.url),'utf8');
const site='https://remedium-cinema-em75.onrender.com';
function harness(answer,search=''){
  let now=0,id=0;
  const calls=[],go=[],jobs=new Map(),on={},button={};
  const json=(data,status=200,type='application/json')=>({status,headers:{get:()=>type},json:async()=>data});
  const env={
    AbortController,window:{},location:{search,replace:url=>go.push(url)},navigator:{onLine:true},
    setTimeout(fn,delay){jobs.set(++id,{fn,at:now+delay});return id},
    clearTimeout(id){jobs.delete(id)},performance:{now:()=>now},
    addEventListener(name,fn){on[name]=fn},document:{getElementById(){return button}},
    fetch:async(url,opt)=>{
      calls.push({url,opt,now});
      assert.equal(url,site+'/ready');return answer(now,json,opt.signal)
    }
  };
  vm.runInNewContext(code,env);
  async function flush(){
    await new Promise(resolve=>setImmediate(resolve));
    for(let i=0;jobs.size;i++){
      assert.ok(i<120);
      const [k,v]=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];
      now=v.at;jobs.delete(k);v.fn();
      await new Promise(resolve=>setImmediate(resolve));
    }
  }
  return {calls,go,button,on,flush};
}
test('active service: first response, no minimum wait',async()=>{
  const h=harness((_,json)=>json({ok:true}));
  await h.flush();assert.deepEqual(h.go,[site+'/?arrival=3']);
  assert.equal(h.calls.length,1);const {opt,now}=h.calls[0];
  assert.equal(now,0);assert.equal(opt.credentials,'omit');assert.equal(opt.cache,'no-store');
  assert.equal(opt.redirect,'error');assert.equal(opt.referrerPolicy,'no-referrer');
});
test('90 second cold start requires positive readiness',async()=>{
  const h=harness((t,json)=>t<90000?json({ok:true},200,'text/html'):json({ok:true}));
  await h.flush();assert.ok(h.calls.at(-1).now>=90000);assert.equal(h.go.length,1);
});
test('a failed post-wake navigation waits for explicit retry instead of redirecting forever',async()=>{
  const h=harness((_,json)=>json({ok:true}),'?arrival=3');
  await h.flush();
  assert.equal(h.button.hidden,false);
  assert.equal(h.calls.length,0);
  assert.deepEqual(h.go,[]);
  h.button.onclick();
  await h.flush();
  assert.deepEqual(h.go,[site+'/?arrival=3']);
});
test('long outage: stop after budget and allow manual retry',async()=>{
  let ok=false;
  const h=harness((_,json)=>json({ok},ok?200:503));
  await h.flush();assert.deepEqual(h.go,[]);assert.ok(h.calls.length<30);
  assert.equal(h.button.hidden,false);assert.ok(h.calls.at(-1).now<105000);
  ok=true;h.button.onclick();await h.flush();assert.equal(h.go.length,1);
});
test('hung network calls aborted at overall deadline',async()=>{
  const h=harness((_,json,signal)=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error()))));
  await h.flush();assert.equal(h.button.hidden,false);assert.deepEqual(h.go,[]);
  assert.ok(h.calls.every(c=>c.opt.signal.aborted));
});
test('leaving during the check discards stale successful responses',async()=>{
  const h=harness((_,json)=>json({ok:true}));
  h.on.pagehide();await h.flush();assert.deepEqual(h.go,[]);
});
test('offline cancels pending probes until user requests retry',async()=>{
  const h=harness((_,json)=>json({ok:true}));
  h.on.offline();await h.flush();assert.equal(h.button.hidden,false);assert.deepEqual(h.go,[]);
  h.button.onclick();await h.flush();assert.equal(h.go.length,1);
});
