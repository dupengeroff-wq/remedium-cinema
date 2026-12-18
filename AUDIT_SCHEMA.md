# Карта данных · PostgreSQL

Источник — пустая одноразовая PostgreSQL 17.12 с 26 миграциями main через штатную фикстуру владельца. В таблице ниже имена технических миграций сопоставлены с public из подтверждённого Neon QA. Показаны метаданные. Содержимое строк пользователей не запрашивалось. Рабочая БД не идентифицирована. В дереве нет 014, реестр db/migrations.js также не ожидает этот номер.

## Миграции

| Файл в migrations | Локально | QA public |
|---|---|---|
| `001_accounts.sql` | есть | есть |
| `002_room_chat_and_profile_visibility.sql` | есть | есть |
| `003_watch_movie_details.sql` | есть | есть |
| `004_watch_room_covers.sql` | есть | есть |
| `005_profile_theme.sql` | есть | есть |
| `006_personal_watch_history.sql` | есть | есть |
| `007_profile_theme_options.sql` | есть | есть |
| `008_cinema_chat_and_themes.sql` | есть | есть |
| `009_shared_watch_history.sql` | есть | есть |
| `010_zero_two.sql` | есть | есть |
| `011_default_profile_theme.sql` | есть | есть |
| `012_film_ratings.sql` | есть | есть |
| `013_film_metadata_cache.sql` | есть | есть |
| `015_profile_badges.sql` | есть | есть |
| `016_return_welcome.sql` | есть | есть |
| `017_public_ids_owner.sql` | есть | есть |
| `018_achievements.sql` | есть | есть |
| `019_achievement_notifications.sql` | есть | есть |
| `020_coraline_theme.sql` | есть | есть |
| `021_notifications.sql` | есть | есть |
| `022_web_push.sql` | есть | есть |
| `023_control.sql` | есть | есть |
| `024_zero_two_white_theme.sql` | есть | есть |
| `025_remove_zero_two_white_theme.sql` | есть | нет |
| `026_new_year_night_theme.sql` | есть | нет |
| `027_admin_recovery.sql` | есть | нет |

## Сопоставление по именам

Только в локальной схеме индексы `admin_recovery_one_browser`, `admin_recovery_one_pending`, `admin_recovery_requests_pkey`, `admin_recovery_time`, `admin_recovery_user_time`, `admin_recovery_settings_pkey`. Только в QA — нет. Только локальные FK — `admin_recovery_requests_user_id_fkey`. Только в QA — нет. Совпадение имени не доказывает тождество определения.

## Локальная схема

42 таблицы, 264 столбца, 91 индекс с учётом обслуживающих ограничения. 42 PK, 55 FK, 12 UNIQUE, 59 CHECK по pg_constraint. 19 сочетаний триггера и события по information_schema. Сравнивать общий счётчик ограничений PostgreSQL 17 и 18 напрямую нельзя. В QA отдельно 175 записей NOT NULL, 40 PK, 54 FK, 12 UNIQUE и 53 CHECK.

Знак ? у типа означает допустимость NULL. Для CHECK приведены имена, определения сверяются в migrations. Стрелка REFERENCES показывает цель внешней связи. Имена индексов приведены с ключами, без содержимого таблиц.

### `achievement_calendar`

Поля — `singleton boolean`, `historical_zone text`.

Ограничения — `PRIMARY KEY (singleton)`, `achievement_calendar_singleton_check`.

Индексы — `achievement_calendar_pkey btree (singleton)`.

### `achievement_chat`

Поля — `user_id uuid`, `client_id text`, `room_id text`, `playback_key text?`, `slot bigint`.

Ограничения — `PRIMARY KEY (user_id, client_id)`, `FOREIGN KEY (room_id) REFERENCES cinema_rooms(id) ON DELETE CASCADE`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `achievement_chat_pkey btree (user_id, client_id)`.

### `achievement_endings`

Поля — `watch_session_id uuid`, `observed_at timestamp with time zone`, `reported_duration double precision`, `verified_duration double precision?`, `retry_at timestamp with time zone?`.

Ограничения — `PRIMARY KEY (watch_session_id)`, `achievement_endings_reported_duration_check`, `achievement_endings_verified_duration_check`, `FOREIGN KEY (watch_session_id) REFERENCES watch_sessions(id) ON DELETE CASCADE`.

Индексы — `achievement_endings_pending btree (retry_at)`, `achievement_endings_pkey btree (watch_session_id)`.

