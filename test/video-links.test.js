import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMedia} from '../media.js';
import {movieKey,providerVideoId} from '../lib/watch-media.js';
import {createRoomState,snapshotRoom} from '../src/server/realtime/room-state.js';
import {sharedState} from '../src/server/realtime/room-view.js';

const id='0123456789abcdef0123456789abcdef';
const base='https://rutube.ru/';
const player=base+'play/embed/'+id;
const page=base+'video/'+id;

test('RuTube share, mobile, live, Shorts and embed URLs use one official player and identity',()=>{
  const original=movieKey(parseMedia(page));
  for(const url of [
    page+'/',page+'?utm_source=share#part',player,player+'/',base+'shorts/'+id+'/',
    base+'live/video/'+id,'https://m.rutube.ru/video/'+id,'https://www.rutube.ru/video/'+id.toUpperCase()
  ]){
    const source=parseMedia('  '+url+' ');
    assert.deepEqual(source,{type:'rutube',id,url,embed:player,start:0});
    assert.equal(movieKey(source),original);
    assert.equal(providerVideoId(source),id);
  }
  assert.notEqual(movieKey(parseMedia(base+'video/'+'f'.repeat(32))),original);
});

test('only access and valid start parameters reach the RuTube frame',()=>{
  for(const path of ['video','video/private','live/video/private','play/embed']){
    const url=base+path+'/'+id+'/?t=45&p=test_Key-0&autoplay=1&utm_source=test#frag';
    const source=parseMedia(url);
    assert.equal(source.url,url);
    assert.equal(source.embed,player+'/?p=test_Key-0&t=45');
    assert.equal(source.start,45);
    assert.equal(movieKey(source),movieKey(parseMedia(page)));
  }
  assert.equal(parseMedia(page+'?t=21&autoplay=1').embed,player+'?t=21');
  for(const t of ['-2','NaN','45s','43201','1.5'])assert.equal(parseMedia(page+'?t='+t).embed,player);
});

test('rejects invalid addresses, missing private keys, unsupported pages and playlists',()=>{
  for(const url of [
    page.replace('https:','http:'),page.replace('rutube.ru','example.org'),page.replace('rutube.ru','rutube.ru.example.org'),
    page.replace('rutube.ru','rutube.ru:8080'),page.replace('rutube.ru','user:pass@rutube.ru'),
    base+'video/private/'+id,base+'video/private/'+id+'/?p=',page+'?p=a&p=b',page+'/extra',page+'0',
    page.slice(0,-1),base+'video/'+'z'.repeat(32),base+'channel/123/',base+'plst/1/',base+'feeds/shorts/',
    'https://media.example/playlist.M3U8?sig=test','https://media.example/video.mp4.m3u8',
    'http://media.example/movie.mp4','<iframe src="'+player+'"></iframe>',null,42,'x'.repeat(4001)
  ])assert.equal(parseMedia(url),null,String(url).slice(0,100));
});

test('preserves direct files, YouTube variants and VK embed access hashes',()=>{
  for(const ext of ['mp4','WEBM','Ogg']){
    const url='https://media.example/movie.'+ext+'?signature=test.m3u8#part';
    assert.deepEqual(parseMedia(url),{type:'video',url});
  }
  for(const prefix of ['youtu.be/','m.youtube.com/watch?v=','youtube.com/shorts/','youtube-nocookie.com/embed/','www.youtube.com/live/']){
    const url='https://'+prefix+'abcdefghijk';
    assert.deepEqual(parseMedia(url),{type:'youtube',id:'abcdefghijk',url});
  }
  for(const path of ['vk.com/video_ext.php?oid=-12&id=34&hash=test','m.vkvideo.ru/video-12_34?hash=test','vk.com/feed?z=video-12_34&hash=test']){
    const vk=parseMedia('https://'+path);
    assert.equal(vk.type,'vk');
    assert.equal(providerVideoId(vk),'-12_34');
    assert.equal(new URL(vk.embed).searchParams.get('hash'),'test');
  }
});

test('reload reconstructs RuTube, preserves files and never autoloads a retired playlist',()=>{
  const reload=media=>createRoomState().hydrateRoom({id:'room',owner_id:'a'.repeat(32),state:{media}});
  const saved={...parseMedia(page),embed:'https://example.org/stale'};
  assert.deepEqual(sharedState(reload(saved)).media,parseMedia(page));
  const valid=parseMedia('https://example.org/file.mp4?token=fixture');
  assert.deepEqual(sharedState(reload(valid)).media,valid);
  const old={type:'video',url:'https://media.example/old.m3u8?x=1'};
  const room=reload(old);
  assert.deepEqual(sharedState(room).media,{type:'unavailable',url:''});
  assert.deepEqual(snapshotRoom(room).media,old);
});
