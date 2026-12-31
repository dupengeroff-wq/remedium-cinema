import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {activePlaybackKeys,playbackPresence} from '../src/server/modules/watch/presence.js';
import {historyStatusSql} from '../src/server/modules/ratings/core.js';

test('a saved room cannot keep history live or revive a completed watch',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const room={id:'room',media:{},playbackKey:'film',playing:false,users:new Set(['host'])};
  const status=async(now,stored='running',age=80)=>{
    const {rows:[row]}=await db.query(`SELECT ${historyStatusSql('$1')} AS status FROM
      (SELECT 'film'::text AS playback_key,$2::text AS status,
       now()-$3::int*interval '1 second' AS updated_at) w`,[activePlaybackKeys(now),stored,age]);
    return row.status;
  };
  // Reopening an abandoned film without playing it is not evidence of viewing.
  playbackPresence(room,0);
  assert.equal(await status(0),'interrupted');
  assert.equal(await status(0,'running',8),'running');
  room.playing=true;
  playbackPresence(room,1);
  room.playing=false;
  playbackPresence(room,2);
  assert.equal(await status(120000),'running');
  room.users.clear();
  playbackPresence(room,120000);
  assert.equal(await status(130000),'running');
  room.users.add('host');
  playbackPresence(room,130001);
  assert.equal(await status(220000),'running');
  room.users.clear();
  playbackPresence(room,220001);
  room.users.add('host');
  playbackPresence(room,250000);
  assert.equal(await status(250000),'interrupted');
  room.playing=true;
  playbackPresence(room,250001);
  assert.equal(await status(250001,'completed'),'completed');
  room.media=null;
  playbackPresence(room,250002);
  assert.deepEqual(activePlaybackKeys(250002),[]);
});
