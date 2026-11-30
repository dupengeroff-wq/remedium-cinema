ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_badge text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_badges_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD CONSTRAINT users_profile_badge_allowed CHECK (profile_badge IS NULL OR profile_badge IN ('crown','infinity','film','star','hourglass','rings','heart','lotus','moon','feather','planet','flame'));