### `achievement_finishes`

Поля — `watch_session_id uuid`, `a uuid`, `b uuid`.

Ограничения — `FOREIGN KEY (a) REFERENCES users(id) ON DELETE CASCADE`, `FOREIGN KEY (b) REFERENCES users(id) ON DELETE CASCADE`, `achievement_finishes_check`, `PRIMARY KEY (watch_session_id, a, b)`, `FOREIGN KEY (watch_session_id) REFERENCES achievement_endings(watch_session_id) ON DELETE CASCADE`.

Индексы — `achievement_finishes_a btree (a)`, `achievement_finishes_b btree (b)`, `achievement_finishes_pkey btree (watch_session_id, a, b)`.

### `achievement_friends`

Поля — `a uuid`, `b uuid`.

Ограничения — `FOREIGN KEY (a) REFERENCES users(id) ON DELETE CASCADE`, `FOREIGN KEY (b) REFERENCES users(id) ON DELETE CASCADE`, `achievement_friends_check`, `PRIMARY KEY (a, b)`.

Индексы — `achievement_friends_b btree (b)`, `achievement_friends_pkey btree (a, b)`.

### `achievement_jobs`

Поля — `user_id uuid`, `due_at timestamp with time zone`.

Ограничения — `PRIMARY KEY (user_id)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `achievement_jobs_due btree (due_at)`, `achievement_jobs_pkey btree (user_id)`.

### `achievement_notification_claims`

Поля — `user_id uuid`, `token uuid`, `achievement_ids ARRAY`, `expires_at timestamp with time zone`.

Ограничения — `achievement_notification_claims_achievement_ids_check`, `PRIMARY KEY (user_id)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `achievement_notification_claims_pkey btree (user_id)`.

### `achievement_progress_snapshots`

Поля — `user_id uuid`, `version integer`, `metrics jsonb`, `calculated_at timestamp with time zone`.

Ограничения — `PRIMARY KEY (user_id)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`, `achievement_progress_snapshots_version_check`.

Индексы — `achievement_progress_snapshots_pkey btree (user_id)`.

### `achievement_spins`

Поля — `id text`, `room_id text`, `movie_id text`, `winner text`, `available_at timestamp with time zone`, `playback_key text?`.

Ограничения — `PRIMARY KEY (id)`, `FOREIGN KEY (room_id) REFERENCES cinema_rooms(id) ON DELETE CASCADE`, `UNIQUE (room_id, playback_key)`.

Индексы — `achievement_spins_pkey btree (id)`, `achievement_spins_room_id_playback_key_key btree (room_id, playback_key)`.

### `admin_recovery_requests`

Поля — `id uuid`, `user_id uuid`, `credential_epoch bigint`, `created_at timestamp with time zone`, `expires_at timestamp with time zone`, `status text`, `binding_id text?`, `browser_hash text?`, `grant_expires_at timestamp with time zone?`, `decided_at timestamp with time zone?`.

Ограничения — `admin_recovery_requests_browser_hash_check`, `admin_recovery_requests_check`, `admin_recovery_requests_check1`, `admin_recovery_requests_check2`, `PRIMARY KEY (id)`, `admin_recovery_requests_status_check`, `FOREIGN KEY (user_id) REFERENCES users(id)`.

Индексы — `admin_recovery_one_browser btree (browser_hash)`, `admin_recovery_one_pending btree (user_id)`, `admin_recovery_requests_pkey btree (id)`, `admin_recovery_time btree (created_at DESC, id)`, `admin_recovery_user_time btree (user_id, created_at DESC)`.

### `admin_recovery_settings`

Поля — `singleton boolean`, `enabled boolean`.

Ограничения — `PRIMARY KEY (singleton)`, `admin_recovery_settings_singleton_check`.

Индексы — `admin_recovery_settings_pkey btree (singleton)`.

### `auth_sessions`

Поля — `id uuid`, `user_id uuid`, `token_hash text`, `user_agent text`, `created_at timestamp with time zone`, `last_seen_at timestamp with time zone`, `expires_at timestamp with time zone`, `revoked_at timestamp with time zone?`, `push_detached_at timestamp with time zone?`.

