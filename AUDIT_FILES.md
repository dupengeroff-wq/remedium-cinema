# Дерево и зависимости · main 2dc55025

Полный снимок путей до добавления отчётов. 619 файлов, 70 каталогов по уникальным префиксам путей без корня. 218 исходников в определении JS, MJS, HTML, CSS, SQL, Python и shell. Остальные — графика, данные, манифест, конфигурация, документы, маркеры. Пометка «исходник» здесь не означает доступность через HTTP. Код прикладного сервера в src/server, веб-клиент в public и отдельном modules/control/ui. Копии рядом с server.js и в assets не подключаются как веб-корень. Для точных путей пробелы в старом каталоге auth заменены знаком ␠.

| Вид | Файлы | Байты |
|---|---|---|
| .webp | 274 | 36228816 |
| .js | 124 | 1037747 |
| .gitkeep | 57 | 69 |
| .png | 56 | 125212815 |
| .css | 44 | 512503 |
| .sql | 28 | 46315 |
| .py | 7 | 93654 |
| .html | 6 | 146849 |
| .json | 5 | 111836 |
| .mjs | 5 | 18250 |
| .sh | 4 | 5390 |
| .md | 3 | 15509 |
| .jpeg | 2 | 841208 |
| .svg | 2 | 1118 |
| .yml | 1 | 5763 |
| .webmanifest | 1 | 615 |

## Содержимое по директориям

Только прямые дочерние файлы. Подкаталоги перечислены отдельно. Число после имени исходника означает строки, включая пустые. Для ресурсов указано имя.

### `.` · 18

`ACHIEVEMENTS_CATALOG.md`, `AGENTS.md`, `README.md`, `account.js` (312), `app.js` (1716), `catalog-posters.json`, `cinema-ui.js` (138), `index.html` (517), `media.js` (2), `navigation.js` (375), `package-lock.json`, `package.json`, `player.css` (86), `profile-themes.css` (271), `server.js` (2), `social.css` (657), `social.html` (90), `social.js` (1230)

### `.github` · 0

Только подкаталоги

### `.github/workflows` · 1

`ci.yml`

### `assets` · 1

`.gitkeep`

### `assets/␠␠␠␠auth` · 5

`.gitkeep`, `auth.css` (136), `clouds.webp`, `moon.webp`, `water.webp`

### `assets/profile-themes` · 32

`.gitkeep`, `appearance-gate.css` (31), `appearance.js` (135), `approved-layout.css` (202), `approved-tokens.css` (114), `cinema-chat-anchor.js` (62), `cinema-moon.webp`, `clouds.webp`, `cyberpunk.webp`, `default.css` (61), `history-alignment-v2.css` (26), `icy-night.webp`, `lavender.webp`, `nefertiti-frame.webp`, `nefertiti-night.webp`, `sakura-frame.webp`, `sakura-night.webp`, `sakura.webp`, `site.css` (140), `stage6-motion.css` (77), `stage7-responsive.css` (144), `stage7-viewport.js` (67), `stage8-ratings.css` (37), `zero-two-branch.webp`, `zero-two-insignia.webp`, `zero-two-original.jpeg`, `zero-two-petal.webp`, `zero-two-portrait.webp`, `zero-two-sample.webp`, `zero-two-sky.webp`, `zero-two-water.webp`, `zero-two.css` (190)

### `lib` · 15

`.gitkeep`, `auth.js` (2), `avatars.js` (2), `db.js` (2), `film-covers.js` (2), `http.js` (2), `legacy.js` (2), `messages.js` (2), `profile-appearance.js` (2), `profiles.js` (2), `room-chat.js` (2), `rooms.js` (2), `watch-media.js` (2), `watch-source-details.js` (2), `watch.js` (2)

### `migrations` · 27

`.gitkeep`, `001_accounts.sql` (131), `002_room_chat_and_profile_visibility.sql` (48), `003_watch_movie_details.sql` (7), `004_watch_room_covers.sql` (11), `005_profile_theme.sql` (3), `006_personal_watch_history.sql` (7), `007_profile_theme_options.sql` (4), `008_cinema_chat_and_themes.sql` (15), `009_shared_watch_history.sql` (33), `010_zero_two.sql` (7), `011_default_profile_theme.sql` (3), `012_film_ratings.sql` (11), `013_film_metadata_cache.sql` (7), `015_profile_badges.sql` (3), `016_return_welcome.sql` (5), `017_public_ids_owner.sql` (21), `018_achievements.sql` (99), `019_achievement_notifications.sql` (17), `020_coraline_theme.sql` (9), `021_notifications.sql` (127), `022_web_push.sql` (71), `023_control.sql` (100), `024_zero_two_white_theme.sql` (8), `025_remove_zero_two_white_theme.sql` (13), `026_new_year_night_theme.sql` (8), `027_admin_recovery.sql` (34)

### `public` · 6

`.gitkeep`, `index.html` (640), `manifest.webmanifest`, `offline-v1.html` (33), `remedium-sw.js` (100), `social.html` (132)

### `public/assets` · 0

Только подкаталоги

### `public/assets/achievements` · 1

`.gitkeep`

### `public/assets/achievements/across-space` · 5

`.gitkeep`, `back-887f73c88ee7.png`, `back-887f73c88ee7.webp`, `front-6f81b1a4e18a.png`, `front-6f81b1a4e18a.webp`

### `public/assets/achievements/between-frames` · 5

