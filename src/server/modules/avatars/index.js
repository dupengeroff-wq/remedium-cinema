import crypto from 'node:crypto';
import express from 'express';
import sharp from 'sharp';
import {query,transaction} from '../../db/pool.js';
import {requireUser} from '../auth/index.js';
import {ensure,HttpError,limiter,uuid,wrap} from '../../http/helpers.js';
import {readBodyLimited,createWorkLimit} from './limits.js';

const bucket=process.env.SUPABASE_AVATAR_BUCKET?.trim()||'avatars';
const quota=limiter(8,60000,req=>req.user.id);
const maxBytes=5*1024*1024;
const avatarDecodes=createWorkLimit(2);

const storageUnavailable='Хранилище аватаров временно недоступно. Попробуй позже.';
function storageSettings() {
  const key=process.env.SUPABASE_SECRET_KEY?.trim()||process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  ensure(key,503,storageUnavailable);
  ensure(!key.startsWith('sb_publishable_'),503,storageUnavailable);
  ensure(/^[A-Za-z0-9_-]{1,60}$/.test(bucket),503,storageUnavailable);
  let base;
  try { base=new URL(process.env.SUPABASE_URL?.trim()); } catch {}
  ensure(base?.protocol==='https:' && base.hostname.endsWith('.supabase.co') && !base.username && !base.password && !base.port,
    503,storageUnavailable);
  return {base,key};
}

function storage(path,options={}) {
  const {base,key}=storageSettings();
  const authHeaders=key.startsWith('sb_secret_')?{apikey:key}:{apikey:key,Authorization:'Bearer '+key};
  return fetch(new URL('/storage/v1/'+path,base),{...options,redirect:'error',signal:AbortSignal.timeout(7000),
    headers:{...authHeaders,...options.headers}});
}

async function remove(key) {
  if (!key || !validKey(key)) return;
  const res=await storage('object/'+bucket,{method:'DELETE',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({prefixes:[key]})});
  if(!res.ok) throw new Error('avatar removal failed');
}
function validKey(key) { return /^[a-f0-9-]{36}\/[a-f0-9-]{36}\.webp$/.test(key); }

export function mountAvatars(app) {
  app.get('/api/profile/avatar',requireUser(async (_,res)=>{
    try { storageSettings(); res.json({configured:true}); }
    catch(error) {
      if(!(error instanceof HttpError)) throw error;
      res.json({configured:false,error:error.message});
    }
  }));
  app.get('/api/avatars/:id',requireUser(async (req,res)=>{
    ensure(uuid(req.params.id),404,'Фото не найдено.');
    const {rows:[row]}=await query('SELECT avatar_key FROM users WHERE id=$1',[req.params.id]);
    ensure(row?.avatar_key && validKey(row.avatar_key),404,'Фото не найдено.');
    const remote=await storage('object/authenticated/'+bucket+'/'+row.avatar_key);
    ensure(remote.ok,404,'Фото недоступно.');
    let data;
    try{data=await readBodyLimited(remote,1024*1024);}
    catch{ensure(false,502,'Фото повреждено.');}
    res.type('webp').set('Cache-Control','private, no-store').send(data);
  }));
  const authorizeUpload=requireUser((req,_,next)=>{
    storageSettings();
    quota(req);
    next();
  });
  app.put('/api/profile/avatar',authorizeUpload,express.raw({type:'application/octet-stream',limit:maxBytes}),wrap(async (req,res)=>{
    ensure(Buffer.isBuffer(req.body)&&req.body.length,400,'Выбери фото в формате JPEG, PNG или WebP.');
    let bytes;
    const release=avatarDecodes.enter();
    ensure(release,429,'Обработка фотографий занята. Попробуй чуть позже.');
    try {
      const image=sharp(req.body,{limitInputPixels:20000000,failOn:'warning'});
      const info=await image.metadata();
      if (!['jpeg','png','webp'].includes(info.format) || (info.pages||1)>1) throw new Error('unsupported');
      bytes=await image.rotate().resize(256,256,{fit:'cover'}).webp({quality:82}).toBuffer();
    } catch { ensure(false,400,'Фото повреждено или слишком большое. Допустимы JPEG, PNG и WebP.'); }
    finally{release()}
    const key=req.user.id+'/'+crypto.randomUUID()+'.webp';
    const response=await storage('object/'+bucket+'/'+key,{method:'POST',
      headers:{'Content-Type':'image/webp','x-upsert':'false'},body:bytes});
    if([400,401,403,404].includes(response.status)) {
      ensure(false,503,storageUnavailable);
    }
    ensure(response.ok,503,'Не удалось сохранить фото.');
    try {
      const old=await transaction(async client=>{
        const {rows:[row]}=await client.query('SELECT avatar_key FROM users WHERE id=$1 FOR UPDATE',[req.user.id]);
        await client.query('UPDATE users SET avatar_key=$2,updated_at=now() WHERE id=$1',[req.user.id,key]);
        return row.avatar_key;
      });
      await remove(old).catch(()=>console.warn('Old avatar cleanup pending'));
    } catch(error) {
      // If commit outcome is uncertain, never remove a possibly referenced
      // object. Confirm current DB reference before best-effort cleanup.
      try{
        const {rows:[row]}=await query('SELECT avatar_key FROM users WHERE id=$1',[req.user.id]);
        if(row&&row.avatar_key!==key)await remove(key);
      }catch{console.warn('New avatar cleanup pending')}
      throw error;
    }
    res.json({avatar:'/api/avatars/'+req.user.id});
  }));
  app.delete('/api/profile/avatar',requireUser(async (req,res)=>{
    quota(req);
    const old=await transaction(async client=>{
      const {rows:[row]}=await client.query('SELECT avatar_key FROM users WHERE id=$1 FOR UPDATE',[req.user.id]);
      await client.query('UPDATE users SET avatar_key=NULL,updated_at=now() WHERE id=$1',[req.user.id]);
      return row.avatar_key;
    });
    // Storage cleanup only after the reference is safely committed.
    await remove(old).catch(()=>console.warn('Old avatar cleanup pending'));
    res.json({avatar:null});
  }));
}

