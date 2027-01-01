CREATE TABLE wallet_cards (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 48),
  image bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 1572864),
  position integer NOT NULL CHECK (position >= 0),
  revision uuid NOT NULL,
  UNIQUE (owner_id, position) DEFERRABLE INITIALLY DEFERRED
);
