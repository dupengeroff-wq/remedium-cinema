-- Additive only. Existing awards and their original earned_at are untouched.
ALTER TABLE user_achievements ADD COLUMN notified_at timestamptz;
CREATE INDEX achievement_unnotified ON user_achievements(user_id,earned_at) WHERE notified_at IS NULL;
CREATE TABLE achievement_progress_snapshots (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK(version>0),
  metrics jsonb NOT NULL,
  calculated_at timestamptz NOT NULL DEFAULT now()
);
-- A short durable claim prevents two live devices from presenting the same awards.
-- Expiration permits recovery after the browser is closed without acknowledgement.
CREATE TABLE achievement_notification_claims (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token uuid NOT NULL,
  achievement_ids text[] NOT NULL CHECK(cardinality(achievement_ids)>0),
  expires_at timestamptz NOT NULL
);