Ограничения — `PRIMARY KEY (id)`, `UNIQUE (token_hash)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `auth_sessions_pkey btree (id)`, `auth_sessions_token_hash_key btree (token_hash)`, `auth_sessions_user_idx btree (user_id, created_at DESC)`.

Триггеры — `deactivate_revoked_push UPDATE`.

### `cinema_room_chats`

Поля — `room_id text`, `chat_id text`, `media_id text?`, `guest_id uuid?`, `messages jsonb`, `expires_at timestamp with time zone`.

Ограничения — `FOREIGN KEY (guest_id) REFERENCES users(id) ON DELETE SET NULL`, `PRIMARY KEY (room_id)`, `FOREIGN KEY (room_id) REFERENCES cinema_rooms(id) ON DELETE CASCADE`.

Индексы — `cinema_room_chats_expiry btree (expires_at)`, `cinema_room_chats_pkey btree (room_id)`.

### `cinema_rooms`

Поля — `id text`, `owner_id uuid`, `guest_id uuid?`, `invite_hash text?`, `invite_for uuid?`, `invite_expires_at timestamp with time zone?`, `state jsonb`, `history jsonb`, `updated_at timestamp with time zone`.

Ограничения — `cinema_rooms_check`, `FOREIGN KEY (guest_id) REFERENCES users(id) ON DELETE SET NULL`, `FOREIGN KEY (invite_for) REFERENCES users(id) ON DELETE CASCADE`, `FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT`, `UNIQUE (owner_id)`, `PRIMARY KEY (id)`.

Индексы — `cinema_rooms_owner_id_key btree (owner_id)`, `cinema_rooms_pkey btree (id)`.

Триггеры — `cinema_rooms_strip_chat INSERT`, `cinema_rooms_strip_chat UPDATE`.

### `control_announcements`

Поля — `id uuid`, `author uuid`, `created_at timestamp with time zone`, `kind text`, `title text`, `description text`, `href text`, `audience text`, `push boolean`, `sent_at timestamp with time zone?`, `action_id bigint?`, `recipients integer?`, `queued integer?`, `accepted integer`, `invalid integer`, `failed integer`, `skipped integer`.

Ограничения — `FOREIGN KEY (action_id) REFERENCES control_audit(id)`, `UNIQUE (action_id)`, `control_announcements_audience_check`, `FOREIGN KEY (author) REFERENCES users(id)`, `control_announcements_description_check`, `control_announcements_href_check`, `control_announcements_kind_check`, `PRIMARY KEY (id)`, `control_announcements_title_check`.

Индексы — `control_announcements_action_id_key btree (action_id)`, `control_announcements_pkey btree (id)`, `control_announcements_time btree (created_at DESC, id)`.

Триггеры — `control_protect_publication UPDATE`.

### `control_audit`

Поля — `id bigint`, `happened_at timestamp with time zone`, `request_id uuid`, `actor uuid?`, `action text`, `target text?`, `result text`, `reason text?`.

Ограничения — `control_audit_action_check`, `PRIMARY KEY (id)`, `control_audit_reason_check`, `control_audit_result_check`, `control_audit_target_check`.

Индексы — `control_audit_failures btree (actor, happened_at)`, `control_audit_pkey btree (id)`, `control_audit_time btree (happened_at DESC)`.

Триггеры — `control_keep_audit DELETE`, `control_keep_audit UPDATE`.

### `control_owner`

Поля — `singleton boolean`, `user_id uuid`.

Ограничения — `PRIMARY KEY (singleton)`, `control_owner_singleton_check`, `FOREIGN KEY (user_id) REFERENCES users(id)`, `UNIQUE (user_id)`.

Индексы — `control_owner_pkey btree (singleton)`, `control_owner_user_id_key btree (user_id)`.

### `control_recovery`

Поля — `checked_at timestamp with time zone`, `window_seconds integer?`, `anchor_kind text?`, `anchor_at timestamp with time zone?`, `anchor_until timestamp with time zone?`, `earliest_at timestamp with time zone?`, `backup_at timestamp with time zone?`, `bytes bigint?`, `verified_at timestamp with time zone?`, `restored_at timestamp with time zone?`, `status text?`.

Ограничения — `control_recovery_anchor_kind_check`, `PRIMARY KEY (checked_at)`, `control_recovery_status_check`.

Индексы — `control_recovery_pkey btree (checked_at)`.

### `control_releases`

Поля — `commit_sha text`, `deployed_at timestamp with time zone`, `qa_run bigint`, `checked_at timestamp with time zone`.

Ограничения — `control_releases_commit_sha_check`, `PRIMARY KEY (commit_sha)`, `control_releases_qa_run_check`.

Индексы — `control_releases_pkey btree (commit_sha)`.

### `conversation_members`

Поля — `conversation_id uuid`, `user_id uuid`, `last_read_id bigint`, `hidden_at timestamp with time zone?`.

Ограничения — `FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE`, `PRIMARY KEY (conversation_id, user_id)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `conversation_members_pkey btree (conversation_id, user_id)`, `conversation_members_user_idx btree (user_id, conversation_id)`.

