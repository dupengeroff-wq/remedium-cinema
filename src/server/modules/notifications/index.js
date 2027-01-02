import {systemLink} from './links.js';
import {releases,releaseFor} from './releases.js';
import {syncReleaseNotifications} from './release-delivery.js';
import {requireUser} from '../auth/index.js';
import {inviteStatus} from '../messages/index.js';
import {ensure,limiter} from '../../http/helpers.js';
import {query} from '../../db/pool.js';
import catalog from '../achievements/catalog.json' with {type:'json'};
import {categories,notificationCount,notificationPage,markNotification,markNotifications,
  notificationSettings,saveNotificationSettings} from './store.js';

const rarity={silver:'Серебряное',gold:'Золотое',diamond:'Алмазное'};
const achievements=new Map(catalog.map(card=>[card.id,card]));
const readLimit=limiter(120,60000,req=>req.user.id);
const writeLimit=limiter(60,60000,req=>req.user.id);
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
  let title,description,href,image,releaseVersion;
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
      href=row.source_key.startsWith('cinema-rsvp:')?'/invitations?answers':systemLink(row.metadata.href);
      releaseVersion=releaseFor(row.source_key)?.version;
      break;
  }
  return {id:row.id,kind:row.kind,title,description,href,image,releaseVersion,createdAt:row.created_at,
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
  app.get(base+'/releases',read(async(req,res)=>{
    res.json({accountId:req.user.id,releases});
  }));
  app.get(base,read(async(req,res)=>{
    const {view='all',limit='20',before:cursor}=req.query;
    ensure((view==='all'||view==='unread') && typeof limit==='string' && /^(?:[1-9]|[1-3]\d|40)$/.test(limit),
      400,'Неверная страница уведомлений.');
    const size=Number(limit),before=readCursor(cursor);
    await syncReleaseNotifications(req.user.id);
    const {rows,...summary}=await notificationPage(req.user.id,{unread:view==='unread',limit:size,before});
    const items=rows.slice(0,size);
    res.json({...summary,accountId:req.user.id,items:items.map(row=>present(row,req.user.id)),
      next:rows.length>size?cursorFor(items.at(-1)):null});
  }));
  app.get(base+'/unread',read(async(req,res)=>{
    await syncReleaseNotifications(req.user.id);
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
}
