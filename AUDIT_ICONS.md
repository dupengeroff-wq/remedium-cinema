# Remedium Cinema · 05 / 30 · Иконки

Исходный срез 4.06 · `345184a2af1d1ea606909b38ba01ea3c4f1cff96` · 19.12.2026. Только ветка повторного аудита. Контекст экранов и известные ограничения сохранены в [визуальном журнале](AUDIT_VISUAL.md).

## 5.01 · Правило подсчёта

172 позиции. 111 контуров inline / JS / data URI, 18 графических ресурсов (12 значков профиля, 4 экспорта PWA, 2 декоративных SVG Coraline), 39 текстовых знаков или сочетаний и 4 CSS-маркера. Считаем разные файлы поставки, текстовые резервы, шаблоны и разрешённые сервером значки даже без наблюдения на экране. Это не число одновременно активных рисунков. Для повторов использованы последовательность d без пробелов и запятых и viewBox, у фигур без пути — разметка. В разных местах возможна разная толщина. Повторный social/navigation.js не добавлен как второй набор. Три встроенных рисунка Lucide уже присутствуют в core/navigation.js.

Включены пункты меню, редакторы, авторизация и восстановление, личные диалоги, плеер, события, реакции, примеры ленты, администрирование и резервные знаки до инициализации JS. Смена картинки профиля через элемент выбора файла не создаёт отдельного оригинального значка. Фото и постеры, обложки и обороты 20 достижений, фоны, цифры счётчиков, нативные контролы ОС и внутреннее содержимое чужих видеоплееров не являются собственными иконками. 🎄 в WATCH_DEFAULTS относится к тексту названия. Цветные точки состояний объединены, показана форма без анимации. Строка JS обозначает начало словаря. Для inline используется порядковый номер от нуля.

## Каталог исходников

