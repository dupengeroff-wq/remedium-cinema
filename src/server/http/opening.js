import {readFileSync} from 'node:fs';
import path from 'node:path';
import {publicDir} from '../paths.js';

const launcher='https://remedium-cinema-start.onrender.com';
const files=['index.html','start.css','scene.js','effects.js','sky.js','wake.js','arrival.js','moon.webp'];

// Install only fixed public GETs. Identity checks and all API routes stay on the main origin.
export function mountOpening(app){
  for(const name of files){
    const file=path.join(publicDir,'opening',name);
    app.get('/opening/'+name,(req,res)=>{
      res.set('Cache-Control','public, max-age=0, must-revalidate');
      res.sendFile(file,{cacheControl:false});
    });
  }
  app.get('/ready',(req,res,next)=>{
    res.vary('Origin');
    if(req.method==='GET' && req.get('Origin')===launcher){
      res.set('Access-Control-Allow-Origin',launcher);
    }
    next();
  });
}

const css=readFileSync(path.join(publicDir,'opening','start.css'),'utf8').replace('url(moon.webp)','url(/opening/moon.webp)');
const header=`
<link rel="preload" href="/opening/moon.webp" as="image" fetchpriority="high">
<style id="rc-first-paint">
html:has(#rc-sky){background:#19040f!important;overflow:hidden!important}
body:has(#rc-sky) .appearance-gate{visibility:hidden!important}
${css}
</style>
<script defer src="/opening/scene.js"></script>
<script defer src="/opening/effects.js"></script>
<script defer src="/opening/sky.js"></script>
<script defer src="/opening/arrival.js"></script>`;
function shell(file){
  return readFileSync(path.join(publicDir,file),'utf8')
    .replace(/<meta charset="utf-8">/i,tag=>tag+header)
    .replace(/<body[^>]*>/i,tag=>tag+'<div id="rc-sky" aria-hidden="true"></div>');
}
const login=shell('login.html'),cinema=shell('index.html');

// The caller has already selected the permitted document. Never choose by query string.
export function sendArrival(req,res,member){
  if(req.originalUrl!=='/?arrival=1')return false;
  res.set('Cache-Control','private, no-store').type('html').send(member?cinema:login);
  return true;
}