`.gitkeep`, `back-4492ac4758aa.png`, `back-4492ac4758aa.webp`, `front-1494838e37e4.png`, `front-1494838e37e4.webp`

### `public/assets/achievements/beyond-screen` · 5

`.gitkeep`, `back-c75b21b3f1a3.png`, `back-c75b21b3f1a3.webp`, `front-19396f760f6d.png`, `front-19396f760f6d.webp`

### `public/assets/achievements/chance` · 5

`.gitkeep`, `back-31b712cb532c.png`, `back-31b712cb532c.webp`, `front-c881b3481b8a.png`, `front-c881b3481b8a.webp`

### `public/assets/achievements/city-asleep` · 5

`.gitkeep`, `back-1b4cd7bc74f1.png`, `back-1b4cd7bc74f1.webp`, `front-8ab26983834a.png`, `front-8ab26983834a.webp`

### `public/assets/achievements/closer` · 5

`.gitkeep`, `back-34371b2fd008.png`, `back-34371b2fd008.webp`, `front-046b22acfde9.png`, `front-046b22acfde9.webp`

### `public/assets/achievements/eternity` · 5

`.gitkeep`, `back-fec00029207a.png`, `back-fec00029207a.webp`, `front-ed61e0116fd1.png`, `front-ed61e0116fd1.webp`

### `public/assets/achievements/first-frame` · 5

`.gitkeep`, `back-d05a0cd5d61d.png`, `back-d05a0cd5d61d.webp`, `front-3806f6175d57.png`, `front-3806f6175d57.webp`

### `public/assets/achievements/friends` · 5

`.gitkeep`, `back-76cad820211f.png`, `back-76cad820211f.webp`, `front-f9032b42a1b6.png`, `front-f9032b42a1b6.webp`

### `public/assets/achievements/little-world` · 5

`.gitkeep`, `back-8858390d449c.png`, `back-8858390d449c.webp`, `front-0787568ad81b.png`, `front-0787568ad81b.webp`

### `public/assets/achievements/lucky-turn` · 5

`.gitkeep`, `back-9112045d2645.png`, `back-9112045d2645.webp`, `front-7cafb8fb8196.png`, `front-7cafb8fb8196.webp`

### `public/assets/achievements/magic` · 5

`.gitkeep`, `back-72657c429e85.png`, `back-72657c429e85.webp`, `front-664ddcdb5ce9.png`, `front-664ddcdb5ce9.webp`

### `public/assets/achievements/meeting-place` · 5

`.gitkeep`, `back-0c5e5803c2b0.png`, `back-0c5e5803c2b0.webp`, `front-467b9302513b.png`, `front-467b9302513b.webp`

### `public/assets/achievements/one-more` · 5

`.gitkeep`, `back-90d6cf518764.png`, `back-90d6cf518764.webp`, `front-fda04f0e8d3f.png`, `front-fda04f0e8d3f.webp`

### `public/assets/achievements/our-month` · 5

`.gitkeep`, `back-c19d45203ce3.png`, `back-c19d45203ce3.webp`, `front-01e56c6ebe8b.png`, `front-01e56c6ebe8b.webp`

### `public/assets/achievements/seven-evenings` · 5

`.gitkeep`, `back-dd495a2ac178.png`, `back-dd495a2ac178.webp`, `front-c464db29d9f3.png`, `front-c464db29d9f3.webp`

### `public/assets/achievements/sunrise` · 5

`.gitkeep`, `back-60bfd45638c5.png`, `back-60bfd45638c5.webp`, `front-247116577d6e.png`, `front-247116577d6e.webp`

### `public/assets/achievements/timeless` · 5

`.gitkeep`, `back-0b67c699fb56.png`, `back-0b67c699fb56.webp`, `front-43e204f51997.png`, `front-43e204f51997.webp`

### `public/assets/achievements/tradition` · 5

`.gitkeep`, `back-03f0f0e34de7.png`, `back-03f0f0e34de7.webp`, `front-e70754874971.png`, `front-e70754874971.webp`

### `public/assets/achievements/universe` · 5

`.gitkeep`, `back-c8d0d74d3509.png`, `back-c8d0d74d3509.webp`, `front-681719a847c0.png`, `front-681719a847c0.webp`

### `public/assets/auth` · 5

`.gitkeep`, `auth.css` (143), `clouds.webp`, `moon.webp`, `water.webp`

### `public/assets/profile-badges` · 14

`.gitkeep`, `badges.css` (22), `crown.png`, `feather.png`, `film.png`, `flame.png`, `heart.png`, `hourglass.png`, `infinity.png`, `lotus.png`, `moon.png`, `planet.png`, `rings.png`, `star.png`

### `public/assets/profile-themes` · 54

`.gitkeep`, `achievement-notice.css` (112), `achievement-notice.js` (175), `appearance-gate.css` (41), `appearance.js` (138), `approved-layout.css` (202), `approved-tokens.css` (114), `cinema-moon.webp`, `clouds.webp`, `controls-standard.css` (92), `coraline-avatar.webp`, `coraline-background-mobile.webp`, `coraline-background.webp`, `coraline-button.svg`, `coraline-cinema.webp`, `coraline-preview.webp`, `coraline-thread.svg`, `coraline.css` (247), `cyberpunk.webp`, `default.css` (80), `directory.css` (217), `hello-kitty-avatar.webp`, `hello-kitty-movie-night.webp`, `hello-kitty.css` (141), `history-alignment-v2.css` (16), `icy-night.webp`, `lavender.webp`, `nefertiti-frame.webp`, `nefertiti-night.webp`, `profile-frame.js` (43), `profile-tools.css` (61), `return-welcome.css` (13), `return-welcome.js` (29), `sakura-frame.webp`, `sakura-night.webp`, `sakura.webp`, `site.css` (181), `stage6-motion.css` (78), `stage7-responsive.css` (160), `stage7-viewport.js` (67), `stage8-ratings.css` (37), `theme-invitation-default-v4.webp`, `theme-invitation-zero-v4.webp`, `zero-two-branch.webp`, `zero-two-insignia.webp`, `zero-two-invitation.webp`, `zero-two-notice.webp`, `zero-two-original.jpeg`, `zero-two-petal.webp`, `zero-two-portrait.webp`, `zero-two-sample.webp`, `zero-two-sky.webp`, `zero-two-water.webp`, `zero-two.css` (206)

