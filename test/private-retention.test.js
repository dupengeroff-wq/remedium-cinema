import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {notificationFixture} from './notification-fixture.js';

// Deliberately no live client, connection string, real IDs or commit path.
// Rehearse dependent notifications, old invitations and an external recovery row
// together. The original fixture must be intact even after the successful run.
test('mixed conversations require approval, cleanup proof rolls back every row',{timeout:80000},async t=>{
  assert.notEqual(process.env.REMEDIUM_TEST_NEON_QA,'1');
  const f=await notificationFixture();t.after(f.close);
  const {db,owner,alice,bob,eve}=f,other=randomUUID(),keep=[owner,alice],remove=[bob,eve,other];
  const shape={both:8,sent:3,received:4,inviteOut:2,inviteBack:1};
  const mixed=shape.sent+shape.received+1;
  await db.query("INSERT INTO users(id,login,nickname,password_hash,friend_code) VALUES ($1,'qa_spare','Spare','$argon2id$fixture','spare')",[other]);
  for(const id of [...keep,...remove]){
    await db.query("INSERT INTO cinema_rooms(id,owner_id) VALUES($1,$2)",[id.slice(0,12),id]);
    await db.query("INSERT INTO profile_privacy(user_id) VALUES($1) ON CONFLICT DO NOTHING",[id]);
    await db.query("INSERT INTO recovery_codes(user_id,code_hash) SELECT $1,'fixture-'||g FROM generate_series(1,8) g",[id]);
  }
  const badges=Object.fromEntries([owner,alice,bob].map(id=>[id.replaceAll('-',''),'qa']));
  await db.query('UPDATE cinema_rooms SET state=$1::jsonb WHERE owner_id=$2',[JSON.stringify({badges,title:'keep'}),owner]);
  await db.query("INSERT INTO admin_recovery_requests(id,user_id,credential_epoch,status) VALUES($1,$2,0,'cancelled')",[randomUUID(),bob]);
  await db.query("INSERT INTO film_ratings(user_id,movie_id,score) VALUES($1,'synthetic',6)",[owner]);
  for(const id of [owner,owner,alice])await f.session(id);
  await db.query(`INSERT INTO push_subscriptions(user_id,session_id,endpoint,p256dh,auth_key)
    SELECT user_id,id,'https://push.invalid/fixture',repeat('a',87),repeat('b',22) FROM auth_sessions WHERE user_id=$1 LIMIT 1`,[owner]);
  const dialogs=[];
  for(const peer of [alice,bob,other]){
    const dialog=randomUUID();dialogs.push(dialog);
    await db.query('INSERT INTO conversations(id,user_a_id,user_b_id) VALUES($1,$2,$3)',[dialog,...[peer,owner].sort()]);
    await db.query('INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3)',[dialog,owner,peer]);
    const total=peer===alice?shape.both:peer===bob?mixed-1:1;
    for(let i=0;i<total;i++){
      const sent=peer===other||(peer===alice?i%2===0:i<shape.sent);
      const invite=peer===other||peer===bob&&(sent?i<shape.inviteOut:i-shape.sent<shape.inviteBack);
      await db.query(`INSERT INTO direct_messages(conversation_id,sender_id,client_id,body,invite_code)
        VALUES($1,$2,$3,'test only',$4)`,[dialog,sent?owner:peer,randomUUID(),invite?'expired':null]);
    }
  }
  // Inserting messages already produces their own notices and push jobs.
  await db.query(`INSERT INTO notifications(recipient_id,sender_id,kind,category,source_key,created_at)
    VALUES($1,$2,'friend_request','friends','test-link',now())`,[owner,other]);
  await db.query('UPDATE push_deliveries SET finished_at=now()');
  const counts=async()=>Promise.all(['users','cinema_rooms','conversation_members','direct_messages','notifications',
    'push_deliveries','push_subscriptions','recovery_codes','admin_recovery_requests','auth_sessions','film_ratings']
    .map(async table=>(await db.query('SELECT count(*)::int AS n FROM '+table)).rows[0].n));
  const before=await counts();
  const keptDeliveries=Math.floor(shape.both/2);
  assert.deepEqual(before,[5,5,6,shape.both+mixed,shape.both+mixed+1,keptDeliveries+shape.received+1,1,40,1,3,1]);
  // All identifiers below were generated inside this isolated test.
  const literals=arr=>arr.map(id=>"'"+id+"'::uuid").join(',');
  const rehearse=approved=>db.exec(`DO $simulation$
  DECLARE extra uuid[]:=ARRAY[${literals(remove)}]; protected_ids uuid[]:=ARRAY[${literals(keep)}];
    protected_dialog uuid:='${dialogs[0]}'; old_messages bigint[]; new_messages bigint[];
  BEGIN
    IF (SELECT count(*) FROM auth_sessions WHERE user_id=ANY(extra) AND revoked_at IS NULL AND expires_at>now())<>0
        THEN RAISE EXCEPTION 'live session'; END IF;
    IF (SELECT count(*) FROM direct_messages WHERE conversation_id<>protected_dialog)<>${approved}
        THEN RAISE EXCEPTION 'mixed history not approved'; END IF;
    SELECT array_agg(id ORDER BY id) INTO old_messages FROM direct_messages WHERE conversation_id=protected_dialog;
    BEGIN
      DELETE FROM notifications WHERE sender_id=ANY(extra) AND recipient_id=ANY(protected_ids);
      UPDATE cinema_rooms SET state=state #- ARRAY['badges',replace(extra[1]::text,'-','')]
        WHERE owner_id=protected_ids[1];
      DELETE FROM admin_recovery_requests WHERE user_id=ANY(extra) AND status='cancelled';
      DELETE FROM cinema_rooms WHERE owner_id=ANY(extra);
      DELETE FROM users WHERE id=ANY(extra);
      SELECT array_agg(id ORDER BY id) INTO new_messages FROM direct_messages WHERE conversation_id=protected_dialog;
      IF new_messages IS DISTINCT FROM old_messages OR (SELECT count(*) FROM direct_messages)<>${shape.both}
        OR (SELECT count(*) FROM users WHERE id=ANY(protected_ids))<>2 OR (SELECT count(*) FROM users)<>2
        OR (SELECT count(*) FROM conversation_members)<>2 OR (SELECT count(*) FROM profile_privacy)<>2
        OR (SELECT count(*) FROM recovery_codes)<>16 OR (SELECT count(*) FROM film_ratings)<>1
        OR (SELECT count(*) FROM auth_sessions WHERE revoked_at IS NULL)<>3
        OR (SELECT count(*) FROM push_subscriptions WHERE disabled_at IS NULL)<>1
        OR (SELECT count(*) FROM notifications)<>${shape.both}
        OR EXISTS(SELECT FROM notifications WHERE conversation_id IS DISTINCT FROM protected_dialog)
        OR (SELECT count(*) FROM push_deliveries)<>${keptDeliveries}
        OR NOT EXISTS(SELECT FROM cinema_rooms WHERE owner_id=protected_ids[1] AND state->>'title'='keep'
          AND state->'badges' ? replace(protected_ids[1]::text,'-','') AND state->'badges' ? replace(protected_ids[2]::text,'-','')
          AND NOT (state->'badges' ? replace(extra[1]::text,'-','')))
        THEN RAISE EXCEPTION 'retention failed'; END IF;
      RAISE EXCEPTION USING ERRCODE='P9001',MESSAGE='rollback rehearsal';
    EXCEPTION WHEN SQLSTATE 'P9001' THEN NULL;
    END;
  END $simulation$;`);
  await assert.rejects(rehearse(0),/mixed history not approved/);
  assert.deepEqual(await counts(),before);
  await rehearse(mixed);
  assert.deepEqual(await counts(),before);
  assert.deepEqual((await db.query('SELECT state FROM cinema_rooms WHERE owner_id=$1',[owner])).rows[0].state,{badges,title:'keep'});
});
