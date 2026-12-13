import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Exercise the served classic script's player functions with a simulated iframe.
// Network playback is a separate browser check.
const source = readFileSync(new URL('../public/js/cinema/app.js', import.meta.url), 'utf8');
function section(start, end) {
  const offset = source.indexOf(start), limit = source.indexOf(end, offset);
  assert(offset >= 0 && limit > offset, start);
  return source.slice(offset, limit);
}
const playerCode = [
  section('function applyVolume(', 'function resumeLocalPlayback('),
  section('function armPlayerTimeout(', 'let viewer='),
  section('function createRutubePlayer(', 'function updateVkRecovery('),
  section('function seekTo(', "$('play').onclick"),
  section('let lastWatchReport;', 'setInterval(reportWatch,')
].join('\n');
const origin = 'https://rutube.ru';
const media = {type:'rutube', embed:origin+'/play/embed/'+'a'.repeat(32)+'?t=12'};

function harness(isHost = true) {
  const commands = [], sent = [], listeners = new Set(), timers = new Map();
  const noop = () => {};
  let frame, now = 10000;
  const container = {style:{}, append:node=>{frame=node;}, replaceChildren:noop, classList:{toggle:noop}};
  const ctx = {
    URL, Date:{now:()=>now}, setTimeout:(fn,ms)=>{timers.set(fn,ms);return fn;}, clearTimeout:fn=>timers.delete(fn),
    window:{
      addEventListener:(name,fn)=>listeners.add(fn),
      removeEventListener:(name,fn)=>listeners.delete(fn)
    },
    document:{
      createElement(tag){
        assert.equal(tag,'iframe');
        const contentWindow = {postMessage(raw,target){
          assert.equal(target,origin);
          commands.push(JSON.parse(raw));
        }};
        return {contentWindow,remove(){this.contentWindow=null;}};
      }
    },
    $:()=>container, video:{style:{},pause:noop,load:noop,removeAttribute:noop},
    socket:{connected:true,auth:{},emit:(name,payload)=>sent.push({name,payload})},
    generation:0, ytPlayer:null, vkPlayer:null, rutubePlayer:null,
    room:'cinema', media, mediaId:'movie', inRoom:true, isHost, muted:false, syncVersion:-1, serverOffset:0,
    mediaTimer:null, playbackTimer:null, hidePauseNotice:noop, refreshSoundButton:noop,
    updateTimeline:noop, updateHost:noop, setPlaybackPrompt:noop, waitingForPlaybackTap:()=>false,
    playerStatus:(text='')=>{ctx.status=text;}
  };
  runInNewContext(playerCode,ctx);
  ctx.showMedia(media);
  const post = (type,data={},overrides={})=>{
    const event = {origin,source:frame.contentWindow,data:JSON.stringify({type,data}),...overrides};
    for (const listener of listeners) listener(event);
  };
  return {ctx,post,commands,sent,timers,frame,listeners,advance:ms=>{now+=ms;}};
}

test('RuTube waits for the current iframe, restores position and sends commands only on readiness',()=>{
  const {ctx,frame,post,commands,sent,advance} = harness(false);
  assert.equal(frame.src,media.embed);
  assert.equal(frame.allowFullscreen,true);
  ctx.applySync({room:ctx.room,mediaId:ctx.mediaId,version:1,time:40,playing:true});
  post('player:ready',{},{origin:'https://example.org'});
  post('player:ready',{},{source:{}});
  post('player:ready',{},{data:'broken JSON'});
  post('player:init');
  assert.equal(ctx.mediaReady,false);
  assert.deepEqual(commands,[]);
  post('player:ready');
  assert.equal(ctx.mediaReady,true);
  assert.deepEqual(commands.map(x=>x.type),['player:unMute','player:setCurrentTime','player:play']);
  assert.equal(commands[1].data.time,40);
  assert.equal(sent.at(-1).name,'request-sync');
  post('player:changeState',{state:'playing'});
  advance(1000);
  post('player:currentTime',{time:41});
  assert.equal(ctx.getTime(),41);
  ctx.applySync({room:ctx.room,mediaId:ctx.mediaId,version:2,time:41,playing:false});
  assert.equal(commands.at(-1).type,'player:pause');
  post('player:changeState',{state:'paused'});
  assert.equal(ctx.getPlaying(),false);
  assert(!sent.some(x=>x.name==='sync'));
});

test('RuTube live pause event stops the room even if the command has not timed out',()=>{
  const {ctx,post,sent} = harness();
  post('player:ready');
  post('player:changeState',{state:'playing'});
  post('player:currentTime',{time:18});
  ctx.commandPlayback(false);
  post('player:changeState',{state:'pause'});
  assert.equal(ctx.pendingAction,null);
  assert.equal(ctx.getPlaying(),false);
  const stop=sent.filter(x=>x.name==='sync').at(-1).payload;
  assert.equal(stop.playing,false);
  assert.equal(stop.time,18);
  assert.equal(stop.ended,false);
});