### `public/assets/profile-themes/new-year-v1` · 29

`chat-night.webp`, `control-winter.js` (14), `corner.webp`, `field-frost-left.webp`, `field-frost-right.webp`, `finish-materials.css` (207), `fir-highlight.webp`, `friends-landscape.webp`, `frost-left.webp`, `frost-right.webp`, `messages-landscape.webp`, `messages-night.webp`, `night-photo.webp`, `season-v1.css` (240), `sky-field.webp`, `snow-edge.css` (32), `snow-edge.js` (206), `snow-grain-cold.webp`, `snow-grain.webp`, `snow-large-left.webp`, `snow-large-right.webp`, `snow-medium-left.webp`, `snow-medium-right.webp`, `snow-mid.webp`, `snow-small.webp`, `snowcap.webp`, `welcome-garland.webp`, `welcome-landscape.webp`, `welcome-night.webp`

### `public/assets/pwa` · 4

`remedium-192-v1.png`, `remedium-512-v1.png`, `remedium-maskable-v1.png`, `remedium-touch-v1.png`

### `public/css` · 1

`.gitkeep`

### `public/css/pages` · 7

`.gitkeep`, `achievements.css` (64), `notifications.css` (182), `player.css` (172), `pwa.css` (9), `social.css` (825), `watchlist.css` (148)

### `public/css/themes` · 2

`.gitkeep`, `profile-themes.css` (380)

### `public/js` · 1

`.gitkeep`

### `public/js/cinema` · 3

`.gitkeep`, `app.js` (2206), `cinema-ui.js` (166)

### `public/js/core` · 6

`.gitkeep`, `account.js` (376), `navigation.js` (520), `notifications.js` (602), `pwa.js` (246), `reconnect.js` (42)

### `public/js/social` · 4

`.gitkeep`, `achievements.js` (216), `navigation.js` (404), `social.js` (2058)

### `public/posters` · 160

