import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import express from 'express';
import {registerPublicAssets} from '../src/server/http/public-assets.js';

test('missing HTML documents offer a way home without replacing API or resource responses',async t=>{
  const app=express();
  registerPublicAssets(app,express);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const get=(path,accept='text/html',method='GET')=>fetch(origin+path,{method,headers:{accept}});
  for(const path of ['/removed-page?debug=example','/old/path.html']){
    const response=await get(path);
    assert.equal(response.status,404);
    assert.equal(response.headers.get('cache-control'),'no-store');
    const html=await response.text();
    assert.match(html,/Страница не найдена/);
    assert.match(html,/<a href="\/">/);
    assert.doesNotMatch(html,/removed-page|debug=example/);
  }
  for(const args of [['/api/missing'],['/assets/missing'],['/missing.js'],['/admin/missing'],
    ['/unknown','application/json'],['/unknown','*/*'],['/unknown','text/html;q=0, application/json'],
    ['/unknown','text/html','POST']]){
    const response=await get(...args);
    assert.equal(response.status,404);
    assert.doesNotMatch(await response.text(),/Страница не найдена/);
  }
});
