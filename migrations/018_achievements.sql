-- Applied by the existing transactional migration runner.
CREATE TABLE user_achievements (
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  achievement_id text NOT NULL,
  earned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id,achievement_id)
);
CREATE TABLE achievement_jobs (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  due_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX achievement_jobs_due ON achievement_jobs(due_at);
-- Freeze the historical interpretation once, inside the migration transaction.
CREATE TABLE achievement_calendar (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  historical_zone text NOT NULL
);
INSERT INTO achievement_calendar(historical_zone)
VALUES ((SELECT name FROM pg_timezone_names WHERE name=coalesce(
  nullif(current_setting('remedium.historical_zone',true),''),'Europe/Moscow')));
ALTER TABLE watch_credits ADD COLUMN watch_zone text;
CREATE INDEX shared_a_slot ON shared_watch_intervals(user_a_id,slot);
-- Friendship rows disappear on removal. Retain only the accepted pair.
CREATE TABLE achievement_friends (
  a uuid REFERENCES users(id) ON DELETE CASCADE,
  b uuid REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(a,b), CHECK(a<b)
);
CREATE INDEX achievement_friends_b ON achievement_friends(b);
CREATE FUNCTION achievement_accept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO achievement_friends VALUES(NEW.user_a_id,NEW.user_b_id) ON CONFLICT DO NOTHING;
  INSERT INTO achievement_jobs(user_id) VALUES(NEW.user_a_id),(NEW.user_b_id)
    ON CONFLICT(user_id) DO UPDATE SET due_at=least(achievement_jobs.due_at,now());
  RETURN NEW;
END $$;
CREATE TRIGGER achievement_accept AFTER INSERT OR UPDATE OF status ON friendships
  FOR EACH ROW WHEN (NEW.status='accepted') EXECUTE FUNCTION achievement_accept();
INSERT INTO achievement_friends SELECT user_a_id,user_b_id FROM friendships WHERE status='accepted';
ALTER TABLE watch_sessions ADD COLUMN playback_key text;
CREATE UNIQUE INDEX watch_playback_unique ON watch_sessions(room_id,playback_key) WHERE playback_key IS NOT NULL;
ALTER TABLE watch_credits ADD COLUMN position_seconds double precision;
CREATE INDEX shared_session_slot ON shared_watch_intervals(watch_session_id,slot);
-- No chat body, recipient or playback URL is retained.
CREATE TABLE achievement_chat (
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  client_id text NOT NULL,
  room_id text NOT NULL REFERENCES cinema_rooms(id) ON DELETE CASCADE,
  playback_key text,
  slot bigint NOT NULL,
  PRIMARY KEY(user_id,client_id)
);
CREATE TABLE achievement_spins (
  id text PRIMARY KEY,
  room_id text NOT NULL REFERENCES cinema_rooms(id) ON DELETE CASCADE,
  movie_id text NOT NULL,
  winner text NOT NULL,
  available_at timestamptz NOT NULL,
  playback_key text,
  UNIQUE(room_id,playback_key)
);
CREATE TABLE achievement_endings (
  watch_session_id uuid PRIMARY KEY REFERENCES watch_sessions(id) ON DELETE CASCADE,
  observed_at timestamptz NOT NULL,
  reported_duration double precision NOT NULL CHECK(reported_duration>0),
  verified_duration double precision CHECK(verified_duration>0),
  retry_at timestamptz DEFAULT now()
);
CREATE INDEX achievement_endings_pending ON achievement_endings(retry_at) WHERE retry_at IS NOT NULL;
CREATE TABLE achievement_finishes (
  watch_session_id uuid REFERENCES achievement_endings(watch_session_id) ON DELETE CASCADE,
  a uuid REFERENCES users(id) ON DELETE CASCADE,
  b uuid REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(watch_session_id,a,b), CHECK(a<b)
);
CREATE INDEX achievement_finishes_a ON achievement_finishes(a);
CREATE INDEX achievement_finishes_b ON achievement_finishes(b);
CREATE FUNCTION achievement_shared() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO achievement_jobs(user_id,due_at)
    SELECT id,now()+interval '40 seconds' FROM
      (SELECT user_a_id AS id FROM inserted UNION SELECT user_b_id FROM inserted) affected ORDER BY id
    ON CONFLICT(user_id) DO UPDATE SET due_at=least(achievement_jobs.due_at,excluded.due_at);
  RETURN NULL;
END $$;
CREATE TRIGGER achievement_shared AFTER INSERT ON shared_watch_intervals
  REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION achievement_shared();

-- Recover attributable messages still in the bounded transcript. Their exact
-- room and shared time bucket must match when evaluated. Never infer a sender from a name.
INSERT INTO achievement_chat(user_id,client_id,room_id,slot)
SELECT DISTINCT ON (u.id,m->>'clientId') u.id,m->>'clientId',r.id,(m->>'at')::bigint/5000
FROM cinema_room_chats c JOIN cinema_rooms r ON r.id=c.room_id
CROSS JOIN LATERAL jsonb_array_elements(c.messages) m
JOIN users u ON replace(u.id::text,'-','')=m->>'author'
WHERE m->>'clientId' ~ '^[a-f0-9]{32}$' AND m->>'at' ~ '^[0-9]{13}$'
  AND u.id IN (r.owner_id,c.guest_id)
ORDER BY u.id,m->>'clientId',m->>'at';
INSERT INTO achievement_jobs(user_id) SELECT id FROM users ON CONFLICT DO NOTHING;