// One release only. No route, queue, plaintext identifier in configuration,
// or deletion on a timer alone. A restart loses the in-memory key.
async function retireAvatar(digest){
  if(!/^[a-f0-9]{64}$/.test(digest))return;
  const {permitted}=await import('../../config/private.js');
  const read=async()=> (await query('SELECT id,public_id,role,avatar_key FROM users ORDER BY public_id')).rows;
  const pair=rows=>rows.length>=2&&rows.slice(0,2).every((u,i)=>Number(u.public_id)===i+1&&permitted(u.id));
  const rows=await read();
  if(rows.length!==5||!pair(rows)||!rows.slice(2).every(u=>u.role==='member'&&!permitted(u.id)))return;
  const extras=rows.slice(2).filter(u=>u.avatar_key!=null);
  if(extras.length!==1)return;
  const {id,avatar_key:key}=extras[0];
  if(!validKey(key)||!key.startsWith(id+'/')||rows.some(u=>u.id!==id&&u.avatar_key===key)||
     crypto.createHash('sha256').update(key).digest('hex')!==digest)return;
  const name=key.split('/')[1];
  async function exists(){
    const res=await storage('object/list/'+bucket,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({prefix:id+'/',search:name,limit:2,offset:0})});
    if(!res.ok)throw Error();
    const data=await res.json();
    if(!Array.isArray(data)||data.some(x=>x.name!==name||!x.id)||data.length>1)throw Error();
    return data.length===1;
  }
  if(!await exists()){console.log('PC15 storage absent');return;}
  console.log('PC15 storage ready');
  const {setTimeout:delay}=await import('node:timers/promises');
  for(let n=0;n<120;n++){
    await delay(10000);
    const current=await read();
    if(!pair(current))return;
    if(current.length===5&&current.some(u=>u.id===id&&u.avatar_key===key))continue;
    if(current.length!==2||current.some(u=>u.id===id||u.avatar_key===key))return;
    if(await exists())await remove(key);
    if(await exists())throw Error();
    console.log('PC15 storage cleared');
    return;
  }
}
if(process.env.REMEDIUM_RETIRE_SHA)
  retireAvatar(process.env.REMEDIUM_RETIRE_SHA).catch(()=>console.warn('PC15 storage check failed'));
