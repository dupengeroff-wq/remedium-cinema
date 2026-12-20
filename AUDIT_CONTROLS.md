# Remedium Cinema · 06 / 30 · Кнопки и интерактивные элементы

## 6.01 · Исходный срез 5.07

19.12.2026 · `audit/recheck-20261219-01` · `0f56d05681539f499e1a359a1bfb5a20a7a8b21f`. Неопубликованная 1.3.5. Использованы [UI](AUDIT_UI.md), [маршруты](AUDIT_ROUTES.md), [стили](AUDIT_STYLES.md), [визуальные наблюдения](AUDIT_VISUAL.md), [иконки](AUDIT_ICONS.md), реестр и технические отчёты. Повторный разбор формы значков не выполнялся.

### Охват

На пяти HTML-страницах и в собственных JS проверены нативные элементы, label с for, tabindex и роли, вызовы фабрик UI, подписки и присваивания DOM-событий. 77 статических привязок и 407 записей JS. Эти 484 адреса включают обработчики и вспомогательные функции, это не 484 кнопки. Подробный указатель ниже получен lxml и Acorn по срезу 5.07. Указана исходная строка, при повторном поиске после изменений ориентиром служит контекст. Старая social/navigation.js не считается второй реализацией активного меню.

В первом обходе Chromium и WebKit собраны по 61 снимку DOM, 1 604 и 1 605 вхождения с повторами. Включены повторяющиеся строки синтетической коллекции, прокручиваемые, закрытые через details и неактивные элементы с ненулевой коробкой. Не каждый из них доступен в данный момент. Для проверки области нажатия используются координаты и elementFromPoint. Карта ниже группирует элементы по функции. Одинаковая кнопка в разных строках или темах не создаёт новый тип.

### 24 группы кнопок

Тип | Расположение | Назначение и действие
---|---|---
B01 | Вход, регистрация, восстановление | Отправить форму, сменить пароль, подтвердить код, продолжить
B02 | Переключатель режима входа | Заменить поля и подсказки выбранной формы
B03 | Поле пароля | Показать или скрыть содержимое
B04 | Меню авторизации и главное меню | Открыть список, закрыть по фону или Escape
B05 | Пункты меню | Перейти в раздел, открыть панель, установить приложение, выйти
B06 | Колокольчик | Открыть список событий и обновлений
B07 | Уведомления и лента | Фильтрация, прочтение, переходы, ещё, возврат, повтор
B08 | Инструменты профиля | Открыть настройки или оформление
B09 | Настройки | Перейти в подраздел и вернуться к списку
B10 | Крестики | Закрыть текущую панель, окно или вложенный редактор
B11 | Профиль и администрирование | Сохранить изменения, запустить действие, подтвердить
B12 | Выбор аватара, значка, темы | Выбрать файл, загрузить, переключить оформление, применить значок
B13 | Друзья и личные диалоги | Добавить, пригласить, написать, создать диалог, принять или отклонить
B14 | Строка друга, диалог, фильм | Меню действий с выбранной записью
B15 | Подтверждение и отмена | Отмена, возврат, удаление, завершение сеанса или фильма
B16 | Ввод сообщений | Отправить в зал или личный диалог, отменить ответ
B17 | Сообщения и цитаты | Раскрыть реакции, реагировать, ответить, перейти к оригиналу
B18 | Кинозал | Пригласить, выбрать источник, загрузить и поделиться фильмом
B19 | Плеер | Воспроизведение, пауза, ±10 с, звук, полный экран, продолжение
B20 | Просьба о паузе | Запрос гостя ведущему, отдельно от управления плеером
B21 | Голосование, рулетка, послания | Создать, выбрать, проголосовать, завершить, запустить, отправить или открыть
B22 | Коллекция, история и оценки | Добавить, изменить, статус, ссылка, обложка, оценка и публикация оценки
B23 | Данные | Копирование, импорт, экспорт, резервные коды, скачивание
B24 | Карточки, подсказки и служебные действия | Перевернуть, увеличить, прочесть, вернуться, повторить загрузку

### Остальные механизмы взаимодействия

Тип | Расположение | Назначение и действие
---|---|---
C01 | Обычные и защищённые поля, textarea | Ввод, проверка ограничений, отправка из формы
C02 | Поиск друзей, переписок, истории, обложек, фильмов | Фильтрация, очистка и подгрузка
C03 | Приватность, уведомления, качество стекла, панель управления | Флажки и переключатели, изменение значения, сохранение
C04 | Категории фильмов и администрирование | Выбор из select
C05 | Плеер | Ползунок позиции, изменение времени просмотра
C06 | Вкладки друзей, оформления, режимы просмотра | Выбор раздела, клавиатурное перемещение там, где предусмотрено
C07 | Ссылки, заголовок, профили, карточки, ошибки | Навигация, внешняя ссылка, возврат, загрузка файла
C08 | details, summary, список, контекстное меню | Открытие, прокрутка, выбор, закрытие
C09 | Файловые поля, метки и связанные элементы | Передача клика инпуту, выбор изображения или файла импорта
C10 | Диалог, подложка и клавиатурные команды | Изоляция, Escape, Tab, F для плеера

Отдельная группа нативных radio в активной разметке не выявлена. Выбор из набора реализован, в частности, через select, вкладки и aria-pressed. Не включены элементы управления внутри сторонних iframe и системных окон ОС.

## Адресный указатель · исходные привязки

