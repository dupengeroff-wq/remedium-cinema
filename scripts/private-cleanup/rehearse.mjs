// PC.09. Preparation only. No CLI, URL, environment secrets or commit path.
// Only the disposable PostgreSQL fixture can supply this dedicated client.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {migrationFiles} from '../../src/server/db/migrations.js';

const rawMetrics=readFileSync(new URL('../../src/server/modules/achievements/metrics.sql',import.meta.url),'utf8');
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function check(ok,reason){if(!ok)throw Error(reason);}
const idPattern=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const room='SELECT id FROM cinema_rooms WHERE owner_id=ANY($1)';
const dialog='SELECT id FROM conversations WHERE user_a_id=ANY($1) OR user_b_id=ANY($1)';
const message='SELECT id FROM direct_messages WHERE conversation_id IN ('+dialog+')';
const notice=`recipient_id=ANY($1) OR sender_id=ANY($1) OR conversation_id IN (${dialog})
  OR message_id IN (${message})`;
const user='user_id=ANY($1)', both='user_a_id=ANY($1) OR user_b_id=ANY($1)';
const links='a=ANY($1) OR b=ANY($1)';

// A closed list. Anything not in the deletion set must match the predicted
// survivor digest, including columns introduced by a reviewed schema upgrade.
const removed={
  users:'id=ANY($1)',profile_privacy:user,auth_sessions:user,recovery_codes:user,friendships:both,
  cinema_rooms:'owner_id=ANY($1)',conversations:both,
  conversation_members:`conversation_id IN (${dialog})`,direct_messages:`conversation_id IN (${dialog})`,
  watch_sessions:false,watch_participants:user,watch_credits:user,shared_watch_intervals:both,
  profile_watch_exclusions:'profile_id=ANY($1) OR partner_id=ANY($1)',watch_movie_details:false,
  watch_room_movie_details:`room_id IN (${room})`,cinema_room_chats:`room_id IN (${room})`,
  film_ratings:user,film_metadata_cache:false,user_achievements:user,achievement_jobs:user,
  achievement_calendar:false,achievement_friends:links,achievement_chat:user,
  achievement_spins:`room_id IN (${room})`,achievement_endings:false,achievement_finishes:links,
  achievement_progress_snapshots:user,achievement_notification_claims:user,
  notifications:notice,notification_preferences:user,push_subscriptions:user,push_preferences:user,
  push_deliveries:`notification_id IN (SELECT id FROM notifications WHERE ${notice})
                   OR subscription_id IN (SELECT id FROM push_subscriptions WHERE ${user})`,
  control_owner:false,control_audit:false,control_announcements:false,control_releases:false,
  control_recovery:false,admin_recovery_settings:false,admin_recovery_requests:user,schema_migrations:false
};
const names=Object.keys(removed).sort();
const cleanState=`CASE WHEN jsonb_typeof(state->'badges')='object'
  THEN jsonb_set(state,'{badges}',(state->'badges')-ARRAY(
    SELECT replace(u::text,'-','') FROM unnest($1::uuid[]) u UNION ALL SELECT u::text FROM unnest($1::uuid[]) u))
  ELSE state END`;
const clearRoom=`guest_id=CASE WHEN guest_id=ANY($1) THEN NULL ELSE guest_id END,
  invite_for=CASE WHEN invite_for=ANY($1) THEN NULL ELSE invite_for END,
  invite_hash=CASE WHEN invite_for=ANY($1) THEN NULL ELSE invite_hash END,
  invite_expires_at=CASE WHEN invite_for=ANY($1) THEN NULL ELSE invite_expires_at END,
  state=${cleanState}`;
const normalizeRoom=`to_jsonb(t)||jsonb_build_object('state',${cleanState},
  'guest_id',CASE WHEN guest_id=ANY($1) THEN NULL ELSE guest_id END,
  'invite_for',CASE WHEN invite_for=ANY($1) THEN NULL ELSE invite_for END,
  'invite_hash',CASE WHEN invite_for=ANY($1) THEN NULL ELSE invite_hash END,
  'invite_expires_at',CASE WHEN invite_for=ANY($1) THEN NULL ELSE invite_expires_at END)`;

