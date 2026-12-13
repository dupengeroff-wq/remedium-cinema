-- Retire the white Zero Two appearance without losing account preferences.
-- Accounts that selected it move to the original dark Zero Two theme.
UPDATE users
SET profile_theme='zero-two'
WHERE profile_theme='zero-two-white';

ALTER TABLE users ADD CONSTRAINT users_profile_theme_dark_only_check CHECK (
  profile_theme IN ('none','cosmos','sakura','clouds','lavender','cyberpunk','icy-night',
                    'nefertiti','hello-kitty-pink','sakura-night','zero-two','coraline')
) NOT VALID;
ALTER TABLE users VALIDATE CONSTRAINT users_profile_theme_dark_only_check;
ALTER TABLE users DROP CONSTRAINT users_profile_theme_check;
ALTER TABLE users RENAME CONSTRAINT users_profile_theme_dark_only_check TO users_profile_theme_check;
