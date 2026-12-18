# HTTP и Socket.IO · ревизия 2dc55025

Маршруты получены в изолированной копии вызовом registerHttp и registerPublicAssets с регистрацией Express. Развёрнуты циклы и массивы. Строки src/server указаны для исходной ревизии. «Сеанс» — минимальное условие, дополнительно могут проверяться владелец, членство, устройство, настройки и видимость. «До входа» допускает вызов без обычного сеанса, подтверждение личности может требоваться отдельно. Это карта реализации, без подтверждения успешности каждого ответа.

## 78 пар API · 68 шаблонов


| Метод | Шаблон | Назначение | Доступ | src/server/ |
|---|---|---|---|---|
| GET | `/api/admin/session` | Срок сеанса панели | Владелец | `modules/control/index.js:24` |
| GET | `/api/section-visibility` | Состояние видимых разделов | До входа | `modules/control/index.js:25` |
| GET | `/api/admin/section-visibility` | Текущий набор разделов | Владелец | `modules/control/index.js:26` |
| POST | `/api/admin/section-visibility` | Переключить показ раздела | Владелец | `modules/control/index.js:27` |
| GET | `/api/admin/recovery-requests` | Очередь заявок восстановления | Владелец | `modules/recovery/routes.js:37` |
| POST | `/api/admin/recovery-requests/decision` | Принять решение | Владелец | `modules/recovery/routes.js:40` |
| POST | `/api/admin/recovery-requests/settings` | Изменить доступность заявок | Владелец | `modules/recovery/routes.js:43` |
| GET | `/api/admin/:section` | Метрики или журнал по разделу | Владелец | `modules/control/index.js:29` |
| POST | `/api/admin/drafts` | Сохранить черновик | Владелец | `modules/control/index.js:32` |
| POST | `/api/admin/preview` | Предпросмотр объявления | Владелец | `modules/control/index.js:32` |
| POST | `/api/admin/publish` | Публикация объявления | Владелец | `modules/control/index.js:32` |
| POST | `/api/notifications/system` | Адресное системное уведомление | Владелец | `modules/control/index.js:32` |
| GET | `/api/auth/me` | Текущий пользователь или null | До входа | `modules/auth/index.js:139` |
| POST | `/api/auth/return-welcome` | Приветствие после отсутствия | Сеанс | `modules/auth/index.js:144` |
| POST | `/api/auth/register` | Создание аккаунта | До входа | `modules/auth/index.js:149` |
| POST | `/api/auth/login` | Выдача сеанса | До входа | `modules/auth/index.js:164` |
| POST | `/api/auth/logout` | Завершить сеанс | Сеанс | `modules/auth/index.js:182` |
| GET | `/api/auth/sessions` | Список активных сеансов | Сеанс | `modules/auth/index.js:188` |
| DELETE | `/api/auth/sessions/:id` | Отозвать сеанс | Сеанс | `modules/auth/index.js:194` |
| POST | `/api/auth/password` | Обновить пароль | Сеанс | `modules/auth/index.js:203` |
| POST | `/api/auth/recovery-codes` | Перевыпустить резервные коды | Сеанс | `modules/auth/index.js:221` |
| POST | `/api/auth/recover` | Восстановление по коду | До входа | `modules/auth/index.js:234` |
| POST | `/api/auth/recovery-request` | Начать запрос восстановления | До входа | `modules/recovery/routes.js:15` |
| POST | `/api/auth/recovery-status` | Проверка состояния запроса | До входа | `modules/recovery/routes.js:24` |
| POST | `/api/auth/recovery-complete` | Завершить восстановление | До входа | `modules/recovery/routes.js:28` |
| PATCH | `/api/profile/badge` | Изменить значок | Сеанс | `modules/profiles/index.js:150` |
| GET | `/api/profiles/:id` | Профиль и статистика | Сеанс | `modules/profiles/index.js:157` |
| GET | `/api/profiles/:id/friends` | Показ друзей профиля | Сеанс | `modules/profiles/index.js:229` |
| GET | `/api/profile/friend-preview` | Предпросмотр для друга | Сеанс | `modules/profiles/index.js:243` |
| GET | `/api/shared/:id` | Совместные просмотры | Сеанс | `modules/profiles/index.js:247` |
| GET | `/api/profile/shared/:id` | Псевдоним совместных просмотров | Сеанс | `modules/profiles/index.js:247` |
| PATCH | `/api/profile` | Ник и описание | Сеанс | `modules/profiles/index.js:258` |
| GET | `/api/profile/theme-invitation` | Проверка предложения темы | Сеанс | `modules/profiles/index.js:271` |
| POST | `/api/profile/theme-invitation` | Ответ на предложение | Сеанс | `modules/profiles/index.js:278` |
| PATCH | `/api/profile/theme` | Выбор темы | Сеанс | `modules/profiles/index.js:302` |
| PATCH | `/api/profile/privacy` | Видимость полей | Сеанс | `modules/profiles/index.js:312` |
| GET | `/api/people` | Поиск людей | Сеанс | `modules/profiles/index.js:325` |
| GET | `/api/friends` | Друзья и заявки | Сеанс | `modules/profiles/index.js:335` |
| POST | `/api/friends/:id` | Запрос дружбы | Сеанс | `modules/profiles/index.js:342` |
| PATCH | `/api/friends/:id` | Принять или отклонить | Сеанс | `modules/profiles/index.js:353` |
| DELETE | `/api/friends/:id` | Убрать связь | Сеанс | `modules/profiles/index.js:369` |
| GET | `/api/achievements` | Коллекция наград | Сеанс | `modules/achievements/index.js:27` |
| POST | `/api/achievements/notifications/prepare` | Подготовить показ | Сеанс | `modules/achievements/index.js:35` |
| POST | `/api/achievements/notifications/claim` | Занять показ | Сеанс | `modules/achievements/index.js:44` |
| POST | `/api/achievements/notifications/release` | Освободить показ | Сеанс | `modules/achievements/index.js:48` |
| POST | `/api/achievements/notifications/ack` | Подтвердить показ | Сеанс | `modules/achievements/index.js:53` |
| GET | `/api/dialogs/unread` | Непрочитанные диалоги | Сеанс | `modules/messages/index.js:69` |
| GET | `/api/dialogs` | Доступные диалоги | Сеанс | `modules/messages/index.js:75` |
| POST | `/api/dialogs` | Начать диалог | Сеанс | `modules/messages/index.js:90` |
| GET | `/api/dialogs/:id/messages` | Страница истории | Сеанс | `modules/messages/index.js:94` |
| POST | `/api/dialogs/:id/messages` | Отправить сообщение | Сеанс | `modules/messages/index.js:107` |
| POST | `/api/dialogs/:id/read` | Обновить позицию чтения | Сеанс | `modules/messages/index.js:115` |
| DELETE | `/api/dialogs/:id/messages/:message` | Совместимость, отказ 405 | Сеанс | `modules/messages/index.js:127` |
| DELETE | `/api/dialogs/:id` | Совместимость, отказ 405 | Сеанс | `modules/messages/index.js:134` |
| POST | `/api/friends/:id/invite` | Пригласить в комнату | Сеанс | `modules/messages/index.js:141` |
| GET | `/api/export` | Личная выгрузка JSON | Сеанс | `modules/messages/index.js:155` |
| GET | `/api/notifications/releases` | История выпусков | Сеанс | `modules/notifications/index.js:90` |
| GET | `/api/notifications` | Лента уведомлений | Сеанс | `modules/notifications/index.js:93` |
| GET | `/api/notifications/unread` | Счётчик | Сеанс | `modules/notifications/index.js:104` |
| GET | `/api/notifications/settings` | Параметры категорий | Сеанс | `modules/notifications/index.js:108` |
| PATCH | `/api/notifications/settings` | Сохранить категории | Сеанс | `modules/notifications/index.js:111` |
| POST | `/api/notifications/read-all` | Отметить все | Сеанс | `modules/notifications/index.js:120` |
| POST | `/api/notifications/:id/read` | Прочесть одно | Сеанс | `modules/notifications/index.js:126` |
| GET | `/api/push/capability` | Поддержка Web Push | До входа | `modules/push/index.js:67` |
| GET | `/api/push/settings` | Настройки push | Сеанс | `modules/push/index.js:73` |
| PATCH | `/api/push/settings` | Обновить настройки | Сеанс | `modules/push/index.js:76` |
| POST | `/api/push/subscribe` | Зарегистрировать устройство | Сеанс | `modules/push/index.js:82` |
| POST | `/api/push/unsubscribe` | Отписать устройство | Сеанс | `modules/push/index.js:90` |
| GET | `/api/push/deliver/:id` | Получить данные доставки | Сеанс | `modules/push/index.js:96` |
| GET | `/api/profile/avatar` | Готовность хранилища | Сеанс | `modules/avatars/index.js:42` |
| GET | `/api/avatars/:id` | Прочесть аватар | Сеанс | `modules/avatars/index.js:49` |
| PUT | `/api/profile/avatar` | Загрузить аватар | Сеанс | `modules/avatars/index.js:65` |
| DELETE | `/api/profile/avatar` | Удалить аватар | Сеанс | `modules/avatars/index.js:102` |
| GET | `/api/film-details` | Данные фильма | Сеанс | `modules/covers/index.js:121` |
| GET | `/api/watch-history/:id/cover-search` | Найти постер | Сеанс | `modules/covers/index.js:146` |
| PATCH | `/api/watch-history/:id/cover` | Сохранить постер | Сеанс | `modules/covers/index.js:152` |
| DELETE | `/api/watch-history/:id` | Скрыть из истории | Сеанс | `modules/covers/index.js:200` |
| PUT | `/api/watch-history/:id/rating` | Оценка и видимость | Сеанс | `modules/ratings/index.js:8` |

