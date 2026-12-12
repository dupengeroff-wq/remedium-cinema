import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('profile gear and brush share clean outline styling and dialog-specific visibility',async()=>{
  const [js,html,toolsCss,workflow]=await Promise.all([
    readFile(new URL('../public/js/social/social.js',import.meta.url),'utf8'),
    readFile(new URL('../public/social.html',import.meta.url),'utf8'),
    readFile(new URL('../public/assets/profile-themes/profile-tools.css',import.meta.url),'utf8'),
    readFile(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8')
  ]);
  const match=js.match(/settings:'([^']+)'/);
  assert.ok(match,'settings icon path must exist');
  const path=match[1];
  const polygon=path.split(' Z')[0];
  const points=[...polygon.matchAll(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)]
    .map(item=>[Number(item[1]),Number(item[2])]);
  assert.equal(points.length,56,'gear must contain 8 identical teeth with 7 vertices each');
  for(const [x,y] of points){
    const dx=x-12,dy=y-12;
    const rotated=[12+dx*Math.cos(Math.PI/4)-dy*Math.sin(Math.PI/4),12+dx*Math.sin(Math.PI/4)+dy*Math.cos(Math.PI/4)];
    assert.ok(points.some(([px,py])=>Math.hypot(px-rotated[0],py-rotated[1])<0.012),
      'each tooth vertex must repeat under a 45-degree rotation');
  }
  assert.match(path,/M 15\.5 12 A 3\.5 3\.5 0 1 1 8\.5 12 A 3\.5 3\.5 0 1 1 15\.5 12$/,
    'center opening must be a true circle');
  assert.match(js,/path\.setAttribute\('stroke','currentColor'\)/);
  assert.match(js,/path\.setAttribute\('stroke-width','1\.65'\)/);
  assert.doesNotMatch(js,/profileGearMetal|linearGradient/,'no metallic gradient may be applied to the gear');
  assert.match(js,/document\.body\.classList\.toggle\('profile-theme-picker-open',content\.classList\.contains\('profile-theme-picker'\)\)/);
  assert.match(js,/document\.body\.classList\.remove\('account-settings-dialog-open'\)/);
  assert.match(js,/document\.body\.classList\.remove\('profile-theme-picker-open'\)/);
  assert.match(js,/showModal\('Оформление профиля',picker\)/);
  assert.match(js,/edit\.append\(icon\('settings'\)\)/);
  assert.match(js,/theme\.append\(icon\('brush'\)\)/);
  assert.match(toolsCss,/--profile-tool-edge-inset:6px/);
  assert.match(toolsCss,/--profile-tool-button-size:44px/);
  assert.match(toolsCss,/--profile-tools-gap:2px/);
  assert.match(toolsCss,/--profile-tool-icon-size:21px/);
  assert.match(toolsCss,/color:#ffe8f1!important/);
  assert.match(toolsCss,/background:transparent!important;\\s*border:0!important;\\s*box-shadow:none!important;\\s*filter:none!important;/,
    'theme-specific button surfaces and filters must not alter the shared profile tools');
  assert.match(toolsCss,/filter:drop-shadow\(0 0 2px rgb\(255 128 190 \/ .48\)\)!important/);
  assert.match(toolsCss,/body\.account-settings-dialog-open[\s\S]*profile-settings-action/);
  assert.match(toolsCss,/body\.profile-theme-picker-open[\s\S]*profile-settings-action/);
  assert.match(toolsCss,/body\.profile-theme-picker-open[\s\S]*profile-theme-toggle/);
  assert.match(toolsCss,/visibility:hidden!important;\s*pointer-events:none!important/);
  const pickerHideRule=toolsCss.indexOf('html:root body.profile-theme-picker-open .profile-view .own-profile-card .profile-tools');
  assert.ok(pickerHideRule>toolsCss.lastIndexOf('visibility:visible!important'),
    'the picker hide rule must override the shared visible-state declarations');
  assert.match(toolsCss,/html:root body\.profile-theme-picker-open \.profile-view \.own-profile-card \.profile-tools\s*\{\s*display:none!important;\s*visibility:hidden!important;\s*pointer-events:none!important;/,
    'the entire shared gear-and-brush group must be removed from layout while the picker is open');
  const pickerState=js.indexOf("document.body.classList.toggle('profile-theme-picker-open'");
  const modalOpen=js.indexOf('modal.showModal()');
  assert.ok(pickerState>=0&&modalOpen>pickerState,
    'picker visibility state must be applied before the dialog is shown');
  assert.equal((js.match(/const tools=el\('div',null,'profile-tools'\)/g)||[]).length,1,
    'the self-profile must create one shared tool group, not theme-specific copies');
  assert.ok(html.indexOf('profile-tools.css?v=classic-icons-3')>html.indexOf('coraline.css?v=3'),
    'shared controls stylesheet must load after all theme styles');
  assert.ok(html.includes('social.js?v=classic-icons-2'));
  assert.ok(workflow.includes('BASE_URL/profile'));
  assert.ok(workflow.includes('profile-tools.css?v=classic-icons-3'));
  assert.ok(workflow.includes('social.js?v=classic-icons-2'));
});