### `public/index.html`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
431 | button | Повторить загрузку | appearance-retry
435 | button | Меню кинозала | cinemaMenuToggle
440 | button | Пригласить | invite
440 | button | Ссылка на фильм | movieSourceToggle
441 | button | Закрыть окно | movieSourceClose
441 | input | Ссылка на видео | url
441 | button | ▶ Включить фильм | load
445 | button | Закрыть рекомендации | vkDismiss
446 | button | ▶ Продолжить | vkContinue
449 | button | Завершить фильм | finishMovie
450 | button | Пригласить друга на фильм | shareMovie
453 | button | ▶ Присоединиться к просмотру | soundPrompt
453 | button | ▶ | play
453 | button | ↶ | back
453 | button | ↷ | forward
453 | input range | Позиция воспроизведения | progress
453 | button | Звук | sound
453 | button | Полный экран | full
458 | button | Попросить паузу | askPause
460 | button | Отменить ответ | cancelReply
460 | input | Написать сообщение... | message
460 | button submit | Отправить сообщение | send
466 | button | Закрыть меню | cinemaMenuScrim
477 | button | Закрыть раздел | cinema-tool-close rc-modal-close
486 | button | Закрыть раздел | cinema-tool-close
491 | textarea | Названия фильмов | pollOptions
494 | button | Создать голосование | pollCreate
494 | button | Завершить голосование · показать результаты | pollFinish
500 | button | Закрыть раздел | cinema-tool-close
503 | button | ✦ Крутить рулетку | rouletteSpin
510 | button | Закрыть раздел | cinema-tool-close watch-control rc-modal-close
513 | input | Найти фильм или сериал | watchSearch
515 | select | Все разделы | watchCategory
516 | button | Импорт | watchImport
517 | button | Копия | watchExport
518 | input file | watchFile | watchFile
522 | select | Раздел фильма | watchNewCategory
523 | button | Добавить | watchAdd
527 | input | Название фильма или сериала | watchName
529 | button | Добавить ссылку | watchLinkManage
534 | input url | https://… | watchPoster
535 | button | Отмена | watchCancel
535 | button submit | Сохранить | watchCommit
549 | button | Закрыть | watchEditClose
554 | input | watchEditName | watchEditName
555 | input url | https://… | watchEditPoster
557 | button | Отмена | watchEditCancel
557 | button submit | Сохранить | btn
563 | button | Закрыть | watchLinkClose
569 | input url | Ссылка на фильм | watchLinkDraft
571 | button | Отмена | watchLinkCancel
571 | button submit | Сохранить | btn
577 | button | Закрыть | watchDeleteClose
585 | button | Отмена | watchDeleteCancel
585 | button | Удалить | watchDeleteConfirm
591 | button | Закрыть раздел | cinema-tool-close
594 | label | Тайное послание | —
595 | textarea | wishText | wishText
598 | button | Отмена | wishCancel
599 | button submit | Отправить | wishSubmit
606 | button | Закрыть раздел | cinema-tool-close rc-modal-close
618 | button | Продолжить | continueMovie
619 | button submit | Завершить | confirmFinishMovie

### `public/not-found.html`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
30 | a | На главную | —

### `public/offline-v1.html`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
30 | button | Повторить подключение | —

### `public/social.html`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
80 | button | Повторить загрузку | appearance-retry
84 | button | Меню кинозала | cinemaMenuToggle
87 | a | ✦ REMEDIUM CINEMA | social-brand
93 | button | Закрыть меню | cinemaMenuScrim
103 | button | Закрыть раздел | cinema-tool-close
106 | label | Тайное послание | —
107 | textarea | wishText | wishText
110 | button | Отмена | wishCancel
111 | button submit | Отправить | wishSubmit
117 | button submit | Закрыть | btn dialog-close

### `src/server/modules/control/ui/index.html`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
15 | a | На сайт | exit
17 | button | Обновить | refresh

### `public/assets/profile-themes/achievement-notice.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
39 | button | '' | close
52 | button | 'Посмотреть достижения' | view
58 | button | 'Продолжить путешествие' | stay
139 | обработчик | close.onclick | showInvitation
139 | обработчик | accept.onclick | showInvitation
139 | обработчик | keep.onclick | showInvitation

### `public/assets/profile-themes/profile-frame.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
40 | событие 'change' | mobile | —

### `public/assets/profile-themes/return-welcome.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
9 | обработчик | close.onclick | show
13 | обработчик | next.onclick | show

