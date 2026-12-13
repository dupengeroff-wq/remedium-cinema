// Account-wide activity and atomic one-time delivery; database clock is authoritative.
export async function touchReturnActivity(db, ids, force=false) {
  if (!ids.length) return;
  await db.query(`UPDATE users SET
    welcome_pending_days=CASE WHEN welcome_last_active_at <= now()-interval '240 hours'
      THEN floor(extract(epoch FROM (now()-welcome_last_active_at))/86400)::integer
      ELSE welcome_pending_days END,
    welcome_last_active_at=now()
    WHERE id=ANY($1::uuid[]) AND ($2::boolean OR welcome_last_active_at IS NULL
      OR welcome_last_active_at<=now()-interval '5 minutes')`,[ids,force]);
}
export async function claimReturnWelcome(db,id) {
  // Row lock serializes claims across devices. The old value is returned only once.
  const {rows}=await db.query(`WITH pending AS MATERIALIZED (
    SELECT id,welcome_pending_days AS days FROM users
    WHERE id=$1 AND welcome_pending_days>=10 FOR UPDATE
  ) UPDATE users u SET welcome_pending_days=NULL FROM pending p
    WHERE u.id=p.id RETURNING p.days`,[id]);
  return rows[0]?.days ?? null;
}
