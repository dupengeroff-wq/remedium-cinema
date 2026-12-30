import {workerSource,initialVisit,withOpening} from './opening.js';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {publicDir} from '../paths.js';
import {catalogPosters} from '../modules/watch/media.js';
import {browserThemeContract} from '../modules/profiles/theme-contract.js';
import {createPublicTextStore} from './public-text.js';

const publicFiles = Object.freeze({
  "achievements.js": "js/social/achievements.js",
  "achievements.css": "css/pages/achievements.css",
  "pwa.js": "js/core/pwa.js",
  "pwa.css": "css/pages/pwa.css",
  "account.js": "js/core/account.js",
  "notifications.js": "js/core/notifications.js",
  "notifications.css": "css/pages/notifications.css",
  "navigation.js": "js/core/navigation.js",
  "cinema-ui.js": "js/cinema/cinema-ui.js",
  "app.js": "js/cinema/app.js",
  "social.js": "js/social/social.js",
  "player.css": "css/pages/player.css",
  "watchlist.css": "css/pages/watchlist.css",
  "social.css": "css/pages/social.css",
  "profile-themes.css": "css/themes/profile-themes.css",
  "cinema-moon.webp": "assets/profile-themes/cinema-moon.webp",
  "reconnect.js": "js/core/reconnect.js"
});

