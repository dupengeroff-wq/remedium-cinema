import {event as diagnostic} from '../control/diagnostics.js';
import {systemLink} from '../notifications/links.js';
import {releaseFor} from '../notifications/releases.js';
import catalog from '../achievements/catalog.json' with {type:'json'};
import {syncPublishedReleaseNotifications} from '../notifications/release-delivery.js';
import {createHash} from 'node:crypto';
import {authFor,requireUser} from '../auth/index.js';
import {notificationCount} from '../notifications/store.js';
import {ensure,limiter,uuid,wrap} from '../../http/helpers.js';
import {query} from '../../db/pool.js';
import {pushConfiguration,pushEndpoint,sendWebPush,subscriptionKeys} from './transport.js';
import {claimDeliveries,finishDelivery,opening,prefs,prepareDelivery,pushCategories,savePrefs,subscribe,unsubscribe} from './store.js';

const settingsLimit=limiter(16,60000,req=>req.user.id);
const openingLimit=limiter(90,60000,req=>req.user.id);
// Default to public copy. Private previews require the recipient's explicit opt-in and an authorized, current message.
const labels=Object.freeze({
  message:['💬 Новое сообщение','Тебе пришло новое личное сообщение.'],
  friend_request:['👤 Заявка в друзья','Тебя хотят добавить в друзья.'],
  friend_accepted:['🤝 Теперь вы друзья','Твою заявку приняли.'],
  invite:['🍿 Приглашение в кинозал','Тебя приглашают на совместный просмотр.'],
  achievement:['🏆 Новое достижение','Ты получил новое достижение!'],
  system:['✨ Важное уведомление','Для тебя появилась новая информация.']
});

const achievementTitles=new Map(catalog.map(card=>[card.id,card.title]));
const clean=(value,limit)=>Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').trim()).slice(0,limit).join('');

export function pushCopy(row) {
  const release=row.kind==='system'&&releaseFor(row.source_key);
  if(release)return {title:'✨ Что нового · '+release.version,body:'Новая версия уже доступна.'};
  if(row.kind==='message'&&row.show===true&&row.message_preview===true&&row.message_exists&&typeof row.sender_name==='string'&&typeof row.message_body==='string'){
    const name=clean(row.sender_name,80),body=clean(row.message_body,240);
    if(name&&body)return {title:'💬 '+name,body};
  }
  const copy=Object.hasOwn(labels,row.kind)?labels[row.kind]:null;
  if(!copy)return null;
  if(row.kind==='achievement'){
    const title=achievementTitles.get(row.source_key);
    if(title)return {title:copy[0],body:'Ты получил достижение «'+title+'»!'};
  }
  if(row.show===true&&row.event_preview===true&&typeof row.sender_name==='string'){
    const name=clean(row.sender_name,80);
    if(name&&row.kind==='friend_request'&&row.incoming)return {title:copy[0],body:name+' хочет добавить тебя в друзья.'};
    if(name&&row.kind==='friend_accepted')return {title:copy[0],body:name+' — заявка принята.'};
    if(name&&row.kind==='invite'&&row.message_exists)return {title:copy[0],body:name+' приглашает тебя на совместный просмотр.'};
  }
  return {title:copy[0],body:copy[1]};
}

export function pushRoute(row) {
  if(row.kind==='message'||row.kind==='invite')
    return row.message_exists&&uuid(row.conversation_id)?'/messages/'+row.conversation_id:'/messages';
  if(row.kind==='friend_request')return row.incoming?'/friends?tab=requests':'/friends';
  if(row.kind==='friend_accepted')return uuid(row.sender_id)?'/profile/'+row.sender_id:'/friends';
  if(row.kind==='achievement')return '/achievements';
  if(row.kind==='system'&&releaseFor(row.source_key))return '/?updates=1';
  return row.kind==='system'&&systemLink(row.href)||'/?notifications=1';
}
function group(row,id) {
  return createHash('sha256').update(row.binding+':'+(row.kind==='message'&&row.conversation_id?row.conversation_id:id))
    .digest('base64url').slice(0,32);
}

