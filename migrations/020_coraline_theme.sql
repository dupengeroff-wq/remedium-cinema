-- Expand the existing allowlist only; no preference, account, or default is changed.
-- Run through the approved transactional migration procedure, never at HTTP startup.
ALTER TABLE users ADD CONSTRAINT users_profile_theme_coraline_check CHECK (
  profile_theme IN ('none','cosmos','sakura','clouds','lavender','cyberpunk','icy-night',
                    'nefertiti','hello-kitty-pink','sakura-night','zero-two','coraline')
) NOT VALID;
ALTER TABLE users VALIDATE CONSTRAINT users_profile_theme_coraline_check;
ALTER TABLE users DROP CONSTRAINT users_profile_theme_check;
ALTER TABLE users RENAME CONSTRAINT users_profile_theme_coraline_check TO users_profile_theme_check;
