import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,statSync} from 'node:fs';
import {migrationFiles} from '../src/server/db/migrations.js';
import {publicTextInputs} from '../src/server/http/public-assets.js';
import {publicDir} from '../src/server/paths.js';
import {relative,isAbsolute} from 'node:path';

test('migration registry matches ordered SQL files on disk',()=>{
  const sql=readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort();
  assert.deepEqual(migrationFiles,sql);
});

test('public text inputs have unique aliases and existing sources below public/',()=>{
  const {files,virtual}=publicTextInputs();
  const keys=[...files,...virtual].map(x=>x.key);
  assert.equal(new Set(keys).size,keys.length);
  for(const {file} of files){
    const rel=relative(publicDir,file);
    assert.ok(!isAbsolute(rel)&&!rel.startsWith('..'),rel);
    assert.ok(statSync(file).isFile(),rel);
  }
  for(const {key,body} of virtual)assert.ok(body.length>0,key);
});

test('both HTML shells reference existing public assets',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {join}=await import('node:path');
  for(const name of ['index.html','social.html']){
    const html=await readFile(join(publicDir,name),'utf8');
    const assets=[...html.matchAll(/(?:src|href)=["'](\/assets\/[^"'?#]+)/g)];
    assert.ok(assets.length>0,name);
    for(const [,asset] of assets)assert.ok(statSync(join(publicDir,asset)).isFile(),asset);
  }
});