// Hash on the database side. No plaintext message, password hash, token or avatar key is returned.
async function inventory(db,targets,after=false){
  const result={};
  for(const name of names){
    const drop=after?'false':removed[name]||'false';
    let expected='to_jsonb(t)';
    if(!after&&name==='cinema_rooms')expected=normalizeRoom;
    if(after&&name==='achievement_progress_snapshots')
      expected="to_jsonb(t)||jsonb_build_object('metrics',metrics-'retained')";
    const {rows:[row]}=await db.query(`WITH data AS (
      SELECT (${drop}) IS TRUE AS gone, to_jsonb(t) AS original, ${expected} AS survivor
      FROM public.${name} t WHERE cardinality($1::uuid[])=3
    ), hashes AS (
      SELECT gone,encode(sha256(convert_to(original::text,'UTF8')),'hex') AS original,
        encode(sha256(convert_to(survivor::text,'UTF8')),'hex') AS expected FROM data
    ) SELECT count(*) FILTER(WHERE gone)::int AS removed,count(*) FILTER(WHERE NOT gone)::int AS kept,
       encode(sha256(convert_to(coalesce(string_agg(original,'' ORDER BY original),''),'UTF8')),'hex') AS full,
       encode(sha256(convert_to(coalesce(string_agg(expected,'' ORDER BY expected) FILTER(WHERE NOT gone),''),'UTF8')),'hex') AS survivor
       FROM hashes`,[targets]);
    result[name]=row;
  }
  return result;
}

async function verifyTables(db){
  const {rows}=await db.query(`SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace
    AND relkind IN ('r','p','f') ORDER BY relname`);
  check(isDeepStrictEqual(rows.map(r=>r.relname).sort(),names),'Schema drift');
  const {rows:[unsafe]}=await db.query(`SELECT EXISTS(
    SELECT FROM pg_constraint c JOIN pg_class src ON src.oid=c.conrelid
    WHERE c.contype='f' AND c.confrelid IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace)
      AND src.relnamespace<>'public'::regnamespace) AS external`);
  check(!unsafe.external,'External dependency');
}