Параметр :section → modules/control/metrics.js. Поддержаны overview, users, database, backups, updates, security, errors, audit, announcements. URL раздела не умножает число шаблонов. Обе старые операции DELETE переписки требуют членства и возвращают отказ. Их нельзя засчитывать как реализованное удаление. Открытость оболочки не означает доступ к данным.

## 40 других пар и 14 подключений по префиксу

USE приведены для полноты, исключены из 118. Два пути auth нужны для варианта имени каталога с пробелами. Дубли для административных путей обозначают входной фильтр и завершающий обработчик. Автоматические HEAD, OPTIONS, содержимое каталогов и транспортный /socket.io/ не считаются отдельными Express-маршрутами.

| Тип | Путь | src/server/ |
|---|---|---|
| USE | `/admin` | `modules/control/index.js:17` |
| USE | `/api/admin` | `modules/control/index.js:17` |
| USE | `/api/notifications/system` | `modules/control/index.js:17` |
| GET | `/admin` | `modules/control/index.js:19` |
| GET | `/admin/control.js` | `modules/control/index.js:19` |
| GET | `/admin/control.css` | `modules/control/index.js:19` |
| USE | `/admin` | `modules/control/index.js:34` |
| USE | `/api/admin` | `modules/control/index.js:34` |
| USE | `/api/notifications/system` | `modules/control/index.js:34` |
| USE | `/api` | `http/app.js:27` |
| USE | `/api` | `http/app.js:34` |
| GET | `/health` | `http/app.js:46` |
| GET | `/ready` | `http/app.js:47` |
| GET | `/achievements` | `http/public-assets.js:45` |
| GET | `/profile` | `http/public-assets.js:45` |
| GET | `/profile/:id` | `http/public-assets.js:45` |
| GET | `/friends` | `http/public-assets.js:45` |
| GET | `/messages` | `http/public-assets.js:45` |
| GET | `/messages/:id` | `http/public-assets.js:45` |
| GET | `/` | `http/public-assets.js:49` |
| GET | `/index.html` | `http/public-assets.js:49` |
| GET | `/manifest.webmanifest` | `http/public-assets.js:53` |
| GET | `/remedium-sw.js` | `http/public-assets.js:57` |
| GET | `/offline-v1.html` | `http/public-assets.js:62` |
| USE | `/assets/pwa` | `http/public-assets.js:66` |
| GET | `/catalog-posters.js` | `http/public-assets.js:69` |
| GET | `/theme-contract.js` | `http/public-assets.js:73` |
| GET | `/achievements.js` | `http/public-assets.js:79` |
| GET | `/achievements.css` | `http/public-assets.js:79` |
| GET | `/reconnect.js` | `http/public-assets.js:79` |
| GET | `/app.js` | `http/public-assets.js:79` |
| GET | `/cinema-ui.js` | `http/public-assets.js:79` |
| GET | `/player.css` | `http/public-assets.js:79` |
| GET | `/watchlist.css` | `http/public-assets.js:79` |
| GET | `/social.js` | `http/public-assets.js:79` |
| GET | `/social.css` | `http/public-assets.js:79` |
| GET | `/pwa.js` | `http/public-assets.js:79` |
| GET | `/pwa.css` | `http/public-assets.js:79` |
| GET | `/account.js` | `http/public-assets.js:79` |
| GET | `/navigation.js` | `http/public-assets.js:79` |
| GET | `/notifications.js` | `http/public-assets.js:79` |
| GET | `/notifications.css` | `http/public-assets.js:79` |
| GET | `/cinema-moon.webp` | `http/public-assets.js:79` |
| GET | `/profile-themes.css` | `http/public-assets.js:79` |
| GET | `/profile-theme-kitty.webp` | `http/public-assets.js:79` |
| GET | `/profile-theme-clouds.webp` | `http/public-assets.js:79` |
| GET | `/assets/profile-themes/:file` | `http/public-assets.js:85` |
| GET | `/assets/auth/auth.css` | `http/public-assets.js:90` |
| USE | `/assets/auth` | `http/public-assets.js:96` |
| USE | `/assets/auth` | `http/public-assets.js:96` |
| USE | `/assets/profile-themes` | `http/public-assets.js:100` |
| USE | `/assets/achievements` | `http/public-assets.js:103` |
| USE | `/assets/profile-badges` | `http/public-assets.js:106` |
| GET | `/posters/:filename` | `http/public-assets.js:107` |

