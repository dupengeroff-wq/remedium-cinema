// Published release notes. Append a new immutable version for each user-facing release.
// This file is deployed alongside the features; never list planned or unverified work.
export const releases = Object.freeze([
  {
    version: '1.0.0', date: '2026-12-18', title: 'Новый уровень уюта',
    summary: 'Новые возможности, улучшения интерфейса и исправления ошибок за 12–18 декабря.',
    features: [
      {title:'Новогодняя ночь',description:'Праздничное оформление и снежные эффекты.',demo:'winter'},
      {title:'Чат кинозала',description:'Плавное появление сообщений, системные сообщения и индикатор «Печатает…».',demo:'chat'},
      {title:'Восстановление аккаунта',description:'Можно запросить восстановление доступа, сохранив аккаунт и историю.',demo:'recovery'},
      {title:'Поддержка HLS-видео',description:'Дополнительный формат видеопотока в существующем плеере.'},
      {title:'Обновлённые push-уведомления',description:'Семь оформлений с отдельными заголовками и описаниями, без личных данных на экране блокировки.'},
      {title:'Что нового',description:'История версий и наглядные примеры изменений теперь доступны в меню и уведомлениях.'}
    ],
    improvements:[
      {title:'Просьба о паузе',description:'Новая крупная иконка ладони по центру кнопки.',demo:'pause'},
      {title:'Профиль',description:'Обновлённые пропорции, ровные рамки и расположение аватаров.'},
      {title:'Совместные просмотры',description:'Улучшенная история сеансов и парные оценки.'},
      {title:'Списки фильмов и рулетка',description:'Удобнее редактировать ссылки и статусы; постеры и названия выровнены.'}
    ],
    fixes:[
      'Отображение аватаров и фонов.',
      'Выравнивание диалоговых окон, меню и кнопок.',
      'Отображение посланий и мобильных настроек.',
      'Оформление приглашений, голосований и истории просмотров.'
    ]
  }
]);
export const releaseKey = version => 'release:'+version;
export function releaseFor(key) {
  return releases.find(release=>releaseKey(release.version)===key);
}
