# Remedium Cinema · результаты аудита

Срез от 18.12.2026. Работа продолжается. Решение о публикации не принято. См. [прогресс](AUDIT_PROGRESS.md), [план](AUDIT_PLAN.md) и [реестр](AUDIT_BUGS.md).

## 01 · исходное состояние

- [Снимок репозитория](https://github.com/dupengeroff-wq/remedium-cinema/tree/2dc55025283e01dedbc6a71b7553288c19aec50e) совпал с GitHub main и последним live-развёртыванием Render на момент проверки. Сервис Node, Free, автопубликация main, npm install и npm start. Отдельный путь health check в ответе не задан. Никаких изменений среды. GitHub CI №139 успешен, тесты на Node 22, HTTP smoke только при push в main. Ветка аудита не запускает этот push.
- Версия пользовательского выпуска 1.3.1, версия npm-пакета 4.0.0. Файлы Git — 619, каталогов без корня — 70. Дерево без усечения, git fsck без ошибок, исходная рабочая копия чистая. Контрольная сумма SHA-256 вывода git ls-files -z | xargs -0 sha256sum — e08bd36cfd5f2f3feab699ec85e234fdb8c299c1b0f8c503aec18f1efb9f874a.
- Node 24.24.0, npm 11.21.3, npm ci установил 153 пакета. Сборки в отдельный bundle нет. npm test проверил синтаксис 119 файлов и выполнил 85/85 тестов без пропусков за 58,8 с. Свежая PGlite с тестовым владельцем через test/fixture-migrations.js. Результаты CI и локальных тестов различать.
- Локальный HTTP 200 по 14 адресам с сессией тестового владельца — `/health`, `/ready`, `/`, `/index.html`, `/profile`, `/profile/:id`, `/friends`, `/messages`, `/messages/:id`, `/achievements`, `/admin`, `/manifest.webmanifest`, `/remedium-sw.js`, `/offline-v1.html`. Это ответы оболочек, без оценки содержимого. Список маршрутов получен при реальной регистрации Express. Запись маршрута в реестре не означает проверку всех его ответов.

### Архитектура и функции

- server.js → src/server/bootstrap.js → Express и Socket.IO на одном HTTP-сервере. HTTP-обработчики, доменные модули, хранилища и пул pg. lib и media.js сохраняют совместимость импортов. Отдача браузерных файлов из public по явным псевдонимам, предварительное gzip/Brotli для выбранного текста. Корневые копии HTML, CSS, JS и assets не определяют вид опубликованных страниц.
- Главная и кинозал в public/index.html. Меню, вход, регистрация, одноразовые коды, смена пароля, восстановление с независимым провайдером или через доверенный контакт, приглашения и повторный вход. Серверные сессии, Argon2id и отзыв сессий. Поддержка переноса старых учётных записей.
- Комнаты, ведущий и гости, приглашения, выбор видео, синхронизация, запрос паузы, чат, набор, реакции, статистика просмотра, история и возврат. Прямые HTTPS MP4, WebM, Ogg, HLS, YouTube, VK. Скрываемые владельцем панели голосования, рулетки и списка фильмов. Отдельные послания и входящие.
- public/social.html обслуживает свой и чужой профиль, друзей и заявки, поиск людей, диалоги и переписку, достижения. Аватар, значок, оформление, приглашение выбрать тему, приватность, сеансы, экспорт, история, общий просмотр, выбор обложек, информация о фильме, оценки, скрытие из истории. Каталог из 20 достижений. Темы Default, Нефертити, Hello Kitty, Сакура, Zero Two, Коралина, Новогодняя ночь и преобразование старых ключей.
- Встроенные уведомления, настройки категорий, отметки прочтения, счётчики, «Что нового», демонстрации, приглашения, дружба, сообщения, достижения, объявления. Web Push с VAPID, предпочтениями устройства, очередью, повторными попытками и обработкой истёкших подписок. PWA RC, manifest, Service Worker, офлайн-страница. Отображение системных уведомлений зависит от ОС.
- Админка владельца доступна отдельно и внутри кинозала. Сессия, обзор, пользователи, БД, бэкапы, обновления, безопасность, ошибки, аудит, черновики объявлений, предпросмотр, публикация и адресные оповещения, видимость разделов, запросы и настройки восстановления.
- Фоновые процессы — очередь push, проверка и доставка релизов, обработка заданий достижений, сроки сессий и комнат, отложенная запись комнат. Резервирование и проверка восстановления описаны в scripts, работа расписания не подтверждена.
- По исходникам предусмотрены PostgreSQL, хранилище аватаров Supabase, Upstash для старых данных, VK и YouTube для метаданных, StreamX и перевод названий, GitHub для обновлений, внешнее подтверждение восстановления, Web Push и хранилище S3 для копий. Наличие кода не доказывает включение интеграции. Neon по имени подтвердил только изолированный QA-проект. Рабочая БД не запрашивалась.
- Конфигурация в package.json, package-lock.json, .github/workflows/ci.yml, src/server/config, модулях и скриптах. Имена переменных, явно прочитанных через точку в серверном коде — `APP_ORIGIN`, `CINEMA_ADMIN_LOGIN`, `CINEMA_ADMIN_PASSWORD`, `CINEMA_ADMIN_SECRET`, `CINEMA_DATA_DIR`, `CINEMA_LEGACY_ROOM_ID`, `CINEMA_VERIFIED_DURATIONS`, `DATABASE_URL`, `NODE_ENV`, `PORT`, `REMEDIUM_EVA_USER_ID`, `REMEDIUM_OWNER_USER_ID`, `REMEDIUM_PGLITE`, `REMEDIUM_RECOVERY_BROWSER_KEY`, `REMEDIUM_RECOVERY_IDENTITY_MODE`, `REMEDIUM_RECOVERY_PROVIDER_KEY`, `REMEDIUM_RECOVERY_PROVIDER_ORIGIN`, `REMEDIUM_RECOVERY_PROVIDER_PUBLIC_KEY`, `REMEDIUM_RECOVERY_REQUESTS`, `REMEDIUM_RUN_MIGRATIONS`, `REMEDIUM_TEST_RELEASE_NOTICES`, `RENDER_EXTERNAL_URL`, `RENDER_GIT_COMMIT`, `RENDER_SERVICE_ID`, `SUPABASE_AVATAR_BUCKET`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, `UPSTASH_REDIS_REST_TOKEN`, `UPSTASH_REDIS_REST_URL`, `VK_VIDEO_READ_TOKEN`, `YOUTUBE_DATA_API_KEY`. Значения не выгружались.

### Данные и транспорт

26 файлов миграций, 001–013 и 015–027 по явному реестру. Номера 014 нет в обоих списках. Запуск приложения и /ready отделены от миграций. На одноразовой схеме 42 таблицы и 91 индекс, включая служебные.

`achievement_calendar`, `achievement_chat`, `achievement_endings`, `achievement_finishes`, `achievement_friends`, `achievement_jobs`, `achievement_notification_claims`, `achievement_progress_snapshots`, `achievement_spins`, `admin_recovery_requests`, `admin_recovery_settings`, `auth_sessions`, `cinema_room_chats`, `cinema_rooms`, `control_announcements`, `control_audit`, `control_owner`, `control_recovery`, `control_releases`, `conversation_members`, `conversations`, `direct_messages`, `film_metadata_cache`, `film_ratings`, `friendships`, `notification_preferences`, `notifications`, `profile_privacy`, `profile_watch_exclusions`, `push_deliveries`, `push_preferences`, `push_subscriptions`, `recovery_codes`, `schema_migrations`, `shared_watch_intervals`, `user_achievements`, `users`, `watch_credits`, `watch_movie_details`, `watch_participants`, `watch_room_movie_details`, `watch_sessions`.

Входящие действия Socket.IO — `join`, `invite`, `watch-zone`, `watch-heartbeat`, `media`, `watch-finish`, `sync`, `request-sync`, `room-typing`, `pause-request`, `chat`, `react`, `wish`, `wish-read`, `poll-create`, `poll-vote`, `poll-finish`, `roulette-spin`. Отдельно подключение и отключение, служебные события, ответы и рассылки. Статические каталоги /assets/auth, /assets/profile-themes, /assets/pwa, /assets/achievements, /assets/profile-badges. Ресурсы Socket.IO обслуживает сам транспорт.

<details><summary>Все 118 зарегистрированных пар метода и пути, включая 78 API</summary>

- `GET /admin`
- `GET /admin/control.js`
- `GET /admin/control.css`
- `GET /api/admin/session`
- `GET /api/section-visibility`
- `GET /api/admin/section-visibility`
- `POST /api/admin/section-visibility`
- `GET /api/admin/recovery-requests`
- `POST /api/admin/recovery-requests/decision`
- `POST /api/admin/recovery-requests/settings`
- `GET /api/admin/:section`
- `POST /api/admin/drafts`
- `POST /api/admin/preview`
- `POST /api/admin/publish`
- `POST /api/notifications/system`
- `GET /api/auth/me`
- `POST /api/auth/return-welcome`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/sessions`
- `DELETE /api/auth/sessions/:id`
- `POST /api/auth/password`
- `POST /api/auth/recovery-codes`
- `POST /api/auth/recover`
- `POST /api/auth/recovery-request`
- `POST /api/auth/recovery-status`
- `POST /api/auth/recovery-complete`
- `PATCH /api/profile/badge`
- `GET /api/profiles/:id`
- `GET /api/profiles/:id/friends`
- `GET /api/profile/friend-preview`
- `GET /api/shared/:id`
- `GET /api/profile/shared/:id`
- `PATCH /api/profile`
- `GET /api/profile/theme-invitation`
- `POST /api/profile/theme-invitation`
- `PATCH /api/profile/theme`
- `PATCH /api/profile/privacy`
- `GET /api/people`
- `GET /api/friends`
- `POST /api/friends/:id`
- `PATCH /api/friends/:id`
- `DELETE /api/friends/:id`
- `GET /api/achievements`
- `POST /api/achievements/notifications/prepare`
- `POST /api/achievements/notifications/claim`
- `POST /api/achievements/notifications/release`
- `POST /api/achievements/notifications/ack`
- `GET /api/dialogs/unread`
- `GET /api/dialogs`
- `POST /api/dialogs`
- `GET /api/dialogs/:id/messages`
- `POST /api/dialogs/:id/messages`
- `POST /api/dialogs/:id/read`
- `DELETE /api/dialogs/:id/messages/:message`
- `DELETE /api/dialogs/:id`
- `POST /api/friends/:id/invite`
- `GET /api/export`
- `GET /api/notifications/releases`
- `GET /api/notifications`
- `GET /api/notifications/unread`
- `GET /api/notifications/settings`
- `PATCH /api/notifications/settings`
- `POST /api/notifications/read-all`
- `POST /api/notifications/:id/read`
- `GET /api/push/capability`
- `GET /api/push/settings`
- `PATCH /api/push/settings`
- `POST /api/push/subscribe`
- `POST /api/push/unsubscribe`
- `GET /api/push/deliver/:id`
- `GET /api/profile/avatar`
- `GET /api/avatars/:id`
- `PUT /api/profile/avatar`
- `DELETE /api/profile/avatar`
- `GET /api/film-details`
- `GET /api/watch-history/:id/cover-search`
- `PATCH /api/watch-history/:id/cover`
- `DELETE /api/watch-history/:id`
- `PUT /api/watch-history/:id/rating`
- `GET /health`
- `GET /ready`
- `GET /achievements`
- `GET /profile`
- `GET /profile/:id`
- `GET /friends`
- `GET /messages`
- `GET /messages/:id`
- `GET /`
- `GET /index.html`
- `GET /manifest.webmanifest`
- `GET /remedium-sw.js`
- `GET /offline-v1.html`
- `GET /catalog-posters.js`
- `GET /theme-contract.js`
- `GET /achievements.js`
- `GET /achievements.css`
- `GET /reconnect.js`
- `GET /app.js`
- `GET /cinema-ui.js`
- `GET /player.css`
- `GET /watchlist.css`
- `GET /social.js`
- `GET /social.css`
- `GET /pwa.js`
- `GET /pwa.css`
- `GET /account.js`
- `GET /navigation.js`
- `GET /notifications.js`
- `GET /notifications.css`
- `GET /cinema-moon.webp`
- `GET /profile-themes.css`
- `GET /profile-theme-kitty.webp`
- `GET /profile-theme-clouds.webp`
- `GET /assets/profile-themes/:file`
- `GET /assets/auth/auth.css`
- `GET /posters/:filename`

</details>

<details><summary>Распределение 619 исходных файлов по каталогам с файлами</summary>

- `.` — 18 файлов, 413,975 байт
- `.github/workflows` — 1 файлов, 5,763 байт
- `assets` — 1 файлов, 13 байт
- `assets/    auth` — 5 файлов, 157,690 байт
- `assets/profile-themes` — 32 файлов, 2,726,740 байт
- `lib` — 15 файлов, 1,567 байт
- `migrations` — 27 файлов, 41,710 байт
- `public` — 6 файлов, 85,178 байт
- `public/assets/achievements` — 1 файлов, 1 байт
- `public/assets/achievements/across-space` — 5 файлов, 7,489,521 байт
- `public/assets/achievements/between-frames` — 5 файлов, 6,014,163 байт
- `public/assets/achievements/beyond-screen` — 5 файлов, 7,435,315 байт
- `public/assets/achievements/chance` — 5 файлов, 7,053,595 байт
- `public/assets/achievements/city-asleep` — 5 файлов, 6,679,379 байт
- `public/assets/achievements/closer` — 5 файлов, 6,601,724 байт
- `public/assets/achievements/eternity` — 5 файлов, 8,590,076 байт
- `public/assets/achievements/first-frame` — 5 файлов, 6,592,495 байт
- `public/assets/achievements/friends` — 5 файлов, 6,600,733 байт
- `public/assets/achievements/little-world` — 5 файлов, 6,917,231 байт
- `public/assets/achievements/lucky-turn` — 5 файлов, 7,325,080 байт
- `public/assets/achievements/magic` — 5 файлов, 8,007,717 байт
- `public/assets/achievements/meeting-place` — 5 файлов, 7,120,319 байт
- `public/assets/achievements/one-more` — 5 файлов, 6,993,604 байт
- `public/assets/achievements/our-month` — 5 файлов, 7,751,329 байт
- `public/assets/achievements/seven-evenings` — 5 файлов, 6,797,858 байт
- `public/assets/achievements/sunrise` — 5 файлов, 7,039,360 байт
- `public/assets/achievements/timeless` — 5 файлов, 6,818,085 байт
- `public/assets/achievements/tradition` — 5 файлов, 6,621,950 байт
- `public/assets/achievements/universe` — 5 файлов, 8,537,962 байт
- `public/assets/auth` — 5 файлов, 158,280 байт
- `public/assets/profile-badges` — 14 файлов, 1,049,733 байт
- `public/assets/profile-themes` — 54 файлов, 3,344,566 байт
- `public/assets/profile-themes/new-year-v1` — 29 файлов, 1,003,298 байт
- `public/assets/pwa` — 4 файлов, 58,993 байт
- `public/css` — 1 файлов, 1 байт
- `public/css/pages` — 7 файлов, 98,089 байт
- `public/css/themes` — 2 файлов, 22,810 байт
- `public/js` — 1 файлов, 1 байт
- `public/js/cinema` — 3 файлов, 122,288 байт
- `public/js/core` — 6 файлов, 86,610 байт
- `public/js/social` — 4 файлов, 129,054 байт
- `public/posters` — 160 файлов, 11,174,379 байт
- `qa` — 10 файлов, 104,135 байт
- `scripts` — 8 файлов, 14,855 байт
- `src/server` — 3 файлов, 1,196 байт
- `src/server/config` — 2 файлов, 893 байт
- `src/server/data` — 2 файлов, 7,887 байт
- `src/server/db` — 3 файлов, 4,851 байт
- `src/server/http` — 5 файлов, 12,626 байт
- `src/server/modules` — 1 файлов, 1 байт
- `src/server/modules/achievements` — 6 файлов, 30,746 байт
- `src/server/modules/auth` — 5 файлов, 18,419 байт
- `src/server/modules/avatars` — 3 файлов, 7,418 байт
- `src/server/modules/control` — 7 файлов, 25,353 байт
- `src/server/modules/control/ui` — 3 файлов, 40,470 байт
- `src/server/modules/covers` — 2 файлов, 12,750 байт
- `src/server/modules/messages` — 2 файлов, 11,126 байт
- `src/server/modules/notifications` — 5 файлов, 19,826 байт
- `src/server/modules/playback` — 2 файлов, 1,643 байт
- `src/server/modules/profiles` — 5 файлов, 25,491 байт
- `src/server/modules/push` — 3 файлов, 22,475 байт
- `src/server/modules/ratings` — 3 файлов, 6,725 байт
- `src/server/modules/recovery` — 3 файлов, 20,537 байт
- `src/server/modules/room-chat` — 2 файлов, 3,277 байт
- `src/server/modules/rooms` — 2 файлов, 2,684 байт
- `src/server/modules/watch` — 5 файлов, 9,802 байт
- `src/server/realtime` — 7 файлов, 33,732 байт
- `test` — 24 файлов, 171,304 байт

</details>

## 02 · Проверены исходники и исправлены команды тестирования.

До правки две документированные команды завершались с кодом 1. Восстановлены отдельные тесты на структуру и критические свойства. npm run test:structure — 2/2, test:stage3 — 3/3. npm run check охватывает 131 файл JS/MJS вместо 119. Из них 10 прежних файлов не проверялись, ещё 2 добавлены. Проверено 250 относительных ссылок на модули, пропущенных файлов не выявлено. py_compile и bash -n успешны. Среди JS нет точных полных дубликатов, но есть расходящиеся старые корневые копии. Их удаление отложено, пока не установлен круг внешних потребителей. Наибольшая сложность сосредоточена в public/js/cinema/app.js и public/js/social/social.js. Проверены очистка очереди комнаты, лимиты операций аватара, освобождение ресурсов при ошибке, повтор соединения, обработка ошибок Express, ссылки на устаревшие инструкции и явные маркеры незавершённой работы. Исчерпывающее доказательство отсутствия утечек и недостижимых веток не получено.

Общий повторный npm test — 90/90, пропусков нет, 59,2 с.

## 03 · Сверены зависимости и конфигурация.

npm ls --all и npm audit --json завершились с кодом 0. Реестр npm вернул 0 известных замечаний в отчёте на 177 зависимостей. Это результат конкретного запуска, без гарантии полноты базы. Lock v3, SHA-256 5f37a1ed0047f87cb70456a75a119f6754fe36a8f9d8cd3e6a0724de3ace6805. Поле integrity есть у всех записей пакетов. Все прямые пакеты импортируются. Разрешены express 4.22.3, pg 8.23.1, argon2 0.45.2, sharp 0.35.5, socket.io и клиент 4.8.4, web-push 4.0.0, PGlite 0.5.16 и его socket 0.2.19. Обновлений нет. CI использует npm ci, Render — npm install. Тестовая среда без реальных ключей использует локальную БД с ограничением пула для PGlite. Значения переменных Render, версия Node рабочего процесса и действующие настройки сторонних служб не проверены. Контроль сборки 131 файл, 36/36 автономных тестов и шесть проверок git check-ignore. Коммиты №1 и №2 — 7597f554 и ecac0b62.

## 04 · Визуально проверены основные страницы. Исправлена загрузка скрипта чата.

На локальном HTTPS-сервере в Chromium 156 просмотрены 24 снимка в 390×844 и 1366×820. Вход, кинозал по / и /index.html, профиль свой и друга, друзья, входящие заявки, диалоги, переписка, достижения, админка и офлайн. Во всех снимках ширина документа не превышала ширину окна. Две пустые обложки в раннем кадре достижений загрузились при повторе через 1,8 с. Видимая часть сетки перепроверена в Chromium и WebKit. Исходная ошибка загрузки RC-004 повторилась шесть раз. На той же копии после переноса ресурса класс фиксации включается и снимается. Нижняя граница поля в обоих движках y=448 при высоте 465. В WebKit ожидание стабильности для автоматической прокрутки превысило 6 с, повтор со scrollIntoView и focus успешен. Проверка не моделирует системную клавиатуру полностью. Вложенные состояния, темы и контраст проверяются далее. Коммит №3 — e7b4c331.

Общий npm test после исправления — 91/91 за 58,5 с. В неопубликованный выпуск 1.3.2 внесено проверенное исправление.

## 05 · Проверена геометрия ключевых иконок. Контрольная точка 5.

На восьми состояниях Chromium измерены 156 отрисованных SVG с повторами. У всех есть viewBox, выхода геометрии за его границу более чем на 0,2 единицы не выявлено. Проверены оба отдельных SVG через XML, размеры четырёх PNG для PWA, меню, колокол, уведомления, сообщения, заявки, достижения, крестик и ладонь. Проверка не гарантирует идеальную толщину каждого штриха во всех динамических состояниях. Системные push и внутренние значки различаются, дизайн не изменялся. Кнопка закрытия уведомлений 32×32, радиус 9, зона 44×44, все четыре точки в 20 px от центра доступны при 390 и 1366. Ладонь проверялась у реального второго клиента локальной комнаты при DPR 2, у ведущего скрыта. Проверки структуры, значков и выпусков 8/8. Обнаружено, что часть старых тестов читает корневые копии. Перенести проверки на отдаваемые ресурсы в №29.

**Итог 1–5.** Инвентаризация и базовые команды пройдены, npm audit вернул 0. В ветке исправлены RC-001…005, в том числе два изменения интерфейса для 1.3.2. Не проверены физические устройства и все комбинации модальных окон. Рабочая версия не менялась.

## 06 · Проверены основные элементы управления, частичное покрытие.

Просмотрены 213 видимых экземпляров кнопок, ссылок, полей и других элементов в 10 состояниях Chromium. Открытие и закрытие меню, панели источника и уведомлений прошли, фокус вернулся на колокол. В Chromium и WebKit клавиатурный контур ладони 2 px, при вводе в чат рамка поля rgb(133,133,133), подсветка ладони без белого контура и тени. Два немедленных нажатия «Отправить» дают одно сообщение. Первое сравнение WebKit считало и предыдущую строку Chromium, повтор с уникальным текстом на чистом стенде дал ровно одну строку. Связанные тесты 6/6. Все состояния загрузки, подсказок, ползунков и блокировок во всех формах не проверены. Изменений кода нет.

## 07 · Сверены контур профиля и выборочные рамки.

На 320, 390, 844 и 1024 px нижняя координата пути отсечения совпала с краем профиля. Рамка Default — 1 px, однотонная, без тени. Верхние углы 38 px, нижние 16 px. На 1366 px применяется отдельная компоновка без внешней рамки. Визуально проверены низ профиля, окно настроек, кнопки и кинозал. В окне и чате присутствует внутренний блик, обоснований менять согласованный стиль нет. Тесты профиля и структуры 4/4. Все вложенные окна на всех ширинах не проверены.

## 08 · Проверены семь тем. Исправлены адреса зимних текстур.

Для каждого из семи ключей через API сохранена тема тестового пользователя. В Chromium проверены 28 снимков профиля, настроек, уведомлений и чата, сохранение при переходе из профиля в кинозал 7/7. На ширине 390 px горизонтального переполнения документа нет. Дополнительно сравнение до и после в зимней теме с возвратом в Default на Chromium и WebKit. В повторной серии нет HTTP 404. Тесты структуры, тем и релизов 15/15. Динамические сочетания всех тем со всеми окнами и точный контраст текста на каждом фоне не проверены.

## 09 · Проверены анимации чата и снижение движения.

У двух клиентов в Chromium индикатор печати появлялся и гас после отправки. В обычном режиме три анимации точек работали, в режиме reduce индикатор остался статичным. После трёх открытий и закрытий уведомлений в каждом режиме в reduce осталось 0 активных анимаций документа. В CSS 26 упоминаний prefers-reduced-motion в 16 файлах. Тесты структуры и меню 5/5. Физическая плавность прокрутки и пропуски кадров на телефонах не измерялись.

## 10 · Пройдена матрица адаптивности в трёх движках. Контрольная точка 10.

Chromium 156, WebKit 26.5, Firefox 153 на Linux, по 7 страниц (кинозал, оба профиля, друзья, список сообщений, диалог, достижения) и 10 размеров — 320×568, 375×812, 390×844, 430×932, 844×390, 768×1024, 1024×768, 1280×720, 1440×900, 1920×1080. Ни в одном из 210 замеров горизонтального переполнения документа нет. Дополнительно 27 снимков, визуальное сравнение узкого и горизонтального вариантов выявило перенос меню. После правки 30/30 проверок заголовка, тесты 16/16. Логика safe area присутствует, реальные вырезы, системная клавиатура и нижняя панель устройства не проверены. Установленных Safari, Edge, брендированного Chrome и физической матрицы устройств нет.

**Итог 6–10.** RC-006 и RC-007 исправлены, клавиатурный фокус сохранён, все семь тем загружаются, снижение движения в чате работает. Остатки — все комбинации форм и устройств, численная оценка контраста. Публикации нет.

## 11 · Проверена навигация, исправлена страница 404.

В Chromium проверены открытие профиля из меню, обновление, назад и вперёд, прямые ссылки на заявки и диалог, /?notifications=1 и /?updates=1 с открытием окна и очисткой параметра. Уточнён селектор теста, так как на профиль ведут и аватар, и строка меню. До исправления неизвестный адрес возвращал технический текст. Повторный браузерный переход с 404 на главную успешен. Проверки оболочек, PWA, истории выпусков, HTTP 8/8. Не исчерпаны все сочетания истории со вложенными окнами.

## 12 · Проверены авторизация, смена пароля и восстановление.

Через локальный HTTP пройдены создание тестового аккаунта, повтор регистрации с 409, две одновременные сессии, смена пароля, отзыв предыдущего сеанса и выход с последующим 401. В Chromium открыты три вкладки формы, выполнен вход, перезапуск процесса браузера с восстановлением синтетического состояния и выход. Два теста восстановления через независимый канал и доверенный контакт прошли, включая истечение, однократное погашение и отказ. Неверный пароль проверялся в общем наборе cinema.test.js. Фактический переход срока сессии на физическом устройстве и рабочие каналы восстановления не проверялись. Серия попыток входа на живом сервисе не проводилась.

## 13 · Проверены профиль, настройки и аватар.

В тестовой схеме проверены отклонение пустого имени, сохранение имени в 40 символов и описания с эмодзи, чтение из другой сессии, изменение видимости времени просмотра и темы. Загрузка PNG, выдача WebP, удаление только тестового аватара с последующим 404 и отклонение повреждённого файла прошли. Supabase имитирован локально. Ранее проверены карточки владельца и друга, отрицательный тест изменения чужой темы присутствует в общем прогоне. Связанные тесты 4/4. Загружаемого произвольного фона среди маршрутов нет. Работа реального хранилища и все сочетания приватности не проверены.

## 14 · Проверен жизненный цикл дружбы.

Два синтетических пользователя серверного стенда и дополнительная сессия. Пройдены подача, получение, отказ, повторная заявка, отмена, одновременная повторная подача с одной записью, принятие и удаление. Обе стороны видят состояние friend, вторая сессия видит того же друга. В исходном годном прогоне notifications.test.js проверялись оповещение и переход к заявкам. Интерфейсные списки просмотрены в №4. Для блокировки и разблокировки пользователей маршрута и команды не найдено, сценарий не применялся. Разные физические устройства не проверены.

## 15 · Проверена переписка двух клиентов. Контрольная точка 15.

Два параллельных POST с одним clientId дали один и тот же id и одну строку истории. С отправкой и чтением на стенде 59 мс. Пройдены пробелы, 2001 символ, длинный текст с эмодзи и спецсимволами, порядок, счётчик 2 → 0. В двух контекстах Chromium от клика до появления сообщения прошло 136 мс в одном замере. После отключения сети получателя, возврата связи и перезагрузки видна одна копия следующего сообщения. Исправлен селектор проверки, чтобы учитывать время в сообщении и скрытое превью диалога. Связанные тесты уведомлений 2/2. Набор текста проверен в кинозале, отдельного события набора для личных диалогов в реестре нет. Нет данных о доставке в реальных мобильных сетях.

**Итог 11–15.** RC-008 исправлена. Локально пройдены переходы, сессии, аватары, заявки, обмен сообщениями, отзыв сессии и повтор. Тестовые хранилища и провайдеры не подтверждают работу действующих сервисов.

## 16 · Проверен кинозал в трёх движках с двумя участниками.

Возобновление с 828ceba4. Деревья Git исходного кандидата и основной ветки сверены, рабочая версия по метаданным Render осталась 1.3.1. Чистый npm ci, 132 JS/MJS, npm test 93/93, без пропусков, 53,37 с. Отдельной сборки фронтенда нет. Автотест смены сеанса и восстановления после перезапуска проверяет в том числе запрет на завершение фильма гостем и параллельные команды ведущего.

Новый qa/cinema-session.py, локальные HTTPS, PGlite и MP4, 390×844, два контекста в каждом из Chromium, Firefox и WebKit. Прошли приглашение, вход, кнопки ролей, воспроизведение, два нажатия на ладонь с одним событием, пауза, переход на 12 с, полноэкранные +10 и −10 с, набор текста, сообщение, выход, повторный вход с одним сообщением, завершение и очистка чата. После перемотки на паузе разница показаний до 0,001 с. Первая попытка нажать скрытую вне полного экрана кнопку была ошибкой сценария. Постоянная комната остаётся у владельца, отдельного удаления нет. Не проверены реальные телефоны, внешние видеоплатформы и качество потоков в мобильной сети.