async function preflight(db,ids){
  check(Array.isArray(ids)&&ids.length===5&&new Set(ids).size===5&&ids.every(v=>typeof v==='string'&&idPattern.test(v)),'Invalid reviewed roster');
  const targets=ids.slice(2);
  // Read the inventory only after all writers have been excluded. Use a
  // fresh statement snapshot to include any writer that finished before LOCK.
  await db.query('LOCK TABLE '+names.map(n=>'public.'+n).join(',')+' IN SHARE ROW EXCLUSIVE MODE NOWAIT');
  await verifyTables(db);
  const applied=(await db.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map(r=>r.name);
  check(['027_admin_recovery.sql','028_personal_symbols.sql'].includes(applied.at(-1))&&
    isDeepStrictEqual(applied,migrationFiles.slice(0,applied.length)),'Unreviewed migration list');
  const {rows:[match]}=await db.query(`SELECT count(*)=5 AND bool_and(public_id BETWEEN 1 AND 5 AND
    id=($1::uuid[])[public_id::int] AND role=CASE WHEN public_id=1 THEN 'creator' ELSE 'member' END)
    AND (SELECT count(*)=1 AND bool_and(user_id=($1::uuid[])[1]) FROM control_owner) AS ok FROM users`,[ids]);
  check(match.ok,'Roster or owner changed');
  const guards=[
    ['Active extra session','SELECT FROM auth_sessions WHERE user_id=ANY($1) AND revoked_at IS NULL AND expires_at>clock_timestamp()'],
    ['Live recovery request',`SELECT FROM admin_recovery_requests WHERE user_id=ANY($1)
      AND status IN ('pending_identity','challenge_sent','approved') AND expires_at>clock_timestamp()
      AND (grant_expires_at IS NULL OR grant_expires_at>clock_timestamp())`],
    ['Fresh playback',"SELECT FROM watch_sessions WHERE status='running' AND updated_at>now()-interval '25 seconds'"],
    ['Delivery in progress','SELECT FROM push_deliveries WHERE lease_until>now() AND finished_at IS NULL'],
    ['Pending invitation in protected room',`SELECT FROM cinema_rooms WHERE NOT owner_id=ANY($1)
      AND invite_for IS NULL AND invite_hash IS NOT NULL AND invite_expires_at>clock_timestamp()`],
    ['Session owner mismatch','SELECT FROM push_subscriptions p JOIN auth_sessions s ON s.id=p.session_id WHERE p.user_id<>s.user_id'],
    ['Protected room evidence',`SELECT FROM watch_sessions WHERE room_id IN (${room})
      UNION ALL SELECT FROM achievement_chat WHERE room_id IN (${room}) AND NOT user_id=ANY($1)
      UNION ALL SELECT FROM direct_messages WHERE room_id IN (${room}) AND conversation_id NOT IN (${dialog})
      UNION ALL SELECT FROM cinema_rooms WHERE owner_id=ANY($1) AND
       (history<>'[]'::jsonb OR coalesce(state->'letters','[]'::jsonb)<>'[]'::jsonb)
      UNION ALL SELECT FROM cinema_room_chats WHERE room_id IN (${room}) OR guest_id=ANY($1)`],
    ['Ambiguous message membership',`SELECT FROM conversation_members m JOIN conversations c ON c.id=m.conversation_id
      WHERE m.user_id NOT IN(c.user_a_id,c.user_b_id)`],
    ['Ambiguous message notification',`SELECT FROM notifications n JOIN direct_messages m ON n.message_id=m.id
      WHERE n.kind IN ('message','invite') AND n.conversation_id IS DISTINCT FROM m.conversation_id`],
    ['Protected pair notification',`SELECT FROM notifications WHERE (${notice}) AND conversation_id IN
      (SELECT id FROM conversations WHERE NOT (user_a_id=ANY($1) OR user_b_id=ANY($1)))`],
    ['Visible shared history would change',`SELECT FROM profile_shared_watch_intervals s LEFT JOIN watch_participants p
      ON p.user_id=s.profile_id AND p.watch_session_id=s.watch_session_id
      WHERE NOT s.profile_id=ANY($1) AND s.partner_id=ANY($1) AND p.history_deleted_at IS NULL`],
    ['Protected publication or audit reference',`SELECT FROM control_announcements WHERE author=ANY($1)
      UNION ALL SELECT FROM control_audit WHERE actor=ANY($1) OR target IN (SELECT u::text FROM unnest($1::uuid[]) u)`],
    ['Shared avatar object',`SELECT FROM users x JOIN users k ON k.avatar_key=x.avatar_key
      WHERE x.id=ANY($1) AND NOT k.id=ANY($1)`],
    ['Historical counters already present',"SELECT FROM achievement_progress_snapshots WHERE metrics ? 'retained'"]
  ];
  for(const [reason,sql] of guards){
    const {rows:[r]}=await db.query('SELECT EXISTS ('+sql+') AS blocked',sql.includes('$1')?[targets]:[]);
    check(!r.blocked,reason);
  }
  return targets;
}

async function metrics(db,keep){
  const totals=[];
  for(const id of keep)totals.push((await db.query(rawMetrics,[id])).rows[0]);
  return totals;
}
async function historical(db,keep,before){
  const after=await metrics(db,keep),changes=[];
  for(const [index,id] of keep.entries()){
    const delta={};
    for(const [key,value] of Object.entries(before[index])){
      const diff=Number(value??0)-Number(after[index][key]??0);
      if(!diff)continue;
      check(['seconds','messages','friends'].includes(key)&&Number.isSafeInteger(diff)&&diff>0,'Unexpected metric change');
      delta[key]=diff;
    }
    if(Object.keys(delta).length){
      const saved=await db.query(`UPDATE achievement_progress_snapshots
        SET metrics=jsonb_set(metrics,'{retained}',$2::jsonb)
        WHERE user_id=$1 AND jsonb_typeof(metrics)='object' AND NOT metrics ? 'retained'
        RETURNING metrics->'retained' AS contribution`,[id,JSON.stringify(delta)]);
      check(saved.rowCount===1&&isDeepStrictEqual(saved.rows[0].contribution,delta),'Invalid progress snapshot');
    }
    changes.push(delta);
  }
  return changes;
}

async function simulate(db,ids,reviewed){
  const targets=await preflight(db,ids),keep=ids.slice(0,2);
  const baseline=await inventory(db,targets);
  const fingerprint=digest({ids,baseline});
  if(reviewed)check(reviewed.fingerprint===fingerprint,'Reviewed data changed');
  const {rows:[edits]}=await db.query(`SELECT count(*)::int AS rooms FROM cinema_rooms WHERE NOT owner_id=ANY($1)
    AND (guest_id=ANY($1) OR invite_for=ANY($1) OR state IS DISTINCT FROM (${cleanState}))`,[targets]);
  const before=await metrics(db,keep);
  await db.query(`DELETE FROM notifications WHERE ${notice}`,[targets]);
  await db.query('DELETE FROM admin_recovery_requests WHERE user_id=ANY($1)',[targets]);
  await db.query(`UPDATE cinema_rooms SET ${clearRoom} WHERE NOT owner_id=ANY($1)
    AND (guest_id=ANY($1) OR invite_for=ANY($1) OR state IS DISTINCT FROM (${cleanState}))`,[targets]);
  await db.query(`DELETE FROM watch_room_movie_details WHERE room_id IN (${room})`,[targets]);
  await db.query('DELETE FROM cinema_rooms WHERE owner_id=ANY($1)',[targets]);
  const deleted=await db.query('DELETE FROM users WHERE id=ANY($1) RETURNING id',[targets]);
  check(isDeepStrictEqual(deleted.rows.map(r=>r.id).sort(),[...targets].sort()),'Unexpected deletion set');
  const retained=await historical(db,keep,before);
  await db.query('SET CONSTRAINTS ALL IMMEDIATE');
  await verifyTables(db);
  // Normalization in inventory ignores just this one new field. Check it
  // separately after deferred constraints and triggers have completed.
  for(const [i,id] of keep.entries()){
    const {rows:[row]}=await db.query("SELECT metrics->'retained' AS carry FROM achievement_progress_snapshots WHERE user_id=$1",[id]);
    check(isDeepStrictEqual(row?.carry??{},retained[i]),'Unexpected historical contribution');
  }
  const final=await inventory(db,targets,true);
  for(const name of names)
    check(final[name].kept===baseline[name].kept&&final[name].survivor===baseline[name].survivor,'Survivor mismatch: '+name);
  const residue=await db.query(`WITH ids AS (SELECT replace(u::text,'-','') AS token FROM unnest($1::uuid[]) u),
    docs AS (SELECT state::text||history::text AS body FROM cinema_rooms
      UNION ALL SELECT messages::text FROM cinema_room_chats
      UNION ALL SELECT metadata::text||source_key FROM notifications)
    SELECT FROM docs,ids WHERE strpos(replace(lower(body),'-',''),token)>0 LIMIT 1`,[targets]);
  check(!residue.rowCount,'Unreviewed embedded reference');
  const updated={cinema_rooms:edits.rooms,achievement_progress_snapshots:retained.filter(x=>Object.keys(x).length>0).length};
  const result={fingerprint,retained,updated,removed:Object.fromEntries(names.map(n=>[n,baseline[n].removed]))};
  if(reviewed)check(isDeepStrictEqual(result,reviewed),'Effect changed');
  return result;
}

// Both the discovery pass and the confirmation rehearsal end in ROLLBACK.
// The callback may examine the isolated result before the unconditional rollback.
export async function rehearse(db,ids,reviewed,inspect){
  check(db.host==='127.0.0.1'&&db.user==='fixture'&&db.database==='postgres','Local fixture only');
  await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  try{
    await db.query("SET LOCAL search_path=pg_catalog,public,pg_temp; SET LOCAL TIME ZONE 'UTC'; SET LOCAL row_security=off; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='15s'; SET LOCAL idle_in_transaction_session_timeout='45s'");
    const {rows:[identity]}=await db.query(`SELECT current_database()='postgres' AND current_user='fixture'
      AND inet_server_addr()='127.0.0.1'::inet AND NOT pg_is_in_recovery() AS ok`);
    check(identity.ok,'Local database identity mismatch');
    const result=await simulate(db,ids,reviewed);
    if(inspect)await inspect(db,result);
    return result;
  }finally{await db.query('ROLLBACK');}
}
