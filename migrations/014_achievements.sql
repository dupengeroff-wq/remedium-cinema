CREATE TABLE IF NOT EXISTS user_achievements (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 achievement_id smallint NOT NULL CHECK (achievement_id BETWEEN 1 AND 30),
 earned_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id, achievement_id)
);
