import {query} from '../../db/pool.js';

export const categories=Object.freeze({
  messages:'Личные сообщения',
  friends:'Заявки в друзья',
  invites:'Приглашения в кинозал',
  achievements:'Достижения',
  updates:'Информационные обновления'
});

const enabled="coalesce(p.settings->n.category,'true'::jsonb) = 'true'::jsonb";
const preferences='SELECT settings FROM notification_preferences WHERE user_id=$1';
const count=`
  SELECT count(DISTINCT CASE WHEN n.kind='message' AND n.conversation_id IS NOT NULL
    THEN n.conversation_id::text ELSE n.id::text END)::int AS unread,
    coalesce(max(n.id),0)::text AS through,statement_timestamp() AS "serverNow"
  FROM notifications n LEFT JOIN prefs p ON true
  WHERE n.recipient_id=$1 AND n.read_at IS NULL AND ${enabled}`;

export async function notificationCount(user) {
  const {rows:[result]}=await query(`WITH prefs AS (${preferences}) ${count}`,[user]);
  return result;
}

export async function notificationPage(user,{unread,before,limit}) {
  const {rows}=await query(`
    WITH prefs AS (${preferences}), summary AS (${count})
    SELECT summary.*,item.*
    FROM summary LEFT JOIN LATERAL (
      SELECT n.*,to_char(n.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,${enabled} AS enabled,
        u.nickname,u.avatar_key,
        d.id IS NOT NULL AS message_exists,d.invite_code,
        r.owner_id AS room_owner,r.guest_id AS room_guest,r.invite_for AS room_invite_for,
        r.invite_hash AS room_invite_hash,r.invite_expires_at AS room_invite_expires_at,
        f.status AS friend_status,
        CASE WHEN n.kind='message' AND n.conversation_id IS NOT NULL THEN
          (SELECT count(*)::int FROM notifications related
            WHERE related.recipient_id=n.recipient_id AND related.kind='message'
              AND related.conversation_id=n.conversation_id AND related.read_at IS NULL)
        ELSE (n.read_at IS NULL)::int END AS group_unread
      FROM (
        SELECT n.* FROM notifications n LEFT JOIN prefs p ON true
        WHERE n.recipient_id=$1
          AND (NOT $2::boolean OR (n.read_at IS NULL AND ${enabled}))
          AND ($3::timestamptz IS NULL OR (n.created_at,n.id)<($3,$4::bigint))
          AND (n.kind<>'message' OR n.conversation_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM notifications newer
            WHERE newer.recipient_id=n.recipient_id AND newer.conversation_id=n.conversation_id
              AND newer.kind='message' AND newer.id>n.id))
        ORDER BY n.created_at DESC,n.id DESC LIMIT $5
      ) n
      LEFT JOIN prefs p ON true
      LEFT JOIN users u ON u.id=n.sender_id
      LEFT JOIN conversation_members m ON m.conversation_id=n.conversation_id AND m.user_id=n.recipient_id
      LEFT JOIN direct_messages d ON d.id=n.message_id AND d.conversation_id=m.conversation_id AND d.deleted_at IS NULL
      LEFT JOIN cinema_rooms r ON n.kind='invite' AND r.id=d.room_id
      LEFT JOIN friendships f ON n.kind='friend_request'
        AND f.user_a_id=least(n.recipient_id,n.sender_id) AND f.user_b_id=greatest(n.recipient_id,n.sender_id)
        AND notification_friendship_key(f.requester_id,f.created_at)=n.source_key
      ORDER BY n.created_at DESC,n.id DESC
    ) item ON true ORDER BY item.created_at DESC,item.id DESC`,
    [user,unread,before?.at??null,before?.id??null,limit+1]);
  const {unread:total,through,serverNow}=rows[0];
  return {unread:total,through,serverNow,rows:rows.filter(row=>row.id)};
}

export async function markNotification(user,id) {
  return query(`
    WITH selected AS (
      SELECT id,kind,conversation_id FROM notifications WHERE recipient_id=$1 AND id=$2
    )
    UPDATE notifications n SET read_at=statement_timestamp() FROM selected s
    WHERE n.recipient_id=$1 AND n.read_at IS NULL
      AND (n.id=s.id OR (s.kind='message' AND n.kind='message' AND n.conversation_id=s.conversation_id AND n.id<=s.id))
    RETURNING n.id`,[user,id]);
}

export async function markNotifications(user,through) {
  return query(`
    WITH prefs AS (${preferences})
    UPDATE notifications n SET read_at=statement_timestamp()
    WHERE n.recipient_id=$1 AND n.id<=$2 AND n.read_at IS NULL
      AND coalesce((SELECT settings->n.category FROM prefs),'true'::jsonb)='true'::jsonb`,
    [user,through]);
}

const withDefaults=settings=>Object.fromEntries(Object.keys(categories).map(key=>[key,settings?.[key]!==false]));

export async function notificationSettings(user) {
  const {rows:[row]}=await query(preferences,[user]);
  return withDefaults(row?.settings);
}

export async function saveNotificationSettings(user,patch) {
  const {rows:[row]}=await query(`
    INSERT INTO notification_preferences(user_id,settings) VALUES($1,$2)
    ON CONFLICT(user_id) DO UPDATE SET settings=notification_preferences.settings || excluded.settings
    RETURNING settings`,[user,patch]);
  return withDefaults(row.settings);
}
