CREATE TABLE notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('friend_request','friend_accepted','message','invite','achievement','system')),
  category text NOT NULL CHECK (category IN ('friends','messages','invites','achievements','updates','technical')),
  source_key text NOT NULL CHECK (length(source_key) BETWEEN 1 AND 160),
  conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  message_id bigint,
  created_at timestamptz NOT NULL,
  read_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata)='object' AND octet_length(metadata::text)<=2048),
  UNIQUE (recipient_id,kind,source_key)
);
CREATE INDEX notifications_history ON notifications(recipient_id,created_at DESC,id DESC);
CREATE INDEX notifications_unread ON notifications(recipient_id,id DESC) WHERE read_at IS NULL;
CREATE INDEX notifications_message_group ON notifications(recipient_id,conversation_id,id DESC) WHERE kind='message';
CREATE INDEX notifications_unread_messages ON notifications(recipient_id,conversation_id,message_id) WHERE kind='message' AND read_at IS NULL;

CREATE TABLE notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings)='object' AND octet_length(settings::text)<=256)
);

-- Serialize assignment of IDs per recipient. An ID returned as the read-all
-- boundary can never overtake an uncommitted event for that recipient.
CREATE FUNCTION record_notification(
  target uuid, actor uuid, event_kind text, event_category text, event_key text, happened_at timestamptz,
  dialog uuid DEFAULT NULL, message bigint DEFAULT NULL, details jsonb DEFAULT '{}'
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(target::text,761842));
  INSERT INTO notifications(recipient_id,sender_id,kind,category,source_key,created_at,conversation_id,message_id,metadata)
  VALUES(target,actor,event_kind,event_category,event_key,happened_at,dialog,message,details)
  ON CONFLICT(recipient_id,kind,source_key) DO NOTHING;
END;
$$;

CREATE FUNCTION notification_friendship_key(actor uuid, happened_at timestamptz)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT actor::text || ':' || extract(epoch FROM happened_at)::text
$$;

CREATE FUNCTION notify_friendship_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE recipient uuid;
BEGIN
  recipient := CASE WHEN NEW.requester_id=NEW.user_a_id THEN NEW.user_b_id ELSE NEW.user_a_id END;
  IF TG_OP='INSERT' AND NEW.status='pending' THEN
    PERFORM record_notification(recipient,NEW.requester_id,'friend_request','friends',
      notification_friendship_key(NEW.requester_id,NEW.created_at),NEW.created_at);
  ELSIF TG_OP='UPDATE' AND OLD.status='pending' AND NEW.status='accepted' THEN
    PERFORM record_notification(NEW.requester_id,recipient,'friend_accepted','friends',
      notification_friendship_key(recipient,NEW.accepted_at),NEW.accepted_at);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER notify_friendship_event AFTER INSERT OR UPDATE OF status ON friendships
  FOR EACH ROW EXECUTE FUNCTION notify_friendship_event();

CREATE FUNCTION notify_direct_message() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE recipient uuid;
DECLARE title text;
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  SELECT user_id INTO recipient FROM conversation_members
    WHERE conversation_id=NEW.conversation_id AND user_id<>NEW.sender_id AND last_read_id<NEW.id;
  IF recipient IS NULL THEN RETURN NEW; END IF;
  IF NEW.room_id IS NULL THEN
    PERFORM record_notification(recipient,NEW.sender_id,'message','messages',NEW.id::text,NEW.created_at,NEW.conversation_id,NEW.id);
  ELSE
    SELECT left(state->>'title',180) INTO title FROM cinema_rooms WHERE id=NEW.room_id;
    PERFORM record_notification(recipient,NEW.sender_id,'invite','invites',NEW.id::text,NEW.created_at,NEW.conversation_id,NEW.id,
      jsonb_strip_nulls(jsonb_build_object('film',title)));
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER notify_direct_message AFTER INSERT ON direct_messages
  FOR EACH ROW EXECUTE FUNCTION notify_direct_message();

CREATE FUNCTION notify_dialog_read() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE notifications SET read_at=statement_timestamp()
    WHERE recipient_id=NEW.user_id AND conversation_id=NEW.conversation_id
      AND kind='message' AND message_id<=NEW.last_read_id AND read_at IS NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER notify_dialog_read AFTER UPDATE OF last_read_id ON conversation_members
  FOR EACH ROW WHEN (NEW.last_read_id>OLD.last_read_id) EXECUTE FUNCTION notify_dialog_read();

CREATE FUNCTION notify_achievement_award() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM record_notification(NEW.user_id,NULL,'achievement','achievements',NEW.achievement_id,NEW.earned_at);
  RETURN NEW;
END;
$$;
CREATE TRIGGER notify_achievement_award AFTER INSERT ON user_achievements
  FOR EACH ROW EXECUTE FUNCTION notify_achievement_award();

-- Existing actionable items only. These rows produce no external delivery.
INSERT INTO notifications(recipient_id,sender_id,kind,category,source_key,created_at)
SELECT CASE WHEN requester_id=user_a_id THEN user_b_id ELSE user_a_id END, requester_id,
  'friend_request','friends',notification_friendship_key(requester_id,created_at),created_at
FROM friendships WHERE status='pending'
UNION ALL
SELECT user_id,NULL,'achievement','achievements',achievement_id,earned_at
FROM user_achievements WHERE notified_at IS NULL
ON CONFLICT(recipient_id,kind,source_key) DO NOTHING;

INSERT INTO notifications(recipient_id,sender_id,kind,category,source_key,conversation_id,message_id,created_at)
SELECT m.user_id,d.sender_id,'message','messages',d.id::text,d.conversation_id,d.id,d.created_at
FROM conversation_members m
JOIN direct_messages d ON d.conversation_id=m.conversation_id AND d.sender_id<>m.user_id AND d.id>m.last_read_id
WHERE d.room_id IS NULL AND d.deleted_at IS NULL
ON CONFLICT(recipient_id,kind,source_key) DO NOTHING;

INSERT INTO notifications(recipient_id,sender_id,kind,category,source_key,conversation_id,message_id,created_at,metadata)
SELECT m.user_id,d.sender_id,'invite','invites',d.id::text,d.conversation_id,d.id,d.created_at,
  jsonb_strip_nulls(jsonb_build_object('film',left(r.state->>'title',180)))
FROM cinema_rooms r
JOIN direct_messages d ON d.room_id=r.id AND d.sender_id=r.owner_id
JOIN conversation_members m ON m.conversation_id=d.conversation_id AND m.user_id<>d.sender_id
WHERE d.deleted_at IS NULL AND r.invite_expires_at>now() AND (r.invite_for IS NULL OR r.invite_for=m.user_id)
  AND r.invite_hash=encode(sha256(convert_to(d.invite_code,'UTF8')),'hex')
ON CONFLICT(recipient_id,kind,source_key) DO NOTHING;
