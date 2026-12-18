import {randomUUID} from 'node:crypto';
import {query,transaction} from '../../db/pool.js';
import {ensure} from '../../http/helpers.js';

export const pushCategories=Object.freeze({
  messages:'Личные сообщения',invites:'Приглашения',friends:'Друзья',achievements:'Достижения',updates:'Новости сайта'
});
const activeSession='s.revoked_at IS NULL AND s.push_detached_at IS NULL AND s.expires_at>statement_timestamp()';
const categoryEnabled="(pref.settings->n.category) IS DISTINCT FROM 'false'::jsonb";
const activeDevice=`p.disabled_at IS NULL AND (p.expiration_at IS NULL OR p.expiration_at>statement_timestamp())`;
const defaults=settings=>({...Object.fromEntries(Object.keys(pushCategories).map(key=>[key,settings?.[key]!==false])),messagePreview:settings?.messagePreview===true,eventPreview:settings?.eventPreview===true,compactPush:settings?.compactPush===true});

export async function prefs(user,session) {
  const {rows:[row]}=await query(`SELECT
    (SELECT settings FROM push_preferences WHERE user_id=$1) AS settings,
    EXISTS(SELECT 1 FROM push_subscriptions p WHERE p.user_id=$1 AND p.session_id=$2 AND ${activeDevice}) AS enabled`,[user,session]);
  return {settings:defaults(row.settings),enabled:row.enabled};
}

export async function savePrefs(user,settings) {
  const {rows:[row]}=await query(`INSERT INTO push_preferences(user_id,settings) VALUES($1,$2)
    ON CONFLICT(user_id) DO UPDATE SET settings=push_preferences.settings || excluded.settings
    RETURNING settings`,[user,settings]);
  return defaults(row.settings);
}

export async function subscribe(user,session,{endpoint,p256dh,auth,expiration}) {
  await transaction(async db=>{
    const verified=await db.query(`SELECT 1 FROM auth_sessions s WHERE s.id=$1 AND s.user_id=$2 AND ${activeSession} FOR UPDATE`,[session,user]);
    ensure(verified.rowCount,401,'Войди в аккаунт.');
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,22716))',[user]);
    const {rows:[limit]}=await db.query(`SELECT count(*)::int AS active FROM push_subscriptions p
      JOIN auth_sessions s ON s.id=p.session_id AND s.user_id=p.user_id
      WHERE p.user_id=$1 AND p.endpoint<>$2 AND ${activeDevice} AND ${activeSession}`,[user,endpoint]);
    ensure(limit.active<8,409,'Достигнут предел подписок. Отключи уведомления на одном из устройств.');
    const {rowCount}=await db.query(`
      INSERT INTO push_subscriptions(user_id,session_id,endpoint,p256dh,auth_key,expiration_at)
      VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, session_id=excluded.session_id,
        expiration_at=excluded.expiration_at, disabled_at=NULL,
        binding=CASE WHEN push_subscriptions.session_id=excluded.session_id AND push_subscriptions.disabled_at IS NULL
          THEN push_subscriptions.binding ELSE excluded.binding END,
        next_send_at=CASE WHEN push_subscriptions.session_id=excluded.session_id THEN push_subscriptions.next_send_at ELSE '-infinity' END
      WHERE push_subscriptions.p256dh=excluded.p256dh AND push_subscriptions.auth_key=excluded.auth_key
        AND (push_subscriptions.user_id=excluded.user_id OR push_subscriptions.disabled_at IS NOT NULL OR NOT EXISTS(
          SELECT 1 FROM auth_sessions s WHERE s.id=push_subscriptions.session_id AND ${activeSession}))
      RETURNING id`,[user,session,endpoint,p256dh,auth,expiration]);
    ensure(rowCount,409,'Подписку не удалось использовать. Отключи её на устройстве и включи заново.');
  });
}

export async function unsubscribe(user,session,endpoint) {
  await query(`UPDATE push_subscriptions SET disabled_at=statement_timestamp()
    WHERE user_id=$1 AND session_id=$2 AND ($3::text IS NULL OR endpoint=$3) AND disabled_at IS NULL`,[user,session,endpoint]);
}

export async function opening(id,user,session) {
  const {rows:[row]}=await query(`
    SELECT n.metadata->>'href' AS href,n.source_key,n.kind,n.conversation_id,n.sender_id,n.category,p.binding,
      n.read_at IS NULL AND j.expires_at>statement_timestamp() AS "show",
      dm.id IS NOT NULL AS message_exists,
      (pref.settings->'messagePreview')='true'::jsonb AS message_preview,
      (pref.settings->'eventPreview')='true'::jsonb AS event_preview,
      (pref.settings->'compactPush')='true'::jsonb AS compact_push,
      CASE WHEN n.read_at IS NULL AND j.expires_at>statement_timestamp() AND ((n.kind='message' AND (pref.settings->'messagePreview')='true'::jsonb) OR (n.kind IN ('friend_request','friend_accepted','invite') AND (pref.settings->'eventPreview')='true'::jsonb)) THEN sender.nickname END AS sender_name,
      CASE WHEN n.kind='message' AND n.read_at IS NULL AND j.expires_at>statement_timestamp() AND (pref.settings->'messagePreview')='true'::jsonb THEN dm.body END AS message_body,
      f.status='pending' AS incoming
    FROM push_deliveries j JOIN push_subscriptions p ON p.id=j.subscription_id AND p.binding=j.binding
    JOIN notifications n ON n.id=j.notification_id AND n.recipient_id=p.user_id
    JOIN auth_sessions s ON s.id=p.session_id AND s.user_id=p.user_id
    LEFT JOIN push_preferences pref ON pref.user_id=p.user_id
    LEFT JOIN conversation_members m ON m.conversation_id=n.conversation_id AND m.user_id=p.user_id
    LEFT JOIN direct_messages dm ON dm.id=n.message_id AND dm.conversation_id=m.conversation_id AND dm.sender_id=n.sender_id AND dm.deleted_at IS NULL
    LEFT JOIN users sender ON sender.id=n.sender_id
    LEFT JOIN friendships f ON n.kind='friend_request'
      AND f.user_a_id=least(n.recipient_id,n.sender_id) AND f.user_b_id=greatest(n.recipient_id,n.sender_id)
      AND notification_friendship_key(f.requester_id,f.created_at)=n.source_key
    WHERE j.id=$1 AND p.user_id=$2 AND p.session_id=$3 AND ${activeDevice} AND ${activeSession} AND ${categoryEnabled}`,
    [id,user,session]);
  return row;
}

