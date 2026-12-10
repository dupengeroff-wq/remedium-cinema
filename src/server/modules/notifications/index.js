import {requireUser} from '../auth/index.js';
import {inviteStatus} from '../messages/index.js';
import {ensure,limiter,text,uuid} from '../../http/helpers.js';
import {query} from '../../db/pool.js';
import catalog from '../achievements/catalog.json' with {type:'json'};
import {categories,notificationCount,notificationPage,markNotification,markNotifications,
  notificationSettings,saveNotificationSettings} from './store.js';

const rarity={silver:'Серебряное',gold:'Золотое',diamond:'Алмазное'};
const achievements=new Map(catalog.map(card=>[card.id,card]));
const readLimit=limiter(120,60000,req=>req.user.id);
const writeLimit=limiter(60,60000,req=>req.user.id);
const publishLimit=limiter(12,60000,req=>req.user.id);
const systemKinds=new Set(['theme','release','feature','maintenance','technical']);
const bigint=value=>typeof value==='string' && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value)<=9223372036854775807n;
const cursorFor=row=>Buffer.from(JSON.stringify({id:row.id,at:row.cursor_at})).toString('base64url');

function readCursor(value) {
  if(value===undefined)return null;
  let cursor;
  if(typeof value==='string' && /^[a-zA-Z0-9_-]{1,160}$/.test(value)) {
    try{cursor=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));}catch{}
  }
  ensure(bigint(cursor?.id) && typeof cursor.at==='string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(cursor.at) &&
    Number.isFinite(Date.parse(cursor.at)) && new Date(cursor.at).toISOString().slice(0,19)===cursor.at.slice(0,19),400,'Неверная страница уведомлений.');
  return cursor;
}

function present(row,accountId) {
  const name=row.nickname||'Пользователь';
  let title,description,href,image;
  if(row.sender_id && row.avatar_key)image='/api/avatars/'+row.sender_id;
  switch(row.kind) {
    case 'friend_request':
      title='Новая заявка в друзья';
      description=row.friend_status==='pending'?name+' хочет добавить тебя в друзья.':
        row.friend_status==='accepted'?'Заявка принята.':'Заявка больше недоступна.';
      if(row.friend_status==='pending')href='/friends?tab=requests';
      break;
    case 'friend_accepted':
      title='У тебя новый друг';
      description=name+' принял(а) твою заявку в друзья.';
      if(row.sender_id)href='/profile/'+row.sender_id;
      break;
    case 'message':
      title='Новое сообщение';
      description=name+' отправил(а) тебе сообщение.';
      if(row.message_exists)href='/messages/'+row.conversation_id;
      break;
    case 'invite': {
      title='Приглашение в кинозал';
      const status=inviteStatus(row,accountId);
      const film=row.metadata.film?' · '+row.metadata.film:'';
      description=name+film+(status==='expired'?' · Срок приглашения истёк':
        status==='invalid'?' · Приглашение больше недоступно':'');
      // Opening the authorized dialog lets the existing join flow enforce room access.
      // The notification API never returns the room invite code.
      if(row.message_exists)href='/messages/'+row.conversation_id;
      break;
    }
    case 'achievement': {
      const card=achievements.get(row.source_key);
      title=card?.title||'Новое достижение';
      description=rarity[card?.rarity]||'Получено достижение';
      image=card?.frontImage;
      href='/achievements';
      break;
    }
    case 'system':
      ({title,description}=row.metadata);
      break;
  }
  return {id:row.id,kind:row.kind,title,description,href,image,createdAt:row.created_at,
    unread:row.enabled && row.group_unread>0,count:row.kind==='message' && row.enabled?row.group_unread:0};
}

export function mountNotifications(app,io) {
  const signal=id=>io.to('user:'+id).emit('notifications-changed');
  const read=handler=>requireUser((req,res)=>{readLimit(req);return handler(req,res);});
  const write=handler=>requireUser((req,res)=>{
    writeLimit(req);
    ensure(req.body?.accountId===req.user.id,409,'Аккаунт изменился. Обнови страницу.');
    return handler(req,res);
  });
  const base='/api/notifications';
  app.get(base,read(async(req,res)=>{
    const {view='all',limit='20',before:cursor}=req.query;
    ensure((view==='all'||view==='unread') && typeof limit==='string' && /^(?:[1-9]|[1-3]\d|40)$/.test(limit),
      400,'Неверная страница уведомлений.');
    const size=Number(limit);
    const {rows,...summary}=await notificationPage(req.user.id,{unread:view==='unread',limit:size,before:readCursor(cursor)});
    const items=rows.slice(0,size);
    res.json({...summary,accountId:req.user.id,items:items.map(row=>present(row,req.user.id)),
      next:rows.length>size?cursorFor(items.at(-1)):null});
  }));
  app.get(base+'/unread',read(async(req,res)=>{
    res.json({accountId:req.user.id,...await notificationCount(req.user.id)});
  }));
  app.get(base+'/settings',read(async(req,res)=>{
    res.json({accountId:req.user.id,settings:await notificationSettings(req.user.id)});
  }));
  app.patch(base+'/settings',write(async(req,res)=>{
    const patch=req.body.settings;
    ensure(patch && typeof patch==='object' && !Array.isArray(patch) && Object.keys(patch).length &&
      Object.entries(patch).every(([key,value])=>Object.hasOwn(categories,key) && typeof value==='boolean'),
    400,'Выбери доступные категории.');
    const settings=await saveNotificationSettings(req.user.id,patch);
    io.to('user:'+req.user.id).emit('notification-settings-changed');
    res.json({accountId:req.user.id,settings});
  }));
  app.post(base+'/read-all',write(async(req,res)=>{
    ensure(bigint(req.body.through),400,'Обнови список уведомлений.');
    const result=await markNotifications(req.user.id,req.body.through);
    if(result.rowCount)signal(req.user.id);
    res.json({accountId:req.user.id,ok:true});
  }));
  app.post(base+'/:id/read',write(async(req,res)=>{
    const {id}=req.params;
    ensure(bigint(id),404,'Уведомление не найдено.');
    const result=await markNotification(req.user.id,id);
    if(result.rowCount)signal(req.user.id);
    else ensure((await query('SELECT 1 FROM notifications WHERE recipient_id=$1 AND id=$2',[req.user.id,id])).rowCount,
      404,'Уведомление не найдено.');
    res.json({accountId:req.user.id,ok:true});
  }));
  // Targeted owner publication. The role and sender come from the server session.
  app.post(base+'/system',write(async(req,res)=>{
    ensure(req.user.role==='creator',403,'Публиковать уведомления может только владелец.');
    publishLimit(req);
    const {recipient,kind,key}=req.body;
    const title=text(req.body.title,100).toWellFormed(),description=text(req.body.description,280).toWellFormed();
    ensure(uuid(recipient) && systemKinds.has(kind) && uuid(key) && title && description,400,'Заполни данные уведомления.');
    ensure((await query('SELECT 1 FROM users WHERE id=$1',[recipient])).rowCount,404,'Получатель не найден.');
    await query(`SELECT record_notification($1,$2,'system',$3,$4,statement_timestamp(),NULL,NULL,$5)`,
      [recipient,req.user.id,kind==='technical'||kind==='maintenance'?'technical':'updates',key.toLowerCase(),{kind,title,description}]);
    signal(recipient.toLowerCase());
    res.json({accountId:req.user.id,ok:true});
  }));
}
