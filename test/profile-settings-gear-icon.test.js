import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('self-profile tools remain interactive and are layered under the native settings dialog',async()=>{
  const [js,html,toolsCss,socialCss,workflow]=await Promise.all([
    readFile(new URL('../public/js/social/social.js',import.meta.url),'utf8'),
    readFile(new URL('../public/social.html',import.meta.url),'utf8'),
    readFile(new URL('../public/assets/profile-themes/profile-tools.css',import.meta.url),'utf8'),
    readFile(new URL('../social.css',import.meta.url),'utf8'),
    readFile(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8')
  ]);

  assert.match(js,/const tools=el\('div',null,'profile-tools'\)/,
    'the profile tools container must be rendered on the self profile');
  assert.match(js,/const edit=button\('',\(\)=>settings\(data\)\)/,
    'the gear must keep opening account settings');
  assert.match(js,/edit\.append\(icon\('settings'\)\)/,
    'the gear icon must remain');
  assert.match(js,/const theme=button\('',\(\)=>showThemePicker\(data,theme\)\)/,
    'the brush must keep opening the appearance picker');
  assert.match(js,/theme\.append\(icon\('brush'\)\)/,
    'the brush icon must remain');
  assert.match(js,/function settings\(data\)/);
  assert.match(js,/function showThemePicker\(data,trigger\)/);
  for(const label of ['Редактирование профиля','Уведомления','Безопасность аккаунта','Приватность']){
    assert.ok(js.includes(label),`account settings section must remain: ${label}`);
  }
  assert.match(js,/modal\.showModal\(\)/,
    'settings must use the native top-layer modal');
  assert.match(js,/document\.body\.classList\.add\('account-settings-dialog-open'\)/);
  assert.match(js,/card\.classList\.add\('own-profile-card'\)/);

  assert.match(html,/profile-tools\.css\?v=dialog-top-layer-1/,
    'the original profile tools geometry stylesheet must load');
  assert.match(html,/social\.js\?v=profile-tools-restored-2/,
    'the restored profile controls must bypass stale script cache');
  assert.match(html,/<dialog id="socialDialog"/);
  assert.match(toolsCss,/z-index:2!important/);
  assert.doesNotMatch(toolsCss,/account-settings-dialog-open[^}]*visibility\s*:\s*hidden|profile-theme-picker-open[^}]*visibility\s*:\s*hidden|profile-theme-picker-open[^}]*display\s*:\s*none/s,
    'profile controls must not be hidden conditionally');
  assert.match(socialCss,/\.own-profile-card\{position:relative;isolation:isolate\}/,
    'profile controls must remain contained in their own stacking context');
  assert.match(socialCss,/\.social-dialog\[open\]\{z-index:1000\}/,
    'open settings dialog must have an explicit top-layer stacking priority');

  assert.ok(workflow.includes('profile-tools-restored-2'));
  assert.ok(workflow.includes('dialog-top-layer-2'));
  assert.ok(workflow.includes('edit.append(icon(\'settings\'))'));
  assert.ok(workflow.includes('theme.append(icon(\'brush\'))'));
});