const appearanceText = Object.freeze([
  'achievement-notice.css','achievement-notice.js','directory.css','appearance.js','stage7-viewport.js','site.css','approved-tokens.css','approved-layout.css',
  'default.css','zero-two.css','coraline.css','appearance-gate.css','stage6-motion.css','stage7-responsive.css','stage8-ratings.css'
]);
const catalogBody='const LOCAL_POSTERS = Object.freeze('+JSON.stringify(catalogPosters)+');';
const themeBody='window.CinemaThemeContract = '+JSON.stringify(browserThemeContract)+';';
export function publicTextInputs(){
  const files=[
    {key:'index.html',file:path.join(publicDir,'index.html')},
    {key:'social.html',file:path.join(publicDir,'social.html')},
    ...Object.entries(publicFiles).filter(([alias])=>/\.(js|css)$/.test(alias)).map(([key,file])=>({key,file:path.join(publicDir,file)})),
    ...appearanceText.map(file=>({key:'appearance:'+file,file:path.join(publicDir,'assets','profile-themes',file)})),
    {key:'auth.css',file:path.join(publicDir,'assets','auth','auth.css')}
  ];
  return {files,virtual:[{key:'catalog-posters.js',body:catalogBody,type:'js'},{key:'theme-contract.js',body:themeBody,type:'js'}]};
}
export function registerPublicAssets(app,express) {
// Precompress the finite set of static theme variants, without user data.
// The selected document remains private and is never stored by the client.
const cinemaDocument=readFileSync(path.join(publicDir,'index.html'),'utf8');
const inputs=publicTextInputs();
const themedDocuments=new Map();
for(const theme of Object.keys(browserThemeContract.choices)){
  if(theme===browserThemeContract.defaultTheme)continue;
  const attribute=theme==='new-year-night'?'data-winter-theme':'data-site-theme="'+theme+'"';
  const body=cinemaDocument.replace('<html lang="ru"', '<html lang="ru" '+attribute);
  const key='cinema:'+theme;
  inputs.virtual.push({key,body,type:'html'});
  themedDocuments.set(theme,{key,body});
}
const firstVisits=new Map();
for(const theme of Object.keys(browserThemeContract.choices)){
  const body=withOpening(themedDocuments.get(theme)?.body||cinemaDocument);
  const key='opening:'+theme;
  inputs.virtual.push({key,body,type:'html'});
  firstVisits.set(theme,{key,body});
}
const compressed=createPublicTextStore(inputs);
app.get(['/achievements','/profile','/profile/:id','/friends','/messages','/messages/:id'],(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!compressed.send('social.html',req,res))res.sendFile(path.join(publicDir,'social.html'));
});
app.get(['/', '/index.html'], (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const theme=res.locals.cinemaTheme;
  const showOpening=req.originalUrl==='/?arrival=profile'||initialVisit(req);
  const variant=showOpening?firstVisits.get(theme||browserThemeContract.defaultTheme):themedDocuments.get(theme);
  if(variant){
    if(theme==='zero-two')res.set('Link','</assets/profile-themes/zero-two-original.jpeg>; rel=preload; as=image; fetchpriority=high');
    if(!compressed.send(variant.key,req,res))res.type('html').send(variant.body);
    return;
  }
  if(!compressed.send('index.html',req,res))res.sendFile(path.join(publicDir, 'index.html'));
});
app.get('/manifest.webmanifest',(_,res)=>{
  res.type('application/manifest+json').set('Cache-Control','no-cache');
  res.sendFile(path.join(publicDir,'manifest.webmanifest'));
});
app.get('/remedium-sw.js',(_,res)=>{
  res.type('js').set({'Cache-Control':'no-cache','Service-Worker-Allowed':'/',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'"});
  res.send(workerSource);
});
app.get('/offline-v1.html',(_,res)=>{
  res.set('Cache-Control','public, max-age=31536000, immutable');
  res.sendFile(path.join(publicDir,'offline-v1.html'));
});
app.use('/assets/pwa',express.static(path.join(publicDir,'assets','pwa'),{
  index:false,dotfiles:'deny',maxAge:'1y',immutable:true,redirect:false
}));
app.get('/catalog-posters.js',(req,res)=>{
  res.type('js').set('Cache-Control','no-cache');
  if(!compressed.send('catalog-posters.js',req,res))res.send(catalogBody);
});
app.get('/theme-contract.js',(req,res)=>{
  res.type('js').set('Cache-Control','no-cache');
  if(!compressed.send('theme-contract.js',req,res))res.send(themeBody);
});
for (const asset of ['achievements.js','achievements.css','reconnect.js','app.js','cinema-ui.js','player.css','watchlist.css','social.js','social.css','pwa.js','pwa.css','account.js','navigation.js','notifications.js','notifications.css',
                     'cinema-moon.webp','profile-themes.css','profile-theme-kitty.webp','profile-theme-clouds.webp']) {
  app.get('/' + asset, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if(!compressed.send(asset,req,res))res.sendFile(path.join(publicDir, publicFiles[asset] || asset));
  });
}
// Compress only known textual assets; fallback to the existing static handler.
app.get('/assets/profile-themes/:file',(req,res,next)=>{
  if(!appearanceText.includes(req.params.file))return next();
  res.set('Cache-Control','private, no-store');
  if(!compressed.send('appearance:'+req.params.file,req,res))return next();
});
app.get('/assets/auth/auth.css',(req,res,next)=>{
  res.set('Cache-Control','public, max-age=0');
  if(!compressed.send('auth.css',req,res))return next();
});
// Some existing checkouts have four leading spaces in the auth directory name.
for (const directory of ['auth', '    auth']) {
  app.use('/assets/auth', express.static(path.join(publicDir, 'assets', directory), {
    index: false, dotfiles: 'deny', maxAge: 0
  }));
}
app.use('/assets/profile-themes',express.static(path.join(publicDir,'assets','profile-themes'),{
  index:false,dotfiles:'deny',maxAge:'1d'
}));
app.use('/assets/achievements',express.static(path.join(publicDir,'assets','achievements'),{
  index:false,dotfiles:'deny',maxAge:'30d',immutable:true
}));
app.use('/assets/profile-badges',express.static(path.join(publicDir,'assets','profile-badges'),{index:false,dotfiles:'deny',maxAge:0}));
app.get('/posters/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!/^[a-z0-9][a-z0-9-]*\.webp$/i.test(filename)) return res.sendStatus(404);
  res.sendFile(path.join(publicDir, 'posters', filename), {maxAge: '1d'}, error => {
    if (error && !res.headersSent) res.sendStatus(error.status === 404 ? 404 : 500);
  });
});

// Only missing document navigations get the site error screen.
app.get('*', (req, res, next) => {
  const dest=req.get('Sec-Fetch-Dest');
  const ext=path.extname(req.path).toLowerCase();
  if (req.xhr || (dest && dest!=='document') ||
      /^\/(?:api|admin|assets|posters|socket\.io)(?:\/|$)/i.test(req.path) ||
      (ext && ext!=='.html') ||
      !/(?:^|,)\s*text\/html\s*(?:[,;]|$)/i.test(req.get('Accept') || '') ||
      !req.accepts('html')) return next();
  res.status(404).set('Cache-Control','no-store');
  res.sendFile(path.join(publicDir,'not-found.html'));
});

}
