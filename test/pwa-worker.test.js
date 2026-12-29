import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';

const entry=await readFile(new URL('../public/opening/index.html',import.meta.url),'utf8');
const source=await readFile(new URL('../public/remedium-sw.js',import.meta.url),'utf8');

function harness(){
  const handlers=new Map(),storage=new Map(),requests=[],opened=[],shown=[],badges=[];
  let skipped=0;
  const caches={
    async open(key){
      if(!storage.has(key))storage.set(key,new Map());
      const files=storage.get(key);
      return {put:(path,response)=>files.set(path,response),match:path=>files.get(path)};
    },
    keys:async()=>[...storage.keys()],
    delete:async key=>storage.delete(key)
  };
  const origin='https://cinema.fixture.invalid';
  let responseFor=async url=>{
    const types={png:'image/png',js:'application/javascript',webp:'image/webp',css:'text/css',html:'text/html'};
    const body=url.startsWith('/opening/')?await readFile(new URL('../public'+url,import.meta.url)):url;
    return new Response(body,{headers:{'Content-Type':types[url.split('.').at(-1)]}});
  };
  const self={rcHome:entry.replace('href="moon.webp"','href="/opening/moon.webp"'),location:{origin},skipWaiting:async()=>{skipped++;},addEventListener:(event,fn)=>handlers.set(event,fn),
    clients:{claim:async()=>{},matchAll:async()=>[],openWindow:async url=>opened.push(url)},
    registration:{showNotification:async(...value)=>shown.push(value)},
    navigator:{setAppBadge:async n=>badges.push(n),clearAppBadge:async()=>badges.push(0)}};
  runInNewContext(source,{self,caches,URL,Response,AbortSignal,AbortController,setTimeout,clearTimeout,fetch:async(url,options)=>{
    requests.push({url,options});return responseFor(url,options);
  }});
  function dispatch(type,fields={}){
    let result;
    handlers.get(type)({...fields,respondWith:p=>{result=p;},waitUntil:p=>{result=p;}});
    return result;
  }
  return {dispatch,storage,requests,opened,shown,badges,origin,get skipped(){return skipped;},respond(fn){responseFor=fn;}};
}

test('worker scope only caches public app assets and leaves API, private media and Socket.IO untouched',async()=>{
  const h=harness();
  await h.dispatch('install');
  assert.equal(h.skipped,1);
  const cache=h.storage.get('remedium-app-public-v5');
  assert.equal(cache.size,7);
  assert(h.requests.every(r=>r.options.credentials==='omit'&&r.options.redirect==='error'));
  h.storage.set('remedium-app-public-old',new Map());h.storage.set('other-site-cache',new Map());
  await h.dispatch('activate');
  assert.equal(h.storage.has('remedium-app-public-old'),false);
  assert.equal(h.storage.has('other-site-cache'),true);
  const event=(path,mode='cors',method='GET',headers={})=>({request:{url:new URL(path,h.origin),mode,method,
    headers:new Headers(headers)}});
  for(const path of ['/api/auth/me','/api/notifications','/socket.io/?transport=polling','/film.mp4','https://fixture.invalid/profile']){
    assert.equal(h.dispatch('fetch',event(path,'navigate')),undefined);
  }
  assert.equal(h.dispatch('fetch',event('/', 'navigate','POST')),undefined);
  assert.equal(h.dispatch('fetch',event('/assets/pwa/remedium-192-v1.png','cors','GET',{Range:'bytes=0-8'})),undefined);
  assert.equal(h.dispatch('fetch',event('/assets/pwa/remedium-192-v1.png?other=1')),undefined);
  assert.deepEqual([...cache.keys()].filter(k=>k.startsWith('/opening/')).sort(),
    ['index.html','moon.webp'].map(x=>'/opening/'+x));
  h.respond(()=>new Response('private',{headers:{'X-RC-Document':'1'}}));
  const warm=await h.dispatch('fetch',event('/','navigate'));
  assert.equal(await warm.text(),'private');
  assert.equal(h.requests.at(-1).options.referrer,'');
  h.respond(()=>new Response('provider',{headers:{'Content-Type':'text/html'}}));
  const internal=event('/','navigate');
  internal.request.referrer=h.origin+'/profile';
  assert.equal(await (await h.dispatch('fetch',internal)).text(),'provider');
  const shell=await h.dispatch('fetch',event('/','navigate'));
  const html=await shell.clone().text();
  assert.match(html,/href="\/opening\/moon.webp"/);
  assert.match(html,/aria-label="REMEDIUM CINEMA"/);
  assert.match(html,/data:image\/webp;base64/);
  assert.equal((html.match(/id="rc-sky"/g)||[]).length,1);
  assert.doesNotMatch(html,/privateLogin|cinemaContent/);
  const original=h.storage.get('remedium-app-public-v5');
  h.storage.delete('remedium-app-public-v5');
  h.respond(()=>{throw Error('offline')});
  const before=h.requests.length;
  assert.equal(await (await h.dispatch('fetch',event('/','navigate'))).text(),html);
  assert.equal(h.requests.length,before+1);
  h.storage.set('remedium-app-public-v5',original);
  assert.equal(cache.has('/'),false);
  assert.equal(cache.has('/?arrival=3'),false);
  h.respond(()=>new Response('from private gate',{headers:{'X-RC-Document':'1'}}));
  const arrival=await h.dispatch('fetch',event('/?arrival=3','navigate'));
  assert.equal(await arrival.text(),'from private gate');
  h.respond(()=>new Response('unavailable',{status:503,headers:{'X-RC-Document':'1'}}));
  assert.equal(await (await h.dispatch('fetch',event('/?arrival=3','navigate'))).text(),html);
  h.respond(()=>{throw Error('offline');});
  assert.equal(await (await h.dispatch('fetch',event('/?arrival=3','navigate'))).text(),html);
  const fallback=await h.dispatch('fetch',event('/?room=private&invite=private','navigate'));
  assert.equal(await fallback.text(),'/offline-v1.html');
  assert.equal(cache.size,7);
});

