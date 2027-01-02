-- A personal RSVP is independent of room access and watch sessions.
CREATE TABLE cinema_invitations (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK(length(token_hash)=64),
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  note text NOT NULL CHECK(length(note) BETWEEN 1 AND 500),
  poster bytea CHECK(octet_length(poster) BETWEEN 1 AND 409600),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  accepted boolean,
  answered_at timestamptz,
  revoked_at timestamptz,
  CHECK(owner_id<>recipient_id),
  CHECK(created_at<expires_at AND expires_at<=starts_at),
  CHECK((accepted IS NULL)=(answered_at IS NULL)),
  CHECK(answered_at IS NULL OR (revoked_at IS NULL AND answered_at<expires_at))
);
CREATE INDEX cinema_invitations_recent ON cinema_invitations(owner_id,created_at DESC,id DESC);
