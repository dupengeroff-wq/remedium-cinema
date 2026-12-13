import test from 'node:test';
import assert from 'node:assert/strict';

const playlistUrl = process.env.REMEDIUM_BUNNY_HLS_TEST_URL ||
  'https://vz-26da30e3-5af.b-cdn.net/3e166498-f267-4a45-bb4e-a5dcb2e00f14/playlist.m3u8';
const siteOrigin = process.env.REMEDIUM_BUNNY_HLS_TEST_ORIGIN ||
  'https://remedium-cinema-em75.onrender.com';
const timeoutMs = 20000;

async function request(url, extraHeaders={}) {
  return fetch(url, {
    redirect:'follow',
    signal:AbortSignal.timeout(timeoutMs),
    headers:{
      Origin:siteOrigin,
      Referer:siteOrigin+'/profile',
      Accept:'*/*',
      ...extraHeaders
    }
  });
}
function resolveReferences(body, base) {
  const refs=[];
  for(const line of body.split(/\r?\n/).map(value=>value.trim()).filter(Boolean)) {
    if(!line.startsWith('#')) refs.push({kind:/\.m3u8(?:$|[?#])/i.test(line)?'playlist':'segment',uri:line});
    for(const match of line.matchAll(/(?:^|,)URI="([^"]+)"/g)) {
      const uri=match[1];
      const kind=/EXT-X-KEY/i.test(line)?'key':/EXT-X-MAP/i.test(line)?'init-segment':
        /EXT-X-MEDIA|EXT-X-I-FRAME-STREAM-INF/i.test(line)?'playlist':'resource';
      refs.push({kind,uri});
    }
  }
  return refs.map(item=>({...item,url:new URL(item.uri,base).href}));
}
function assertCors(response,label) {
  const cors=response.headers.get('access-control-allow-origin');
  assert.ok(cors==='*'||cors===siteOrigin, label+' response does not allow the configured origin');
}
async function fetchPlaylist(url,label) {
  const response=await request(url);
  assert.equal(response.status,200,label+' playlist request failed');
  assert.match(response.headers.get('content-type')||'',/mpegurl/i,label+' playlist MIME is invalid');
  assertCors(response,label+' playlist');
  const body=await response.text();
  assert.match(body,/^#EXTM3U/m,label+' response is not an HLS playlist');
  return body;
}

test('Bunny HLS playlist graph and referenced media resources are delivered', {timeout:120000}, async()=>{
  const visited=new Set();
  const queue=[{url:playlistUrl,label:'master'}];
  const resources=[];
  while(queue.length&&visited.size<12) {
    const current=queue.shift();
    if(visited.has(current.url))continue;
    visited.add(current.url);
    const body=await fetchPlaylist(current.url,current.label);
    for(const ref of resolveReferences(body,current.url)) {
      if(ref.kind==='playlist') {
        if(!visited.has(ref.url))queue.push({url:ref.url,label:'variant'});
      } else {
        resources.push(ref);
      }
    }
  }
  assert.ok(visited.size>0,'No HLS playlist was inspected');
  assert.ok(resources.length>0,'No media, init-segment or key references were found');
  const unique=[...new Map(resources.map(item=>[item.url,item])).values()];
  for(const resource of unique.slice(0,12)) {
    const response=await request(resource.url);
    assert.equal(response.status,200,'Referenced HLS '+resource.kind+' request failed');
    assertCors(response,'Referenced HLS '+resource.kind);
    const bytes=new Uint8Array(await response.arrayBuffer());
    assert.ok(bytes.byteLength>0,'Referenced HLS '+resource.kind+' is empty');
    if(/\.ts(?:$|[?#])/i.test(resource.url)) {
      assert.ok(bytes.byteLength>188,'TS segment is unexpectedly short');
      assert.equal(bytes[0],0x47,'TS segment does not begin with MPEG-TS sync byte');
      assert.match(response.headers.get('content-type')||'',/video\/mp2t|application\/octet-stream/i,
        'TS segment MIME is invalid');
    }
    if(/\.m4s(?:$|[?#])/i.test(resource.url)) {
      assert.match(response.headers.get('content-type')||'',/video\/iso\.segment|application\/octet-stream|video\/mp4/i,
        'fMP4 segment MIME is invalid');
    }
  }
});

test('Bunny rejects a genuinely missing HLS resource', {timeout:30000}, async()=>{
  const missingUrl=new URL(playlistUrl);
  missingUrl.pathname=missingUrl.pathname.replace(/[^/]+$/,'__remedium_qa_missing_resource__.ts');
  const response=await request(missingUrl.href);
  assert.ok(response.status>=400,'Missing Bunny resource unexpectedly returned success');
});
