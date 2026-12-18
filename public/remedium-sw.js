'use strict';

const prefix='remedium-app-public-';
const cacheName=prefix+'v1';
const offline='/offline-v1.html';
const icon='/assets/pwa/remedium-192-v1.png';
const publicAssets=new Set([offline,icon,'/assets/pwa/remedium-512-v1.png',
  '/assets/pwa/remedium-touch-v1.png','/assets/pwa/remedium-maskable-v1.png']);
const uuid='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const deliveryId=new RegExp('^'+uuid+'$','i');
const appPath=new RegExp('^/(?:index\\.html|friends|achievements|profile(?:/'+uuid+')?|messages(?:/'+uuid+')?)?$','i');

self.addEventListener('install',event=>{
  // This worker only caches public static assets; activate after those are ready.
  event.waitUntil((async()=>{
    const entries=await Promise.all([...publicAssets].map(async path=>{
      const response=await fetch(path,{credentials:'omit',cache:'reload',redirect:'error'});
      const mime=path===offline?'text/html':'image/png';
      if(!response.ok||!response.headers.get('Content-Type')?.startsWith(mime))throw new Error('Public app asset unavailable');
      return [path,response];
    }));
    const cache=await caches.open(cacheName);
    await Promise.all(entries.map(([path,response])=>cache.put(path,response)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch',event=>{
  const {request}=event;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||request.method!=='GET'||request.headers.has('Range'))return;
  if(!url.search&&publicAssets.has(url.pathname)){
    event.respondWith(caches.open(cacheName).then(async cache=>
      await cache.match(url.pathname)||fetch(request)));
    return;
  }
  if(request.mode!=='navigate'||!appPath.test(url.pathname))return;
  event.respondWith(fetch(request).catch(async()=>{
    const fallback=await (await caches.open(cacheName)).match(offline);
    return fallback||new Response('Нет подключения. Повтори попытку после восстановления сети.',
      {status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
  }));
});

async function lookup(id) {
  if(typeof id!=='string'||!deliveryId.test(id))return null;
  try{
    const response=await fetch('/api/push/deliver/'+id,{credentials:'same-origin',cache:'no-store',
      redirect:'error',signal:AbortSignal.timeout(7000)});
    return response.ok?await response.json():null;
  }catch{return null;}
}

function destination(value) {
  if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//'))return '/';
  let url;
  try{url=new URL(value,self.location.origin);}catch{return '/';}
  if(url.origin!==self.location.origin||url.hash||!appPath.test(url.pathname))return '/';
  if(url.search&&!(url.pathname==='/friends'&&url.search==='?tab=requests')&&
    !(url.pathname==='/'&&['?notifications=1','?updates=1'].includes(url.search)))return '/';
  return url.pathname+url.search;
}

self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    let id;
    try{id=event.data?.json()?.id;}catch{return;}
    const delivery=await lookup(id);
    if(!delivery?.show)return;
    const tag=typeof delivery.tag==='string'&&/^[\w-]{32}$/.test(delivery.tag)?delivery.tag:id;
    // Older servers return one text field; the new server returns a verified title and body.
    const modern=typeof delivery.body==='string'&&typeof delivery.title==='string';
    const options={body:modern?delivery.body:delivery.title,icon,badge:icon,tag:'rc-app-'+tag,data:{id}};
    const title=modern?delivery.title:'REMEDIUM CINEMA';
    // Opt-in experiment: test the OS template for an empty title; preserve both text fields.
    if(modern&&delivery.compact===true){
      try{await self.registration.showNotification('',{...options,body:title+'\n'+options.body});}
      catch{await self.registration.showNotification(title,options);}
    }else await self.registration.showNotification(title,options);
    try {
      if(Number.isSafeInteger(delivery.badge)&&delivery.badge>0)await self.navigator.setAppBadge?.(delivery.badge);
      else await self.navigator.clearAppBadge?.();
    }catch{}
  })());
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const delivery=await lookup(event.notification.data?.id);
    const target=new URL(destination(delivery?.path),self.location.origin).href;
    for(const page of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
      if(page.url===target&&page.focus)return page.focus();
    }
    await self.clients.openWindow(target);
  })());
});
