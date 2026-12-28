import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL('../public/'+path,import.meta.url),'utf8');

test('private routes retain session lookup and never mount a loading screen',async()=>{
  for(const name of ['index.html','social.html']){
    const document=await read(name);
    assert.equal(document.split("fetch('/api/auth/me'").length,2);
    assert.match(document,/data-appearance-pending/);
    assert.match(document,/apple-mobile-web-app-status-bar-style" content="black-translucent"/);
    assert.doesNotMatch(document,/id="(?:rc-sky|entry|entryStatus|vkReview)"|appearance-gate|appearance-progress|Открываем кинозал/);
  }
  for(const file of ['js/cinema/app.js','js/social/social.js','js/core/account.js','assets/profile-themes/appearance.js','login.html']){
    assert.doesNotMatch(await read(file),/['"]entryStatus['"]|appearance-gate|rc-gate-out|Открываем кинозал|Добро пожаловать во Вселенную|id="rc-sky"/);
  }
  assert.doesNotMatch(await read('js/cinema/app.js'),/confirmVK|vkReview|media\/approve/);
  assert.doesNotMatch(await read('js/social/social.js'),/CinemaAppearance\.hold\(\)/);
  assert.match(await read('js/cinema/app.js'),/socket\.timeout\(12000\)\.emit\('join'/);
});
test('public shell includes current scene and only indeterminate motion',async()=>{
  const shell=await read('opening/index.html');
  for(const name of ['start.css','scene.js','effects.js','sky.js','layers.js','wake.js'])
    assert.ok(shell.includes(await read('opening/'+name)),name+' requires rebuild');
  assert.match(shell,/class="rc-beam" aria-hidden="true"/);
  assert.doesNotMatch(shell,/aria-valuenow|<progress|<meter/);
});