## События клиента

Входящие действия в src/server/realtime/index.js. onSession дополнительно помещает изменение в последовательную очередь комнаты с перепроверкой членства. Остальные ограничения зависят от обработчика. Встроенные connection, connection_error и disconnect относятся к жизненному циклу.

| Имя | Назначение | Обёртка | Лимит/с | Строка |
|---|---|---|---|---|
| `join` | Войти или открыть свою комнату | on | 5 | 155 |
| `invite` | Сформировать приглашение | on | 4 | 196 |
| `watch-zone` | Назначить часовой пояс | on | 1 | 202 |
| `watch-heartbeat` | Учёт просмотра | on | 4 | 207 |
| `media` | Сменить фильм | onSession | 4 | 212 |
| `watch-finish` | Завершить сеанс фильма | onSession | 5 | 243 |
| `sync` | Время, пауза, перемотка | on | 18 | 272 |
| `request-sync` | Запрос текущей позиции | on | 6 | 309 |
| `room-typing` | Индикатор набора | onSession | 4 | 313 |
| `pause-request` | Просьба о паузе | onSession | 2 | 319 |
| `chat` | Сообщение или ответ | onSession | 8 | 330 |
| `react` | Реакция | onSession | 12 | 348 |
| `wish` | Послание | on | 4 | 365 |
| `wish-read` | Прочтение послания | on | 8 | 379 |
| `poll-create` | Создать опрос | on | 4 | 393 |
| `poll-vote` | Голосовать | on | 8 | 405 |
| `poll-finish` | Закрыть опрос | on | 4 | 420 |
| `roulette-spin` | Запуск рулетки | onSession | 3 | 431 |

