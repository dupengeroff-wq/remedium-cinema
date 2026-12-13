-- Add the white Zero Two appearance without changing any existing account preference or default.
ALTER TABLE users ADD CONSTRAINT users_profile_theme_white_check CHECK (
  profile_theme IN ('none','cosmos','sakura','clouds','lavender','cyberpunk','icy-night',
                    'nefertiti','hello-kitty-pink','sakura-night','zero-two','coraline','zero-two-white')
) NOT VALID;
ALTER TABLE users VALIDATE CONSTRAINT users_profile_theme_white_check;
ALTER TABLE users DROP CONSTRAINT users_profile_theme_check;
ALTER TABLE users RENAME CONSTRAINT users_profile_theme_white_check TO users_profile_theme_check;
