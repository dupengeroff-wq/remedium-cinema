import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createSessionTouch} from '../src/server/modules/auth/session-touch.js';
import {readBodyLimited,createWorkLimit} from '../src/server/modules/avatars/limits.js';
import {assertSchemaReady,migrationFiles} from '../src/server/db/migrations.js';

test('readiness reports a missing migration without trying to apply it',async()=>{
  const calls=[];
  const pool={async query(sql){
    calls.push(sql);
    return {rows:migrationFiles.slice(0,-1).map(name=>({name}))};
  }};
  await assert.rejects(assertSchemaReady(()=>pool),e=>e.message.includes(migrationFiles.at(-1)));
  assert.deepEqual(calls,['SELECT name FROM schema_migrations']);
});

test('concurrent touches coalesce and a failed write releases its slot',async()=>{
  let calls=0;
  const tracker=createSessionTouch(async()=>{calls++;throw Error('fixture');},{limit:1});
  const row={session_id:'fixture',last_seen_at:new Date(0)};
  tracker.touch(row);
  tracker.touch(row);
  assert.equal(tracker.pendingCount(),1);
  await tick();
  assert.equal(calls,1);
  assert.equal(tracker.pendingCount(),0);
  tracker.touch(row);
  await tick();
  assert.equal(calls,2);
});

test('avatar work is bounded and duplicate releases are harmless',async()=>{
  const limiter=createWorkLimit(1);
  const done=limiter.enter();
  assert.equal(limiter.enter(),null);
  done();
  done();
  assert.equal(limiter.count(),0);
  const large=new Response(new Uint8Array(10));
  await assert.rejects(readBodyLimited(large,9),/exceeds limit/);
  assert.equal(large.body.locked,false);
  assert.equal((await readBodyLimited(new Response('abcd'),4)).length,4);
});