`.gitkeep`, `13-reasons-why-66788.webp`, `abbott-elementary-125935.webp`, `adolescence-249042.webp`, `akademiya-2015.webp`, `all-her-fault-246386.webp`, `anna-karenina-50512.webp`, `anna-karenina-96724.webp`, `archive-81-112314.webp`, `avatar-fire-and-ash-83533.webp`, `baby-reindeer-241259.webp`, `bagman-978796.webp`, `black-mirror-42009.webp`, `breaking-bad-1396.webp`, `cape-fear-11349.webp`, `cape-fear-1598.webp`, `cape-fear-277439.webp`, `carrie-288673.webp`, `carrie-7340.webp`, `carrie-7342.webp`, `chernobyl-87108.webp`, `chilling-adventures-of-sabrina-79242.webp`, `companion-1084199.webp`, `coraline-14836.webp`, `corpse-bride-3933.webp`, `cross-213306.webp`, `dark-70523.webp`, `dear-santa-1097870.webp`, `degrassi-1948.webp`, `dexter-1405.webp`, `donkey-s-christmas-shrektacular-51256.webp`, `dorian-gray-23488.webp`, `el-hoyo-2-1125510.webp`, `el-hoyo-619264.webp`, `elite-76669.webp`, `euphoria-85552.webp`, `evil-86848.webp`, `fallout-106379.webp`, `far-far-away-idol-58508.webp`, `frankenweenie-62214.webp`, `from-124364.webp`, `gerald-s-game-343674.webp`, `ginny-georgia-117581.webp`, `girlboss-65856.webp`, `gogoly-viy-469284.webp`, `gretel-hansel-542224.webp`, `guillermo-del-toro-s-pinocchio-555604.webp`, `harry-potter-and-the-chamber-of-secrets-672.webp`, `harry-potter-and-the-deathly-hallows-part-1-12444.webp`, `harry-potter-and-the-deathly-hallows-part-2-12445.webp`, `harry-potter-and-the-goblet-of-fire-674.webp`, `harry-potter-and-the-half-blood-prince-767.webp`, `harry-potter-and-the-order-of-the-phoenix-675.webp`, `harry-potter-and-the-philosopher-s-stone-671.webp`, `harry-potter-and-the-prisoner-of-azkaban-673.webp`, `heart-eyes-1302916.webp`, `hey-arnold-537.webp`, `home-alone-771.webp`, `i-am-not-okay-with-this-90260.webp`, `interstellar-157336.webp`, `it-346364.webp`, `it-chapter-two-474350.webp`, `le-magasin-des-suicides-118293.webp`, `looking-for-alaska-88640.webp`, `loudermilk-73200.webp`, `lucky-278624.webp`, `lupin-96677.webp`, `malice-244416.webp`, `manifest-79696.webp`, `marked-men-rule-shaw-1078600.webp`, `meg-2-the-trench-615656.webp`, `movie-1008445-1008445.webp`, `movie-1147266-1147266.webp`, `movie-1408208-1408208.webp`, `movie-147009-147009.webp`, `movie-468988-468988.webp`, `movie-479001-479001.webp`, `movie-531384-531384.webp`, `movie-575828-575828.webp`, `movie-658224-658224.webp`, `murderbot-241554.webp`, `nosferatu-426063.webp`, `ozark-69740.webp`, `peaky-blinders-60574.webp`, `persischstunden-581577.webp`, `phineas-and-ferb-1877.webp`, `pinocchio-10895.webp`, `pinocchio-413518.webp`, `pinocchio-532639.webp`, `pretty-little-liars-31917.webp`, `prison-break-2288.webp`, `riverdale-69050.webp`, `s-232402.webp`, `scared-shrekless-48466.webp`, `school-spirits-208397.webp`, `scream-2-4233.webp`, `scream-3-4234.webp`, `scream-4-41446.webp`, `scream-4232.webp`, `scream-646385.webp`, `scream-7-1159559.webp`, `scream-vi-934433.webp`, `sex-education-81356.webp`, `share-1095885.webp`, `share-510355.webp`, `shrek-2-809.webp`, `shrek-3-d-25523.webp`, `shrek-808.webp`, `shrek-forever-after-10192.webp`, `shrek-in-the-swamp-karaoke-dance-party-26840.webp`, `shrek-s-yule-log-151316.webp`, `shrek-the-halls-13394.webp`, `shrek-the-third-810.webp`, `silo-125988.webp`, `skam-65320.webp`, `skins-900.webp`, `sonic-the-hedgehog-2-675353.webp`, `sonic-the-hedgehog-3-939243.webp`, `sonic-the-hedgehog-4-1401586.webp`, `sonic-the-hedgehog-454626.webp`, `staryovschik-2022.webp`, `stranger-things-66732.webp`, `the-beast-in-me-250504.webp`, `the-blind-side-22881.webp`, `the-bondsman-229711.webp`, `the-book-thief-203833.webp`, `the-boroughs-224941.webp`, `the-dropout-122066.webp`, `the-end-of-the-f-ing-world-74577.webp`, `the-haunting-of-hill-house-72844.webp`, `the-last-man-on-earth-61888.webp`, `the-last-of-us-100088.webp`, `the-lincoln-lawyer-116799.webp`, `the-monkey-1124620.webp`, `the-night-agent-129552.webp`, `the-peripheral-95403.webp`, `the-pig-who-cried-werewolf-82530.webp`, `the-pitt-250307.webp`, `the-queen-s-gambit-87739.webp`, `the-society-84647.webp`, `the-terminal-list-120911.webp`, `the-twilight-saga-breaking-dawn-part-1-50619.webp`, `the-twilight-saga-breaking-dawn-part-2-50620.webp`, `the-twilight-saga-eclipse-24021.webp`, `the-twilight-saga-new-moon-18239.webp`, `thriller-night-118249.webp`, `true-detective-46648.webp`, `tv-109356-109356.webp`, `tv-200709-200709.webp`, `tv-220018-220018.webp`, `tv-233686-233686.webp`, `tv-246473-246473.webp`, `tv-74833-74833.webp`, `tv-99671-99671.webp`, `twilight-8966.webp`, `unprisoned-201902.webp`, `us-458723.webp`, `wayward-pines-53425.webp`, `welcome-to-derry-200875.webp`, `wycaro-225171.webp`

### `qa` · 10

`browser.py` (101), `control-browser.py` (103), `control-recovery.mjs` (38), `notifications-browser.py` (296), `notifications-fixture.mjs` (111), `pwa-browser.py` (219), `social.py` (155), `update-browser.py` (265), `verify-release.sh` (44), `watchlist-browser.py` (170)

### `scripts` · 8

`.gitkeep`, `backup-scheduled.sh` (22), `backup.sh` (25), `check.mjs` (17), `migrate.mjs` (10), `restore.sh` (18), `test-achievements-postgres.mjs` (131), `verify-restore.sql` (31)

### `src` · 0

Только подкаталоги

### `src/server` · 3

`.gitkeep`, `bootstrap.js` (24), `paths.js` (6)

### `src/server/config` · 2

`.gitkeep`, `room.js` (15)

### `src/server/data` · 2

`.gitkeep`, `catalog-posters.json`

### `src/server/db` · 3

`.gitkeep`, `migrations.js` (67), `pool.js` (64)

### `src/server/http` · 5

`.gitkeep`, `app.js` (51), `helpers.js` (50), `public-assets.js` (115), `public-text.js` (45)

### `src/server/modules` · 1

`.gitkeep`

### `src/server/modules/achievements` · 6

`catalog.json`, `evaluate.js` (17), `index.js` (88), `metrics.sql` (51), `store.js` (83), `verification.js` (70)

### `src/server/modules/auth` · 5

`.gitkeep`, `index.js` (253), `legacy.js` (59), `return-welcome.js` (20), `session-touch.js` (17)

### `src/server/modules/avatars` · 3

`.gitkeep`, `index.js` (113), `limits.js` (36)

### `src/server/modules/control` · 7

`access.js` (62), `announcements.js` (124), `diagnostics.js` (50), `external.js` (25), `index.js` (35), `metrics.js` (111), `visibility.js` (30)

### `src/server/modules/control/ui` · 3