## Сервер → клиент

Имена литеральных emit. Для прямого ответа также используются callback подтверждения. События для обновления экранов могут требовать повторной выборки HTTP, само событие не равно содержимому объекта.

| Имя | Точки отправки в src/server |
|---|---|
| `achievements-changed` | `modules/achievements/index.js:24`, `modules/achievements/index.js:76` |
| `achievements-notified` | `modules/achievements/index.js:60` |
| `appearance-changed` | `modules/profiles/index.js:299`, `modules/profiles/index.js:308` |
| `chat` | `realtime/index.js:344` |
| `cinema-history` | `realtime/index.js:31` |
| `direct-read` | `modules/messages/index.js:122` |
| `direct-unread` | `modules/messages/index.js:68` |
| `direct-update` | `modules/messages/index.js:66` |
| `film-rating-updated` | `modules/ratings/index.js:13` |
| `friends-update` | `modules/profiles/index.js:349`, `modules/profiles/index.js:364`, `modules/profiles/index.js:374` |
| `notification-settings-changed` | `modules/notifications/index.js:117` |
| `notifications-changed` | `modules/control/announcements.js:70`, `modules/notifications/index.js:82`, `modules/profiles/index.js:365`, `modules/profiles/index.js:375` |
| `profile-updated` | `modules/profiles/index.js:262` |
| `reaction-update` | `realtime/index.js:360` |
| `room-chat-event` | `realtime/index.js:47` |
| `room-state` | `realtime/room-view.js:67` |
| `room-typing` | `realtime/index.js:58`, `realtime/index.js:316` |
| `roulette` | `realtime/index.js:454` |
| `section-visibility-changed` | `modules/control/visibility.js:28` |
| `sync` | `realtime/index.js:297`, `realtime/index.js:310` |
| `watch-history-updated` | `modules/covers/index.js:197` |
| `wish-inbox` | `realtime/room-view.js:80` |

