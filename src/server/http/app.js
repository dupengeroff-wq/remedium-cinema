import {parseMedia,validatedEmbed,reviewSource,unsupported,unavailable} from '../modules/playback/media.js';
import {privateGate} from './private.js';
import {mountControl} from '../modules/control/index.js';
import {mountAchievements} from '../modules/achievements/index.js';
import {query} from '../db/pool.js';
import {sameOrigin,apiErrors} from './helpers.js';
import {mountAuth} from '../modules/auth/index.js';
import {mountRecoveryRequest} from '../modules/recovery/routes.js';
import {mountPush} from '../modules/push/index.js';
import {mountProfiles} from '../modules/profiles/index.js';
import {mountNotifications} from '../modules/notifications/index.js';
import {mountMessages} from '../modules/messages/index.js';
import {mountAvatars} from '../modules/avatars/index.js';
import {mountRatings} from '../modules/ratings/index.js';
import {mountFilmCovers} from '../modules/covers/index.js';


export function registerHttp(app,io,express) {
app.use((_, res, next) => {
  res.set('X-Robots-Tag','noindex, nofollow, noarchive');
  res.set('Cache-Control','private, no-store');
  res.set('Cross-Origin-Resource-Policy','same-origin');
  res.set('Strict-Transport-Security','max-age=31536000');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Restrict document embedding and plugin objects without blocking the existing
  // inline UI or supported video frames. Full script CSP needs isolated browser QA.
  res.set('X-Frame-Options','DENY');
  res.set('Content-Security-Policy',"frame-ancestors 'none'; object-src 'none'; base-uri 'self'; frame-src 'self' https://vkvideo.ru/video_ext.php; media-src 'none'; form-action 'self'");
  next();
});
mountControl(app,io,express);
privateGate(app);
app.use('/api',(req,res,next)=>{
  res.set('Cache-Control','no-store');
  if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!sameOrigin(req)) {
    return res.status(403).json({error:'Открой сайт и повтори действие.'});
  }
  next();
});
app.use('/api',express.json({limit:'24kb'}));
mountAuth(app,session=>io.in('session:'+session).disconnectSockets(true));
mountRecoveryRequest(app,session=>io.in('session:'+session).disconnectSockets(true));
app.get('/vk-source.js',(_,res)=>res.type('js').send(
  'window.CinemaVK=Object.freeze({parse:'+parseMedia.toString()+',embed:'+validatedEmbed.toString()+',unsupported:'+JSON.stringify(unsupported)+',unavailable:'+JSON.stringify(unavailable)+'});'
));
app.post('/api/media/check',(req,res)=>{
  if(Array.isArray(req.body?.urls)){
    if(req.body.urls.length>100)return res.status(413).json({error:unsupported});
    const results=req.body.urls.map(url=>{
      const {media,error}=reviewSource(url);
      return media?{url:media.url}:{error};
    });
    return res.json({results});
  }
  const {media,error}=reviewSource(req.body?.url);
  if(error)return res.status(422).json({error});
  res.json({url:media.url});
});
mountProfiles(app,io);
mountAchievements(app,io);
mountMessages(app,io);
mountNotifications(app,io);
mountPush(app);
mountAvatars(app);
mountFilmCovers(app,io);
mountRatings(app,io);
app.use(apiErrors);
app.get('/health',(_,res)=>res.json({ok:true}));
app.get('/ready',async (_,res)=>{
  try { await query('SELECT 1'); res.json({ok:true}); }
  catch { res.status(503).json({ok:false}); }
});
}
