import {createHmac,randomBytes} from 'node:crypto';
import {query,transaction} from '../../db/control-pool.js';
import {ensure,uuid,limiter} from '../../http/helpers.js';
import {safeEqual} from '../auth/index.js';
import {systemLinks} from '../notifications/links.js';
import {pushConfiguration} from '../push/transport.js';
import {audit,lockOwner,verify} from './access.js';

const secret=randomBytes(32);
const kinds=['release','theme','feature','info','maintenance','technical'];
const writes=limiter(20,60000,r=>r.user.id);
function clean(value,max){
  ensure(typeof value==='string'&&value.trim()&&value.length<=max&&value.isWellFormed()&&
    !/[\x00-\x09\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(value),400,'Проверь длину и символы текста.');
  return value.trim();
}
function content(body){
  ensure(kinds.includes(body.kind),400,'Выбери категорию.');
  const data={kind:body.kind,title:clean(body.title,100),description:clean(body.description,280)};
  ensure(Buffer.byteLength(JSON.stringify(data))<=1700,400,'Сократи текст.');
  return data;
}
function target(req){
  ensure(uuid(req.body.id),400,'Неверный номер объявления.');
  return req.target=req.body.id.toLowerCase();
}
export async function save(req){
  writes(req);
  req.operation='draft';
  const id=target(req),{href,audience,push}=req.body;
  const {kind,title,description}=content(req.body);
  ensure(systemLinks.has(href)&&['self','all'].includes(audience)&&typeof push==='boolean',400,'Проверь параметры.');
  return transaction(async db=>{
    await lockOwner(req,db);
    const {rowCount}=await db.query(`INSERT INTO control_announcements(id,author,kind,title,description,href,audience,push)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO NOTHING`,
      [id,req.user.id,kind,title,description,href,audience,push]);
    if(rowCount)await audit(req,'draft','ok',null,db);
    else ensure((await db.query(`SELECT FROM control_announcements WHERE id=$1 AND author=$2 AND kind=$3 AND title=$4
      AND description=$5 AND href=$6 AND audience=$7 AND push=$8 AND sent_at IS NULL`,
      [id,req.user.id,kind,title,description,href,audience,push])).rowCount,409,'Сохрани изменения новым черновиком.');
    return {id};
  });
}
export const activeDevices=`SELECT p.user_id,p.id,p.binding,
  (pref.settings->'updates') IS DISTINCT FROM 'false'::jsonb AS updates
  FROM push_subscriptions p JOIN auth_sessions s ON s.id=p.session_id AND s.user_id=p.user_id
  LEFT JOIN push_preferences pref ON pref.user_id=p.user_id
  WHERE p.disabled_at IS NULL AND (p.expiration_at IS NULL OR p.expiration_at>statement_timestamp())
    AND s.revoked_at IS NULL AND s.push_detached_at IS NULL AND s.expires_at>statement_timestamp()`;
async function snapshot(db,req,expires){
  const {rows:[draft]}=await db.query(`SELECT id,kind,title,description,href,audience,push,sent_at
    FROM control_announcements WHERE id=$1 AND author=$2`,[target(req),req.user.id]);
  ensure(draft,404,'Черновик не найден.');
  ensure(!draft.sent_at,409,'Уже опубликовано. Проверь историю.');
  ensure(!draft.push||pushConfiguration(),409,'Web Push не подключён.');
  const {rows}=await db.query(`WITH devices AS (${activeDevices})
    SELECT u.id,d.binding FROM users u LEFT JOIN devices d ON $1 AND d.user_id=u.id AND d.updates
    WHERE $2 OR u.id=$3 ORDER BY u.id,d.binding LIMIT 40001`,[draft.push,draft.audience==='all',req.user.id]);
  const ids=[...new Set(rows.map(r=>r.id))];
  ensure(ids.length>0&&ids.length<=5000&&rows.length<=40000,409,'Слишком большая или пустая аудитория.');
  const devices=rows.filter(r=>r.binding).length;
  const signature=createHmac('sha256',secret).update(JSON.stringify([req.user.session_id,draft,rows,expires])).digest('hex');
  return {ids,preview:{...draft,recipients:ids.length,devices,expires,signature}};
}
export async function preview(req){
  return (await snapshot({query},req,Date.now()+300000)).preview;
}
function signal(io,ids){
  for(const id of ids)io.to('user:'+id).emit('notifications-changed');
}
export async function publish(req,io){
  writes(req);
  target(req);
  const proof=await verify(req);
  const {expires,signature}=req.body;
  const result=await transaction(async db=>{
    await lockOwner(req,db,proof);
    const {ids,preview:p}=await snapshot(db,req,expires);
    ensure(Number.isSafeInteger(expires)&&expires>Date.now()&&safeEqual(signature,p.signature),409,
      'Подтверждение устарело или состав получателей изменился. Открой предпросмотр заново.');
    const recent=await db.query("SELECT FROM control_announcements WHERE sent_at>now()-interval '1 hour' OFFSET 5 LIMIT 1");
    ensure(!recent.rowCount,429,'Лимит шесть публикаций в час.');
    const action=await audit(req,'publish','ok',null,db);
    // All announcements use opt-in news preferences, including technical news.
    const meta={...content(p),href:p.href,push:p.push,announcement:p.id};
    await db.query(`SELECT record_notification(id,$2,'system','updates',$3,statement_timestamp(),NULL,NULL,$4)
      FROM (SELECT unnest($1::uuid[]) AS id ORDER BY 1) recipients`,[ids,req.user.id,'control:'+p.id,meta]);
    const {rows:[{count}]}=await db.query('SELECT count(*)::int AS count FROM push_deliveries WHERE control_id=$1',[p.id]);
    ensure(count===p.devices,409,'Изменились подписки. Проверь аудиторию повторно.');
    await db.query(`UPDATE control_announcements SET sent_at=clock_timestamp(),action_id=$2,recipients=$3,queued=$4
      WHERE id=$1 AND sent_at IS NULL`,[p.id,action,ids.length,count]);
    return {ids,action,queued:count,recipients:ids.length};
  });
  signal(io,result.ids);
  return {action:result.action,queued:result.queued,recipients:result.recipients};
}

// Preserve the existing single-recipient protocol, with the same one-action
// password check. A legacy request cannot supply a list, a URL or raw metadata.
export async function targeted(req,io){
  writes(req);
  const {accountId,recipient,key}=req.body;
  ensure(accountId===req.user.id&&uuid(recipient)&&uuid(key),400,'Проверь адресата.');
  req.target=key.toLowerCase();
  const data=content(req.body);
  const proof=await verify(req);
  await transaction(async db=>{
    await lockOwner(req,db,proof);
    const {rows:[recipientRow]}=await db.query('SELECT public_id FROM users WHERE id=$1',[recipient]);
    ensure(recipientRow,404,'Получатель не найден.');
    const existing=await db.query("SELECT FROM notifications WHERE recipient_id=$1 AND kind='system' AND source_key=$2",[recipient,req.target]);
    if(!existing.rowCount){
      const recent=await db.query("SELECT FROM control_audit WHERE action='targeted' AND result='ok' AND happened_at>now()-interval '1 hour' OFFSET 5 LIMIT 1");
      ensure(!recent.rowCount,429,'Лимит шесть адресных отправок в час.');
      await db.query("SELECT record_notification($1,$2,'system',$3,$4,statement_timestamp(),NULL,NULL,$5)",
      [recipient,req.user.id,['technical','maintenance'].includes(data.kind)?'technical':'updates',req.target,data]);
    }
    req.target=recipientRow.public_id+' / '+req.target;
    await audit(req,'targeted',existing.rowCount?'duplicate':'ok',null,db);
  });
  signal(io,[recipient.toLowerCase()]);
  return {accountId,ok:true};
}