export async function claimDeliveries() {
  const lease=randomUUID();
  const {rows}=await query(`
    WITH due AS (
      SELECT id FROM push_deliveries
      WHERE finished_at IS NULL AND due_at<=statement_timestamp() AND
        (lease_until IS NULL OR lease_until<statement_timestamp())
      ORDER BY due_at,id LIMIT 12 FOR UPDATE SKIP LOCKED
    )
    UPDATE push_deliveries j SET lease=$1,lease_until=statement_timestamp()+interval '60 seconds'
    FROM due WHERE j.id=due.id RETURNING j.id,j.lease`,[lease]);
  return rows;
}

export async function prepareDelivery(job) {
  return transaction(async db=>{
    const {rows:[row]}=await db.query(`
      SELECT j.id,j.attempts,j.subscription_id,n.kind,n.conversation_id,p.endpoint,p.p256dh,p.auth_key,
        ${activeDevice} AND ${activeSession} AND ${categoryEnabled} AND n.read_at IS NULL
          AND j.expires_at>statement_timestamp() AND j.attempts<4 AS eligible,
        p.next_send_at<=statement_timestamp() AS ready,
        n.kind='message' AND EXISTS(
          SELECT 1 FROM push_deliveries newer JOIN notifications nx ON nx.id=newer.notification_id
          WHERE newer.subscription_id=p.id AND newer.binding=p.binding AND nx.kind='message'
            AND nx.conversation_id=n.conversation_id AND nx.id>n.id AND nx.read_at IS NULL
            AND nx.created_at<=n.created_at+interval '12 seconds' AND newer.expires_at>statement_timestamp()
        ) AS superseded
      FROM push_deliveries j JOIN push_subscriptions p ON p.id=j.subscription_id AND p.binding=j.binding
      JOIN notifications n ON n.id=j.notification_id AND n.recipient_id=p.user_id
      JOIN auth_sessions s ON s.id=p.session_id AND s.user_id=p.user_id
      LEFT JOIN push_preferences pref ON pref.user_id=p.user_id
      WHERE j.id=$1 AND j.lease=$2 FOR UPDATE OF p,j`,[job.id,job.lease]);
    if(!row?.eligible||row.superseded){
      await db.query(`UPDATE push_deliveries SET outcome=CASE WHEN attempts>0 THEN 'failed' ELSE 'skipped' END,finished_at=statement_timestamp(),lease=NULL,lease_until=NULL
        WHERE id=$1 AND lease=$2`,[job.id,job.lease]);
      return null;
    }
    if(!row.ready){
      await db.query(`UPDATE push_deliveries SET due_at=statement_timestamp()+interval '6 seconds',lease=NULL,lease_until=NULL
        WHERE id=$1 AND lease=$2`,[job.id,job.lease]);
      return null;
    }
    await db.query("UPDATE push_subscriptions SET next_send_at=statement_timestamp()+interval '5 seconds' WHERE id=$1",[row.subscription_id]);
    await db.query('UPDATE push_deliveries SET attempts=attempts+1 WHERE id=$1',[job.id]);
    return {...row,attempts:row.attempts+1,lease:job.lease};
  });
}

export async function finishDelivery(job,{success=false,expired=false,retry=0}={}) {
  await transaction(async db=>{
    // Keep the lock order shared with prepareDelivery. Guard against rebinding in flight.
    await db.query('SELECT id FROM push_subscriptions WHERE id=$1 FOR UPDATE',[job.subscription_id]);
    const result=await db.query(`UPDATE push_deliveries SET lease=NULL,lease_until=NULL,
       due_at=statement_timestamp()+$3::int*interval '1 second',
       outcome=CASE WHEN $3::int=0 OR expires_at<=statement_timestamp() THEN $4::text END,
       finished_at=CASE WHEN $3::int=0 OR expires_at<=statement_timestamp() THEN statement_timestamp() ELSE NULL END
       WHERE id=$1 AND lease=$2 RETURNING binding`,[job.id,job.lease,retry,success?'accepted':expired?'invalid':'failed']);
    if(!result.rowCount||!(success||expired))return;
    await db.query(`UPDATE push_subscriptions SET
      last_success_at=CASE WHEN $3 THEN statement_timestamp() ELSE last_success_at END,
      disabled_at=CASE WHEN $4 THEN coalesce(disabled_at,statement_timestamp()) ELSE disabled_at END
      WHERE id=$1 AND binding=$2`,[job.subscription_id,result.rows[0].binding,success,expired]);
  });
}