`control.css` (70), `control.js` (428), `index.html` (20)

### `src/server/modules/covers` · 2

`.gitkeep`, `index.js` (208)

### `src/server/modules/messages` · 2

`.gitkeep`, `index.js` (172)

### `src/server/modules/notifications` · 5

`index.js` (135), `links.js` (2), `release-delivery.js` (29), `releases.js` (54), `store.js` (100)

### `src/server/modules/playback` · 2

`.gitkeep`, `media.js` (30)

### `src/server/modules/profiles` · 5

`.gitkeep`, `appearance.js` (8), `badges.js` (3), `index.js` (378), `theme-contract.js` (28)

### `src/server/modules/push` · 3

`index.js` (156), `store.js` (145), `transport.js` (79)

### `src/server/modules/ratings` · 3

`.gitkeep`, `core.js` (96), `index.js` (16)

### `src/server/modules/recovery` · 3

`channel.js` (56), `routes.js` (46), `service.js` (145)

### `src/server/modules/room-chat` · 2

`.gitkeep`, `index.js` (61)

### `src/server/modules/rooms` · 2

`.gitkeep`, `index.js` (55)

### `src/server/modules/watch` · 5

`.gitkeep`, `evidence.js` (20), `media.js` (51), `source-details.js` (54), `tracker.js` (87)

### `src/server/realtime` · 7

`.gitkeep`, `index.js` (489), `room-persistence.js` (43), `room-queue.js` (21), `room-state.js` (95), `room-tools.js` (26), `room-view.js` (86)

### `test` · 24

`.gitkeep`, `achievement-notifications.test.js` (69), `achievements.test.js` (154), `admin-recovery.test.js` (155), `avatar-storage-fixture.js` (25), `cinema-menu-visual-regressions.test.js` (23), `cinema.test.js` (760), `control-visibility.test.js` (41), `control.test.js` (113), `coraline-theme.test.js` (44), `fixture-migrations.js` (35), `native-postgres-fixture.js` (86), `new-year-theme.test.js` (41), `notification-fixture.js` (93), `notifications.test.js` (166), `offline-regression.test.js` (166), `profile-settings-gear-icon.test.js` (65), `push-transport-fixture.js` (18), `push.test.js` (200), `pwa-worker.test.js` (101), `recovery-provider-fixture.js` (27), `release-notifications.test.js` (71), `watch-cover-fixture.js` (35), `zero-two-white-theme.test.js` (58)

## Побайтовые совпадения

Группировка по SHA-256 всех непустых файлов. Совпадение содержимого не доказывает, что файл можно удалить.

| Размер одной копии | Пути |
|---|---|
| 1 | `assets/␠␠␠␠auth/.gitkeep` · `assets/profile-themes/.gitkeep` · `lib/.gitkeep` · `migrations/.gitkeep` · `public/.gitkeep` · `public/assets/achievements/.gitkeep` · `public/assets/achievements/across-space/.gitkeep` · `public/assets/achievements/between-frames/.gitkeep` · `public/assets/achievements/beyond-screen/.gitkeep` · `public/assets/achievements/chance/.gitkeep` · `public/assets/achievements/city-asleep/.gitkeep` · `public/assets/achievements/closer/.gitkeep` · `public/assets/achievements/eternity/.gitkeep` · `public/assets/achievements/first-frame/.gitkeep` · `public/assets/achievements/friends/.gitkeep` · `public/assets/achievements/little-world/.gitkeep` · `public/assets/achievements/lucky-turn/.gitkeep` · `public/assets/achievements/magic/.gitkeep` · `public/assets/achievements/meeting-place/.gitkeep` · `public/assets/achievements/one-more/.gitkeep` · `public/assets/achievements/our-month/.gitkeep` · `public/assets/achievements/seven-evenings/.gitkeep` · `public/assets/achievements/sunrise/.gitkeep` · `public/assets/achievements/timeless/.gitkeep` · `public/assets/achievements/tradition/.gitkeep` · `public/assets/achievements/universe/.gitkeep` · `public/assets/auth/.gitkeep` · `public/assets/profile-badges/.gitkeep` · `public/assets/profile-themes/.gitkeep` · `public/css/.gitkeep` · `public/css/pages/.gitkeep` · `public/css/themes/.gitkeep` · `public/js/.gitkeep` · `public/js/cinema/.gitkeep` · `public/js/core/.gitkeep` · `public/js/social/.gitkeep` · `public/posters/.gitkeep` · `scripts/.gitkeep` · `src/server/.gitkeep` · `src/server/config/.gitkeep` · `src/server/data/.gitkeep` · `src/server/db/.gitkeep` · `src/server/http/.gitkeep` · `src/server/modules/.gitkeep` · `src/server/modules/auth/.gitkeep` · `src/server/modules/avatars/.gitkeep` · `src/server/modules/covers/.gitkeep` · `src/server/modules/messages/.gitkeep` · `src/server/modules/playback/.gitkeep` · `src/server/modules/profiles/.gitkeep` · `src/server/modules/ratings/.gitkeep` · `src/server/modules/room-chat/.gitkeep` · `src/server/modules/rooms/.gitkeep` · `src/server/modules/watch/.gitkeep` · `src/server/realtime/.gitkeep` · `test/.gitkeep` |
| 3980 | `assets/␠␠␠␠auth/clouds.webp` · `public/assets/auth/clouds.webp` |
| 122016 | `assets/␠␠␠␠auth/moon.webp` · `public/assets/auth/moon.webp` |
| 20828 | `assets/␠␠␠␠auth/water.webp` · `public/assets/auth/water.webp` |
| 31095 | `assets/profile-themes/approved-layout.css` · `public/assets/profile-themes/approved-layout.css` |
| 1023342 | `assets/profile-themes/cinema-moon.webp` · `public/assets/profile-themes/cinema-moon.webp` |
| 21190 | `assets/profile-themes/clouds.webp` · `public/assets/profile-themes/clouds.webp` |
| 146214 | `assets/profile-themes/cyberpunk.webp` · `public/assets/profile-themes/cyberpunk.webp` |
| 115248 | `assets/profile-themes/icy-night.webp` · `public/assets/profile-themes/icy-night.webp` |
| 60390 | `assets/profile-themes/lavender.webp` · `public/assets/profile-themes/lavender.webp` |
| 34888 | `assets/profile-themes/nefertiti-frame.webp` · `public/assets/profile-themes/nefertiti-frame.webp` |
| 157806 | `assets/profile-themes/nefertiti-night.webp` · `public/assets/profile-themes/nefertiti-night.webp` |
| 19722 | `assets/profile-themes/sakura-frame.webp` · `public/assets/profile-themes/sakura-frame.webp` |
| 260446 | `assets/profile-themes/sakura-night.webp` · `public/assets/profile-themes/sakura-night.webp` |
| 46782 | `assets/profile-themes/sakura.webp` · `public/assets/profile-themes/sakura.webp` |
| 2737 | `assets/profile-themes/stage8-ratings.css` · `public/assets/profile-themes/stage8-ratings.css` |
| 8802 | `assets/profile-themes/zero-two-branch.webp` · `public/assets/profile-themes/zero-two-branch.webp` |
| 10412 | `assets/profile-themes/zero-two-insignia.webp` · `public/assets/profile-themes/zero-two-insignia.webp` |
| 420604 | `assets/profile-themes/zero-two-original.jpeg` · `public/assets/profile-themes/zero-two-original.jpeg` |
| 918 | `assets/profile-themes/zero-two-petal.webp` · `public/assets/profile-themes/zero-two-petal.webp` |
| 203024 | `assets/profile-themes/zero-two-portrait.webp` · `public/assets/profile-themes/zero-two-portrait.webp` |
| 11416 | `assets/profile-themes/zero-two-sample.webp` · `public/assets/profile-themes/zero-two-sample.webp` |
| 49526 | `assets/profile-themes/zero-two-sky.webp` · `public/assets/profile-themes/zero-two-sky.webp` |
| 25954 | `assets/profile-themes/zero-two-water.webp` · `public/assets/profile-themes/zero-two-water.webp` |
| 7886 | `catalog-posters.json` · `src/server/data/catalog-posters.json` |

