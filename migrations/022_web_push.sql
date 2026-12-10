ALTER TABLE auth_sessions ADD COLUMN push_detached_at timestamptz;

CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES auth_sessions(id) ON DELETE CASCADE,
  binding uuid NOT NULL DEFAULT gen_random_uuid(),
  endpoint text NOT NULL UNIQUE CHECK(length(endpoint) BETWEEN 1 AND 2048),
  p256dh text NOT NULL CHECK(length(p256dh)=87),
  auth_key text NOT NULL CHECK(length(auth_key)=22),
  expiration_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  last_success_at timestamptz,
  disabled_at timestamptz,
  next_send_at timestamptz NOT NULL DEFAULT '-infinity'
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id) WHERE disabled_at IS NULL;
CREATE INDEX push_subscriptions_session ON push_subscriptions(session_id) WHERE disabled_at IS NULL;

CREATE TABLE push_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  settings jsonb NOT NULL CHECK(jsonb_typeof(settings)='object' AND octet_length(settings::text)<=256)
);

CREATE TABLE push_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id bigint NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  binding uuid NOT NULL,
  due_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (statement_timestamp()+interval '30 minutes'),
  lease uuid,
  lease_until timestamptz,
  attempts smallint NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
  finished_at timestamptz,
  UNIQUE(notification_id,subscription_id)
);
CREATE INDEX push_deliveries_pending ON push_deliveries(due_at,id) WHERE finished_at IS NULL;
CREATE INDEX push_deliveries_subscription ON push_deliveries(subscription_id) WHERE finished_at IS NULL;
CREATE INDEX push_deliveries_finished ON push_deliveries(finished_at) WHERE finished_at IS NOT NULL;

CREATE FUNCTION enqueue_notification_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.read_at IS NOT NULL OR NEW.category='technical' THEN RETURN NEW; END IF;
  INSERT INTO push_deliveries(notification_id,subscription_id,binding,due_at)
  SELECT NEW.id,p.id,p.binding,statement_timestamp()+interval '5 seconds'
  FROM push_subscriptions p
  JOIN auth_sessions s ON s.id=p.session_id AND s.user_id=p.user_id
  LEFT JOIN push_preferences pref ON pref.user_id=p.user_id
  WHERE p.user_id=NEW.recipient_id AND p.disabled_at IS NULL
    AND (p.expiration_at IS NULL OR p.expiration_at>statement_timestamp())
    AND s.revoked_at IS NULL AND s.push_detached_at IS NULL AND s.expires_at>statement_timestamp()
    AND (pref.settings->NEW.category) IS DISTINCT FROM 'false'::jsonb
  ON CONFLICT(notification_id,subscription_id) DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER enqueue_notification_push AFTER INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION enqueue_notification_push();

CREATE FUNCTION deactivate_revoked_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE push_subscriptions SET disabled_at=statement_timestamp()
    WHERE session_id=NEW.id AND disabled_at IS NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER deactivate_revoked_push AFTER UPDATE OF revoked_at,push_detached_at ON auth_sessions
  FOR EACH ROW WHEN((NEW.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) OR
    (NEW.push_detached_at IS NOT NULL AND NEW.push_detached_at IS DISTINCT FROM OLD.push_detached_at))
  EXECUTE FUNCTION deactivate_revoked_push();
