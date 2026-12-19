import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('self-profile tools detach for profile settings dialogs and restore on close',async()=>{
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
  assert.match(js,/function suspendProfileTools\(\)/,
    'profile settings must detach the floating controls from the background');
  assert.match(js,/suspendedProfileTools=\{node:tools,parent:tools\.parentNode,nextSibling:tools\.nextSibling\}/);
  assert.match(js,/tools\.remove\(\)/,
    'the original tools node must be detached, not restyled or recreated');
  assert.match(js,/function restoreProfileTools\(\)/);
  assert.match(js,/saved\.parent\.insertBefore\(saved\.node,before\)/,
    'the same tools node must be restored to its original parent and position');
  assert.match(js,/showModal\('Настройки аккаунта',root,\{suspendProfileTools:true\}\)/);
  assert.match(js,/showModal\('Оформление профиля',picker,\{suspendProfileTools:true\}\)/);
  assert.match(js,/modal\.addEventListener\('close',\(\)=>\{[\s\S]*?restoreProfileTools\(\)/,
    'closing either profile dialog must restore the original controls');

  assert.match(js,/modal\.showModal\(\)/,
    'settings must use the native top-layer modal');
  assert.match(js,/card\.classList\.add\('own-profile-card'\)/);

  assert.match(html,/profile-tools\.css\?v=dialog-top-layer-2/,
    'the original profile tools geometry stylesheet must load');
  assert.match(html,/social\.js\?v=settings-layout-2/,
    'the restored profile controls must bypass stale script cache');
  assert.match(html,/<dialog id="socialDialog"/);
  assert.match(toolsCss,/z-index:2!important/);
  assert.doesNotMatch(toolsCss,/account-settings-dialog-open[^}]*visibility\s*:\s*hidden|profile-theme-picker-open[^}]*visibility\s*:\s*hidden|profile-theme-picker-open[^}]*display\s*:\s*none/s,
    'profile controls must not be hidden conditionally');
  assert.match(socialCss,/\.own-profile-card\{position:relative\}/,
    'the original profile card positioning must remain unchanged');
  assert.doesNotMatch(socialCss,/\.own-profile-card\{[^}]*isolation\s*:/,
    'the superseded stacking-context experiment must stay removed');
  assert.match(socialCss,/\.social-dialog\[open\]\{z-index:1000\}/,
    'open settings dialog must have an explicit top-layer stacking priority');

  // Compare full query strings. Prefix checks alone accept stale cache keys.
  const refs = [...html.matchAll(/(?:href|src)="(\/[^"]+\?v=[^"]+)"/g)].map(match=>match[1]);
  for(const path of ['/social.js','/social.css','/assets/profile-themes/site.css',
    '/assets/profile-themes/zero-two.css','/assets/profile-themes/profile-tools.css']){
    const ref=refs.find(url=>url.startsWith(path+'?v='));
    assert.ok(ref, 'missing profile resource '+path);
    assert.ok(workflow.includes('"$BASE_URL'+ref+'"'), 'stale smoke request for '+path);
    assert.ok(workflow.includes((path.endsWith('.js')?'src':'href')+'="'+ref+'"'),
      'missing exact smoke assertion for '+path);
  }
  assert.ok(workflow.includes('settings-layout-2'));
  assert.ok(workflow.includes('dialog-top-layer-2'));
  assert.ok(workflow.includes('edit.append(icon(\'settings\'))'));
  assert.ok(workflow.includes('theme.append(icon(\'brush\'))'));
});