import {query} from '../../db/pool.js';
import {migrationFiles} from '../../db/migrations.js';
import {ensure} from '../../http/helpers.js';
import {activeDevices} from './announcements.js';
import {performanceData,diagnosticRows} from './diagnostics.js';
import {deployed,releases} from './external.js';
import {pushConfiguration} from '../push/transport.js';
import {displayTheme,themeChoices} from '../profiles/theme-contract.js';

const cache=new Map();
function cached(key,ms,load){
  const last=cache.get(key);
  if(last?.until>Date.now())return last.value;
  const value=load().catch(error=>{cache.delete(key);throw error;});
  cache.set(key,{until:Date.now()+ms,value});
  return value;
}
const one=async(...args)=>(await query(...args)).rows[0];
function page(params){
  const value=params.page??'0';
  ensure(typeof value==='string'&&/^\d{1,5}$/.test(value),400,'Проверь страницу.');
  return Number(value)*20;
}
function period(params){
  const days=params.days??'7';
  ensure(['1','7','30'].includes(days),400,'Выбери период.');
  return Number(days);
}
function search(params){
  const q=params.q??'';
  ensure(typeof q==='string'&&q.length<=64&&!q.includes('\0'),400,'Проверь поиск.');
  return q.trim();
}
function list(rows){return {items:rows.slice(0,20),more:rows.length>20};}
const totals=()=>cached('totals',30000,()=>one(`WITH devices AS (${activeDevices})
  SELECT now() AS sampled,(SELECT count(*) FROM users) AS users,
    (SELECT coalesce(sum(CASE WHEN EXISTS (
      SELECT 1 FROM watch_credits c WHERE c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id
    ) THEN (SELECT count(*)*5 FROM watch_credits c WHERE c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id)
      ELSE p.credited_seconds END),0) FROM watch_participants p) AS seconds,
    (SELECT count(*) FROM watch_sessions) AS sessions,
    (SELECT count(*) FROM user_achievements) AS awards,
    (SELECT count(*) FROM notifications) AS notifications,
    (SELECT count(*) FROM direct_messages) AS messages,
    (SELECT count(*) FROM friendships WHERE status='accepted') AS friends,
    (SELECT count(*) FROM devices) AS devices,(SELECT count(DISTINCT user_id) FROM devices) AS subscribers,
    (SELECT count(*) FROM push_deliveries WHERE finished_at IS NULL) AS pending,
    (SELECT count(*) FROM push_deliveries WHERE finished_at IS NULL AND expires_at<now()) AS overdue,
    (SELECT count(*) FROM push_deliveries WHERE outcome='failed' AND finished_at>now()-interval '24 hours') AS failed`));