## Пакеты Node

Значения взяты из package-lock.json v3. Прямые зависимости и overrides ниже. Не все платформенные сборки устанавливаются на одной ОС.

| Назначение | Пакет | Диапазон | Зафиксировано |
|---|---|---|---|
| dependencies | argon2 | ^0.45.2 | 0.45.2 |
| dependencies | express | ^4.21.2 | 4.22.3 |
| dependencies | pg | ^8.23.1 | 8.23.1 |
| dependencies | sharp | ^0.35.5 | 0.35.5 |
| dependencies | socket.io | ^4.8.1 | 4.8.4 |
| dependencies | web-push | 4.0.0 | 4.0.0 |
| devDependencies | @electric-sql/pglite | ^0.5.16 | 0.5.16 |
| devDependencies | @electric-sql/pglite-socket | ^0.2.19 | 0.2.19 |
| devDependencies | socket.io-client | ^4.8.4 | 4.8.4 |
| overrides | engine.io | 6.6.13 | 6.6.13 |
| overrides | socket.io-adapter | 2.5.9 | 2.5.9 |
| overrides | ws | 8.23.1 | 8.23.1 |
| overrides | cross-spawn | 7.1.1 | 7.1.1 |

### Все 177 записей lock без корня

`@electric-sql/pglite@0.5.16`, `@electric-sql/pglite-age@0.0.17`, `@electric-sql/pglite-pg_hashids@0.0.17`, `@electric-sql/pglite-pg_ivm@0.0.17`, `@electric-sql/pglite-pg_textsearch@0.0.18`, `@electric-sql/pglite-pg_uuidv7@0.0.17`, `@electric-sql/pglite-pgtap@0.0.17`, `@electric-sql/pglite-pgvector@0.0.17`, `@electric-sql/pglite-socket@0.2.19`, `@emnapi/runtime@1.11.3`, `@epic-web/invariant@1.0.0`, `@img/colour@1.1.0`, `@img/sharp-darwin-arm64@0.35.5`, `@img/sharp-darwin-x64@0.35.5`, `@img/sharp-freebsd-wasm32@0.35.5`, `@img/sharp-libvips-darwin-arm64@1.3.4`, `@img/sharp-libvips-darwin-x64@1.3.4`, `@img/sharp-libvips-linux-arm@1.3.4`, `@img/sharp-libvips-linux-arm64@1.3.4`, `@img/sharp-libvips-linux-ppc64@1.3.4`, `@img/sharp-libvips-linux-riscv64@1.3.4`, `@img/sharp-libvips-linux-s390x@1.3.4`, `@img/sharp-libvips-linux-x64@1.3.4`, `@img/sharp-libvips-linuxmusl-arm64@1.3.4`, `@img/sharp-libvips-linuxmusl-x64@1.3.4`, `@img/sharp-linux-arm@0.35.5`, `@img/sharp-linux-arm64@0.35.5`, `@img/sharp-linux-ppc64@0.35.5`, `@img/sharp-linux-riscv64@0.35.5`, `@img/sharp-linux-s390x@0.35.5`, `@img/sharp-linux-x64@0.35.5`, `@img/sharp-linuxmusl-arm64@0.35.5`, `@img/sharp-linuxmusl-x64@0.35.5`, `@img/sharp-wasm32@0.35.5`, `@img/sharp-webcontainers-wasm32@0.35.5`, `@img/sharp-win32-arm64@0.35.5`, `@img/sharp-win32-ia32@0.35.5`, `@img/sharp-win32-x64@0.35.5`, `@phc/format@1.0.0`, `@socket.io/component-emitter@3.1.2`, `@types/cors@2.8.19`, `@types/node@26.6.6`, `@types/ws@8.18.2`, `accepts@1.3.8`, `agent-base@9.0.0`, `argon2@0.45.2`, `array-flatten@1.1.1`, `asn1.js@5.4.1`, `bn.js@4.12.5`, `body-parser@1.20.9`, `buffer-equal-constant-time@1.0.1`, `bytes@3.1.2`, `call-bind-apply-helpers@1.0.2`, `call-bound@1.0.4`, `content-disposition@0.5.4`, `content-type@1.0.5`, `cookie@0.7.2`, `cookie-signature@1.0.7`, `cors@2.8.6`, `cross-env@10.1.0`, `cross-spawn@7.1.1`, `debug@2.6.9`, `depd@2.0.0`, `destroy@1.2.0`, `detect-libc@2.1.2`, `dunder-proto@1.0.1`, `ecdsa-sig-formatter@1.0.11`, `ee-first@1.1.1`, `encodeurl@2.0.1`, `engine.io@6.6.13`, `engine.io-client@6.6.8`, `engine.io-client/debug@4.4.3`, `engine.io-client/ms@2.1.3`, `engine.io-parser@5.2.3`, `engine.io/debug@4.4.3`, `engine.io/ms@2.1.3`, `es-define-property@1.0.1`, `es-errors@1.3.0`, `es-object-atoms@1.1.2`, `escape-html@1.0.3`, `etag@1.8.1`, `express@4.22.3`, `finalhandler@1.3.2`, `forwarded@0.2.0`, `fresh@0.5.2`, `function-bind@1.1.2`, `get-intrinsic@1.3.0`, `get-proto@1.0.1`, `gopd@1.2.0`, `has-symbols@1.1.0`, `hasown@2.0.4`, `http_ece@1.2.1`, `http-errors@2.0.1`, `https-proxy-agent@9.1.0`, `https-proxy-agent/debug@4.4.3`, `https-proxy-agent/ms@2.1.3`, `iconv-lite@0.4.24`, `inherits@2.0.4`, `ipaddr.js@1.9.1`, `isexe@2.0.0`, `jwa@2.0.1`, `jws@4.0.1`, `math-intrinsics@1.1.0`, `media-typer@0.3.0`, `merge-descriptors@1.0.3`, `methods@1.1.2`, `mime@1.6.0`, `mime-db@1.52.0`, `mime-types@2.1.35`, `minimalistic-assert@1.0.1`, `ms@2.0.0`, `negotiator@0.6.3`, `node-addon-api@8.9.2`, `node-gyp-build@4.8.4`, `object-assign@4.1.1`, `object-inspect@1.13.4`, `on-finished@2.4.2`, `parseurl@1.3.3`, `path-key@3.1.1`, `path-to-regexp@0.1.13`, `pg@8.23.1`, `pg-cloudflare@1.4.1`, `pg-connection-string@2.14.1`, `pg-int8@1.0.1`, `pg-pool@3.14.0`, `pg-protocol@1.16.1`, `pg-types@2.2.0`, `pgpass@1.0.5`, `postgres-array@2.0.0`, `postgres-bytea@1.0.1`, `postgres-date@1.0.7`, `postgres-interval@1.2.0`, `proxy-addr@2.0.8`, `proxy-agent-negotiate@1.1.0`, `qs@6.16.2`, `range-parser@1.2.1`, `raw-body@2.5.3`, `safe-buffer@5.2.1`, `safer-buffer@2.1.2`, `semver@7.8.6`, `send@0.19.2`, `send/ms@2.1.3`, `serve-static@1.16.3`, `setprototypeof@1.2.0`, `sharp@0.35.5`, `shebang-command@2.0.0`, `shebang-regex@3.0.0`, `side-channel@1.1.1`, `side-channel-list@1.0.1`, `side-channel-map@1.0.1`, `side-channel-weakmap@1.0.2`, `socket.io@4.8.4`, `socket.io-adapter@2.5.9`, `socket.io-adapter/debug@4.4.3`, `socket.io-adapter/ms@2.1.3`, `socket.io-client@4.8.4`, `socket.io-client/debug@4.4.3`, `socket.io-client/ms@2.1.3`, `socket.io-parser@4.2.7`, `socket.io-parser/debug@4.4.3`, `socket.io-parser/ms@2.1.3`, `socket.io/debug@4.4.3`, `socket.io/ms@2.1.3`, `split2@4.2.0`, `statuses@2.0.2`, `toidentifier@1.0.1`, `tslib@2.9.1`, `type-is@1.6.18`, `undici-types@8.9.0`, `unpipe@1.0.0`, `utils-merge@1.0.1`, `vary@1.1.2`, `web-push@4.0.0`, `which@2.0.2`, `ws@8.23.1`, `xmlhttprequest-ssl@2.1.2`, `xtend@4.0.2`.

