import {randomUUID} from 'node:crypto';
import path from 'node:path';
import express from 'express';
import sharp from 'sharp';
import {projectDir,publicDir} from '../../paths.js';
import {query,transaction} from '../../db/pool.js';
import {requireUser} from '../auth/index.js';
import {ensure,limiter,uuid,wrap} from '../../http/helpers.js';
import {createWorkLimit} from '../avatars/limits.js';

const root='/api/wallet';
const maxBytes=1572864;
const decodes=createWorkLimit(2);
let waiting;
// Let a simultaneous upload from the third member wait for one decoder,
// without accumulating an unbounded queue on the small web instance.
async function acquire(){
  let release=decodes.enter();
  if(!release){
    ensure(!waiting,429,'Обработка занята. Попробуй чуть позже.');
    release=await new Promise(resolve=>{waiting=resolve;});
  }
  return ()=>{
    if(waiting){const next=waiting;waiting=null;next(release);}
    else release();
  };
}
const throttle=limiter(20,60000,req=>req.user.id);
const changes=limiter(80,60000,req=>req.user.id);
const missing='Карта не найдена.';
const stale='Карта изменилась на другом устройстве. Открой её заново.';
function nameOf(value){
  const name=typeof value==='string'?value.trim():'';
  ensure(name && [...name].length<=48 && !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name),400,'Укажи название магазина до 48 символов.');
  return name;
}

// Original photos never belong on the server. Only a small, single-frame
// canvas PNG is accepted. Re-encode pixels without ancillary chunks or EXIF.
async function normalize(bytes){
  const bad='Выбери другое изображение кода.';
  ensure(Buffer.isBuffer(bytes) && bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),400,bad);
  const release=await acquire();
  try {
    const input=sharp(bytes,{limitInputPixels:6000000,failOn:'warning'});
    const info=await input.metadata();
    if(info.format!=='png'||(info.pages||1)>1||Math.max(info.width,info.height)>4096||
       Math.min(info.width,info.height)<24)throw Error();
    const result=await input.flatten({background:'#fff'}).png().toBuffer();
    ensure(result.length<=maxBytes,413,'Выдели меньшую область кода.');
    return result;
  }catch(error){
    if(error.status===413)throw error;
    ensure(false,400,bad);
  }finally{release();}
}

