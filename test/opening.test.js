import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {mountOpening,workerSource,homeDocument} from '../src/server/http/opening.js';

test('launcher can read readiness only, and the selected shell remains private',async t=>{
  const app=express();
  mountOpening(app);
  app.get('/ready',(_,res)=>res.json({ok:true}));
  app.get('/api/example',(_,res)=>res.sendStatus(401));
  app.get('/',(_,res)=>res.send('normal'));
  const http=app.listen(0,'127.0.0.1');
  t.after(()=>http.close());
  await once(http,'listening');
  const root='http://127.0.0.1:'+http.address().port;
  const launch='https://remedium-cinema-start.onrender.com';
  for(const [path,origin] of [['/ready',launch],['/ready',launch+'.invalid'],['/api/example',launch],['/',launch]]){
    const res=await fetch(root+path,{headers:{Origin:origin}});
    assert.equal(res.headers.get('access-control-allow-origin'),path==='/ready'&&origin===launch?launch:null);
    assert.equal(res.headers.has('access-control-allow-credentials'),false);
  }
  assert.match(homeDocument,/REMEDIUM CINEMA/);
  assert.ok(workerSource.includes(JSON.stringify(homeDocument)));
  assert.equal(await (await fetch(root+'/?arrival=2')).text(),'normal');
  for(const name of ['index.html','login.html']){
    const {readFile}=await import('node:fs/promises');
    const page=await readFile(new URL('../public/'+name,import.meta.url),'utf8');
    assert.doesNotMatch(page,/id="rc-sky"|opening\/sky.js|opening\/moon.webp/);
  }
  for(const file of ['index.html','start.css','scene.js','sky.js','effects.js','wake.js','arrival.js','moon.webp']){
    const publicFile=await fetch(root+'/opening/'+file);
    assert.ok(publicFile.ok);assert.ok((await publicFile.arrayBuffer()).byteLength);
  }
  assert.equal((await fetch(root+'/opening/login.html')).status,404);
});
