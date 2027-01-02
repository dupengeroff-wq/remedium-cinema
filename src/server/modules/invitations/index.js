import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {publicDir} from '../../paths.js';
import {query,transaction} from '../../db/pool.js';
import {ensure,limiter,uuid,wrap} from '../../http/helpers.js';
import {members,permitted} from '../../config/private.js';
import {hashToken,requireUser} from '../auth/index.js';
import {guard,lockOwner} from '../control/access.js';
import {displayTheme} from '../profiles/theme-contract.js';
import {catalogPosters,catalogPoster,posterUrl} from '../watch/media.js';
import {searchMovies} from '../covers/index.js';
import {poster} from './posters.js';

const root='/api/invitations';
const one='/api/invitation';
const files=join(publicDir,'invitations');
const pending='accepted IS NULL AND revoked_at IS NULL AND expires_at>statement_timestamp()';
const unavailable='Приглашение недоступно. Проверь аккаунт или попроси новую ссылку.';
const token=()=>randomBytes(32).toString('base64url');
const limit=limiter(50,60000,r=>r.user.id);
const images=limiter(24,60000,r=>r.user.id);

function clean(value,max){
  ensure(typeof value==='string'&&value.trim()&&value.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/u.test(value),400,'Проверь текст и название фильма.');
  return value.trim();
}
function digest(req){
  const key=req.body?.token;
  ensure(typeof key==='string'&&/^[\w-]{43}$/.test(key),404,unavailable);
  return hashToken(key);
}
function document(name,owner){
  const html=readFileSync(join(files,name+'.html'),'utf8');
  return (req,res)=>{
    const theme=displayTheme(req.user.profile_theme);
    const attr=theme==='none'?'':theme==='new-year-night'?'data-winter-theme':'data-site-theme="'+theme+'"';
    res.set({'Referrer-Policy':'no-referrer','X-Frame-Options':owner?'SAMEORIGIN':'DENY',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors "+(owner?"'self'":"'none'")});
    res.send(html.replace('data-theme-slot',attr));
  };
}

async function find(req,res){
  limit(req);
  const title=clean(req.query.title,160);
  ensure(title.length>=2,400,'Введи хотя бы две буквы.');
  const q=title.toLocaleLowerCase('ru');
  const results=[];
  function add(name,source,year){
    const key=posterUrl(source);
    if(!name||!key||results.some(x=>x.source===key))return;
    results.push({title:name,source:key,year});
  }
  add(title,catalogPoster(title));
  for(const [name,source] of Object.entries(catalogPosters)){
    if(name.includes(q))add(name[0].toLocaleUpperCase('ru')+name.slice(1),source);
  }
  const cached=await query(`SELECT title,release_year,metadata FROM film_metadata_cache
    WHERE strpos(lower(title),lower($1))>0 ORDER BY updated_at DESC LIMIT 10`,[title]);
  for(const row of cached.rows)add(row.title,row.metadata.poster_key,row.release_year);
  let offline=false;
  if(!results.some(x=>x.title.toLocaleLowerCase('ru')===q)){
    try{for(const movie of await searchMovies(title))add(movie.title,movie.poster_key,movie.release_year);}
    catch{offline=true;}
  }
  res.json({films:results.slice(0,16),offline});
}

async function create(req,res){
  images(req);
  const body=req.body||{};
  const title=clean(body.title,160),note=clean(body.note,500);
  const who=body.recipient;
  ensure(permitted(who)&&who.toLowerCase()!==req.user.id,400,'Выбери получателя.');
  const start=Date.parse(body.startsAt),now=Date.now();
  ensure(start>now&&start<=now+90*86400000,400,'Выбери будущее время в пределах 90 дней.');
  ensure([0,1,6,24,72,168].includes(body.hours),400,'Выбери срок действия.');
  const expires=body.hours?Math.min(start,now+body.hours*3600000):start;
  const key=token(),id=randomUUID();
  const cover=body.image||body.source?await poster(body):null;
  await transaction(async db=>{
    await lockOwner(req,db);
    const result=await db.query(`INSERT INTO cinema_invitations
      (id,owner_id,recipient_id,title,note,starts_at,expires_at,token_hash,poster)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9 WHERE $7::timestamptz>statement_timestamp()`,
      [id,req.user.id,who,title,note,new Date(start),new Date(expires),hashToken(key),cover]);
    ensure(result.rowCount,400,'Выбери более позднее время.');
  });
  res.status(201).json({id,token:key,expiresAt:new Date(expires)});
}

async function change(req,res){
  limit(req);
  ensure(uuid(req.params.id),404,unavailable);
  const key=req.params.action==='renew'?token():null;
  await transaction(async db=>{
    await lockOwner(req,db);
    const result=await db.query(`UPDATE cinema_invitations SET
      token_hash=coalesce($3,token_hash),
      revoked_at=CASE WHEN $3::text IS NULL THEN statement_timestamp() ELSE NULL END
      WHERE owner_id=$1 AND id=$2 AND ${pending}`,[req.user.id,req.params.id,key&&hashToken(key)]);
    ensure(result.rowCount,409,'Приглашение уже закрыто.');
  });
  res.json({token:key});
}

async function view(req,res){
  limit(req);
  const {rows:[row]}=await query(`SELECT title,note,starts_at,expires_at,poster
    FROM cinema_invitations WHERE recipient_id=$1 AND token_hash=$2 AND ${pending}`,
  [req.user.id,digest(req)]);
  ensure(row,404,unavailable);
  res.json({name:req.user.nickname,title:row.title,note:row.note,startsAt:row.starts_at,
    expiresAt:row.expires_at,image:row.poster?Buffer.from(row.poster).toString('base64'):null});
}

async function answer(req,res,io){
  limit(req);
  const accepted=req.body?.accepted;
  ensure(typeof accepted==='boolean',400,'Выбери ответ.');
  // The conditional update claims the row. Both responses and revocation
  // compete for this same lock. Notification failure rolls the answer back.
  const owner=await transaction(async db=>{
    const {rows:[row]}=await db.query(`UPDATE cinema_invitations SET accepted=$3,answered_at=statement_timestamp()
      WHERE recipient_id=$1 AND token_hash=$2 AND ${pending} RETURNING owner_id,id,title`,
    [req.user.id,digest(req),accepted]);
    ensure(row,404,unavailable);
    const metadata={title:accepted?'Приглашение принято':'Приглашение отклонено',
      description:req.user.nickname+' · '+row.title,push:true};
    await db.query(`SELECT record_notification($1::uuid,NULL,'system','invites',$2,statement_timestamp(),NULL,NULL,$3::jsonb)`,
      [row.owner_id,'cinema-rsvp:'+row.id,JSON.stringify(metadata)]);
    return row.owner_id;
  });
  io.to('user:'+owner).emit('notifications-changed');
  res.json({ok:true});
}

export function mountInvitations(app,io,express){
  const asset=name=>(req,res)=>res.sendFile(join(files,name),{cacheControl:false});
  // Mounted after the private cinema gate and same-origin middleware.
  app.get('/invitation',requireUser(document('ticket',false)));
  app.get('/invitation/ticket.js',asset('ticket.js'));
  app.get('/invitation/style.css',asset('style.css'));
  app.use(one,express.json({limit:'2kb',inflate:false}));
  app.post(one+'/view',requireUser(view));
  app.post(one+'/answer',requireUser((req,res)=>answer(req,res,io)));

  app.use(['/invitations',root],guard);
  app.get('/invitations',document('manage',true));
  app.get('/invitations/manage.js',asset('manage.js'));
  app.get(root+'/find',wrap(find));
  app.get(root+'/recipients',wrap(async(req,res)=>{
    const {rows}=await query('SELECT id,nickname FROM users WHERE id=ANY($1::uuid[]) AND id<>$2 ORDER BY public_id',[members,req.user.id]);
    res.json({recipients:rows,account:req.user.id});
  }));
  app.get(root,wrap(async(req,res)=>{
    const page=Number(req.query.page||0);
    ensure(Number.isSafeInteger(page)&&page>=0&&page<100000,400,'Некорректная страница.');
    const {rows}=await query(`SELECT i.id,i.title,u.nickname,i.starts_at,i.expires_at,i.answered_at,
      CASE WHEN accepted THEN 'accepted' WHEN NOT accepted THEN 'declined'
      WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN expires_at<=statement_timestamp() THEN 'expired'
      ELSE 'pending' END AS status FROM cinema_invitations i JOIN users u ON u.id=i.recipient_id
      WHERE owner_id=$1 ORDER BY i.created_at DESC,i.id DESC LIMIT 21 OFFSET $2`,[req.user.id,page*20]);
    res.json({items:rows.slice(0,20),more:rows.length>20});
  }));
  const json=express.json({limit:'8500kb',inflate:false});
  app.post(root+'/poster',json,wrap(async(req,res)=>{
    images(req);
    const result=await poster(req.body||{});
    res.json({image:result.toString('base64')});
  }));
  app.post(root,json,wrap(create));
  app.post(root+'/:id/:action(renew|revoke)',wrap(change));
}
