import {readFileSync} from 'node:fs';
import {query,transaction} from '../../db/pool.js';
import {requireUser} from '../auth/index.js';
import catalog from './catalog.json' with {type:'json'};
import {verifyEndings} from './verification.js';

const metricsSQL=readFileSync(new URL('./metrics.sql',import.meta.url),'utf8');
const basic=catalog.filter(item=>item.metric!=='otherAwards');

export function evaluate(metrics,owned){
  const grants=new Set(owned);
  for(const item of basic){
    if(Number(metrics[item.metric])>=item.target)grants.add(item.id);
  }
  const otherAwards=basic.filter(item=>grants.has(item.id)).length;
  return catalog.map(item=>{
    const current=item.metric==='otherAwards'?otherAwards:Number(metrics[item.metric]??0);
    if(!Number.isSafeInteger(current)||current<0)throw Error('Invalid achievement metric');
    const earned=grants.has(item.id)||current>=item.target;
    return {...item,current,earned,progress:earned?item.target:current};
  });
}

export async function calculate(db,id,consume=false){
  // Serialize grants across the worker, backfill and independent HTTP sessions.
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1842))',[id]);
  if(consume)await db.query('DELETE FROM achievement_jobs WHERE user_id=$1',[id]);
  const {rows:[metrics]}=await db.query(metricsSQL,[id]);
  const old=await db.query('SELECT achievement_id,earned_at FROM user_achievements WHERE user_id=$1',[id]);
  const dates=new Map(old.rows.map(row=>[row.achievement_id,row.earned_at]));
  const items=evaluate(metrics,dates.keys());
  const fresh=items.filter(item=>item.earned&&!dates.has(item.id)).map(item=>item.id);
  if(fresh.length){
    const result=await db.query(`INSERT INTO user_achievements(user_id,achievement_id)
      SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING RETURNING achievement_id,earned_at`,[id,fresh]);
    for(const row of result.rows)dates.set(row.achievement_id,row.earned_at);
  }
  return {accountId:id,items:items.map(item=>({...item,earnedAt:dates.get(item.id)??null}))};
}

export async function validatedZone(zone){
  if(typeof zone!=='string'||zone.length>80)return null;
  try{zone=new Intl.DateTimeFormat('en',{timeZone:zone}).resolvedOptions().timeZone;}
  catch{return null;}
  const result=await query('SELECT name FROM pg_timezone_names WHERE name=$1',[zone]);
  return result.rows[0]?.name??null;
}

export function mountAchievements(app){
  app.get('/api/achievements',requireUser(async(req,res)=>{
    res.json(await transaction(db=>calculate(db,req.user.id)));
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
          await transaction(db=>calculate(db,id,true));
          io.to('user:'+id).emit('achievements-changed');
        }catch(error){
          console.warn('Achievement calculation:',error.code||error.name);
          await query("UPDATE achievement_jobs SET due_at=now()+interval '1 minute' WHERE user_id=$1",[id]);
        }
      }
    }catch(error){console.warn('Achievement queue:',error.code||error.name);}
    finally{running=false;}
  }
  const timer=setInterval(drain,10000);
  timer.unref();
  return ()=>clearInterval(timer);
}
