import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import {registerPublicAssets} from '../src/server/http/public-assets.js';

test('document 404 offers a safe exit without replacing API or resource responses',async t=>{
  const app=express();
  registerPublicAssets(app,express);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const html={headers:{Accept:'text/html'}};
  const page=await fetch(base+'/unknown-page',html);
  assert.equal(page.status,404);
  assert.equal(page.headers.get('cache-control'),'no-store');
  const text=await page.text();
  assert.match(text,/Страница не найдена/);
  assert.match(text,/<a href="\/">На главную<\/a>/);
  assert.ok(!text.includes('unknown-page'));
  for(const path of ['/api/unknown','/assets/missing.webp','/posters/no.webp']){
    const response=await fetch(base+path,html);
    assert.equal(response.status,404);
    assert.doesNotMatch(await response.text(),/На главную/);
  }
  assert.equal((await fetch(base+'/',html)).status,200);
});