test('RuTube reports only fresh playback progress and deduplicates end events',()=>{
  const {ctx,post,sent,commands,advance} = harness();
  post('player:durationChange',{duration:50});
  post('player:ready');
  assert.equal(ctx.getTime(),12);
  assert.equal(ctx.getDuration(),50);
  ctx.muted=true;
  ctx.applyVolume();
  assert.equal(commands.at(-1).type,'player:mute');
  ctx.commandPlayback(true);
  assert.equal(ctx.getPlaying(),false);
  post('player:changeState',{state:'playing'});
  ctx.reportWatch();
  assert.equal(sent.at(-1).payload.playing,false);
  post('player:currentTime',{time:13});
  ctx.reportWatch();
  assert.equal(sent.at(-1).payload.position,13);
  ctx.reportWatch();
  assert.equal(sent.at(-1).payload.playing,false);
  post('player:currentTime',{time:14});
  advance(3500);
  assert.equal(ctx.rutubePlayer.watchPosition(),null);
  post('player:rollState',{state:'play'});
  post('player:currentTime',{time:1});
  assert.equal(ctx.getTime(),14);
  post('player:rollState',{state:'complete'});
  ctx.seekTo(48);
  assert.deepEqual(commands.at(-1),{type:'player:setCurrentTime',data:{time:48}});
  advance(1000);
  post('player:currentTime',{time:49.9});
  post('player:changeState',{state:'stopped'});
  post('player:playComplete');
  const end=sent.filter(x=>x.name==='sync'&&x.payload.ended);
  assert.equal(end.length,1);
  assert.equal(end[0].payload.time,50);
});

test('RuTube handles missing responses, errors during playback and source changes',()=>{
  const {ctx,post,timers,frame,listeners,sent} = harness();
  ctx.mediaTimer();
  assert.match(ctx.status,/RuTube не ответил/);
  assert.equal(ctx.mediaReady,false);
  post('player:ready');
  post('player:changeState',{state:'playing'});
  const oldWindow=frame.contentWindow;
  post('player:error',{text:'provider detail'});
  assert.equal(ctx.mediaReady,false);
  assert.equal(ctx.getPlaying(),false);
  assert.match(ctx.status,/недоступно/);
  assert(!ctx.status.includes('provider detail'));
  assert.equal(frame.contentWindow,null);
  assert.equal(listeners.size,0);
  assert.equal(timers.size,0);
  assert.equal(sent.filter(x=>x.name==='sync').at(-1).payload.playing,false);
  ctx.showMedia(media);
  post('player:ready',{},{source:oldWindow});
  assert.equal(ctx.mediaReady,false);
  post('player:ready');
  assert.equal(ctx.mediaReady,true);
  ctx.showMedia({type:'unavailable',url:''});
  assert.match(ctx.status,/не поддерживается/);
  assert.equal(listeners.size,0);
  assert.equal(timers.size,0);
  assert.equal(ctx.video.src,undefined);
});

test('RuTube native seeks synchronize while paused, jumps do not generate watch time',()=>{
  const {ctx,post,sent,advance}=harness();
  post('player:ready');
  post('player:currentTime',{time:12});
  post('player:currentTime',{time:33});
  assert.equal(sent.at(-1).payload.seek,true);
  assert.equal(sent.at(-1).payload.playing,false);
  post('player:changeState',{state:'playing'});
  advance(100);
  post('player:currentTime',{time:120});
  assert.equal(ctx.rutubePlayer.watchPosition(),null);
  advance(500);
  post('player:currentTime',{time:120.5});
  assert.equal(ctx.rutubePlayer.watchPosition(),120.5);
  post('player:currentTime',{time:10});
  assert.equal(sent.at(-1).payload.time,10);
  assert.equal(ctx.rutubePlayer.watchPosition(),null);
});

test('RuTube replays from zero and clears iframe failures when replacing a source',()=>{
  const {ctx,post,frame,commands,listeners}=harness();
  post('player:ready');
  post('player:playComplete');
  ctx.commandPlayback(true);
  assert.deepEqual(commands.slice(-2),[
    {type:'player:setCurrentTime',data:{time:0}},
    {type:'player:play',data:{}}
  ]);
  const stale=frame.onerror;
  frame.onerror();
  assert.equal(frame.onerror,null);
  assert.equal(listeners.size,0);
  assert.match(ctx.status,/недоступно/);
  ctx.showMedia(media);
  post('player:ready');
  stale();
  assert.equal(ctx.mediaReady,true);
  assert.equal(listeners.size,1);
});

test('guest joins playing media, ignores older syncs and can recover blocked autoplay',()=>{
  const {ctx,post,commands,sent}=harness(false);
  let prompt;
  ctx.setPlaybackPrompt=value=>{prompt=value};
  const snapshot={room:ctx.room,mediaId:ctx.mediaId,version:4,time:88,playing:true};
  ctx.applySync(snapshot);
  post('player:ready');
  ctx.applySync({...snapshot,version:3,time:20,playing:false});
  assert.equal(commands.at(-1).type,'player:play');
  ctx.playbackTimer();
  assert.equal(commands.at(-2).type,'player:mute');
  ctx.playbackTimer();
  assert.equal(prompt,'start');
  ctx.commandPlayback(true,true);
  post('player:changeState',{state:'playing'});
  assert.equal(ctx.getPlaying(),true);
  assert.equal(prompt,'sound');
  assert(!sent.some(item=>item.name==='sync'));
});