### `public/js/cinema/app.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
217 | событие 'click' | cinemaMenu | —
226 | обработчик | button.onclick | —
228 | событие 'click' | panel | —
246 | button | 'Повторить' | showConnectionWait
277 | button | 'Повторить' | enterRoom
279 | button | 'Открыть мой кинозал' | enterRoom
363 | button | 'Повторить' | initAccount
379 | обработчик | $('invite').onclick | —
404 | question | 'input' | $('invite').onclick
413 | обработчик | $('shareMovie').onclick | —
434 | button | 'Отправить' | send
457 | link | 'Открыть диалог' | openDialog
489 | обработчик | $('finishMovie').onclick | —
495 | обработчик | $('continueMovie').onclick | —
496 | обработчик | $('finishMovieForm').onsubmit | —
610 | обработчик | movieSourceToggle.onclick | —
617 | обработчик | $('movieSourceClose').onclick | —
618 | событие 'pointerdown' | document | —
622 | событие 'keydown' | document | —
681 | обработчик | $('load').onclick | —
703 | событие 'input' | $('url') | —
1048 | обработчик | $('vkDismiss').onclick | —
1049 | обработчик | $('vkContinue').onclick | —
1071 | обработчик | $('play').onclick | —
1077 | обработчик | $('back').onclick | —
1078 | обработчик | $('forward').onclick | —
1079 | обработчик | $('progress').onchange | —
1086 | обработчик | $('sound').onclick | —
1091 | обработчик | $('soundPrompt').onclick | —
1095 | button | — | b
1095 | обработчик | b.onclick | renderReactions
1112 | button | emoji | option
1120 | button | "↩" | replyAction
1131 | событие 'pointerdown' | document | —
1134 | событие 'keydown' | document | —
1167 | обработчик | $('cancelReply').onclick | —
1169 | событие 'input' | $('message') | —
1191 | событие 'pointerdown' | document | —
1199 | обработчик | $('askPause').onclick | —
1250 | link | match[1] | link
1256 | role 'button' | bubble | messageBubble
1259 | событие 'click' | bubble | messageBubble
1260 | событие 'keydown' | bubble | messageBubble
1266 | событие 'touchstart' | bubble | messageBubble
1268 | событие 'click' | bubble | messageBubble
1271 | button | '' | quote
1291 | обработчик | $('chatForm').onsubmit | —
1492 | событие 'change' | motion | —
1586 | button | — | b
1602 | watchButton | label | b
1602 | обработчик | b.onclick | watchOpenMenu
1639 | обработчик | dialog.querySelector('.cinema-tool-close').onclick | —
1640 | обработчик | dialog.querySelector('footer button').onclick | —
1641 | событие 'pointerdown' | dialog | —
1642 | событие 'keydown' | dialog | —
1657 | событие 'keydown' | target | —
1674 | обработчик | $('watchEditForm').onsubmit | —
1682 | обработчик | $('watchDeleteConfirm').onclick | —
1689 | обработчик | watchLinkManage.onclick | —
1690 | обработчик | $('watchLinkForm').onsubmit | —
1733 | select | — | select
1735 | обработчик | select.onchange | watchRender
1736 | watchButton | 'Действия: '+item.name | more
1736 | обработчик | more.onclick | watchRender
1742 | обработчик | $('watchAdd').onclick | —
1743 | обработчик | $('watchCancel').onclick | —
1744 | обработчик | $('watchForm').onsubmit | —
1756 | обработчик | $('watchSearch').oninput | —
1757 | обработчик | $('watchCategory').onchange | —
1758 | обработчик | $('watchImport').onclick | —
1761 | обработчик | $('watchFile').onchange | —
1772 | question | 'confirm' | $('watchFile').onchange
1776 | question | 'notice' | $('watchFile').onchange
1779 | обработчик | $('watchExport').onclick | —
1783 | a | — | a
1786 | событие 'pointerdown' | document | —
1823 | обработчик | $('wishForm').onsubmit | —
1884 | обработчик | button.onclick | renderWishInbox
1905 | обработчик | $('pollCreate').onclick | —
1922 | обработчик | $('pollFinish').onclick | —
1957 | обработчик | button.onclick | renderCinemaPoll
1970 | обработчик | confirmVote.onclick | renderCinemaPoll
2065 | событие 'change' | rouletteMotion | —
2195 | обработчик | $('rouletteSpin').onclick | —

### `public/js/cinema/cinema-ui.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
132 | обработчик | byId('full').onclick | —
138 | событие 'pointerdown' | shell | —
143 | событие 'keydown' | document | —

