import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseMedia} from '../src/server/modules/playback/media.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('RuTube links are parsed into the official embed player', () => {
  const source=parseMedia('https://rutube.ru/video/0123456789abcdef0123456789abcdef/');
  assert.equal(source.type,'rutube');
  assert.equal(source.embed,'https://rutube.ru/play/embed/0123456789abcdef0123456789abcdef');
});

test('the served cinema player handles RuTube ready, time, duration and state events', async () => {
  const [assets,player]=await Promise.all([
    read('../src/server/http/public-assets.js'),
    read('../public/js/cinema/app.js')
  ]);
  assert.match(assets, /"app\.js":\s*"js\/cinema\/app\.js"/);
  assert.match(player, /event\.origin!==['"]https:\/\/rutube\.ru['"]/);
  assert.match(player, /event\.source!==rutubeFrame\.contentWindow/);
  assert.match(player, /player:ready/);
  assert.match(player, /player:durationChange/);
  assert.match(player, /player:currentTime/);
  assert.match(player, /player:changeState/);
  assert.match(player, /player:setCurrentTime/);
  assert.match(player, /rutubeCommand\(playing\?'player:play':'player:pause'\)/);
});

test('the restored player does not load Bunny or hls.js integrations', async () => {
  const [player,root,media]=await Promise.all([
    read('../public/js/cinema/app.js'),
    read('../app.js'),
    read('../src/server/modules/playback/media.js')
  ]);
  for(const source of [player,root,media]) {
    assert.doesNotMatch(source, /b-cdn\.net|Bunny Stream|hls\.js|application\/vnd\.apple\.mpegurl/i);
  }
});
