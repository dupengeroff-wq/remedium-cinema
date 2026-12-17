-- Additive, default off. Never apply automatically to a production database.
ALTER TABLE users ADD COLUMN recovery_credential_epoch bigint NOT NULL DEFAULT 0;
CREATE FUNCTION recovery_credential_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN
   NEW.recovery_credential_epoch := OLD.recovery_credential_epoch + 1;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER recovery_epoch BEFORE UPDATE OF password_hash ON users FOR EACH ROW EXECUTE FUNCTION recovery_credential_changed();
CREATE TABLE admin_recovery_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO admin_recovery_settings DEFAULT VALUES;
CREATE TABLE admin_recovery_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  credential_epoch bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '24 hours'),
  status text NOT NULL DEFAULT 'pending_identity' CHECK (status IN ('pending_identity','challenge_sent','approved','completed','denied','cancelled')),
  binding_id text,
  browser_hash text CHECK(browser_hash IS NULL OR browser_hash ~ '^[0-9a-f]{64}$'),
  grant_expires_at timestamptz,
  decided_at timestamptz,
  CHECK (status NOT IN ('challenge_sent','approved') OR binding_id IS NOT NULL),
  CHECK ((status IN ('pending_identity','challenge_sent','approved')) = (browser_hash IS NOT NULL)),
  CHECK ((status='approved') = (grant_expires_at IS NOT NULL))
);
CREATE INDEX admin_recovery_user_time ON admin_recovery_requests(user_id,created_at DESC);
CREATE INDEX admin_recovery_time ON admin_recovery_requests(created_at DESC,id);
CREATE UNIQUE INDEX admin_recovery_one_pending ON admin_recovery_requests(user_id) WHERE status IN ('pending_identity','challenge_sent','approved');
CREATE UNIQUE INDEX admin_recovery_one_browser ON admin_recovery_requests(browser_hash) WHERE browser_hash IS NOT NULL;
