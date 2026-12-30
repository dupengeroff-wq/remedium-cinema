import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import express from 'express';
import {homeDocument,loginOpening,mountOpening} from '../src/server/http/opening.js';
import {registerPublicAssets} from '../src/server/http/public-assets.js';
import {browserThemeContract as themes} from '../src/server/modules/profiles/theme-contract.js';

const read=file=>readFile(new URL('../public/'+file,import.meta.url),'utf8');

function assertScene(html){
  for(const marker of ['id="rc-opening"','id="rc-sky"','class="rc-beam"','class="rc-brand"',
    'Добро пожаловать','во Вселенную <span>♡</span>','viewport-fit=cover','name="theme-color"'])
    assert.equal(html.split(marker).length,2,marker);
  assert.ok(html.includes('content="#090106"'));
  const head=html.slice(0,html.indexOf('<script'));
  for(const name of ['viewport','apple-mobile-web-app-capable','apple-mobile-web-app-status-bar-style','theme-color']){
    assert.equal(html.split('<meta name="'+name+'"').length,2,name);
    assert.ok(head.includes('<meta name="'+name+'"'),name+' before first script');
  }
  assert.ok(head.includes('content="black-translucent"'));
  assert.ok(!html.includes('aria-valuenow'));
}

test('the installed launch background and the first visible sky pixel use one colour',async()=>{
  const {background_color:edge}=JSON.parse(await read('manifest.webmanifest'));
  const css=await read('opening/start.css');
  assert.ok(css.includes('#rc-sky{position:absolute;inset:0;'));
  assert.ok(css.includes('linear-gradient(to bottom,'+edge+' 1px,'));
  assert.ok(!/#rc-sky\s*\{[^}]*(?:padding-top|margin-top|100dvh)/.test(css));
  for(const doc of [homeDocument,loginOpening]){
    assert.ok(doc.includes('<meta name="theme-color" content="'+edge+'"'));
    assert.ok(doc.includes('background:'+edge+';'));
  }
});

test('the public scene and the strict login document share one original artwork and logo',async()=>{
  for(const html of [homeDocument,loginOpening]){
    assertScene(html);
    assert.ok(!html.includes('id="cinemaContent"'));
    assert.ok(html.includes('href="/opening/moon.webp"'));
  }
  const scripts=[...homeDocument.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,2);
  for(const [,script] of scripts){
    const hash=createHash('sha256').update(script).digest('base64');
    assert.ok(homeDocument.includes("'sha256-"+hash+"'"));
  }
  assert.ok(!/<script(?![^>]* src=)|data:image/.test(loginOpening));
  assert.ok(loginOpening.includes('src="/opening/view.js"'));
  assert.ok(loginOpening.includes('id="privateLogin"'));
  assert.ok(!loginOpening.includes('/ready'));
});

test('own profile to Home reuses the launch scene, other internal routes keep their templates',async t=>{
  const app=express();
  mountOpening(app);
  let theme=themes.defaultTheme;
  app.use((req,res,next)=>{res.locals.cinemaTheme=theme;next()});
  registerPublicAssets(app,express);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const root='http://127.0.0.1:'+server.address().port;
  const get=async(path,from,encoding='gzip')=>{
    const headers={'Accept-Encoding':encoding};
    if(from)headers.Referer=root+from;
    const resp=await fetch(root+path,{headers});
    assert.equal(resp.status,200);
    if(!path.startsWith('/opening/'))assert.match(resp.headers.get('cache-control'),/no-store/);
    return resp.text();
  };
  const script=await get('/opening/view.js');
  assert.ok(script.includes(await read('opening/finish.js')));
  assert.ok(script.includes(await read('opening/sky.js')));
  assert.ok(!script.includes('/ready'));
  const original=await read('index.html');
  for(theme of Object.keys(themes.choices)){
    const attr=theme==='new-year-night'?'data-winter-theme':'data-site-theme="'+theme+'"';
    const internal=theme===themes.defaultTheme?original:original.replace('<html lang="ru"','<html lang="ru" '+attr);
    const fresh=await get('/');
    assertScene(fresh);
    assert.ok(fresh.includes('id="rc-mini" alt="" src="/opening/moon.webp"'));
    assert.ok(!fresh.includes('src="data:image'));
    assert.equal(fresh.split("fetch('/api/auth/me'").length,2);
    assert.ok(fresh.includes('id="entryStatus"')&&fresh.includes('id="accountEntry"'));
    assert.ok(!fresh.includes("fetch(origin+'/ready'"));
    if(theme!==themes.defaultTheme)assert.ok(fresh.includes(attr));
    assert.ok(await get('/?arrival=3','/','identity')===fresh);
    assert.ok(await get('/index.html')===fresh);
    assert.ok(await get('/?arrival=profile','/profile')===fresh,theme+' profile to Home');
    assert.ok(await get('/?arrival=profile','/profile/','identity')===fresh);
    // /#watchlist and other panel links arrive as / without their fragment.
    assert.ok(await get('/','/profile')===internal,theme+' panel from profile');
    assert.ok(await get('/?room=abc','/profile')===internal,theme+' room from profile');
    assert.ok(await get('/?updates=1','/profile')===internal,theme+' updates from profile');
    assert.ok(await get('/','/profile/other')===internal,theme+' another profile');
    assert.ok(await get('/','/friends')===internal,theme+' return from friends');
    assert.ok(await get('/?room=abc','/')===internal,theme+' switch rooms');
    assert.ok(await get('/','/messages','identity')===internal,theme+' return from messages');
  }
  const social=await read('social.html');
  for(const path of ['/friends','/messages','/profile','/achievements'])
    assert.ok(await get(path,'/')===social,path);
});

test('destination releases only after room and presentation, both event orders, no minimum motion delay',async()=>{
  const script=await read('opening/finish.js');
  for(const joinedFirst of [true,false]){
    let pending=true,released=0;
    const events={},window={},html={dataset:{rcLaunch:''},hasAttribute:()=>pending};
    const panel={dataset:{},append(){},dispatchEvent(e){if(e.type==='rc-release')released++},remove(){}};
    const document={
      documentElement:html,getElementById:id=>id==='rc-opening'?panel:null,
      querySelector:()=>null,createElement:()=>({replaceChildren(){}}),addEventListener(){}
    };
    runInNewContext(script,{window,document,AbortController,Event,addEventListener:(k,fn)=>{events[k]=fn},
      requestAnimationFrame:fn=>fn(),cancelAnimationFrame(){},matchMedia:()=>({matches:true,addEventListener(){}}),
      setTimeout(){},clearTimeout(){}});
    const ready=()=>{pending=false;events['cinema-presentation']()};
    const join=()=>window.CinemaOpening.joined();
    (joinedFirst?join:ready)();
    assert.equal(released,0);
    (joinedFirst?ready:join)();
    assert.equal(released,1);
    assert.ok(!('rcLaunch' in html.dataset));
    assert.equal(window.CinemaOpening,undefined);
    events.pagehide();
    assert.equal(released,1);
  }
});
