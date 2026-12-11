import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {DEFAULT_THEME,themeChoices,profileThemes,displayTheme,themePreference,browserThemeContract} from '../src/server/modules/profiles/theme-contract.js';
import {migrationFiles} from '../src/server/db/migrations.js';

test('Zero Two White is no longer an available theme and old values fall back safely',()=>{
  assert.equal(Object.hasOwn(themeChoices,'zero-two-white'),false);
  assert.equal(Object.hasOwn(browserThemeContract.choices,'zero-two-white'),false);
  assert.equal(profileThemes.has('zero-two-white'),false);
  assert.equal(displayTheme('zero-two-white'),DEFAULT_THEME);
  assert.deepEqual(themePreference('zero-two-white'),{theme:DEFAULT_THEME,themeKey:DEFAULT_THEME});
  assert.equal(themeChoices['zero-two'],'Zero Two (002)');
});

test('the account settings appearance menu and its screen are removed from the source',async()=>{
  const [js,css,socialCss]=await Promise.all([
    readFile(new URL('../public/js/social/social.js',import.meta.url),'utf8'),
    readFile(new URL('../public/assets/profile-themes/site.css',import.meta.url),'utf8'),
    readFile(new URL('../public/css/pages/social.css',import.meta.url),'utf8')
  ]);
  assert.doesNotMatch(js,/Оформление интерфейса|Тёмная и светлая Zero Two|account-appearance-panel|account-appearance-choice/);
  assert.doesNotMatch(css,/account-appearance-panel|account-appearance-choice|account-appearance-preview/);
  assert.match(js,/\['profile','edit','Редактирование профиля'/);
  assert.match(js,/\['notifications','bell','Уведомления'/);
  assert.match(js,/heading\.tabIndex=-1/);
  assert.match(js,/heading\.focus\(\{preventScroll:true\}\)/);
  assert.match(js,/document\.body\.classList\.add\('account-settings-dialog-open'\)/);
  assert.match(js,/document\.body\.classList\.remove\('account-settings-dialog-open'\)/);
  assert.match(js,/modal\.addEventListener\('close',\(\)=>\{[\s\S]{0,180}document\.body\.classList\.remove\('account-settings-dialog-open'\)/);
  assert.match(js,/document\.body\.classList\.add\('account-settings-dialog-open'\);\s*showModal\('Настройки аккаунта'/);
  assert.match(socialCss,/body\.account-settings-dialog-open \.profile-tools \.profile-settings-action\{\s*visibility:hidden!important;\s*pointer-events:none!important;/);
  assert.match(css,/\.profile-tools \.profile-settings-action\{[^}]*visibility:visible!important/);
  assert.doesNotMatch(socialCss,/account-settings-dialog-open[^}]*profile-theme-toggle/);
  assert.doesNotMatch(css,/account-appearance-/);
});

test('no active white-theme stylesheet or artwork remains publicly served',async()=>{
  const css=await readFile(new URL('../public/assets/profile-themes/site.css',import.meta.url),'utf8');
  assert.doesNotMatch(css,/zero-two-white|Zero Two White|account-appearance-light/);
  await assert.rejects(stat(new URL('../public/assets/profile-themes/zero-two-white.webp',import.meta.url)),{code:'ENOENT'});
  const [index,social]=await Promise.all([
    readFile(new URL('../public/index.html',import.meta.url),'utf8'),
    readFile(new URL('../public/social.html',import.meta.url),'utf8')
  ]);
  assert.doesNotMatch(index+social,/zero-two-white-1/);
  assert.match(index,/zero-two-dark-only-1/);
  assert.match(social,/zero-two-dark-only-1/);
});

test('025 safely converts existing white selections to dark Zero Two and removes the database allowlist',async()=>{
  const sql=await readFile(new URL('../migrations/025_remove_zero_two_white_theme.sql',import.meta.url),'utf8');
  assert.match(sql,/UPDATE\s+users\s+SET\s+profile_theme\s*=\s*'zero-two'\s+WHERE\s+profile_theme\s*=\s*'zero-two-white'/i);
  assert.match(sql,/VALIDATE\s+CONSTRAINT/i);
  assert.match(sql,/DROP\s+CONSTRAINT\s+users_profile_theme_check/i);
  assert.doesNotMatch(sql,/DROP\s+TABLE|TRUNCATE|DELETE\s+FROM/i);
  assert(migrationFiles.includes('024_zero_two_white_theme.sql'));
  assert(migrationFiles.includes('025_remove_zero_two_white_theme.sql'));
});
