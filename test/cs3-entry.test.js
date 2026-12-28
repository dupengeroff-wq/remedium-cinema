import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL('../public/'+path,import.meta.url),'utf8');

test('private pages mask the initial render, without duplicating session lookup or the cold start',async()=>{
  for(const name of ['index.html','social.html']){
    const document=await read(name);
    assert.equal(document.split("fetch('/api/auth/me'").length,2);
    assert.match(document,/data-appearance-pending/);
    assert.match(document,/apple-mobile-web-app-status-bar-style" content="black-translucent"/);
    assert.match(document,/class="appearance-gate" role="status"/);
    assert.match(document,/class="appearance-progress"/);
    assert.match(document,/class="appearance-retry"/);
    assert.doesNotMatch(document,/id="rc-sky"|id="vkReview"/);
  }
  assert.match(await read('index.html'),/data-from-opening/);
  assert.match(await read('index.html'),/Добро пожаловать .*во Вселенную ♡/);
  const player=await read('js/cinema/app.js');
  assert.match(player,/socket\.timeout\(12000\)\.emit\('join'/);
  assert.doesNotMatch(player,/confirmVK|vkReview|media\/approve/);
  assert.doesNotMatch(await read('js/social/social.js'),/CinemaAppearance\.hold\(\)/);
  assert.doesNotMatch(await read('assets/profile-themes/appearance.js'),/pageHold/);
  assert.match(await read('assets/profile-themes/appearance-gate.css'),/rc-entry-loading 1\.65s/);
  assert.match(player,/entryStatus'\)\.textContent='Открываем кинозал…'/);
});
test('public shell includes current scene and only indeterminate motion',async()=>{
  const shell=await read('opening/index.html');
  for(const name of ['start.css','scene.js','effects.js','sky.js','layers.js','wake.js'])
    assert.ok(shell.includes(await read('opening/'+name)),name+' requires rebuild');
  // No timed removal of the wordmark or dimmed plate before document replacement.
  assert.doesNotMatch(shell,/\bdepart\b/);
  assert.match(shell,/class="rc-beam" aria-hidden="true"/);
  assert.doesNotMatch(shell,/aria-valuenow|<progress|<meter/);
});