async function schema(){
  const {rows}=await query('SELECT name,applied_at FROM schema_migrations ORDER BY name');
  const migrations=[...new Set([...migrationFiles,...rows.map(r=>r.name)])].sort().map(name=>({
    name,expected:migrationFiles.includes(name),applied:rows.find(r=>r.name===name)?.applied_at||null
  }));
  const probe=await one(`SELECT
    (SELECT count(*)=9 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled IN ('O','A')
    AND tgname IN ('notify_friendship_event','notify_direct_message','notify_dialog_read','notify_achievement_award','enqueue_notification_push','deactivate_revoked_push','control_keep_audit','control_delivery_policy','control_delivery_result')) AS triggers,
    to_regprocedure('record_notification(uuid,uuid,text,text,text,timestamp with time zone,uuid,bigint,jsonb)') IS NOT NULL AS recorder`);
  return {migrations,compatible:migrations.every(m=>m.expected&&m.applied)&&probe.triggers&&probe.recorder};
}
async function overview(io){
  const start=performance.now();
  await query('SELECT 1');
  const latency=Math.round(performance.now()-start);
  const [stats,db]=await Promise.all([totals(),cached('schema',60000,schema)]);
  return {...stats,...performanceData(io),latencyDb:latency,compatible:db.compatible,
    deployed:deployed(),push:Boolean(pushConfiguration()),checked:new Date()};
}
async function users(params){
  const days=period(params),sort=params.sort??'number';
  const order={number:'u.public_id',name:'u.nickname,u.public_id',recent:'u.created_at DESC,u.public_id'};
  ensure(typeof sort==='string'&&Object.hasOwn(order,sort),400,'Выбери сортировку.');
  const {rows}=await query(`SELECT nickname,public_id,role,created_at,profile_theme,
    CASE WHEN avatar_key IS NOT NULL THEN '/api/avatars/'||id END AS avatar
    FROM users u WHERE strpos(lower(nickname),lower($1))>0 OR lpad(public_id::text,greatest(3,length(public_id::text)), '0')=$1
      OR public_id::text=$1 ORDER BY ${order[sort]} LIMIT 21 OFFSET $2`,[search(params),page(params)]);
  const stats=await cached('users'+days,30000,async()=>{
    const counts=await one(`SELECT count(*) FILTER(WHERE created_at>now()-$1::int*interval '1 day') AS registrations,
      count(*) FILTER(WHERE welcome_last_active_at>now()-$1::int*interval '1 day') AS active FROM users`,[days]);
    const themes=Object.fromEntries(Object.values(themeChoices).map(v=>[v,0]));
    for(const r of (await query('SELECT profile_theme,count(*)::int AS total FROM users GROUP BY profile_theme')).rows)
      themes[themeChoices[displayTheme(r.profile_theme)]]+=r.total;
    return {...counts,themes};
  });
  return {...stats,...list(rows.map(({profile_theme,...r})=>({...r,theme:themeChoices[displayTheme(profile_theme)]})))};
}
export async function section(name,params,io){
  switch(name){
    case 'overview':return overview(io);
    case 'users':return users(params);
    case 'database':return {...await cached('schema',60000,schema),...await cached('size',60000,()=>one(`SELECT
      pg_database_size(current_database()) AS bytes,pg_stat_get_db_numbackends(oid) AS connections
      FROM pg_database WHERE datname=current_database()`).catch(()=>({})))};
    case 'backups':return await one('SELECT checked_at,window_seconds,earliest_at,anchor_kind,anchor_at,anchor_until,backup_at,bytes,verified_at,restored_at,status FROM control_recovery ORDER BY checked_at DESC LIMIT 1')||{};
    case 'updates':return cached('updates',300000,releases);
    case 'security':return one(`SELECT count(*) FILTER(WHERE result='denied') AS denials,
      count(*) FILTER(WHERE action='verify' AND result='ok') AS confirmations FROM control_audit
      WHERE happened_at>now()-interval '1 day'`);
    case 'errors':{
      const term=search(params).toLowerCase(),since=Date.now()-Number(params.hours||24)*3600000;
      ensure(['1','6','24'].includes(params.hours??'24')&&['','info','warning','error','critical'].includes(params.level??''),400,'Проверь фильтр.');
      const rows=diagnosticRows().filter(r=>r.at>=since&&(!params.level||r.level===params.level)&&(r.label+' '+r.code).toLowerCase().includes(term));
      return list(rows.slice(page(params)));
    }
    case 'audit':return list((await query(`SELECT a.id,happened_at,request_id,action,target,result,reason,
      CASE WHEN actor=o.user_id THEN 'Владелец' WHEN actor IS NULL THEN 'Гость' ELSE 'Участник '||coalesce(u.public_id::text,'') END AS actor
      FROM control_audit a CROSS JOIN control_owner o LEFT JOIN users u ON u.id=a.actor
      ORDER BY a.id DESC LIMIT 21 OFFSET $1`,[page(params)])).rows);
    case 'announcements':return list((await query(`SELECT id,created_at,kind,title,description,href,audience,push,sent_at,action_id,recipients,queued,accepted,invalid,failed,skipped,
      (SELECT count(*) FROM push_deliveries WHERE control_id=a.id AND finished_at IS NULL) AS pending
      FROM control_announcements a ORDER BY created_at DESC,id LIMIT 21 OFFSET $1`,[page(params)])).rows);
    default:ensure(false,404,'Раздел недоступен.');
  }
}
