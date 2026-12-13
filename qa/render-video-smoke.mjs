// Manual, read-only smoke after an authorized deployment. Run from the released revision.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const origin = 'https://remedium-cinema-em75.onrender.com';
async function get(path) {
  const response = await fetch(origin+path, {
    redirect:'error', signal:AbortSignal.timeout(60000), cache:'no-store'
  });
  assert.equal(response.status, 200, 'Unexpected response for '+path);
  return response.text();
}

for (const path of ['/health', '/ready']) assert.equal(JSON.parse(await get(path)).ok, true);
const profile = await get('/profile');
assert.match(profile, /id="socialDialog"/);
const style = await get('/social.css?v=classic-gear-6');
assert.ok(style.includes('.own-profile-card{position:relative;isolation:isolate}'), 'Profile layout rule missing');
const page = await get('/');
assert.match(page, /id="movieSourcePanel"/);
const local = await readFile(new URL('../public/index.html',import.meta.url), 'utf8');
const version = local.match(/src="(\/app\.js\?v=[\w.-]+)"/)?.[1];
assert.ok(version && page.includes('src="'+version+'"'), 'Unexpected cinema client version');
const client = await get(version);
assert.ok(client === await readFile(new URL('../public/js/cinema/app.js',import.meta.url),'utf8'),
  'Served client differs from this revision');
assert.doesNotMatch(client,/b-cdn\.net|bunny(?:cdn|\.net| stream)|videobb|hls\.js/i);
console.log('Public Render checks passed. No rooms opened.');
