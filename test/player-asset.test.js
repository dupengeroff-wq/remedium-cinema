import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseMedia} from '../src/server/modules/playback/media.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('the HTML player entrypoint resolves /app.js to the public cinema player', async () => {
  const [html, assets, served, root, worker] = await Promise.all([
    read('../public/index.html'),
    read('../src/server/http/public-assets.js'),
    read('../public/js/cinema/app.js'),
    read('../app.js'),
    read('../public/remedium-sw.js')
  ]);
  assert.match(html, /<script defer src="\/app\.js\?/);
  assert.match(assets, /"app\.js":\s*"js\/cinema\/app\.js"/);
  assert.match(assets, /for \(const asset of \[[\s\S]*?'app\.js'/);
  assert.match(assets, /app\.get\('\/' \+ asset/);
  assert.match(served, /function showMedia\(/);
  assert.match(served, /application\/vnd\.apple\.mpegurl/);
  assert.match(served, /hls\.js@1\.7\.5/);
  assert.match(served, /hls-manifest-loading/);
  assert.match(served, /hls-frag-loaded/);
  assert.match(served, /nativeVideoErrorCategory/);
  assert.match(root, /Hls\.isSupported|isSupported\(\)/);
  assert.doesNotMatch(worker, /publicAssets[^;]*['"]\/app\.js['"]/s);
});

test('HLS media parser preserves signed query strings and accepts case-insensitive playlist extensions', () => {
  const signed = 'https://media.example.test/path/playlist.m3u8?token=qa-signature&expires=1900000000';
  const parsed = parseMedia(signed);
  assert.equal(parsed?.type, 'video');
  assert.equal(parsed?.url, signed);
  const upper = 'https://media.example.test/path/PLAYLIST.M3U8?token=qa-signature';
  assert.equal(parseMedia(upper)?.url, upper);
  assert.equal(parseMedia('http://media.example.test/path/playlist.m3u8'), null);
  assert.equal(parseMedia('https://user:pass@media.example.test/path/playlist.m3u8'), null);
});
