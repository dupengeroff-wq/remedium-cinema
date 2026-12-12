import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('self profile omits floating gear and brush while preserving account settings and appearance logic',async()=>{
  const [js,html,workflow]=await Promise.all([
    readFile(new URL('../public/js/social/social.js',import.meta.url),'utf8'),
    readFile(new URL('../public/social.html',import.meta.url),'utf8'),
    readFile(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8')
  ]);

  assert.doesNotMatch(js,/const tools=el\('div',null,'profile-tools'\)/,
    'the floating profile tools container must not be rendered');
  assert.doesNotMatch(js,/profile-settings-action|profile-theme-toggle/,
    'the floating settings and appearance buttons must not be rendered');
  assert.doesNotMatch(js,/edit\.append\(icon\('settings'\)\)|theme\.append\(icon\('brush'\)\)/,
    'the floating gear and brush icons must be absent');

  assert.match(js,/function settings\(data\)/,
    'the account settings implementation must remain available');
  assert.match(js,/function showThemePicker\(data,trigger\)/,
    'the profile appearance picker implementation must remain available');
  for(const label of ['Редактирование профиля','Уведомления','Безопасность аккаунта','Приватность']){
    assert.ok(js.includes(label),`account settings section must remain: ${label}`);
  }
  assert.match(js,/document\.body\.classList\.add\('account-settings-dialog-open'\)/);
  assert.match(js,/document\.body\.classList\.remove\('account-settings-dialog-open'\)/);
  assert.match(js,/card\.classList\.add\('own-profile-card'\)/,
    'the existing self-profile card styling must remain');

  assert.doesNotMatch(html,/profile-tools\.css/,
    'the floating-control stylesheet must no longer be loaded');
  assert.ok(html.includes('social.js?v=profile-tools-removed-1'),
    'the updated social script must bypass stale cached markup');
  assert.ok(html.includes('<dialog id="socialDialog"'),
    'the shared settings dialog must remain in the page shell');
  assert.ok(html.includes('dialog-close'),
    'the dialog close control must remain');

  assert.ok(workflow.includes('profile-tools-removed-1'),
    'production smoke must request the updated script');
  assert.ok(workflow.includes('function settings(data)'),
    'production smoke must verify that account settings logic is still shipped');
});