test('a stalled external start releases the cached public scene without waiting for headers',async()=>{
  const h=harness();
  h.respond((_,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(Error('timed out')));
  }));
  const request={url:h.origin+'/',mode:'navigate',method:'GET',headers:new Headers()};
  const response=await h.dispatch('fetch',{request});
  assert.match(await response.text(),/id="rc-opening"/);
  assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].options.signal.aborted,true);
});

test('worker verifies the current authenticated device before displaying or opening a push',async()=>{
  const h=harness();
  const id=randomUUID();
  const click={notification:{data:{id},close(){}}};
  const push={data:{json:()=>({id,title:'untrusted',path:'https://fixture.invalid/'})}};
  h.respond(()=>new Response(null,{status:401}));
  await h.dispatch('push',push);
  assert.equal(h.shown.length,0);
  await h.dispatch('notificationclick',click);
  assert.deepEqual(h.opened,[h.origin+'/']);
  assert(h.requests.every(r=>r.options.cache==='no-store'&&r.options.redirect==='error'));
  h.respond(()=>Response.json({show:true,title:'Новое сообщение',badge:4,path:'/messages/'+id}));
  await h.dispatch('push',push);
  assert.equal(h.shown[0][0],'RC');
  assert.equal(h.shown[0][1].body,'Новое сообщение');
  assert.deepEqual(h.badges,[4]);
  h.respond(()=>Response.json({show:true,title:'✨ Что нового · 1.0.0',body:'Новый уровень уюта.',badge:5,path:'/?updates=1'}));
  await h.dispatch('push',push);
  assert.equal(h.shown[1][0],'✨ Что нового · 1.0.0');
  assert.equal(h.shown[1][1].body,'Новый уровень уюта.');
  await h.dispatch('notificationclick',click);
  assert.equal(h.opened.at(-1),h.origin+'/?updates=1');
  h.respond(()=>Response.json({show:true,title:'Ева',body:'Привет!',compact:true,path:'/messages/'+id}));
  await h.dispatch('push',push);
  assert.equal(h.shown.at(-1)[0],'Ева');
  assert.equal(h.shown.at(-1)[1].body,'Привет!');
  h.respond(()=>Response.json({show:true,title:'Ева',body:'Привет!',compact:false,path:'/messages/'+id}));
  await h.dispatch('push',push);
  assert.equal(h.shown.at(-1)[0],'Ева');
  assert.equal(h.shown.at(-1)[1].body,'Привет!');
  h.respond(()=>Response.json({path:'/messages/'+id}));
  await h.dispatch('notificationclick',click);
  assert.equal(h.opened.at(-1),h.origin+'/messages/'+id);
  for(const path of ['//fixture.invalid/','/\\fixture.invalid','/api/auth/me','https://fixture.invalid/','/?room=secret']){
    h.respond(()=>Response.json({path}));
    await h.dispatch('notificationclick',click);
    assert.equal(h.opened.at(-1),h.origin+'/');
  }
});
