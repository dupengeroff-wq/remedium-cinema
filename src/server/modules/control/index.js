import {requireUser} from '../auth/index.js';
import {fileURLToPath} from 'node:url';
import {wrap,ensure} from '../../http/helpers.js';
import {guard,audit,failure} from './access.js';
import {publish,preview,save,targeted} from './announcements.js';
import {section} from './metrics.js';
import {visibility,setVisibility} from './visibility.js';
import {observe,event} from './diagnostics.js';
import {mountRecoveryControl} from '../recovery/routes.js';

export function mountControl(app,io,express){
  app.use(observe);
  io.engine?.on('connection_error',()=>event('socket'));
  io.on?.('connection',socket=>socket.on('disconnect',reason=>{
    if(['transport error','ping timeout'].includes(reason))event('socket');
  }));
  const paths=['/admin','/api/admin','/api/notifications/system'];
  app.use(paths,guard,express.json({limit:'5kb',inflate:false}));
  for(const [url,file] of [['/admin','index.html'],['/admin/control.js','control.js'],['/admin/control.css','control.css']]){
    app.get(url,wrap(async(req,res)=>{
      if(file==='index.html')await audit(req,'open');
      res.sendFile(fileURLToPath(new URL('./ui/'+file,import.meta.url)),{cacheControl:false,lastModified:false});
    }));
  }
  app.get('/api/admin/session',(req,res)=>res.json({expires:req.user.expires_at}));
  app.get('/api/section-visibility',requireUser(async(req,res)=>res.set('Cache-Control','no-store').json(await visibility())));
  app.get('/api/admin/section-visibility',wrap(async(req,res)=>res.json(await visibility())));
  app.post('/api/admin/section-visibility',wrap(async(req,res)=>res.json(await setVisibility(req,io))));
  mountRecoveryControl(app);
  app.get('/api/admin/:section',wrap(async(req,res)=>res.json(await section(req.params.section,req.query,io))));
  for(const [path,action] of [['/api/admin/drafts',save],['/api/admin/preview',preview],
    ['/api/admin/publish',publish],['/api/notifications/system',targeted]]){
    app.post(path,wrap(async(req,res)=>res.json(await action(req,io))));
  }
  app.use(paths,wrap(async()=>ensure(false,404,'Недоступно.')),failure);
}