Триггеры — `notify_dialog_read UPDATE`.

### `conversations`

Поля — `id uuid`, `user_a_id uuid`, `user_b_id uuid`, `created_at timestamp with time zone`, `updated_at timestamp with time zone`.

Ограничения — `conversations_check`, `PRIMARY KEY (id)`, `FOREIGN KEY (user_a_id) REFERENCES users(id) ON DELETE CASCADE`, `UNIQUE (user_a_id, user_b_id)`, `FOREIGN KEY (user_b_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `conversations_pkey btree (id)`, `conversations_user_a_id_user_b_id_key btree (user_a_id, user_b_id)`.

### `direct_messages`

Поля — `id bigint`, `conversation_id uuid`, `sender_id uuid`, `client_id uuid`, `body text`, `room_id text?`, `invite_code text?`, `created_at timestamp with time zone`, `edited_at timestamp with time zone?`, `deleted_at timestamp with time zone?`.

Ограничения — `direct_messages_body_check`, `UNIQUE (conversation_id, sender_id, client_id)`, `FOREIGN KEY (conversation_id, sender_id) REFERENCES conversation_members(conversation_id, user_id) ON DELETE CASCADE`, `PRIMARY KEY (id)`.

Индексы — `direct_messages_conversation_id_sender_id_client_id_key btree (conversation_id, sender_id, client_id)`, `direct_messages_conversation_idx btree (conversation_id, id DESC)`, `direct_messages_pkey btree (id)`.

Триггеры — `notify_direct_message INSERT`.

### `film_metadata_cache`

Поля — `title text`, `release_year integer`, `metadata jsonb`, `updated_at timestamp with time zone`.

Ограничения — `PRIMARY KEY (title, release_year)`.

Индексы — `film_metadata_cache_pkey btree (title, release_year)`.

### `film_ratings`

Поля — `user_id uuid`, `movie_id text`, `score smallint?`, `share_with_partners boolean`, `updated_at timestamp with time zone`.

Ограничения — `film_ratings_check`, `film_ratings_movie_id_check`, `PRIMARY KEY (user_id, movie_id)`, `film_ratings_score_check`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `film_ratings_pkey btree (user_id, movie_id)`.

### `friendships`

Поля — `user_a_id uuid`, `user_b_id uuid`, `requester_id uuid`, `status text`, `created_at timestamp with time zone`, `accepted_at timestamp with time zone?`.

Ограничения — `friendships_check`, `friendships_check1`, `PRIMARY KEY (user_a_id, user_b_id)`, `FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE`, `friendships_status_check`, `FOREIGN KEY (user_a_id) REFERENCES users(id) ON DELETE CASCADE`, `FOREIGN KEY (user_b_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `friendships_b_idx btree (user_b_id, status)`, `friendships_pkey btree (user_a_id, user_b_id)`.

Триггеры — `notify_friendship_event INSERT`, `notify_friendship_event UPDATE`, `achievement_accept INSERT`, `achievement_accept UPDATE`.

### `notification_preferences`

Поля — `user_id uuid`, `settings jsonb`.

Ограничения — `PRIMARY KEY (user_id)`, `notification_preferences_settings_check`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `notification_preferences_pkey btree (user_id)`.

### `notifications`

Поля — `id bigint`, `recipient_id uuid`, `sender_id uuid?`, `kind text`, `category text`, `source_key text`, `conversation_id uuid?`, `message_id bigint?`, `created_at timestamp with time zone`, `read_at timestamp with time zone?`, `metadata jsonb`.

Ограничения — `notifications_category_check`, `FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL`, `notifications_kind_check`, `notifications_metadata_check`, `PRIMARY KEY (id)`, `FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE`, `UNIQUE (recipient_id, kind, source_key)`, `FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL`, `notifications_source_key_check`.

Индексы — `control_notifications_source btree (source_key)`, `notifications_history btree (recipient_id, created_at DESC, id DESC)`, `notifications_message_group btree (recipient_id, conversation_id, id DESC)`, `notifications_pkey btree (id)`, `notifications_recipient_id_kind_source_key_key btree (recipient_id, kind, source_key)`, `notifications_unread btree (recipient_id, id DESC)`, `notifications_unread_messages btree (recipient_id, conversation_id, message_id)`.

Триггеры — `enqueue_notification_push INSERT`.

### `profile_privacy`

Поля — `user_id uuid`, `settings jsonb`, `updated_at timestamp with time zone`.

Ограничения — `PRIMARY KEY (user_id)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `profile_privacy_pkey btree (user_id)`.

### `profile_watch_exclusions`

Поля — `profile_id uuid`, `partner_id uuid`.

Ограничения — `profile_watch_exclusions_check`, `FOREIGN KEY (partner_id) REFERENCES users(id) ON DELETE CASCADE`, `PRIMARY KEY (profile_id, partner_id)`, `FOREIGN KEY (profile_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `profile_watch_exclusions_pkey btree (profile_id, partner_id)`.

### `push_deliveries`

Поля — `id uuid`, `notification_id bigint`, `subscription_id uuid`, `binding uuid`, `due_at timestamp with time zone`, `expires_at timestamp with time zone`, `lease uuid?`, `lease_until timestamp with time zone?`, `attempts smallint`, `finished_at timestamp with time zone?`, `control_id uuid?`, `outcome text?`.

Ограничения — `push_deliveries_attempts_check`, `FOREIGN KEY (control_id) REFERENCES control_announcements(id)`, `FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE`, `UNIQUE (notification_id, subscription_id)`, `push_deliveries_outcome_check`, `PRIMARY KEY (id)`, `FOREIGN KEY (subscription_id) REFERENCES push_subscriptions(id) ON DELETE CASCADE`.

Индексы — `control_delivery btree (control_id)`, `push_deliveries_finished btree (finished_at)`, `push_deliveries_notification_id_subscription_id_key btree (notification_id, subscription_id)`, `push_deliveries_pending btree (due_at, id)`, `push_deliveries_pkey btree (id)`, `push_deliveries_subscription btree (subscription_id)`.

Триггеры — `control_delivery_result UPDATE`, `control_delivery_policy INSERT`.

### `push_preferences`

Поля — `user_id uuid`, `settings jsonb`.

Ограничения — `PRIMARY KEY (user_id)`, `push_preferences_settings_check`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `push_preferences_pkey btree (user_id)`.

### `push_subscriptions`

Поля — `id uuid`, `user_id uuid`, `session_id uuid`, `binding uuid`, `endpoint text`, `p256dh text`, `auth_key text`, `expiration_at timestamp with time zone?`, `created_at timestamp with time zone`, `last_success_at timestamp with time zone?`, `disabled_at timestamp with time zone?`, `next_send_at timestamp with time zone`.

Ограничения — `push_subscriptions_auth_key_check`, `push_subscriptions_endpoint_check`, `UNIQUE (endpoint)`, `push_subscriptions_p256dh_check`, `PRIMARY KEY (id)`, `FOREIGN KEY (session_id) REFERENCES auth_sessions(id) ON DELETE CASCADE`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `push_subscriptions_endpoint_key btree (endpoint)`, `push_subscriptions_pkey btree (id)`, `push_subscriptions_session btree (session_id)`, `push_subscriptions_user btree (user_id)`.

### `recovery_codes`

Поля — `user_id uuid`, `code_hash text`.

Ограничения — `PRIMARY KEY (user_id, code_hash)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `recovery_codes_pkey btree (user_id, code_hash)`.

### `schema_migrations`

Поля — `name text`, `applied_at timestamp with time zone`.

Ограничения — `PRIMARY KEY (name)`.

Индексы — `schema_migrations_pkey btree (name)`.

### `shared_watch_intervals`

Поля — `watch_session_id uuid`, `user_a_id uuid`, `user_b_id uuid`, `slot bigint`.

Ограничения — `shared_watch_intervals_check`, `PRIMARY KEY (user_a_id, user_b_id, slot)`, `FOREIGN KEY (user_a_id) REFERENCES users(id) ON DELETE CASCADE`, `FOREIGN KEY (user_b_id) REFERENCES users(id) ON DELETE CASCADE`, `FOREIGN KEY (watch_session_id) REFERENCES watch_sessions(id) ON DELETE CASCADE`.

Индексы — `shared_a_slot btree (user_a_id, slot)`, `shared_session_slot btree (watch_session_id, slot)`, `shared_watch_b_idx btree (user_b_id, user_a_id, slot DESC)`, `shared_watch_intervals_pkey btree (user_a_id, user_b_id, slot)`.

Триггеры — `achievement_shared INSERT`.

### `user_achievements`

Поля — `user_id uuid`, `achievement_id text`, `earned_at timestamp with time zone`, `notified_at timestamp with time zone?`.

Ограничения — `PRIMARY KEY (user_id, achievement_id)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

Индексы — `achievement_unnotified btree (user_id, earned_at)`, `user_achievements_pkey btree (user_id, achievement_id)`.

Триггеры — `notify_achievement_award INSERT`.

### `users`

Поля — `id uuid`, `login text`, `nickname text`, `password_hash text`, `friend_code text`, `role text`, `avatar_key text?`, `bio text`, `created_at timestamp with time zone`, `updated_at timestamp with time zone`, `profile_theme text`, `profile_badge text?`, `profile_badges_enabled boolean`, `welcome_last_active_at timestamp with time zone?`, `welcome_pending_days integer?`, `public_id bigint`, `recovery_credential_epoch bigint`.

Ограничения — `UNIQUE (friend_code)`, `UNIQUE (login)`, `users_password_hash_check`, `PRIMARY KEY (id)`, `users_profile_badge_allowed`, `users_profile_theme_check`, `users_role_check`.

Индексы — `users_friend_code_key btree (friend_code)`, `users_login_key btree (login)`, `users_one_creator btree (role)`, `users_pkey btree (id)`, `users_public_id_unique btree (public_id)`.

Триггеры — `recovery_epoch UPDATE`, `protect_public_identity UPDATE`.

### `watch_credits`

Поля — `user_id uuid`, `slot bigint`, `watch_session_id uuid`, `watch_zone text?`, `position_seconds double precision?`.

Ограничения — `PRIMARY KEY (user_id, slot)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`, `FOREIGN KEY (watch_session_id) REFERENCES watch_sessions(id) ON DELETE CASCADE`.

Индексы — `watch_credits_pkey btree (user_id, slot)`, `watch_credits_session_idx btree (watch_session_id, slot)`.

### `watch_movie_details`

Поля — `movie_id text`, `poster_url text`, `title text?`, `release_year smallint?`, `revision uuid`.

Ограничения — `PRIMARY KEY (movie_id)`, `watch_movie_details_release_year_check`.

Индексы — `watch_movie_details_pkey btree (movie_id)`.

### `watch_participants`

Поля — `watch_session_id uuid`, `user_id uuid`, `credited_seconds integer`, `history_title text?`, `history_poster_url text?`, `history_cover_set boolean`, `history_release_year smallint?`, `history_revision uuid?`, `history_deleted_at timestamp with time zone?`.

Ограничения — `watch_participants_credited_seconds_check`, `watch_participants_history_release_year_check`, `PRIMARY KEY (watch_session_id, user_id)`, `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`, `FOREIGN KEY (watch_session_id) REFERENCES watch_sessions(id) ON DELETE CASCADE`.

Индексы — `watch_participants_pkey btree (watch_session_id, user_id)`, `watch_participants_user_idx btree (user_id, watch_session_id)`.

### `watch_room_movie_details`

Поля — `room_id text`, `movie_id text`, `poster_url text`, `title text?`, `release_year smallint?`, `revision uuid`.

Ограничения — `PRIMARY KEY (room_id, movie_id)`, `watch_room_movie_details_release_year_check`, `FOREIGN KEY (room_id) REFERENCES cinema_rooms(id)`.

Индексы — `watch_room_movie_details_pkey btree (room_id, movie_id)`.

### `watch_sessions`

Поля — `id uuid`, `room_id text`, `movie_id text`, `movie_title text`, `media_type text`, `poster_key text?`, `started_at timestamp with time zone`, `updated_at timestamp with time zone`, `ended_at timestamp with time zone?`, `status text`, `source_id text?`, `history_title text?`, `history_release_year smallint?`, `history_poster_url text?`, `history_cover_set boolean`, `history_revision uuid?`, `playback_key text?`.

Ограничения — `watch_sessions_history_release_year_check`, `PRIMARY KEY (id)`, `FOREIGN KEY (room_id) REFERENCES cinema_rooms(id) ON DELETE RESTRICT`, `watch_sessions_status_check`.

Индексы — `watch_playback_unique btree (room_id, playback_key)`, `watch_sessions_pkey btree (id)`.

