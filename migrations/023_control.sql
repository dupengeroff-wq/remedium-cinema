-- Freeze the identity already established by 017. There is no assignment API.
CREATE TABLE control_owner (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id)
);
INSERT INTO control_owner(user_id) SELECT id FROM users WHERE role='creator';
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM control_owner) THEN RAISE EXCEPTION 'Missing creator'; END IF;
END $$;

CREATE TABLE control_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  request_id uuid NOT NULL,
  actor uuid,
  action text NOT NULL CHECK(length(action)<=40),
  target text CHECK(length(target)<=64),
  result text NOT NULL CHECK(result IN ('ok','denied','failed','duplicate')),
  reason text CHECK(length(reason)<=48)
);
CREATE INDEX control_audit_time ON control_audit(happened_at DESC);
CREATE INDEX control_audit_failures ON control_audit(actor,happened_at) WHERE action='verify';
CREATE FUNCTION control_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Append only'; END $$;
CREATE TRIGGER control_keep_audit BEFORE UPDATE OR DELETE OR TRUNCATE ON control_audit
  FOR EACH STATEMENT EXECUTE FUNCTION control_append_only();

CREATE TABLE control_announcements (
  id uuid PRIMARY KEY,
  author uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL CHECK(kind IN ('release','theme','feature','info','maintenance','technical')),
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 100),
  description text NOT NULL CHECK(length(description) BETWEEN 1 AND 280),
  href text NOT NULL CHECK(href IN ('','/','/profile','/friends','/messages','/achievements')),
  audience text NOT NULL CHECK(audience IN ('self','all')),
  push boolean NOT NULL,
  sent_at timestamptz,
  action_id bigint UNIQUE REFERENCES control_audit(id),
  recipients integer, queued integer,
  accepted integer NOT NULL DEFAULT 0, invalid integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0, skipped integer NOT NULL DEFAULT 0
);
CREATE INDEX control_announcements_time ON control_announcements(created_at DESC,id);
CREATE INDEX control_notifications_source ON notifications(source_key) WHERE kind='system';

-- Keep 022 and its permission checks intact. Suppress optional delivery before
-- any job can become visible, including to a previous version during rollback.
ALTER TABLE push_deliveries ADD COLUMN control_id uuid REFERENCES control_announcements(id),
  ADD COLUMN outcome text CHECK(outcome IN ('accepted','invalid','failed','skipped'));
CREATE INDEX control_delivery ON push_deliveries(control_id) WHERE control_id IS NOT NULL;
CREATE FUNCTION control_delivery_policy() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE meta jsonb;
BEGIN
  SELECT metadata INTO meta FROM notifications WHERE id=NEW.notification_id AND kind='system';
  IF meta ? 'announcement' THEN
    IF meta->>'push' IS DISTINCT FROM 'true' THEN RETURN NULL; END IF;
    NEW.control_id := (meta->>'announcement')::uuid;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER control_delivery_policy BEFORE INSERT ON push_deliveries
  FOR EACH ROW EXECUTE FUNCTION control_delivery_policy();
-- Preserve observed provider results beyond the queue's 30-day cleanup.
CREATE FUNCTION control_delivery_result() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE control_announcements SET
    accepted=accepted+(NEW.outcome='accepted')::int,invalid=invalid+(NEW.outcome='invalid')::int,
    failed=failed+(NEW.outcome='failed')::int,skipped=skipped+(NEW.outcome='skipped')::int
  WHERE id=NEW.control_id;
  RETURN NEW;
END $$;
CREATE TRIGGER control_delivery_result AFTER UPDATE OF outcome ON push_deliveries
  FOR EACH ROW WHEN(NEW.control_id IS NOT NULL AND OLD.outcome IS NULL AND NEW.outcome IS NOT NULL)
  EXECUTE FUNCTION control_delivery_result();

-- Dated, operator-verified observations. No API permits clients to write these.
CREATE TABLE control_releases (
  commit_sha text PRIMARY KEY CHECK(commit_sha ~ '^[0-9a-f]{40}$'),
  deployed_at timestamptz NOT NULL, qa_run bigint NOT NULL CHECK(qa_run>0), checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE control_recovery (
  checked_at timestamptz PRIMARY KEY DEFAULT now(), window_seconds integer,
  anchor_kind text CHECK(anchor_kind IN ('branch','snapshot')), anchor_at timestamptz, anchor_until timestamptz,
  earliest_at timestamptz, backup_at timestamptz, bytes bigint, verified_at timestamptz, restored_at timestamptz,
  status text CHECK(status IN ('verified','failed'))
);

-- Content is immutable even while aggregate delivery counters advance.
CREATE FUNCTION control_protect_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.sent_at IS NOT NULL AND
    (to_jsonb(OLD) - ARRAY['accepted','invalid','failed','skipped']) IS DISTINCT FROM
    (to_jsonb(NEW) - ARRAY['accepted','invalid','failed','skipped']) THEN
    RAISE EXCEPTION 'Published announcement is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER control_protect_publication BEFORE UPDATE ON control_announcements
  FOR EACH ROW EXECUTE FUNCTION control_protect_publication();
