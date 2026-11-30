import {transaction} from '../../db/pool.js';
import {requireUser} from '../auth/index.js';
import {catalog} from './catalog.js';
export function mountAchievements(app){
 app.post('/api/profile/achievements',requireUser(async(req,res)=>{
  const id=req.user.id;
  let cards;
  try { cards=await transaction(async db=>{
   await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
   const {rows:[m]}=await db.query(`SELECT
    (SELECT count(DISTINCT w.movie_id) FROM watch_participants p JOIN watch_sessions w ON w.id=p.watch_session_id WHERE p.user_id=$1 AND p.credited_seconds>0) AS films,
    (SELECT count(*)*5 FROM watch_credits WHERE user_id=$1) AS seconds,
    (SELECT count(DISTINCT (to_timestamp(slot*5) AT TIME ZONE 'UTC')::date) FROM watch_credits WHERE user_id=$1) AS days,
    (SELECT count(DISTINCT watch_session_id) FROM watch_credits WHERE user_id=$1 AND extract(hour FROM to_timestamp(slot*5) AT TIME ZONE 'UTC')<6) AS night,
    (SELECT count(DISTINCT watch_session_id) FROM shared_watch_intervals WHERE $1 IN (user_a_id,user_b_id)) AS shared,
    (SELECT coalesce(max(seconds),0) FROM (SELECT count(*)*5 AS seconds FROM shared_watch_intervals WHERE $1 IN (user_a_id,user_b_id) GROUP BY CASE WHEN user_a_id=$1 THEN user_b_id ELSE user_a_id END) s) AS "pairSeconds",
    (SELECT count(*) FROM film_ratings WHERE user_id=$1 AND score IS NOT NULL) AS ratings,
    (SELECT count(*) FROM friendships WHERE $1 IN (user_a_id,user_b_id) AND status='accepted') AS friends`,[id]);
   const {rows:[schema]}=await db.query("SELECT to_regclass('user_achievements') IS NOT NULL AS available");
   if(!schema.available){
    const qualifies=c=>c.metric!=='all'&&c.metric!=='roulette'&&Number(m[c.metric])>=c.target;
    const count=catalog.slice(0,29).filter(qualifies).length;
    return catalog.map(c=>({...c,progress:c.metric==='roulette'?null:c.metric==='all'?count:Math.min(c.target,Number(m[c.metric])),earned:c.metric==='all'?count===29:qualifies(c),earnedAt:null}));
   }
   const read=async()=>new Map((await db.query('SELECT achievement_id,earned_at FROM user_achievements WHERE user_id=$1',[id])).rows.map(r=>[r.achievement_id,r.earned_at]));
   let earned=await read();
   const eligible=catalog.filter(c=>c.metric!=='all'&&c.metric!=='roulette'&&Number(m[c.metric])>=c.target&&!earned.has(c.id)).map(c=>c.id);
   if(eligible.length)await db.query('INSERT INTO user_achievements(user_id,achievement_id) SELECT $1,unnest($2::smallint[]) ON CONFLICT DO NOTHING',[id,eligible]);
   earned=await read();
   if(catalog.slice(0,29).every(c=>earned.has(c.id))){await db.query('INSERT INTO user_achievements(user_id,achievement_id) VALUES($1,30) ON CONFLICT DO NOTHING',[id]);earned=await read();}
   return catalog.map(c=>({...c,progress:c.metric==='roulette'?null:c.metric==='all'?catalog.slice(0,29).filter(x=>earned.has(x.id)).length:Math.min(c.target,Number(m[c.metric])),earned:earned.has(c.id),earnedAt:earned.get(c.id)||null}));
  });
  } catch (error) {
   console.warn('Achievements error:', error.code || error.name);
   return res.status(503).json({error: 'Коллекция временно недоступна.'});
  }
  res.json({cards});
 }));
}
