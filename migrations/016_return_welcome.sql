ALTER TABLE users ADD COLUMN IF NOT EXISTS welcome_last_active_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS welcome_pending_days integer;
UPDATE users u SET welcome_last_active_at = COALESCE(
 (SELECT max(s.last_seen_at) FROM auth_sessions s WHERE s.user_id=u.id), u.created_at)
WHERE welcome_last_active_at IS NULL;
