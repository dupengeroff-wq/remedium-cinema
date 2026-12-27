import {readFileSync} from 'node:fs';
import catalog from './catalog.json' with {type:'json'};
import {evaluate} from './evaluate.js';

export const BACKFILL_VERSION=1;
export const lockUser=(db,id)=>db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1842))',[id]);
const metricsSQL=readFileSync(new URL('./metrics.sql',import.meta.url),'utf8');

export async function calculate(db,id,consume=false){
  // Serialize grants across the worker, backfill and independent HTTP sessions.
  await lockUser(db,id);
  if(consume)await db.query('DELETE FROM achievement_jobs WHERE user_id=$1',[id]);
  const {rows:[metrics]}=await db.query(metricsSQL,[id]);
  // Historical personal totals from the reviewed private transition only.
  // Read the same fixed contribution each time, never add it to a prior total.
  const {rows:[saved]}=await db.query("SELECT metrics->'retained' AS carry FROM achievement_progress_snapshots WHERE user_id=$1",[id]);
  if(saved?.carry!=null){
    const carry=saved.carry;
    if(!carry||typeof carry!=='object'||Array.isArray(carry))throw Error('Invalid historical totals');
    for(const [key,value] of Object.entries(carry)){
      if(!['seconds','messages','friends'].includes(key)||!Number.isSafeInteger(value)||value<0)
        throw Error('Invalid historical total');
      metrics[key]=String(Number(metrics[key]??0)+value);
    }
    metrics.retained=carry;
  }
  const old=await db.query('SELECT achievement_id,earned_at FROM user_achievements WHERE user_id=$1',[id]);
  const dates=new Map(old.rows.map(row=>[row.achievement_id,row.earned_at]));
  const items=evaluate(metrics,dates.keys());
  const fresh=items.filter(item=>item.earned&&!dates.has(item.id)).map(item=>item.id);
  if(fresh.length){
    const result=await db.query(`INSERT INTO user_achievements(user_id,achievement_id)
      SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING RETURNING achievement_id,earned_at`,[id,fresh]);
    for(const row of result.rows)dates.set(row.achievement_id,row.earned_at);
  }
  await db.query(`INSERT INTO achievement_progress_snapshots(user_id,version,metrics)
    VALUES($1,$2,$3::jsonb) ON CONFLICT(user_id) DO UPDATE SET version=excluded.version,
      metrics=excluded.metrics,calculated_at=now()`,[id,BACKFILL_VERSION,JSON.stringify(metrics)]);
  return {accountId:id,items:items.map(item=>({...item,earnedAt:dates.get(item.id)??null}))};
}

// The worker still calculates fresh evidence. Ordinary page reads reuse its durable snapshot.
// First authenticated use backfills once for this schema version, even outside the room.
export async function collection(db,id){
  await lockUser(db,id);
  const {rows:[saved]}=await db.query('SELECT version,metrics FROM achievement_progress_snapshots WHERE user_id=$1',[id]);
  const due=await db.query('SELECT 1 FROM achievement_jobs WHERE user_id=$1 AND due_at<=now()',[id]);
  if(!saved||saved.version!==BACKFILL_VERSION||due.rows.length){
    const result=await calculate(db,id,true);
    return {...result,refreshed:true};
  }
  const {rows}=await db.query('SELECT achievement_id,earned_at FROM user_achievements WHERE user_id=$1',[id]);
  const dates=new Map(rows.map(row=>[row.achievement_id,row.earned_at]));
  return {accountId:id,items:evaluate(saved.metrics,dates.keys()).map(item=>({...item,earnedAt:dates.get(item.id)??null}))};
}

export async function claimNotifications(db,id,token){
  await lockUser(db,id);
  // Ensure historical grants exist before reading unconfirmed awards.
  const {refreshed}=await collection(db,id);
  const {rows:[lease]}=await db.query(`SELECT token,achievement_ids FROM achievement_notification_claims
    WHERE user_id=$1 AND expires_at>now()`,[id]);
  if(lease&&lease.token!==token)return {accountId:id,busy:true,items:[],refreshed};
  const {rows}=await db.query(`SELECT achievement_id,earned_at FROM user_achievements
    WHERE user_id=$1 AND notified_at IS NULL`,[id]);
  const dates=new Map(rows.map(row=>[row.achievement_id,row.earned_at]));
  const items=catalog.filter(card=>dates.has(card.id)&&(!lease||lease.achievement_ids.includes(card.id)))
    .map(card=>({id:card.id,title:card.title,rarity:card.rarity,frontImage:card.frontImage,
      frontOriginal:card.frontOriginal,earnedAt:dates.get(card.id)}));
  if(!items.length){
    await db.query('DELETE FROM achievement_notification_claims WHERE user_id=$1',[id]);
    return {accountId:id,busy:false,items:[],refreshed};
  }
  await db.query(`INSERT INTO achievement_notification_claims(user_id,token,achievement_ids,expires_at)
    VALUES($1,$2,$3,now()+interval '2 minutes') ON CONFLICT(user_id) DO UPDATE SET
    token=excluded.token,achievement_ids=excluded.achievement_ids,expires_at=excluded.expires_at`,[id,token,items.map(item=>item.id)]);
  return {accountId:id,busy:false,items,refreshed};
}

export async function acknowledgeNotifications(db,id,token,ids){
  if(!Array.isArray(ids)||!ids.length||ids.length>catalog.length||new Set(ids).size!==ids.length||!ids.every(key=>catalog.some(card=>card.id===key)))return false;
  await lockUser(db,id);
  const {rows:[lease]}=await db.query('SELECT token,achievement_ids FROM achievement_notification_claims WHERE user_id=$1',[id]);
  // Repeated acknowledgement after a lost response must also succeed, but never
  // acknowledge arbitrary or newly earned awards outside the displayed claim.
  if(lease?.token!==token){
    const {rows}=await db.query(`SELECT achievement_id FROM user_achievements
      WHERE user_id=$1 AND notified_at IS NOT NULL AND achievement_id=ANY($2::text[])`,[id,ids]);
    return rows.length===ids.length;
  }
  if(ids.length!==lease.achievement_ids.length||!ids.every(key=>lease.achievement_ids.includes(key)))return false;
  await db.query(`UPDATE user_achievements SET notified_at=coalesce(notified_at,clock_timestamp())
    WHERE user_id=$1 AND achievement_id=ANY($2::text[])`,[id,ids]);
  await db.query('DELETE FROM achievement_notification_claims WHERE user_id=$1 AND token=$2',[id,token]);
  return true;
}
