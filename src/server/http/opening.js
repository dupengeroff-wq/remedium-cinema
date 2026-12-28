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
