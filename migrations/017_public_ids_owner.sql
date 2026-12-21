-- Execute in one transaction, after backup and explicit approval.
LOCK TABLE users IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM users WHERE id=NULLIF(current_setting('remedium.bootstrap_owner_id',true),'')::uuid) THEN RAISE EXCEPTION 'Owner UUID missing'; END IF;
 IF EXISTS (SELECT 1 FROM users WHERE role='creator' AND id<>NULLIF(current_setting('remedium.bootstrap_owner_id',true),'')::uuid) THEN RAISE EXCEPTION 'Conflicting creator; manual review required'; END IF;
END $$;
CREATE SEQUENCE IF NOT EXISTS users_public_id_seq AS bigint;
ALTER TABLE users ADD COLUMN IF NOT EXISTS public_id bigint;
WITH numbered AS (SELECT id,row_number() OVER (ORDER BY created_at,id) AS n FROM users WHERE public_id IS NULL)
UPDATE users u SET public_id=n.n+COALESCE((SELECT max(public_id) FROM users),0) FROM numbered n WHERE u.id=n.id;
SELECT setval('users_public_id_seq',greatest((SELECT COALESCE(max(public_id),1) FROM users),(SELECT last_value FROM users_public_id_seq)),true);
ALTER SEQUENCE users_public_id_seq OWNED BY users.public_id;
ALTER TABLE users ALTER COLUMN public_id SET DEFAULT nextval('users_public_id_seq'), ALTER COLUMN public_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_public_id_unique ON users(public_id);
UPDATE users SET role='creator' WHERE role<>'creator' AND id=NULLIF(current_setting('remedium.bootstrap_owner_id',true),'')::uuid;
CREATE OR REPLACE FUNCTION protect_public_identity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.public_id IS DISTINCT FROM OLD.public_id THEN RAISE EXCEPTION 'Public ID immutable'; END IF;
 IF NEW.role IS DISTINCT FROM OLD.role THEN RAISE EXCEPTION 'Role immutable'; END IF;
 RETURN NEW; END $$;
DROP TRIGGER IF EXISTS protect_public_identity ON users;
CREATE TRIGGER protect_public_identity BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION protect_public_identity();
