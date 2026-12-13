import {event as diagnostic} from '../control/diagnostics.js';
import {query,transaction} from '../../db/pool.js';
import {requireUser} from '../auth/index.js';
import catalog from './catalog.json' with {type:'json'};
import {verifyEndings} from './verification.js';
import {ensure,limiter,uuid} from '../../http/helpers.js';

import {collection,claimNotifications,acknowledgeNotifications,lockUser} from './store.js';
export {calculate,collection,claimNotifications,acknowledgeNotifications,BACKFILL_VERSION} from './store.js';
export {evaluate} from './evaluate.js';
const noticeRate=limiter(40,60000,req=>req.user.id);

export async function validatedZone(zone){
  if(typeof zone!=='string'||zone.length>80)return null;
  try{zone=new Intl.DateTimeFormat('en',{timeZone:zone}).resolvedOptions().timeZone;}
  catch{return null;}
  const result=await query('SELECT name FROM pg_timezone_names WHERE name=$1',[zone]);
  return result.rows[0]?.name??null;
}

export function mountAchievements(app,io){
  const respond=(req,res,result)=>{
    const {refreshed,...body}=result;
    if(refreshed)io?.to('user:'+req.user.id).emit('achievements-changed');
    res.json(body);
  };
  app.get('/api/achievements',requireUser(async(req,res)=>{
    respond(req,res,await transaction(db=>collection(db,req.user.id)));
  }));
  const validate=req=>{
    noticeRate(req);
    ensure(req.body?.accountId===req.user.id,409,'Аккаунт изменился. Обнови страницу.');
    ensure(uuid(req.body?.token),400,'Некорректный запрос.');
  };
  app.post('/api/achievements/notifications/prepare',requireUser(async(req,res)=>{
    validate(req);
    const result=await transaction(async db=>{
      const {refreshed}=await collection(db,req.user.id);
      const {rows:[row]}=await db.query('SELECT count(*) AS pending FROM user_achievements WHERE user_id=$1 AND notified_at IS NULL',[req.user.id]);
      return {accountId:req.user.id,pending:Number(row.pending),refreshed};
    });
    respond(req,res,result);
  }));
  app.post('/api/achievements/notifications/claim',requireUser(async(req,res)=>{
    validate(req);
    respond(req,res,await transaction(db=>claimNotifications(db,req.user.id,req.body.token)));
  }));
  app.post('/api/achievements/notifications/release',requireUser(async(req,res)=>{
    validate(req);
    await transaction(async db=>{await lockUser(db,req.user.id);await db.query('DELETE FROM achievement_notification_claims WHERE user_id=$1 AND token=$2',[req.user.id,req.body.token]);});
    res.json({accountId:req.user.id,ok:true});
  }));
  app.post('/api/achievements/notifications/ack',requireUser(async(req,res)=>{
    validate(req);
    const ids=req.body?.ids;
    ensure(Array.isArray(ids)&&ids.length>0&&ids.length<=catalog.length&&new Set(ids).size===ids.length&&
      ids.every(id=>typeof id==='string'&&catalog.some(card=>card.id===id)),400,'Некорректный список достижений.');
    const ok=await transaction(db=>acknowledgeNotifications(db,req.user.id,req.body.token,ids));
    ensure(ok,409,'Уведомление изменилось. Обнови список.');
    io?.to('user:'+req.user.id).emit('achievements-notified');
    res.json({accountId:req.user.id,ok:true});
  }));
}

export function startAwards(io){
  let running=false;
  async function drain(){
    if(running)return;
    running=true;
    try{
      await verifyEndings();
      const jobs=await query('SELECT user_id FROM achievement_jobs WHERE due_at<=now() ORDER BY due_at LIMIT 32');
      for(const {user_id:id} of jobs.rows){
        try{
          const result=await transaction(db=>collection(db,id));
          if(result.refreshed)io.to('user:'+id).emit('achievements-changed');
        }catch(error){
          console.warn('Achievement calculation:',error.code||error.name);
          await query("UPDATE achievement_jobs SET due_at=now()+interval '1 minute' WHERE user_id=$1",[id]);
        }
      }
    }catch(error){diagnostic('queue');}
    finally{running=false;}
  }
  const timer=setInterval(drain,10000);
  timer.unref();
  return ()=>clearInterval(timer);
}
