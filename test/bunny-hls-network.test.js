import test from 'node:test';
import assert from 'node:assert/strict';

const playlistUrl = 'https://vz-26da30e3-5af.b-cdn.net/3e166498-f267-4a45-bb4e-a5dcb2e00f14/playlist.m3u8';
const siteOrigin = 'https://remedium-cinema-em75.onrender.com';
const timeoutMs = 20000;

async function request(url) {
  return fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Origin: siteOrigin,
      Referer: siteOrigin + '/profile',
      Accept: '*/*'
    }
  });
}

function mediaUris(text) {
  return text.split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
    .map(line => new URL(line, playlistUrl).href);
}

test('Bunny Stream serves the real HLS playlist with browser-compatible headers', { timeout: 60000 }, async () => {
  const response = await request(playlistUrl);
  assert.equal(response.status, 200, `Bunny playlist HTTP ${response.status}`);
  const type = response.headers.get('content-type') || '';
  assert.match(type, /application\/(?:vnd\.apple\.mpegurl|x-mpegurl)|audio\/mpegurl/i,
    `Unexpected playlist Content-Type: ${type}`);
  const cors = response.headers.get('access-control-allow-origin');
  assert.ok(cors === '*' || cors === siteOrigin,
    `Playlist CORS header does not allow ${siteOrigin}: ${cors}`);
  const body = await response.text();
  assert.match(body, /^#EXTM3U/m, 'Response is not an HLS playlist');
  assert.match(body, /#EXTINF|#EXT-X-STREAM-INF/, 'Playlist contains no media or variant entries');

  let playlistBody = body;
  let playlistBase = playlistUrl;
  for (let depth = 0; depth < 3; depth++) {
    const uris = playlistBody.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
    const child = uris.find(uri => /\.m3u8(?:$|[?#])/i.test(uri));
    if (!child) break;
    playlistBase = new URL(child, playlistBase).href;
    const childResponse = await request(playlistBase);
    assert.equal(childResponse.status, 200, `Nested playlist HTTP ${childResponse.status}: ${playlistBase}`);
    const childType = childResponse.headers.get('content-type') || '';
    assert.match(childType, /mpegurl/i, `Nested playlist Content-Type: ${childType}`);
    const childCors = childResponse.headers.get('access-control-allow-origin');
    assert.ok(childCors === '*' || childCors === siteOrigin,
      `Nested playlist CORS header does not allow ${siteOrigin}: ${childCors}`);
    playlistBody = await childResponse.text();
    assert.match(playlistBody, /^#EXTM3U/m);
  }

  const segmentRef = playlistBody.split(/\r?\n/)
    .map(line => line.trim())
    .find(line => line && !line.startsWith('#') && !/\.m3u8(?:$|[?#])/i.test(line));
  assert.ok(segmentRef, 'No media segment URI found in the real Bunny playlist');
  const segmentUrl = new URL(segmentRef, playlistBase).href;
  assert.match(segmentUrl, /\.ts(?:$|[?#])/i, `Expected a TS segment, got ${segmentUrl}`);
  const segment = await request(segmentUrl);
  assert.equal(segment.status, 200, `Bunny TS segment HTTP ${segment.status}: ${segmentUrl}`);
  const segmentType = segment.headers.get('content-type') || '';
  assert.match(segmentType, /video\/mp2t|application\/octet-stream/i,
    `Unexpected TS segment Content-Type: ${segmentType}`);
  const segmentCors = segment.headers.get('access-control-allow-origin');
  assert.ok(segmentCors === '*' || segmentCors === siteOrigin,
    `TS segment CORS header does not allow ${siteOrigin}: ${segmentCors}`);
  const bytes = new Uint8Array(await segment.arrayBuffer());
  assert.ok(bytes.byteLength > 188, `TS segment response is unexpectedly short: ${bytes.byteLength} bytes`);
  assert.equal(bytes[0], 0x47, 'TS segment does not begin with MPEG-TS sync byte');
});

test('Bunny rejects a genuinely missing HLS resource instead of returning a success page', { timeout: 30000 }, async () => {
  const missingUrl = playlistUrl.replace('/playlist.m3u8', '/__remedium_qa_missing_resource__.ts');
  const response = await request(missingUrl);
  assert.ok(response.status >= 400, `Missing resource unexpectedly returned HTTP ${response.status}`);
});
