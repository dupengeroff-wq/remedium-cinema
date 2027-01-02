import {mountOpening,initialVisit,loginOpening} from './opening.js';
import path from 'node:path';
import {publicDir} from '../paths.js';
import {authFor} from '../modules/auth/index.js';
import {displayTheme} from '../modules/profiles/theme-contract.js';
import {wrap} from './helpers.js';

const resources=new Set(['/health','/ready','/account.js','/assets/auth/auth.css',
  '/assets/auth/moon.webp','/assets/auth/clouds.webp','/assets/auth/water.webp',
  '/manifest.webmanifest','/remedium-sw.js','/offline-v1.html','/api/auth/me']);
const auth=new Set(['login','recover','recovery-request','recovery-status','recovery-complete'].map(k=>'/api/auth/'+k));
const documentPath=/^\/(?:index\.html|invitation|achievements|friends|profile(?:\/[^/]+)?|messages(?:\/[^/]+)?)?\/?$/;
export function privateGate(app){
  mountOpening(app);
  app.get('/robots.txt',(_,res)=>res.type('text/plain').send('User-agent: *\nDisallow: /\n'));
  app.get('/sitemap.xml',(_,res)=>res.sendStatus(404));
  app.all('/api/auth/register',(_,res)=>res.status(403).json({error:'Регистрация закрыта.'}));
  app.use(wrap(async(req,res,next)=>{
    const read=['GET','HEAD'].includes(req.method);
    if(read&&documentPath.test(req.path))res.set('X-RC-Document','1');
    if(read&&(resources.has(req.path)||/^\/assets\/pwa\/remedium-[a-z0-9-]+\.png$/.test(req.path)))return next();
    if(req.method==='POST'&&auth.has(req.path))return next();
    const member=await authFor(req,{touch:false});
    if(!member){
      if(read&&documentPath.test(req.path)){
        res.set('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'");
        if(initialVisit(req))return res.type('html').send(loginOpening);
        return res.sendFile(path.join(publicDir,'login.html'),{cacheControl:false});
      }
      return res.status(401).json({error:'Войди в аккаунт.'});
    }
    // Only the private cinema document receives a theme from this session.
    // Social pages still resolve their own profile owner before revealing.
    if(read && (req.path==='/' || req.path==='/index.html'))
      res.locals.cinemaTheme=displayTheme(member.profile_theme);
    next();
  }));
}
