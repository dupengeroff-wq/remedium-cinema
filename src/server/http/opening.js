import {readFileSync} from 'node:fs';
import path from 'node:path';
import {publicDir} from '../paths.js';

const launcher='https://remedium-cinema-start.onrender.com';
const files=['index.html','start.css','scene.js','effects.js','layers.js','sky.js','wake.js','arrival.js','moon.webp'];

// Install only fixed public GETs. Identity checks and all API routes stay on the main origin.
export function mountOpening(app){
  for(const name of files){
    const file=path.join(publicDir,'opening',name);
    app.get('/opening/'+name,(req,res)=>{
      res.set('Cache-Control','public, max-age=0, must-revalidate');
      res.sendFile(file,{cacheControl:false});
    });
  }
  app.get('/opening/view.js',(_,res)=>{
    res.set('Cache-Control','public, max-age=0, must-revalidate').type('js').send(destinationScript);
  });
  app.get('/ready',(req,res,next)=>{
    res.vary('Origin');
    if(req.method==='GET' && req.get('Origin')===launcher){
      res.set('Access-Control-Allow-Origin',launcher);
    }
    next();
  });
}

// Keep the public first paint inside the installed worker, independently of Cache Storage.
// The image and scripts come from the same versioned entry as the static site.
export const homeDocument=readFileSync(path.join(publicDir,'opening','index.html'),'utf8')
  .replace('href="moon.webp"','href="/opening/moon.webp"');
export const workerSource="self.rcHome="+JSON.stringify(homeDocument)+";\n"+
  readFileSync(path.join(publicDir,'remedium-sw.js'),'utf8');

// Both destinations use the actual static scene, without the launcher's readiness probe.
// Fail the build/tests if a template marker drifts. Never copy a private page into rcHome.
function part(pattern){
  const found=homeDocument.match(pattern);
  if(!found)throw new Error('Rebuild the opening with scripts/build-opening.mjs');
  return found[1];
}
const style=part(/(<style id="rc-opening-style">[\s\S]*?<\/style>)/);
const launchColor=part(/<meta name="theme-color" content="(#[\da-f]{6})">/i);
const panel=part(/(<div id="rc-opening"[\s\S]*?<\/div>)<!-- end rc-opening -->/);
const scene=part(/<script id="rc-scene">([\s\S]*?)<\/script>/);
const finish=readFileSync(path.join(publicDir,'opening','finish.js'),'utf8');
// Start before render-blocking theme sheets can expose a raw, unshaded frame.
// The login document loads this same script with defer and a self-only CSP.
const destinationScript=`(()=>{
  const mount=()=>{
    ${finish}
    ${scene}
  };
  if(document.querySelector('#rc-opening .rc-beam'))return mount();
  const observer=new MutationObserver(()=>{
    if(!document.querySelector('#rc-opening .rc-beam'))return;
    observer.disconnect();
    mount();
  });
  observer.observe(document.documentElement,{subtree:true,childList:true});
})();`;
const art='<link data-rc-art rel="preload" as="image" href="/opening/moon.webp" fetchpriority="high">';

// This chooses presentation only. The private gate has already selected the document.
export function initialVisit(req){
  if(!['/','/index.html'].includes(req.path))return false;
  if(/^\/?(?:index\.html)?\?arrival=[123]$/.test(req.originalUrl))return true;
  const ref=req.get('Referer');
  if(ref){
    try{
      const from=new URL(ref);
      if(from.host.toLowerCase()===req.get('host')?.toLowerCase()){
        // Logging in reloads the home document. Links from other sections keep their original UI.
        return from.pathname+from.search===req.originalUrl;
      }
    }catch{return false}
  }
  // The installed worker can issue a same-origin request for a *new* window.
  // Internal links carry the source document under our strict-origin-when-cross-origin policy.
  return true;
}

export function withOpening(body,login=false){
  const color=body.match(/<meta name="theme-color" content="([^"]+)">/);
  const surface='<meta name="theme-color" content="'+launchColor+'" '+
    (color?'data-rc-original="'+color[1]+'"':'data-rc-added')+'>';
  // Give WebKit the complete standalone geometry before the first script or
  // stylesheet. Preserve the document's own viewport and keyboard settings.
  const geometry=body.match(/<meta name="(?:viewport|apple-mobile-web-app-capable|apple-mobile-web-app-status-bar-style)"[^>]*>/g);
  for(const tag of geometry)body=body.replace(tag,'');
  // Never downgrade an already decoded scene to the launcher's small placeholder
  // while CSS loads. Only use that placeholder behind the full image on a cache miss.
  // Login keeps its existing self-only policy for images and scripts.
  const markup=panel.replace(/src="(data:image\/webp;base64,[^"]+)"/,(_,mini)=>
    'src="/opening/moon.webp" fetchpriority="high"'+(login?'':' style="background-image:url('+mini+')"'));
  const js=login?'<script defer src="/opening/view.js"></script>':'<script>'+destinationScript+'</script>';
  // Preserve the shared auth and retry targets, but omit the old welcome on initial load.
  return body.replace(/(<div id="entry"[^>]*><div class="modal">)<div class="eyebrow">[^<]*<\/div><h2>.*?<\/h2>/,'$1')
    .replace('<html lang="ru"','<html lang="ru" data-rc-launch')
    .replace(/<meta name="theme-color" content="[^"]+">/,'')
    .replace(/<meta charset=[^>]+>/i,tag=>tag+'\n'+geometry.join('\n')+'\n'+surface+art+style+
      '<noscript><style>#rc-opening{display:none}</style></noscript>'+js)
    .replace(/<body[^>]*>/,tag=>tag+'\n'+markup);
}
export const loginOpening=withOpening(readFileSync(path.join(publicDir,'login.html'),'utf8'),true);
