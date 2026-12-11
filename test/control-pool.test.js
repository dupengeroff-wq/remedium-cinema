import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const moduleUrl = new URL('../src/server/db/control-pool.js', import.meta.url).href;

function queryWithEnvironment(extra) {
  const script = `
    const {query}=await import(${JSON.stringify(moduleUrl)});
    await query('SELECT 1');
  `;
  return spawnSync(process.execPath,['--input-type=module','-e',script],{
    encoding:'utf8',
    env:{...process.env,DATABASE_URL:'postgresql://main:secret@primary.example/db',...extra}
  });
}

test('dedicated pool fails closed when CONTROL_DATABASE_URL is absent',()=>{
  const result=queryWithEnvironment({CONTROL_DATABASE_URL:''});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/CONTROL_DATABASE_URL is missing/);
  assert.doesNotMatch(result.stderr,/primary\.example/);
});

test('dedicated pool fails closed when DATABASE_URL is absent',()=>{
  const result=queryWithEnvironment({DATABASE_URL:'',CONTROL_DATABASE_URL:'postgresql://control:secret@ep-control-pooler.region.aws.neon.tech/db'});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/DATABASE_URL is missing/);
});

test('dedicated pool rejects the primary database endpoint',()=>{
  const result=queryWithEnvironment({CONTROL_DATABASE_URL:'postgresql://control:secret@primary.example/db'});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/distinct Neon pool endpoint/);
});

test('dedicated pool requires a Neon pooled endpoint',()=>{
  const result=queryWithEnvironment({CONTROL_DATABASE_URL:'postgresql://control:secret@ep-control.region.aws.neon.tech/db'});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Neon pooled endpoint/);
});

test('all SQL-bearing control modules import the dedicated pool',()=>{
  for(const path of [
    '../src/server/modules/control/access.js',
    '../src/server/modules/control/metrics.js',
    '../src/server/modules/control/announcements.js',
    '../src/server/modules/control/external.js'
  ]) {
    const source=readFileSync(new URL(path,import.meta.url),'utf8');
    assert.match(source,/from ['"][^'"]*db\/control-pool\.js['"]/);
    assert.doesNotMatch(source,/from ['"][^'"]*db\/pool\.js['"]/);
  }
});

test('control guard injects dedicated query into session and password checks',()=>{
  const access=readFileSync(new URL('../src/server/modules/control/access.js',import.meta.url),'utf8');
  const auth=readFileSync(new URL('../src/server/modules/auth/index.js',import.meta.url),'utf8');
  assert.match(access,/authFor\(req,\{touch:false,db:query\}\)/);
  assert.match(access,/verifyCurrentPassword\(req\.user\.id,req\.body\.password,query\)/);
  assert.match(auth,/authFor\(req,\{touch=true,db=query\}=\{\}\)/);
  assert.match(auth,/verifyCurrentPassword\(userId,password,db=query\)/);
});
