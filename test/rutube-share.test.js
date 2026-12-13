import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {parseMedia} from '../media.js';
import {movieKey} from '../lib/watch-media.js';
import {resolveMedia, publicShareAddress, ShareError} from '../src/server/modules/playback/resolve-media.js';

const share='https://r2be.ru/ziKjFfA?r=wm';
const id='36395831646d9b6644fa67fc9dd8eb85';
const page='https://rutube.ru/video/'+id+'/?r=wm';
const embed='https://rutube.ru/play/embed/'+id;
const redirect=(location,status=303)=>async()=>({status,location});

test('mobile share redirects normalize to one durable RuTube identity without requesting the video',async()=>{
  for(const status of [301,302,303,307,308]){
    const requests=[];
    const result=await resolveMedia('  '+share+'  ',{request:async url=>{
      requests.push(url.href);
      return {status,location:page};
    }});
    assert.deepEqual(requests,[share]);
    assert.deepEqual(result,parseMedia(page));
    assert.equal(result.embed,embed);
    assert.equal(movieKey(result),movieKey(parseMedia(page)));
    assert.deepEqual(await resolveMedia(result.url,{request:assert.fail}),result);
  }
});

test('short share preserves access and position across relative redirects and trusts final parameters',async()=>{
  const requests=[];
  const media=await resolveMedia('https://r2be.ru/a_B-1/?p=fixture%2B1&t=37&other=1#title',{request:async url=>{
    requests.push(url.hostname+url.pathname);
    return {status:302,location:requests.length===1?'/second':'https://m.rutube.ru/live/video/private/'+id+'/?r=wm'};
  }});
  assert.deepEqual(requests,['r2be.ru/a_B-1/','r2be.ru/second']);
  assert.equal(media.embed,embed+'/?p=fixture%2B1&t=37');
  assert.equal(media.start,37);
  assert.deepEqual(parseMedia(media.url),media);
  assert.equal(movieKey(media),movieKey(parseMedia(page)));
  const final=await resolveMedia(share+'&t=9',{request:redirect(page+'&t=17')});
  assert.equal(final.start,17);
});

test('non-share sources do not trigger server requests',async()=>{
  for(const value of [
    'http://r2be.ru/name','https://r2be.ru:444/name','https://user@r2be.ru/name','https://r2be.ru/',
    'https://r2be.ru/name/extra','https://r2be.ru.example.org/name','https://r2be.ru/name.mp4',
    'https://r2be.ru/name%2Fmore','https://r2be.ru/'+'x'.repeat(4000),null,{},'javascript:alert(1)'
  ]) assert.equal(await resolveMedia(value,{request:assert.fail}),null);
  for(const value of [page,'https://youtu.be/abcdefghijk','https://vkvideo.ru/video-12_34',
    'https://media.example/video.mp4','https://media.example/video.webm','https://media.example/video.ogg'])
    assert.deepEqual(await resolveMedia(value,{request:assert.fail}),parseMedia(value));
});

test('only public IPv4 endpoints can be selected for the HTTPS socket',()=>{
  assert.equal(publicShareAddress('93.184.216.34'),true);
  for(const value of ['0.0.0.0','127.0.0.1','169.254.169.254','10.2.3.4','192.168.1.1','100.64.1.1',
    '172.31.0.5','198.18.0.1','192.0.2.3','224.1.2.3','255.255.255.255','::1','::ffff:127.0.0.1','bad'])
    assert.equal(publicShareAddress(value),false);
});

test('rejects invalid redirects before any second request or state change',async()=>{
  for(const location of [
    '',undefined,'http://r2be.ru/path','//localhost/secret','https://127.0.0.1/x','https://[::1]/x',
    'https://r2be.ru:8443/path','https://evil.example/x','https://r2be.ru@evil.example/x',
    'https://someone@r2be.ru/path','https://rutube.ru/video/short','https://rutube.ru/channel/55',
    'https://rutube.ru/video/private/'+id,page.replace('https','http'),page.replace('rutube.ru','rutube.ru.example'),
    'https://youtu.be/abcdefghijk','https://media.example/file.mp4','https://r2be.ru/not/a/token'
  ]){
    let calls=0;
    await assert.rejects(resolveMedia(share,{request:async()=>{calls++;return {status:303,location};}}),ShareError);
    assert.equal(calls,1);
  }
  for(const status of [200,304,404,429,503])
    await assert.rejects(resolveMedia(share,{request:redirect(page,status)}),ShareError);
  await assert.rejects(resolveMedia(share+'&p=a&p=b',{request:assert.fail}),ShareError);
});

test('bounded redirect chains, loops, timeout, cancellation and safe network errors',async()=>{
  for (const [location,limit] of [[()=>share,1],[n=>'/next'+n,3]]) {
    let calls=0;
    await assert.rejects(resolveMedia(share,{request:async()=>({status:308,location:location(++calls)})}),ShareError);
    assert.equal(calls,limit);
  }
  const request=(_url,signal)=>delay(1000,null,{signal});
  await assert.rejects(resolveMedia(share,{request,timeoutMs:10}),/вовремя/);
  const controller=new AbortController();
  const pending=resolveMedia(share,{request,signal:controller.signal});
  controller.abort();
  await assert.rejects(pending,/отменён/);
  await assert.rejects(resolveMedia(share,{request:async()=>{throw new Error('fixture-only');}}),
    e=>e instanceof ShareError && !e.message.includes('fixture-only'));
});