export function mountWallet(app,io){
  // Explicit private assets only. Never expose the node_modules directory.
  const reader=path.join(projectDir,'node_modules/zxing-wasm');
  for(const [route,file] of Object.entries({
    '/wallet.js':path.join(publicDir,'js/social/wallet.js'),
    '/wallet.css':path.join(publicDir,'css/pages/wallet.css'),
    '/wallet-crop.js':path.join(publicDir,'js/social/wallet-crop.js'),
    '/wallet-reader.js':path.join(publicDir,'js/social/wallet-reader.js'),
    '/wallet-zxing.js':path.join(reader,'dist/iife/reader/index.js'),
    '/wallet-reader.wasm':path.join(reader,'dist/reader/zxing_reader.wasm'),
    '/wallet-reader-license.txt':path.join(projectDir,'src/server/modules/wallet/NOTICE.txt')
  }))app.get(route,(_,res)=>res.sendFile(file,{cacheControl:false}));

  app.get(root,requireUser(async(req,res)=>{
    // Bound a cold open to one private response for common small codes.
    // Large images and later rows still use the owner-checked image route.
    const first=req.query.first==='1';
    const {rows}=await query(first
      ? `SELECT id,name,revision,
          CASE WHEN row_number() OVER (ORDER BY position)<=3 AND octet_length(image)<=65536
            THEN image END AS png
         FROM wallet_cards WHERE owner_id=$1 ORDER BY position`
      : 'SELECT id,name,revision FROM wallet_cards WHERE owner_id=$1 ORDER BY position',[req.user.id]);
    const cards=first?rows.map(({png,...card})=>png?{...card,png:Buffer.from(png).toString('base64')}:card):rows;
    res.set('Cache-Control','private, no-store').json({owner:req.user.id,cards});
  }));
  app.get(root+'/:id/image',requireUser(async(req,res)=>{
    ensure(uuid(req.params.id),404,missing);
    const {rows:[card]}=await query('SELECT image FROM wallet_cards WHERE owner_id=$1 AND id=$2',[req.user.id,req.params.id]);
    ensure(card,404,missing);
    res.type('png').set('Cache-Control','private, no-store').send(Buffer.from(card.image));
  }));

  const authorize=requireUser((req,_,next)=>{
    // Reject a form left open while another tab switched accounts.
    ensure(req.get('X-Wallet-Owner')===req.user.id,409,'Аккаунт изменился. Открой карты заново.');
    changes(req);
    if(req.params.id)ensure(uuid(req.params.id),404,missing);
    if(['POST','PUT'].includes(req.method))throttle(req);
    next();
  });
  async function change(req,res,apply){
    const owner=req.user.id;
    const result=await transaction(async db=>{
      // Serialize additions, swaps and quota checks for this owner only.
      await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[owner]);
      const {rows}=await db.query('SELECT id,position,revision,octet_length(image) AS bytes FROM wallet_cards WHERE owner_id=$1 ORDER BY position',[owner]);
      const index=rows.findIndex(c=>c.id===req.params.id);
      if(req.params.id){
        ensure(index>=0,404,missing);
        ensure(req.get('X-Wallet-Revision')===rows[index].revision,409,stale);
      }
      return apply(db,owner,rows,index);
    });
    io.to('user:'+owner).emit('wallet-changed');
    res.json({ok:true,...result});
  }
  async function save(req,res){
    let name;
    try{name=decodeURIComponent(req.get('X-Wallet-Name')||'');}catch{}
    name=nameOf(name);
    const image=await normalize(req.body);
    await change(req,res,async(db,owner,rows,i)=>{
      const total=rows.reduce((n,r)=>n+r.bytes,0)-(rows[i]?.bytes||0)+image.length;
      ensure(total<=24*1024*1024,413,'В картах занято 24 МБ. Удали ненужную карту или уменьши область.');
      const id=req.params.id||randomUUID(),revision=randomUUID();
      if(i<0){
        ensure(rows.length<60,409,'Можно сохранить до 60 карт.');
        await db.query('INSERT INTO wallet_cards(owner_id,id,name,image,revision,position) VALUES($1,$2,$3,$4,$5,$6)',
          [owner,id,name,image,revision,(rows.at(-1)?.position??-1)+1]);
      }else{
        await db.query('UPDATE wallet_cards SET name=$3,image=$4,revision=$5 WHERE owner_id=$1 AND id=$2',
          [owner,id,name,image,revision]);
      }
      return {id,revision};
    });
  }
  const png=express.raw({type:'image/png',limit:maxBytes,inflate:false});
  app.post(root,authorize,png,wrap(save));
  app.put(root+'/:id',authorize,png,wrap(save));
  app.patch(root+'/:id',authorize,wrap((req,res)=>change(req,res,async(db,owner,rows,i)=>{
    const updated=[];
    function revise(card){
      const revision=randomUUID();
      updated.push({id:card.id,before:card.revision,revision});
      return revision;
    }
    const delta=req.body?.move;
    if(delta===undefined){
      await db.query('UPDATE wallet_cards SET name=$3,revision=$4 WHERE owner_id=$1 AND id=$2',
        [owner,rows[i].id,nameOf(req.body?.name),revise(rows[i])]);
    }else{
      ensure((delta===1||delta===-1)&&rows[i+delta],409,stale);
      const other=rows[i+delta];
      for(const [card,pos] of [[rows[i],other.position],[other,rows[i].position]]){
        await db.query('UPDATE wallet_cards SET position=$3,revision=$4 WHERE owner_id=$1 AND id=$2',
          [owner,card.id,pos,revise(card)]);
      }
    }
    return {updated};
  })));
  app.delete(root+'/:id',authorize,wrap((req,res)=>change(req,res,async(db,owner,rows,i)=>{
    await db.query('DELETE FROM wallet_cards WHERE owner_id=$1 AND id=$2',[owner,rows[i].id]);
  })));
}