ID | Назначение | Раздел | Источник и ключ
---|---|---|---
001 | Администрирование | Меню | `public/js/core/navigation.js:67 icons.shield` · `src/server/modules/control/ui/control.js:3 icons.recovery-requests` · `src/server/modules/control/ui/control.js:3 icons.security`
002 | Достижения | Меню | `public/js/core/navigation.js:67 icons.trophy`
003 | Установка | Меню | `public/js/core/navigation.js:67 icons.download`
004 | Выйти | Меню | `public/js/core/navigation.js:67 icons.logout`
005 | Главная | Меню | `public/js/core/navigation.js:67 icons.home`
006 | Профиль | Меню | `public/js/core/navigation.js:67 icons.profile`
007 | Друзья | Меню | `public/js/core/navigation.js:67 icons.friends`
008 | Голосование | Меню | `public/js/core/navigation.js:67 icons.vote` · `src/server/modules/control/ui/control.js:3 icons.vote`
009 | Рулетка | Меню | `public/js/core/navigation.js:67 icons.roulette` · `src/server/modules/control/ui/control.js:3 icons.roulette`
010 | Фильмы | Меню | `public/js/core/navigation.js:67 icons.films` · `src/server/modules/control/ui/control.js:3 icons.films`
011 | Сообщения | Меню | `public/js/core/navigation.js:97 lucideIcons.send`
012 | Написать послание | Меню | `public/js/core/navigation.js:97 lucideIcons.mail-plus`
013 | Входящие послания | Меню | `public/js/core/navigation.js:97 lucideIcons.book-heart`
014 | Пользователь | Вход | `public/js/core/account.js:106 strokes.user`
015 | Регистрация | Вход | `public/js/core/account.js:106 strokes.add`
016 | Пара | Вход | `public/js/core/account.js:106 strokes.team`
017 | Ключ восстановления | Вход | `public/js/core/account.js:106 strokes.key`
018 | Пароль | Вход | `public/js/core/account.js:106 strokes.lock`
019 | Защита | Вход | `public/js/core/account.js:106 strokes.shield`
020 | Показать пароль | Вход | `public/js/core/account.js:106 strokes.eye`
021 | Скрыть пароль | Вход | `public/js/core/account.js:106 strokes.closed`
022 | Копировать | Вход | `public/js/core/account.js:106 strokes.copy`
023 | Скачать | Вход | `public/js/core/account.js:106 strokes.download`
024 | Обновить | Вход | `public/js/core/account.js:106 strokes.refresh`
025 | Информация | Вход | `public/js/core/account.js:106 strokes.info`
026 | Смотреть | Вход | `public/js/core/account.js:106 strokes.play`
027 | Общаться | Вход | `public/js/core/account.js:106 strokes.chat`
028 | Поиск | Социальные | `public/js/social/social.js:68 iconPaths.search`
029 | Личное сообщение | Социальные | `public/js/social/social.js:68 iconPaths.chat`
030 | Действия | Социальные | `public/js/social/social.js:68 iconPaths.more`
031 | Назад | Социальные | `public/js/social/social.js:68 iconPaths.back`
032 | Карандаш | Социальные | `public/js/social/social.js:68 iconPaths.pen`
033 | Киноплёнка | Социальные | `public/js/social/social.js:68 iconPaths.filmstrip`
034 | Отклонить заявку | Социальные | `public/js/social/social.js:68 iconPaths.cross`
035 | Копировать | Социальные | `public/js/social/social.js:68 iconPaths.copy`
036 | Король | Социальные | `public/js/social/social.js:68 iconPaths.king`
037 | Королева | Социальные | `public/js/social/social.js:68 iconPaths.queen`
038 | Время | Социальные | `public/js/social/social.js:68 iconPaths.clock`
039 | Фильмы | Социальные | `public/js/social/social.js:68 iconPaths.film`
040 | Календарь | Социальные | `public/js/social/social.js:68 iconPaths.calendar`
041 | Зрители | Социальные | `public/js/social/social.js:68 iconPaths.people`
042 | Редактировать | Социальные | `public/js/social/social.js:68 iconPaths.edit`
043 | Оформление | Социальные | `public/js/social/social.js:68 iconPaths.brush`
044 | Настройки | Социальные | `public/js/social/social.js:68 iconPaths.settings`
045 | Уведомления | Социальные | `public/js/social/social.js:68 iconPaths.bell`
046 | Бант | Социальные | `public/js/social/social.js:68 iconPaths.bow`
047 | Сердце | Социальные | `public/js/social/social.js:68 iconPaths.heart` · `public/index.html:440 inline0`
048 | Подтвердить | Социальные | `public/js/social/social.js:68 iconPaths.check`
049 | Удалить | Социальные | `public/js/social/social.js:68 iconPaths.trash`
050 | Добавить друга | Социальные | `public/js/social/social.js:68 iconPaths.userPlus`
051 | Приватность | Социальные | `public/js/social/social.js:68 iconPaths.lock`
052 | Оценка | Социальные | `public/js/social/social.js:68 iconPaths.star`
053 | Далее | Социальные | `public/js/social/social.js:68 iconPaths.chevron` · `public/index.html:531 inline10`
054 | Вход в зал | События зала | `public/js/cinema/app.js:1189 roomEventIcons.join`
055 | Выход из зала | События зала | `public/js/cinema/app.js:1189 roomEventIcons.leave`
056 | Просмотр | События зала | `public/js/cinema/app.js:1189 roomEventIcons.play`
057 | Пауза | События зала | `public/js/cinema/app.js:1189 roomEventIcons.pause` · `public/js/core/notifications.js:8 shapes.pause`
058 | Завершение | События зала | `public/js/cinema/app.js:1189 roomEventIcons.finish`
059 | Запрос паузы в чате | События зала | `public/js/cinema/app.js:1189 roomEventIcons.request`
060 | Событие | События зала | `public/js/cinema/app.js:1189 roomEventIcons.event`
061 | Фильм | Коллекция | `public/js/cinema/app.js:1486 watchIcons.film` · `public/index.html:508 inline5`
062 | Просмотрено | Коллекция | `public/js/cinema/app.js:1486 watchIcons.check`
063 | Смотреть | Коллекция | `public/js/cinema/app.js:1486 watchIcons.eye`
064 | Ссылка | Коллекция | `public/js/cinema/app.js:1486 watchIcons.link`
065 | Меню фильма | Коллекция | `public/js/cinema/app.js:1486 watchIcons.more`
066 | Изменить | Коллекция | `public/js/cinema/app.js:1486 watchIcons.edit`
067 | Удалить | Коллекция | `public/js/cinema/app.js:1486 watchIcons.trash`
068 | Воспроизвести | Плеер | `public/js/cinema/cinema-ui.js:8 icons.play`
069 | Пауза | Плеер | `public/js/cinema/cinema-ui.js:8 icons.pause`
070 | Назад на 10 с | Плеер | `public/js/cinema/cinema-ui.js:8 icons.back`
071 | Вперёд на 10 с | Плеер | `public/js/cinema/cinema-ui.js:8 icons.forward`
072 | Звук | Плеер | `public/js/cinema/cinema-ui.js:8 icons.sound`
073 | Без звука | Плеер | `public/js/cinema/cinema-ui.js:8 icons.muted`
074 | Полный экран | Плеер | `public/js/cinema/cinema-ui.js:8 icons.full`
075 | Свернуть | Плеер | `public/js/cinema/cinema-ui.js:8 icons.exit`
076 | Уведомления | Уведомления | `public/js/core/notifications.js:8 shapes.bell`
077 | Заявка в друзья | Уведомления | `public/js/core/notifications.js:8 shapes.friends`
078 | Личное сообщение | Уведомления | `public/js/core/notifications.js:8 shapes.message`
079 | Приглашение | Уведомления | `public/js/core/notifications.js:8 shapes.invite`
080 | Достижение | Уведомления | `public/js/core/notifications.js:8 shapes.achievement`
081 | Что нового | Уведомления | `public/js/core/notifications.js:8 shapes.release`
082 | Пример просьбы | Уведомления | `public/js/core/notifications.js:8 shapes.hand`
083 | Защита | Уведомления | `public/js/core/notifications.js:8 shapes.lock`
084 | Предупреждение | Уведомления | `public/js/core/notifications.js:8 shapes.system`
085 | Видимость | Администратор | `src/server/modules/control/ui/control.js:3 icons.eye`
086 | Обзор | Администратор | `src/server/modules/control/ui/control.js:3 icons.overview`
087 | Пользователи | Администратор | `src/server/modules/control/ui/control.js:3 icons.users`
088 | Кинозалы | Администратор | `src/server/modules/control/ui/control.js:3 icons.rooms`
089 | Рассылки | Администратор | `src/server/modules/control/ui/control.js:3 icons.announcements`
090 | База данных | Администратор | `src/server/modules/control/ui/control.js:3 icons.database`
091 | Копии | Администратор | `src/server/modules/control/ui/control.js:3 icons.backups`
092 | Обновления | Администратор | `src/server/modules/control/ui/control.js:3 icons.updates`
093 | Ошибки | Администратор | `src/server/modules/control/ui/control.js:3 icons.errors`
094 | Журнал | Администратор | `src/server/modules/control/ui/control.js:3 icons.audit`
095 | В сети | Администратор | `src/server/modules/control/ui/control.js:3 icons.online`
096 | Время | Администратор | `src/server/modules/control/ui/control.js:3 icons.time`
097 | Источник видео | Кинозал | `public/index.html:440 inline1`
098 | Поделиться | Кинозал | `public/index.html:450 inline2`
099 | Просьба о паузе №3 | Кинозал | `public/index.html:458 inline3`
100 | Отправить в чат | Кинозал | `public/index.html:460 inline4`
101 | Поиск фильма | Коллекция | `public/index.html:513 inline6`
102 | Импорт | Коллекция | `public/index.html:516 inline7`
103 | Экспорт | Коллекция | `public/index.html:517 inline8`
104 | Добавить фильм | Коллекция | `public/index.html:523 inline9`
105 | Закрыть | Коллекция | `public/index.html:550 inline11` · `public/index.html:564 inline12` · `public/index.html:578 inline13` · `public/css/pages/social.css:729 Закрыть` · `src/server/modules/control/ui/control.js:146`
106 | Щит панели | Администратор | `src/server/modules/control/ui/index.html:14 inline0`
107 | Эмблема | Приглашение темы | `public/assets/profile-themes/achievement-notice.js:134 inline0`
108 | Смена темы | Приглашение темы | `public/assets/profile-themes/achievement-notice.js:134 inline1`
109 | Принять тему | Приглашение темы | `public/assets/profile-themes/achievement-notice.js:134 inline2`
110 | Награждение | Достижения | `public/assets/profile-themes/achievement-notice.js:56 trophy`
111 | Выбор категории | CSS | `public/css/pages/watchlist.css:50 Выбор категории`
112 | Корона | Значки профиля | `public/assets/profile-badges/crown.png crown`
113 | Перо | Значки профиля | `public/assets/profile-badges/feather.png feather`
114 | Киноплёнка | Значки профиля | `public/assets/profile-badges/film.png film`
115 | Пламя | Значки профиля | `public/assets/profile-badges/flame.png flame`
116 | Сердце | Значки профиля | `public/assets/profile-badges/heart.png heart`
117 | Часы | Значки профиля | `public/assets/profile-badges/hourglass.png hourglass`
118 | Бесконечность | Значки профиля | `public/assets/profile-badges/infinity.png infinity`
119 | Лотос | Значки профиля | `public/assets/profile-badges/lotus.png lotus`
120 | Луна | Значки профиля | `public/assets/profile-badges/moon.png moon`
121 | Планета | Значки профиля | `public/assets/profile-badges/planet.png planet`
122 | Кольца | Значки профиля | `public/assets/profile-badges/rings.png rings`
123 | Звезда | Значки профиля | `public/assets/profile-badges/star.png star`
124 | Приложение‑192 | PWA | `public/assets/pwa/remedium-192-v1.png remedium-192-v1`
125 | Приложение‑512 | PWA | `public/assets/pwa/remedium-512-v1.png remedium-512-v1`
126 | Маскируемая | PWA | `public/assets/pwa/remedium-maskable-v1.png remedium-maskable-v1`
127 | iOS | PWA | `public/assets/pwa/remedium-touch-v1.png remedium-touch-v1`
128 | Пуговица | Coraline | `public/assets/profile-themes/coraline-button.svg coraline-button`
129 | Нить | Coraline | `public/assets/profile-themes/coraline-thread.svg coraline-thread`
130 | Главное меню | CSS | `public/css/pages/social.css:44 menu-dots`
131 | Связь, история, обновление | CSS | `public/css/pages/social.css:22 status`
132 | Выбор собеседника | CSS | `public/css/pages/social.css:697 new-dialog-choices`
133 | Логин | Авторизация | `public/js/core/account.js:123 @`
134 | Меню | Авторизация | `public/js/core/account.js:228 •••`
135 | Продолжить | Авторизация | `public/js/core/account.js:158 →`
136 | Марка / пустой постер | Авторизация | `public/js/core/account.js:178 ✦`
137 | Приветствие | Авторизация | `public/js/core/account.js:285 ♡`
138 | Назад | Социальные | `public/js/social/social.js:53 ←`
139 | Успех / послание | Социальные | `public/js/social/social.js:187 ✧`
140 | Огонь | Чат и зал | `public/js/cinema/app.js:38 🔥`
141 | Умиление | Чат и зал | `public/js/cinema/app.js:38 🥹`
142 | Влюблённость | Чат и зал | `public/js/cinema/app.js:38 😍`
143 | Восторг | Чат и зал | `public/js/cinema/app.js:38 🤤`
144 | Любовь | Чат и зал | `public/js/cinema/app.js:38 ❤️`
145 | Ведущий | Чат и зал | `public/js/cinema/app.js:1093 👑`
146 | Участник | Чат и зал | `public/js/cinema/app.js:1093 🎀`
147 | Ответить | Чат и зал | `public/js/cinema/app.js:1120 ↩`
148 | Цитата | Чат и зал | `public/js/cinema/app.js:1146 ↳`
149 | Послание | Чат и зал | `public/js/cinema/app.js:1862 ✉`
150 | Скрытые голоса | Чат и зал | `public/js/cinema/app.js:1928 🔒`
151 | Выбрано | Чат и зал | `public/js/cinema/app.js:1481 ✓`
152 | Смотреть | Зал / резерв | `public/index.html:441 ▶`
153 | Назад | Зал / резерв | `public/index.html:453 ↶`
154 | Вперёд | Зал / резерв | `public/index.html:453 ↷`
155 | Звук | Зал / резерв | `public/index.html:453 🔊`
156 | Развернуть | Зал / резерв | `public/index.html:453 ⛶`
157 | Роль | Зал / резерв | `public/index.html:461 ♛`
158 | Текст закрытия | Зал / резерв | `public/index.html:445 ×`
159 | Чат | Что нового | `public/js/core/notifications.js:201 💬`
160 | Запрос | Что нового | `public/js/core/notifications.js:201 👤` · `src/server/modules/push/index.js:19–23`
161 | Дружба | Что нового | `public/js/core/notifications.js:201 🤝` · `src/server/modules/push/index.js:19–23`
162 | В зал | Что нового | `public/js/core/notifications.js:201 🍿` · `src/server/modules/push/index.js:19–23`
163 | Достижения | Что нового | `public/js/core/notifications.js:201 🏆` · `src/server/modules/push/index.js:19–23`
164 | Новости | Что нового | `public/js/core/notifications.js:201 ✨` · `src/server/modules/push/index.js:19–23`
165 | Печатает | Что нового | `public/js/core/notifications.js:214 ● ● ●`
166 | Кот | Значок гостя | `src/server/config/room.js:7 🐈`
167 | Лиса | Значок гостя | `src/server/config/room.js:7 🦊`
168 | Сердце | Значок гостя | `src/server/config/room.js:7 💖`
169 | Обезьянка | Значок гостя | `src/server/config/room.js:7 🐒`
170 | Индикатор набора | Чат | `public/css/pages/player.css:153 room-typing-dots`
171 | Анх Nefertiti | Оформление профиля | `public/css/themes/profile-themes.css:218 ☥`
172 | Цветок Sakura Night | Оформление профиля | `public/css/themes/profile-themes.css:224 ✿`

## 5.02 · Геометрия

Обход CSS custom properties дополнил каталог позициями 171–172. Отдельно проверена ссылка на creator.svg в social.js:1318. В дереве файла нет. В modules/profiles/index.js:224 сервер задаёт creator=false, в сетке этот ключ отфильтрован. Это не показанная пользователю сломанная иконка. ID не присваиваем несуществующему ресурсу. Информативные названия PNG соответствуют badgeCatalog в social.js:1315.

Оба движка отрисовали 172 позиции на контрольном листе, включая 18/18 декодированных внешних файлов. Контуры исходных SVG, классы текстовых знаков и CSS-маркеры просмотрены в увеличении. Для 111 векторов сопоставлены getBBox, viewBox и пиксели на контрастной подложке при DPR 3. Измерение включает сглаживание и round cap. В плеере сохранены зеркальные дуги и исходная надпись 10. У асимметричных фигур не требовалась зеркальная симметрия. Два наблюдения требуют коррекции, ID 064 и 148. Остальные подтверждённые особенности (разная ширина контура, направленность стрелок, различия кегля) сами по себе дефектами не считаются.
