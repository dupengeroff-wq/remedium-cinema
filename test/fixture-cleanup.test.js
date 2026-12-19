import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {PGLiteSocketServer} from '@electric-sql/pglite-socket';
import {notificationFixture} from './notification-fixture.js';

test('failed loopback startup releases the bridge and database',async t=>{
  const calls=[];
  t.mock.method(PGlite,'create',async()=>({async close(){calls.push('close');}}));
  t.mock.method(PGLiteSocketServer.prototype,'start',async()=>{throw new Error('fixture startup');});
  t.mock.method(PGLiteSocketServer.prototype,'stop',async()=>{calls.push('stop');});
  const original=process.env.REMEDIUM_TEST_NATIVE_PG;
  delete process.env.REMEDIUM_TEST_NATIVE_PG;
  try{
    await assert.rejects(notificationFixture(),/fixture startup/);
    assert.deepEqual(calls,['stop','close']);
  }finally{if(original!==undefined)process.env.REMEDIUM_TEST_NATIVE_PG=original;}
});
