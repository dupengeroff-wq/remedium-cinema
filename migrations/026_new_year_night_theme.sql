-- Expand the existing allowlist without rewriting user records.
ALTER TABLE users ADD CONSTRAINT users_profile_theme_new_year_check CHECK (
  profile_theme IN ('none','cosmos','sakura','clouds','lavender','cyberpunk','icy-night',
                    'nefertiti','hello-kitty-pink','sakura-night','zero-two','coraline','new-year-night')
) NOT VALID;
ALTER TABLE users VALIDATE CONSTRAINT users_profile_theme_new_year_check;
ALTER TABLE users DROP CONSTRAINT users_profile_theme_check;
ALTER TABLE users RENAME CONSTRAINT users_profile_theme_new_year_check TO users_profile_theme_check;