## Окружение по исходникам

Ключи сгруппированы по файлам. Приведены только имена, без значений. Поиск обращений process.env, env и обязательных параметров оболочки. Тестовые идентификаторы не означают конфигурацию Render.

| Файл | Ключи |
|---|---|
| `qa/browser.py` | `APP_ORIGIN` |
| `qa/control-browser.py` | `RC_CHROMIUM_BINARY` |
| `qa/control-recovery.mjs` | `REMEDIUM_TEST_NEON_QA` |
| `qa/notifications-browser.py` | `RC_CHROMIUM_BINARY` |
| `qa/pwa-browser.py` | `RC_CHROMIUM_BINARY` |
| `qa/social.py` | `APP_ORIGIN`, `CHROMIUM_PATH`, `SOCIAL_BROWSERS`, `SOCIAL_SCREENSHOTS` |
| `qa/update-browser.py` | `CHROMIUM`, `REMEDIUM_QA_ENGINE` |
| `qa/verify-release.sh` | `PIPESTATUS`, `RC_QA_LOG_DIR`, `TMPDIR` |
| `qa/watchlist-browser.py` | `REMEDIUM_QA_ENGINE` |
| `scripts/backup-scheduled.sh` | `BACKUP_ENV_FILE`, `BASH_SOURCE` |
| `scripts/backup.sh` | `BACKUP_AGE_RECIPIENT`, `BACKUP_BUCKET_URI`, `BACKUP_S3_ENDPOINT`, `BASH_SOURCE`, `DATABASE_DIRECT_URL`, `VERIFY_DATABASE_URL` |
| `scripts/restore.sh` | `BASH_SOURCE`, `RESTORE_AGE_IDENTITY`, `RESTORE_DATABASE_URL` |
| `scripts/test-achievements-postgres.mjs` | `DATABASE_URL`, `NODE_ENV` |
| `src/server/bootstrap.js` | `PORT` |
| `src/server/db/migrations.js` | `DATABASE_URL`, `NODE_ENV`, `REMEDIUM_RUN_MIGRATIONS` |
| `src/server/db/pool.js` | `DATABASE_URL`, `NODE_ENV`, `REMEDIUM_PGLITE` |
| `src/server/http/helpers.js` | `APP_ORIGIN`, `NODE_ENV`, `RENDER_EXTERNAL_URL` |
| `src/server/modules/achievements/verification.js` | `CINEMA_VERIFIED_DURATIONS`, `VK_VIDEO_READ_TOKEN`, `YOUTUBE_DATA_API_KEY` |
| `src/server/modules/auth/index.js` | `CINEMA_ADMIN_LOGIN` |
| `src/server/modules/auth/legacy.js` | `CINEMA_ADMIN_LOGIN`, `CINEMA_ADMIN_PASSWORD`, `CINEMA_ADMIN_SECRET`, `CINEMA_DATA_DIR`, `CINEMA_LEGACY_ROOM_ID`, `RENDER_SERVICE_ID`, `UPSTASH_REDIS_REST_TOKEN`, `UPSTASH_REDIS_REST_URL` |
| `src/server/modules/avatars/index.js` | `SUPABASE_AVATAR_BUCKET`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL` |
| `src/server/modules/control/external.js` | `RENDER_GIT_COMMIT` |
| `src/server/modules/notifications/release-delivery.js` | `NODE_ENV`, `REMEDIUM_TEST_RELEASE_NOTICES` |
| `src/server/modules/profiles/appearance.js` | `REMEDIUM_EVA_USER_ID`, `REMEDIUM_OWNER_USER_ID` |
| `src/server/modules/recovery/routes.js` | `REMEDIUM_RECOVERY_BROWSER_KEY`, `REMEDIUM_RECOVERY_IDENTITY_MODE`, `REMEDIUM_RECOVERY_PROVIDER_KEY`, `REMEDIUM_RECOVERY_PROVIDER_ORIGIN`, `REMEDIUM_RECOVERY_PROVIDER_PUBLIC_KEY`, `REMEDIUM_RECOVERY_REQUESTS` |
| `src/server/modules/watch/source-details.js` | `VK_VIDEO_READ_TOKEN` |
| `test/admin-recovery.test.js` | `REMEDIUM_TEST_NEON_QA` |
| `test/avatar-storage-fixture.js` | `TEST_AVATAR_DIR` |
| `test/cinema.test.js` | `REMEDIUM_TEST_NATIVE_PG`, `REMEDIUM_TEST_NEON_QA` |
| `test/native-postgres-fixture.js` | `REMEDIUM_QA_DATABASE_URL`, `REMEDIUM_TEST_NEON_QA` |
| `test/notification-fixture.js` | `REMEDIUM_TEST_NATIVE_PG` |
| `test/offline-regression.test.js` | `APP_ORIGIN` |
| `test/push-transport-fixture.js` | `NODE_ENV`, `REMEDIUM_TEST_PUSH_LOG` |
| `test/recovery-provider-fixture.js` | `DATABASE_URL`, `NODE_ENV`, `RC_RECOVERY_FIXTURE_DIR`, `RC_RECOVERY_FIXTURE_PRIVATE_KEY`, `RC_RECOVERY_FIXTURE_USERS`, `REMEDIUM_RECOVERY_PROVIDER_KEY` |