export function mountPush(app) {
  const config=pushConfiguration();
  app.get('/api/push/capability',(_,res)=>res.json({available:Boolean(config)}));
  const read=handler=>requireUser((req,res)=>{settingsLimit(req);return handler(req,res);});
  const write=handler=>read((req,res)=>{
    ensure(req.body?.accountId===req.user.id,409,'Аккаунт изменился. Обнови страницу.');
    return handler(req,res);
  });
  app.get('/api/push/settings',read(async(req,res)=>{
    res.json({accountId:req.user.id,publicKey:config?.publicKey??null,...await prefs(req.user.id,req.user.session_id)});
  }));
  app.patch('/api/push/settings',write(async(req,res)=>{
    const settings=req.body.settings;
    ensure(settings && typeof settings==='object' && !Array.isArray(settings) && Object.keys(settings).length &&
      Object.entries(settings).every(([key,v])=>(Object.hasOwn(pushCategories,key)||key==='messagePreview'||key==='eventPreview'||key==='compactPush')&&typeof v==='boolean'),400,'Проверь категории уведомлений.');
    res.json({accountId:req.user.id,settings:await savePrefs(req.user.id,settings)});
  }));
  app.post('/api/push/subscribe',write(async(req,res)=>{
    ensure(config,503,'Push пока недоступен.');
    const input=req.body.subscription, endpoint=pushEndpoint(input?.endpoint), date=input?.expirationTime;
    ensure(endpoint && subscriptionKeys(input.keys) && (date==null||(Number.isSafeInteger(date)&&date>Date.now()&&date<8640000000000000)),
      400,'Устройство передало неподдерживаемую подписку.');
    await subscribe(req.user.id,req.user.session_id,{endpoint,p256dh:input.keys.p256dh,auth:input.keys.auth,expiration:date==null?null:new Date(date)});
    res.json({accountId:req.user.id,enabled:true});
  }));
  app.post('/api/push/unsubscribe',write(async(req,res)=>{
    const endpoint=req.body.endpoint??null;
    ensure(endpoint===null||pushEndpoint(endpoint),400,'Подписка не найдена.');
    await unsubscribe(req.user.id,req.user.session_id,endpoint);
    res.json({accountId:req.user.id,enabled:false});
  }));
  app.get('/api/push/deliver/:id',wrap(async(req,res)=>{
    const auth=await authFor(req,{touch:false});
    ensure(auth,401,'Войди в аккаунт.');
    req.user=auth;
    openingLimit(req);
    const id=req.params.id;
    ensure(uuid(id),404,'Уведомление недоступно.');
    const row=await opening(id,auth.id,auth.session_id);
    const copy=row&&pushCopy(row);
    ensure(copy,404,'Уведомление недоступно.');
    const {unread}=await notificationCount(auth.id);
    res.json({...copy,compact:row.compact_push===true,show:row.show,path:pushRoute(row),badge:unread,tag:group(row,id)});
  }));
}

export async function drainPush(details,send=sendWebPush) {
  const jobs=await claimDeliveries();
  // Four at a time leaves capacity in the shared application pool.
  for(let i=0;i<jobs.length;i+=4)await Promise.all(jobs.slice(i,i+4).map(async job=>{
    const row=await prepareDelivery(job);
    if(!row)return;
    const topic=createHash('sha256').update(row.subscription_id+':'+(row.kind==='message'&&row.conversation_id?row.conversation_id:row.id))
      .digest('base64url').slice(0,32);
    let status;
    try{await send(row,details,topic);}catch(error){
      diagnostic('push');status=Number(error.statusCode)||0;
      const expired=[404,410].includes(status);
      const transient=status===0||status===429||status>=500;
      const retry=transient&&row.attempts<4?[20,75,240][row.attempts-1]:0;
      await finishDelivery(row,{expired,retry});
      return;
    }
    await finishDelivery(row,{success:true});
  }));
  return jobs.length;
}

export function startPush() {
  const details=pushConfiguration();
  if(!details)return ()=>{};
  let timer,stopped=false,nextCleanup=0,nextReleaseSync=0;
  async function run(){
    try{
      if(Date.now()>nextReleaseSync){
        await syncPublishedReleaseNotifications();
        nextReleaseSync=Date.now()+3600000;
      }
      const processed=await drainPush(details);
      if(Date.now()>nextCleanup){
        nextCleanup=Date.now()+3600000;
        // Expire only delivery bookkeeping. The notification history lives elsewhere.
        await query(`DELETE FROM push_deliveries WHERE id IN (SELECT id FROM push_deliveries
          WHERE finished_at<statement_timestamp()-interval '30 days' ORDER BY finished_at LIMIT 500)`);
      }
      schedule(processed?6000:16000);
    }catch(error){diagnostic('queue');schedule(30000);}
  }
  function schedule(delay){if(!stopped){timer=setTimeout(run,delay);timer.unref();}}
  schedule(3000);
  return ()=>{stopped=true;clearTimeout(timer);};
}
