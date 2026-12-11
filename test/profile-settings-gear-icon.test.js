import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('profile settings gear uses an eightfold-symmetric classic SVG and stays centered',async()=>{
  const [js,css,html,workflow]=await Promise.all([
    readFile(new URL('../public/js/social/social.js',import.meta.url),'utf8'),
    readFile(new URL('../public/css/pages/social.css',import.meta.url),'utf8'),
    readFile(new URL('../public/social.html',import.meta.url),'utf8'),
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
  assert.match(js,/viewBox','0 0 24 24/);
  assert.match(js,/edit\.append\(icon\('settings'\)\)/);
  assert.match(css,/\.profile-edit\{[^}]*display:grid;place-items:center;[^}]*width:44px;height:44px/);
  assert.match(css,/\.profile-settings-action \.social-icon\{[^}]*width:22px;height:22px;[^}]*drop-shadow/);
  assert.match(css,/\.profile-settings-action\{color:#ffe8f1\}/);
  assert.doesNotMatch(css,/profile-theme-toggle[^}]*drop-shadow/);
  assert.ok(html.includes('social.css?v=classic-gear-1'));
  assert.ok(html.includes('social.js?v=classic-gear-1'));
  assert.ok(workflow.includes("settings:'M 18.652 9.245"));
  assert.ok(workflow.includes("theme.append(icon('brush'))"));
});