### `public/js/core/account.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
9 | button | label | node
11 | обработчик | node.onclick | button
26 | input | 'field' | input
33 | button | 'ОК' | accept
36 | button | 'Отмена' | question
50 | a | label | node
55 | label | 'account-field' | group
57 | options.multiline?textarea:input | 'field' | input
145 | button | '' | quick
149 | button | 'Скачать коды' | download
151 | link | '' | a
158 | button | 'Скопировать все коды' | codesPanel
158 | button | 'Продолжить →' | codesPanel
197 | input | — | input
203 | button | '' | toggle
228 | button | '•••' | dots
241 | button | 'Закрыть' | mount
261 | событие 'change' | motion | mount
266 | button | label | item
273 | событие 'click' | screen | mount
278 | question | 'confirm' | select
295 | button | label | tab
298 | authInput | 'Введите логин' | login
299 | authInput | 'Введите ник' | draw
300 | authInput | 'Введите резервный код' | draw
302 | authInput | mode==='recover'?'Введите новый пароль':'Введите пароль | draw
303 | authInput | mode==='recover'?'Подтвердите новый пароль':'Подтвердит | draw
305 | summary | 'Есть код создателя?' | draw
306 | authInput | 'Код создателя' | draw
309 | button | ({login:'Войти',register:'Создать аккаунт',recover:'Сме | submit
314 | button | 'Нет резервного кода?' | alternate
317 | authInput | 'Введите логин' | account
318 | button | 'Отправить запрос →' | send
322 | authInput | 'Логин' | showReset
323 | authInput | 'Код от владельца' | showReset
324 | authInput | 'Новый пароль' | showReset
325 | authInput | 'Повторите пароль' | showReset
326 | button | 'Установить пароль →' | save
328 | button | 'Назад' | showReset
330 | обработчик | resetForm.onsubmit | showReset
337 | button | 'Проверить запрос' | check
346 | button | 'Назад к резервному коду' | alternate
348 | обработчик | requestForm.onsubmit | alternate
357 | обработчик | form.onsubmit | draw

### `public/js/core/navigation.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
33 | a | 'cinema-nav-row' | link
40 | обработчик | link.onclick | showControl
153 | a | 'cinema-menu-account' | account
305 | entry.id===wishOpen?button:a | 'cinema-nav-row' | row
316 | событие 'click' | row | —
332 | button | 'cinema-nav-row' | updatesButton
337 | событие 'click' | updatesButton | —
345 | button | 'cinema-nav-row' | install
348 | событие 'click' | install | —
353 | button | 'cinema-nav-row' | logout
361 | обработчик | logout.onclick | —
397 | событие 'pointerdown' | document | —
402 | событие 'keydown' | document | —
433 | обработчик | toggle.onclick | —
434 | обработчик | scrim.onclick | —
435 | событие 'keydown' | document | —
438 | событие 'keydown' | menu | —

### `public/js/core/notifications.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
35 | button | label | node
37 | событие 'click' | node | button
40 | button | null | bell
56 | button | null | close
66 | button | 'Все' | all
67 | button | 'Непрочитанные' | onlyUnread
69 | button | 'Прочитать все' | readAll
80 | button | 'Показать ещё' | more
107 | button | 'Повторить' | setNotice
132 | button | null | main
135 | a | 'rc-notifications-item' | main
158 | событие 'click' | main | itemRow
166 | button | null | mark
215 | button | 'Показать / скрыть индикатор' | toggle
228 | button | 'Попробовать' | control
235 | button | 'Пример запроса' | releaseDemo
244 | summary | — | label
278 | button | '← К уведомлениям' | back
294 | button | 'Повторить' | showReleases
368 | событие 'pointerdown' | dialog | —
369 | событие 'keydown' | dialog | —
371 | событие 'keydown' | bell | —
380 | событие 'click' | dialog | —
539 | summary | 'Уведомления' | settingsSection
545 | label | label | row
545 | input | — | input
548 | событие 'change' | input | settingsSection
570 | button | 'Повторить' | settingsRequest

### `public/js/core/pwa.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
22 | button | label | node
24 | событие 'click' | node | tool
47 | tool | '' | close
99 | summary | 'Push-уведомления' | settingsSection
103 | tool | 'Включить уведомления на устройстве' | enable
104 | tool | 'Отключить на этом устройстве' | disable
109 | label | label | row
109 | input | — | input
111 | событие 'change' | input | settingsSection
154 | action | id | result

### `public/js/social/achievements.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
36 | button | 'ac-flip' | flip
49 | button | 'Увеличить' | zoom
69 | обработчик | flip.onclick | tile
114 | button | 'Закрыть' | enlarge
160 | button | 'Повторить' | retry

### `public/js/social/social.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
54 | link | navigation.dataset.backLabel | —
137 | событие 'click' | trigger | setupWishComposer
148 | обработчик | button.onclick | setupWishComposer
150 | событие 'click' | panel | setupWishComposer
162 | обработчик | form.onsubmit | setupWishComposer
265 | button | 'Повторить' | failure
276 | button | label | b
277 | обработчик | b.onclick | action
291 | link | label | profileLink
342 | summary | 'Другие показатели' | profileStats
384 | label | 'Облегчённые эффекты на этом устройстве' | qualityLabel
385 | input | — | qualityToggle
386 | обработчик | qualityToggle.onchange | showThemePicker
392 | button | 'Темы' | themeTab
393 | button | 'Значки' | badgeTab
404 | button | '' | option
447 | событие 'keydown' | grid | showThemePicker
465 | событие 'click' | modal | —
517 | field | 'Название фильма' | title
519 | button | 'Найти фильм' | search
524 | field | 'HTTPS-ссылка на обложку' | address
525 | button | 'Сохранить обложку по ссылке' | saveManual
560 | button | 'Выбрать' | showFilms
561 | button | 'Подтвердить фильм' | confirm
565 | button | 'Назад к результатам' | showFilms
569 | обработчик | searchForm.onsubmit | coverEditor
602 | событие 'input' | title.input | coverEditor
606 | обработчик | manualForm.onsubmit | coverEditor
616 | button | 'Назад к истории' | coverEditor
632 | button | 'Удалить' | confirm
653 | button | 'Отмена' | confirmWatchDeletion
735 | button | String(i) | choice
738 | input | — | share
739 | label | 'rating-opt-in' | shareLabel
749 | button | 'Сохранить оценку' | save
750 | button | 'Снять оценку' | clear
765 | button | 'Назад' | ratingEditor
836 | button | 'Изменить обложку' | filmDetails
837 | button | 'Назад к истории' | filmDetails
862 | button | '' | edit
867 | button | '' | remove
896 | button | ratingBadge(item) | rate
911 | button | '' | posterButton
927 | input | — | search
929 | select | — | node
934 | button | 'Найти' | submit
948 | button | 'Показать ещё' | more
949 | обработчик | more.onclick | draw
969 | обработчик | filter.onsubmit | paginatedHistory
994 | button | 'Все' | all
1002 | button | '' | tile
1031 | action | label | control
1110 | button | '' | edit
1116 | button | '' | theme
1127 | messageButton | person | renderProfile
1127 | friendRequestButton | data | renderProfile
1131 | button | 'Друзья' | friends
1153 | link | 'Вернуться в свой профиль' | renderProfile
1182 | button | 'Мои оценки' | open
1209 | action | 'Совместные сеансы' | inspect
1233 | button | label | go
1238 | обработчик | node.onsubmit | form
1278 | label | data.person.avatar?'Выбрать новое фото':'Добавить фото' | picker
1279 | input | 'avatar-file' | photo
1287 | button | 'Загрузить фото' | upload
1304 | обработчик | photo.onchange | avatarSettings
1310 | action | 'Удалить фото' | avatarSettings
1333 | button | 'Сохранить' | save
1354 | button | badgeCatalog[key] | b
1357 | button | 'Без значка' | hide
1367 | form | 'Сохранить профиль' | profile
1368 | field | 'Ник' | profile
1369 | field | 'Описание' | profile
1389 | label | label | row
1390 | input | — | input
1392 | form | 'Сохранить приватность' | privacy
1394 | action | 'Посмотреть мой профиль глазами друга' | privacy
1398 | link | '' | card
1413 | form | 'Изменить пароль' | security
1414 | field | 'Текущий пароль' | security
1415 | field | 'Новый пароль' | security
1416 | field | 'Подтверждение нового пароля' | security
1420 | form | 'Выпустить новые резервные коды' | security
1421 | field | 'Текущий пароль' | security
1425 | action | 'Активные сеансы' | security
1430 | action | 'Завершить' | security
1435 | link | 'Скачать мои данные' | security
1447 | button | 'Настройки аккаунта' | back
1459 | button | '' | item
1476 | action | 'Сообщение' | control
1486 | label | 'directory-search' | bar
1487 | input | — | input
1532 | событие 'click' | toggle | bindActionMenu
1533 | событие 'click' | options | bindActionMenu
1534 | обработчик | menu.onkeydown | bindActionMenu
1540 | button | '' | renderFriends
1540 | iconControl | 'Добавить друга' | renderFriends
1544 | role 'tablist' | tabs | renderFriends
1547 | role 'tabpanel' | list | renderFriends
1559 | button | 'Отмена' | cancel
1560 | action | 'Удалить' | confirm
1577 | summary | — | toggle
1577 | iconControl | 'Действия для '+p.nickname | toggle
1578 | button | 'Удалить из друзей' | del
1580 | messageButton | p | write
1580 | menuItem | 'chat' | write
1581 | action | '' | invite
1581 | menuItem | 'filmstrip' | invite
1582 | menuItem | 'trash' | moreActions
1583 | menuItem | 'people' | moreActions
1592 | событие 'click' | document | renderFriends
1611 | action | '' | tool
1611 | iconControl | label+' · '+p.nickname | tool
1613 | action | '' | invite
1614 | messageButton | p | friendRow
1614 | iconControl | 'Написать · '+p.nickname | friendRow
1615 | iconControl | 'Пригласить в кинозал · '+p.nickname | friendRow
1618 | tool | 'check' | friendRow
1619 | tool | 'cross' | friendRow
1622 | tool | 'cross' | friendRow
1624 | tool | 'userPlus' | friendRow
1635 | button | '' | copy
1635 | iconControl | 'Скопировать код' | copy
1653 | button | label | tab
1655 | role 'tab' | tab | buttons
1656 | обработчик | tab.onkeydown | buttons
1710 | button | 'Повторить' | refresh
1713 | обработчик | input.oninput | renderFriends
1714 | обработчик | input.onkeydown | renderFriends
1734 | link | '' | row
1762 | button | '' | composeNew
1762 | iconControl | 'Новый диалог' | composeNew
1769 | messageButton | p | pick
1771 | link | 'Найти друзей' | composeNew
1787 | dialogRow | item | dialogs
1792 | button | 'Повторить' | dialogs
1802 | обработчик | search.oninput | renderMessages
1816 | textarea | 'field' | input
1821 | button | 'btn direct-send' | submit
1852 | action | 'Ранее' | paint
1872 | link | 'Войти в кинозал' | join
1876 | link | 'Открыть видео · '+video.hostname | open
1900 | button | 'Повторить' | refresh
1908 | link | '' | back
1908 | iconControl | 'К списку диалогов' | back
1911 | summary | — | toggle
1911 | iconControl | 'Меню диалога' | toggle
1913 | menuItem | 'people' | refresh
1915 | событие 'click' | document | refresh
1933 | обработчик | composer.onsubmit | renderMessages
2052 | button | 'Повторить' | initAccount

### `src/server/modules/control/ui/control.js`

Строка | Элемент или привязка | Надпись или выражение | ID или контекст
---|---|---|---
43 | button | label | b
44 | обработчик | b.onclick | button
61 | label | name | label
61 | options?select:type===textarea?textarea:input | — | n
71 | обработчик | $('#exit').onclick | —
72 | событие 'keydown' | — | —
79 | button | 'Проверить снова' | lock
122 | обработчик | $('#refresh').onclick | —
126 | button | title | b
130 | button | 'Видимость разделов' | visibility
133 | обработчик | visibility.onclick | navigation
144 | button | 'rc-modal-close' | close
147 | обработчик | close.onclick | openVisibility
148 | обработчик | dialog.onclick | openVisibility
154 | обработчик | dialog.onpointerdown | openVisibility
156 | обработчик | dialog.onkeydown | openVisibility
160 | событие 'keydown' | trigger | dialog.onclose
181 | button | — | toggle
182 | role 'switch' | toggle | openVisibility
185 | обработчик | toggle.onclick | openVisibility
200 | button | 'Назад' | prev
201 | button | 'Далее' | next
223 | field | 'Период' | days
224 | обработчик | days.onchange | users
228 | field | 'Имя или номер' | q
228 | field | 'Порядок' | sort
230 | обработчик | q.onkeydown | users
230 | button | 'Показать' | users
240 | button | 'Создать объявление' | announcements
250 | button | 'Предпросмотр' | announcements
250 | button | 'Изменить копию' | announcements
257 | field | 'Категория' | kind
258 | field | 'Заголовок' | title
259 | field | 'Текст' | description
260 | field | 'Переход внутри сайта' | href
261 | field | 'Получатели' | audience
262 | field | 'Также отправить Web Push' | push
275 | button | 'Сохранить черновик' | compose
275 | button | 'Предпросмотр' | compose
275 | button | 'Назад' | compose
289 | field | 'Текущий пароль владельца' | password
290 | field | 'Подтверждаю отправку этим получателям' | confirm
291 | button | 'Опубликовать' | send
300 | button | 'Вернуться без отправки' | review
308 | field | 'Текущий пароль владельца' | password
309 | button | d.enabled?'Отключить приём':'Включить приём' | toggle
320 | field | 'Текущий пароль владельца' | pass
321 | button | 'Отклонить' | deny
327 | button | label | decide
335 | field | 'Одноразовый код' | code
336 | button | 'Закрыть код' | decide
386 | a | 'Успешная проверка № '+r.qa_run | a
395 | field | 'Поиск по событию' | q
395 | field | 'Период' | hours
396 | field | 'Важность' | level
397 | button | 'Применить' | render

## 6.02 · Размеры и фактическая зона касания

Исправление порядка исходных чисел 6.01 — Chromium 1 604 и WebKit 1 605. В обоих движках по 549 попаданий в центр, из них по 48 случаев с одной стороной коробки менее 24 px. Повторные строки и поля входят в подсчёт. Это сигнал к проверке расстояний и меток, а не 48 нарушений. Проверены [WCAG 2.2, 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) — 24×24 CSS px с исключениями для достаточного расстояния (круг диаметром 24 px), эквивалента, встроенного текста, системного размера и существенного представления. [Apple, Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) — ориентир 44×44 pt, без приравнивания эмуляции к замеру в физических точках.

В двух движках 156 направленных проверок центра и осей через elementFromPoint с шагом 1 CSS px, из них 128 в матрице восьми размеров и 28 в семи темах. Все центры доступны. Допуск округления границ ±1 px. Профиль, настройки и приватность на 320×568, 375×667, 390×844, 402×874, 430×932, 768×1024, 1280×800, 1440×900. Видимая сторона меню, уведомлений, шестерёнки и кисти 44, между инструментами профиля при 390 px зазор 2 px. Высота строки настроек ≈59,55, возврата 44. Закрытие 32×32 имеет невидимую зону 44×44. Переключатель 38×23 кликабелен по родительской метке 262–518×44. У шапки и кратких summary учитывается пространство до соседей. Псевдоэлементы и счётчики увеличивают scrollWidth, поэтому одно это измерение не доказывает обрезку.

Подтверждена геометрическая проблема в формах доступа. У видимой строки 48 px часть поля высотой около 23,2 px и свободные отступы ведут себя по-разному. Для 390×844 проверены мышь (115,5), касание (15,24) и центр (156,24). Отдельно проверена смена видимости пароля.

## 6.03 · Состояния и фокус

Восстановлен стенд по дереву eba03448. В обоих движках при 390×844 записаны кадры и document.activeElement до/после Enter, Escape и активации крестика. На вкладках доступа (три перехода), на каждом из четырёх пунктов настроек в обоих направлениях и после закрытия двух окон профиля активным становится body. Клавиатурные сценарии исходного состояния сохранены для 6.08. Для R6-01 воспроизведён контроль до правки, отдельно проверена кнопка видимости пароля.

## 6.04 · Запрос паузы и крестики

Два синтетических участника и локальный MP4. Мышь при остановке фильма — «Запрос сейчас недоступен». Во время воспроизведения получено ровно одно «просит сделать паузу» у ведущего после касания гостя, двойного клика и Enter. На серии быстрых нажатий сработало ограничение частоты. При socket.disconnect ладонь скрыта и недоступна, после connect снова доступна. Вариант №3 сохранён, зона совпадает с рамкой 32×32. Увеличение её до 44 затронет окружение индикатора, без проверки зазоров не предлагается. SVG и рамки не редактировались.

Крестики источника фильма и вложенной ссылки возвращают управление на вызвавшую кнопку. Касание, Enter и Escape в редакторе ссылки оставили коллекцию открытой. Проверены отмена и крестик удаления. Повторное подтверждение исследуется в 6.05. У профиля отдельно подтверждён R6-02. Начальные попытки взаимодействия с #full и #progress в обычном режиме остановлены на скрытых элементах, CSS index.html показывает эту группу только в полноэкранном режиме. Перепроверка в 6.06.

## 6.05 · Повторные действия и ожидание ответа

Проверены пустая отправка, двойной щелчок, повторный requestSubmit в ожидании ответа, имитация 503 и повторное касание в личном диалоге. В обоих движках отправлен один запрос в ожидании, поле сохранило текст при ошибке, повтор использовал тот же clientId, успешная отправка очистила поле. В зале два щелчка дали одну строку чата у ведущего. В друзьях ArrowRight и Home изменили фокус вкладки, поиск отсутствующего имени дал 0 строк, отмена удаления оставила друга. В коллекции двойное добавление дало одну запись. Обнаружено непреднамеренное закрытие коллекции после подтверждения удаления.

## 6.06 · Формы, окна и переключатели

В обоих движках проверены обязательные поля трёх режимов доступа, слишком короткий новый пароль, отправка, блокировка при удержании запроса и повторном submit, 503, повтор и успешный ответ. Для детерминированной задержки и ответов доступа использована локальная подмена fetch в странице с синтетической сессией. В WebKit перехват маршрута оказался нестабилен, результаты взяты только из завершённых прогонов. Это проверка интерфейса. Пустой ник не прошёл браузерную валидацию, корректное сохранение закрыло диалог. Изменение уведомлений пережило повторное открытие. В приватности обнаружен R6-07. Вложенная ссылка отклонила HTTP, отмена не закрыла фон.

В администрировании три switch вернули исходные aria-checked, при отсутствии push получена штатная ошибка. С тестовым транспортом и локальными ключами кнопка дошла до «Проверь объявление». Отправка не выполнялась. При раннем завершении одной пробы в stderr стенда появилось сообщение об остановке локальной БД, в повторе с ожиданием предпросмотра и закрытием контекста не повторилось.

Полноэкранная шкала 32-секундного ролика, Home → 0, вправо → 1, End → 32, влево → 31, касание середины → 16, мышь на четверти → 7. Проверен выход #full с ожиданием смены класса оболочки. Вход в этот режим для замеров через CinemaUI.toggleFullscreen().

## 6.07 · Темы и сенсорное управление

Default (none), Zero Two (zero-two), Нефертити (nefertiti), Сакура (sakura-night), Hello Kitty (hello-kitty-pink), Коралина (coraline), Новогодняя ночь (new-year-night). На 390×844 в каждом движке применены атрибуты тем к настоящему DOM. Сняты контур фокуса крестика, ладонь в смешанном вводе, «Сохранить профиль» до и во время запроса. В 14 случаях высота сохранения 44, ширина 310 или 324 одинакова в паре, opacity 1 → 0,5, disabled снят после 503, повтор во время ожидания не создал второго запроса. Проверены вычисленные цвета, прозрачность и рамки, без вывода о численном контрасте на каждом участке фонового рисунка. Ладонь оставалась 32×32, без box-shadow. Крестик 32×32, зона 44×44.

Касание на 2 px за левым краем крестика закрыло настройки в 14 сочетаниях темы и движка. Правая сторона проверена дополнительно на всех 8 размерах в двух движках. Во всех 16 случаях окно закрылось, visualViewport.scale = 1. Указатели профиля с зазором в 2 px расширять не следует. Контроль у края и в прокрученной форме проведён на эмуляции. Физический iPhone, системная клавиатура, увеличение при фокусе Safari и системное выделение текста не подтверждены.

## 6.08.8 · Регрессии после семи исправлений

20.12.2026. Исходный коммит возобновления 569755d504124ff1f2b2cb032ca44f9480865c64. Локальное дерево совпало с GitHub. Интерфейс и запись «Что нового» с 6.08.7 не менялись. Новая проверка [qa/controls-browser.py](qa/controls-browser.py) работает с временным стендом и синтетическими участниками. Нужны установленные npm-зависимости, Python из окружения qa/requirements.txt, движки Playwright, ffmpeg, openssl и локальные initdb, pg_ctl в PATH. Для нативной БД запуск от обычного пользователя.

```sh
REMEDIUM_TEST_NATIVE_PG=1 REMEDIUM_QA_ENGINE=chromium python qa/controls-browser.py
REMEDIUM_TEST_NATIVE_PG=1 REMEDIUM_QA_ENGINE=webkit python qa/controls-browser.py
```

Для внешнего бинарного файла Chromium поддерживается RC_CHROMIUM_BINARY. В текущем прогоне использован headless Chromium из @sparticuz/chromium и WebKit Playwright. Тест не требует реальной учётной записи. В первом запуске тест попытался обратиться к 125 строкам до обновления фильтра в requestAnimationFrame. Теперь он ожидает единственную строку с точным названием добавленного фильма. Порог проверки не изменён.

Оба финальных запуска завершились с кодом 0. Проверены фокус полей и видимость пароля на трёх вкладках, возврат с двух окон и из четырёх разделов, сохранение приватности, удаление с двойным подтверждением, переход клавиатура → касание истории → клавиатура и один запрос ведущему при повторном нажатии. В каждом движке /health и /ready вернули 200. Браузерный сценарий отдельный и не увеличивает счётчик npm test. Далее 6.08.9, каталог и серии кадров.

## 6.08.9–6.08.10 · Каталог и сверка кадров

[Remedium-06-Controls.pdf](https://chatgpt.com/library?file_id=libfile_fde3_f-e29f5e6a4d408191846a076e53f37275_79ba985544a8819195895463e63f7cbd&account_id=personal) · [Remedium-06-Changes.pdf](https://chatgpt.com/library?file_id=libfile_fde3_f-db504c6c91348191aa17d8c2e0f5485a_79ba985544a8819195895463e63f7cbd&account_id=personal)

[Remedium-06-Preview.png](https://chatgpt.com/library?file_id=libfile_fde3_f-e4f7d9425588819192f22e0d0d3d975d_79ba985544a8819195895463e63f7cbd&account_id=personal) · [Remedium-06-Frames.zip](https://chatgpt.com/library?file_id=libfile_fde3_f-dc2e7a5087dc8191832fb387067828d4_79ba985544a8819195895463e63f7cbd&account_id=personal)

На 6.08.9 в коллекции устранено непреднамеренное выделение заголовка при двойном щелчке. На 6.08.10 отобраны 399 PNG. Снимки и таблица CSV хранятся в личной библиотеке владельца. У каждой пары совпадают движок, размер, тема, тестовая роль, операция и масштаб. Сеансы создавались заново на локальном стенде. Звёзды, небольшие фоновые эффекты и время ответа могут различаться. Крупные планы получены из реальных снимков. Задание №5 по геометрии повторно не проводилось.

В каталоге 54 образца из всех 34 групп. Номера строк совпадают с PDF и controls.csv. Внешние размеры и зоны в CSS px округлены, замеры по осям через центр с допуском ±1 px. Для полей возможна зона родительской метки. Это не измерение площади в физических точках. Для 32 строк проверено также указанное действие, для загрузки проверен выбор файла без отправки, у 21 строки показаны состояния и назначение. Сняты обычное состояние, наведение, удержание мыши и фокус. Отдельно представлены шесть кадров с недоступным действием. Для нативного select системный список не снимался. Для изоляции части кадров отменялся последующий click после нажатия. В ранних пробах увод нажатой мыши выделял текст, для таких кадров фокус дополнительно снят с клавиатуры. Проверка клика и отправки проведена отдельно в описанных выше сценариях.

№ | Тип | Элемент | Раздел | Видимый размер | Зона нажатия | Проверка | Назначение и результат
---|---|---|---|---|---|---|---
1 | B01 | Войти | Доступ | 320×45 | 320×46 | Действие | Отправляет форму один раз. Во время запроса кнопка заблокирована.
2 | B02 | Регистрация | Доступ | 111×44 | 112×44 | Действие | Меняет режим. После Enter фокус остаётся на активной вкладке.
3 | B03 | Видимость пароля | Доступ | 38×44 | 39×44 | Действие | Переключает тип поля, сохраняя фокус на кнопке.
4 | C01 | Строка логина | Доступ | 320×48 | 320×48 | Действие | Касание значка и отступа переводит фокус в поле. См. R6-01.
5 | C08 | Дополнительная строка | Регистрация | 320×19 | 320×20 | Кадры | Раскрывает поле кода создателя. Высота менее 24 px, при оценке важен зазор до соседей.
6 | B04 | Меню авторизации | Доступ | 36×36 | 36×36 | Кадры | Открывает сведения о проекте.
7 | B04 | Главное меню | Навигация | 44×44 | 44×44 | Действие | Открывает разделы. Из него проверен переход в коллекцию.
8 | B05 | Пункт навигации | Меню кинозала | 259×44 | 260×44 | Действие | Открывает «Наш список фильмов».
9 | B06 | Колокольчик | Шапка | 44×44 | 44×44 | Действие | Открывает ленту и получает фокус после её закрытия.
10 | B10 | Крестик ленты | Уведомления | 32×32 | 44×44 | Действие | Закрывает уведомления. Доступна зона за рамкой.
11 | B07 | Фильтр ленты | Уведомления | 129×44 | 130×44 | Кадры | Оставляет непрочитанные события.
12 | B07 | Отметка прочтения | Уведомления | 44×44 | 44×44 | Кадры | Отмечает событие прочитанным.
13 | B08 | Настройки | Профиль | 44×44 | 44×44 | Действие | При закрытии окна фокус вернулся на шестерёнку.
14 | B08 | Оформление | Профиль | 44×44 | 44×44 | Действие | Открывает выбор темы. После Escape фокус вернулся на кисть.
15 | B12 | Карточка темы | Оформление | 94×174 | 94×174 | Кадры | Выбирает тему. На снимке текущий вариант.
16 | B10 | Крестик профиля | Настройки | 32×32 | 44×44 | Действие | Касание за видимым краем закрывает окно. Клавиатурный возврат исправлен.
17 | B09 | Пункт настроек | Настройки | 324×60 | 324×60 | Действие | Открывает подраздел. Проверены все четыре перехода.
18 | B09 | Назад к настройкам | Настройки | 324×44 | 324×44 | Действие | Возвращает фокус на выбранный пункт после Enter.
19 | C03 | Приватность | Настройки | 38×23 | 324×44 | Действие | Нажимается вся строка. При открытии показано сохранённое значение.
20 | B11 | Сохранить приватность | Настройки | 324×44 | 324×44 | Действие | Отправляет изменения. Проверена отдача сервера и повторное открытие.
21 | C09 | Выбор фотографии | Редактор профиля | 157×44 | 158×44 | Кадры | Активна метка. Клавиатурный фокус получает вложенное файловое поле.
22 | B12 | Загрузить фото | Редактор профиля | 157×44 | 158×44 | Файл | Без файла недоступно. Тестовый файл разблокировал кнопку, отправка не выполнялась.
23 | C06 | Вкладка друзей | Друзья | 135×46 | 136×46 | Действие | Стрелка вправо и Home перемещают фокус между вкладками.
24 | B14 | Меню друга | Друзья | 44×44 | 44×44 | Действие | Раскрывает действия. Отмена удаления сохраняет запись.
25 | C07 | Ссылка профиля | Друзья | 189×48 | 190×48 | Кадры | Открывает карточку пользователя.
26 | B13 | Написать другу | Друзья | 44×44 | 44×44 | Кадры | Открывает личную переписку.
27 | B13 | Принять заявку | Заявки | 44×44 | 44×44 | Кадры | Подтверждает дружбу.
28 | B23 | Скопировать код | Друзья | 44×44 | 44×44 | Кадры | Копирует код друга. В кадре только кнопка.
29 | B16 | Личное сообщение | Диалог | 44×44 | 44×44 | Действие | Сохраняет текст при ошибке. Повтор использует прежний идентификатор.
30 | B18 | Приглашение | Кинозал | 307×46 | 308×46 | Кадры | Открывает приглашение в кинозал.
31 | B18 | Источник видео | Кинозал | 46×46 | 46×46 | Действие | Открывает ввод ссылки. После закрытия фокус на кнопке.
32 | C10 | Закрыть источник | Кинозал | 32×32 | 44×44 | Действие | Возвращает управление к кнопке выбора видео.
33 | B19 | Воспроизведение | Плеер | 44×44 | 44×44 | Кадры | Управляет просмотром ведущего в полноэкранном режиме.
34 | C05 | Позиция | Плеер | 282×32 | 282×32 | Действие | Диапазон 0–32 с. Касание центра дало 16 с, клавиши меняют значение на секунду.
35 | B19 | Полный экран | Плеер | 44×44 | 44×44 | Действие | Подтверждён выход из полноэкранного режима.
36 | B20 | Просьба о паузе | Гость кинозала | 32×32 | 32×32 | Действие | Одно сообщение ведущему. Контур ушёл после касания чата и вернулся с клавиатурой.
37 | B16 | Отправить в чат | Кинозал | 44×44 | 44×44 | Действие | Двойное нажатие доставило одно сообщение.
38 | B17 | Реакция | Чат кинозала | 44×44 | 44×44 | Кадры | Выбирает реакцию на сообщение.
39 | B17 | Ответ | Чат кинозала | 44×44 | 44×44 | Кадры | Переводит сообщение в режим ответа.
40 | B21 | Создать голосование | Голосование | 340×44 | 340×44 | Кадры | Создаёт опрос по списку фильмов.
41 | B21 | Запустить рулетку | Кинорулетка | 140×44 | 141×44 | Кадры | Запускает выбор фильма.
42 | C02 | Поиск фильма | Коллекция | 292×42 | 344×44 | Действие | Результат обновляется со следующим кадром отрисовки.
43 | C04 | Раздел коллекции | Коллекция | 151×44 | 152×44 | Кадры | Фильтрует фильмы. Системный список вариантов в кадр страницы не входит.
44 | B22 | Добавить фильм | Коллекция | 134×44 | 135×44 | Действие | Открывает редактор. Повторная отправка добавила один фильм.
45 | B22 | Ссылка фильма | Коллекция | 322×44 | 322×44 | Действие | Открывает вложенное окно. Некорректный адрес отклонён.
46 | B15 | Отмена | Коллекция | 157×44 | 158×44 | Кадры | Закрывает редактор без добавления записи.
47 | B15 | Подтвердить удаление | Коллекция | 164×44 | 164×44 | Действие | Двойной щелчок удалил фильм и оставил список открытым.
48 | B23 | Импорт | Коллекция | 91×44 | 92×44 | Кадры | Открывает выбор локального файла.
49 | B23 | Копия списка | Коллекция | 86×44 | 86×44 | Кадры | Сохраняет копию коллекции.
50 | B24 | Карточка достижения | Достижения | 115×172 | 116×174 | Действие | По щелчку показана оборотная сторона.
51 | B24 | Увеличить | Достижения | 75×44 | 76×44 | Кадры | Открывает крупное изображение оборотной стороны.
52 | B11 | Видимость разделов | Управление | 174×71 | 174×72 | Действие | Открывает окно настройки трёх разделов.
53 | C03 | Переключатель раздела | Управление | 314×69 | 314×69 | Действие | Проверено выключение и включение всех трёх переключателей на стенде.
54 | B10 | Крестик управления | Управление | 32×32 | 44×44 | Действие | Закрывает окно видимости. Сохранена отдельная палитра панели.
