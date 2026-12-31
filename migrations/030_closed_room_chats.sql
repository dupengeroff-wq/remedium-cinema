-- A closed transcript keeps its existing expiry. It is never a source for the live chat.
CREATE TABLE closed_room_chats (
  room_id text NOT NULL REFERENCES cinema_room_chats(room_id) ON DELETE CASCADE,
  chat_id text NOT NULL,
  media_id text,
  messages jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (room_id,chat_id)
);
CREATE INDEX closed_room_chats_expiry ON closed_room_chats(expires_at);
