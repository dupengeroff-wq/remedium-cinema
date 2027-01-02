DO $verify$
DECLARE
  required record;
  known text[] := ARRAY[]::text[];
  restored_head text;
  unknown_name text;
  relation_name text;
BEGIN
  IF to_regclass('public.users') IS NULL OR to_regclass('public.direct_messages') IS NULL
     OR to_regclass('public.watch_credits') IS NULL OR to_regclass('public.cinema_rooms') IS NULL
     OR to_regclass('public.film_ratings') IS NULL OR to_regclass('public.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'Required tables are missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name='012_film_ratings.sql') THEN
    RAISE EXCEPTION 'Required ratings migration is missing';
  END IF;
  -- Check each known migration through the restored version, not later releases.
  -- Keep this list aligned with the registry and the tables owned by each step.
  SELECT max(name COLLATE "C") INTO restored_head FROM public.schema_migrations;
  FOR required IN
    SELECT expected.* FROM (VALUES
      ('001_accounts.sql', ARRAY['users','profile_privacy','auth_sessions','recovery_codes','friendships','cinema_rooms','conversations','conversation_members','direct_messages','watch_sessions','watch_participants','watch_credits','shared_watch_intervals']::text[]),
      ('002_room_chat_and_profile_visibility.sql', ARRAY['profile_watch_exclusions']::text[]),
      ('003_watch_movie_details.sql', ARRAY['watch_movie_details']::text[]),
      ('004_watch_room_covers.sql', ARRAY['watch_room_movie_details']::text[]),
      ('005_profile_theme.sql', ARRAY[]::text[]),
      ('006_personal_watch_history.sql', ARRAY[]::text[]),
      ('007_profile_theme_options.sql', ARRAY[]::text[]),
      ('008_cinema_chat_and_themes.sql', ARRAY['cinema_room_chats']::text[]),
      ('009_shared_watch_history.sql', ARRAY[]::text[]),
      ('010_zero_two.sql', ARRAY[]::text[]),
      ('011_default_profile_theme.sql', ARRAY[]::text[]),
      ('012_film_ratings.sql', ARRAY['film_ratings']::text[]),
      ('013_film_metadata_cache.sql', ARRAY['film_metadata_cache']::text[]),
      ('015_profile_badges.sql', ARRAY[]::text[]),
      ('016_return_welcome.sql', ARRAY[]::text[]),
      ('017_public_ids_owner.sql', ARRAY[]::text[]),
      ('018_achievements.sql', ARRAY['user_achievements','achievement_jobs','achievement_calendar','achievement_friends','achievement_chat','achievement_spins','achievement_endings','achievement_finishes']::text[]),
      ('019_achievement_notifications.sql', ARRAY['achievement_progress_snapshots','achievement_notification_claims']::text[]),
      ('020_coraline_theme.sql', ARRAY[]::text[]),
      ('021_notifications.sql', ARRAY['notifications','notification_preferences']::text[]),
      ('022_web_push.sql', ARRAY['push_subscriptions','push_preferences','push_deliveries']::text[]),
      ('023_control.sql', ARRAY['control_owner','control_audit','control_announcements','control_releases','control_recovery']::text[]),
      ('024_zero_two_white_theme.sql', ARRAY[]::text[]),
      ('025_remove_zero_two_white_theme.sql', ARRAY[]::text[]),
      ('026_new_year_night_theme.sql', ARRAY[]::text[]),
      ('027_admin_recovery.sql', ARRAY['admin_recovery_settings','admin_recovery_requests']::text[]),
      ('028_personal_symbols.sql', ARRAY[]::text[]),
      ('029_vk_source_reviews.sql', ARRAY['vk_source_reviews']::text[]),
      ('030_closed_room_chats.sql', ARRAY['closed_room_chats']::text[]),
      ('031_wallet_cards.sql', ARRAY['wallet_cards']::text[]),
      ('032_cinema_invitations.sql', ARRAY['cinema_invitations']::text[])
    ) AS expected(migration, relations)
  LOOP
    known := array_append(known, required.migration);
    CONTINUE WHEN required.migration COLLATE "C" > restored_head;
    IF NOT EXISTS (SELECT 1 FROM public.schema_migrations WHERE name=required.migration) THEN
      RAISE EXCEPTION 'Missing restored migration: %', required.migration;
    END IF;
    FOREACH relation_name IN ARRAY required.relations LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_tables
                     WHERE schemaname='public' AND tablename=relation_name) THEN
        RAISE EXCEPTION 'Missing restored table: %', relation_name;
      END IF;
    END LOOP;
  END LOOP;
  SELECT name INTO unknown_name FROM public.schema_migrations WHERE name <> ALL(known) LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Unknown restored migration: %', unknown_name;
  END IF;
  IF EXISTS (
    SELECT 1 FROM film_ratings r LEFT JOIN users u ON u.id=r.user_id
    WHERE u.id IS NULL OR char_length(r.movie_id) NOT BETWEEN 1 AND 256
      OR (r.score IS NOT NULL AND r.score NOT BETWEEN 1 AND 10)
      OR (r.score IS NULL AND r.share_with_partners)
  ) THEN RAISE EXCEPTION 'Invalid rating record'; END IF;
  IF EXISTS (SELECT 1 FROM users WHERE password_hash NOT LIKE '$argon2id$%') THEN
    RAISE EXCEPTION 'Invalid password record';
  END IF;
  IF EXISTS (
    SELECT p.user_id FROM watch_participants p LEFT JOIN watch_credits c ON c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id
    GROUP BY p.user_id,p.watch_session_id,p.credited_seconds HAVING p.credited_seconds<>count(c.slot)*5
  ) THEN RAISE EXCEPTION 'Watch totals differ from their ledger'; END IF;
END
$verify$;
SELECT (SELECT count(*) FROM users) AS users,
       (SELECT count(*) FROM cinema_rooms) AS rooms,
       (SELECT count(*) FROM direct_messages) AS messages,
       (SELECT count(*) FROM watch_credits) AS watch_buckets,
       (SELECT count(*) FROM film_ratings) AS rating_records,
       (SELECT count(score) FROM film_ratings) AS active_ratings;
