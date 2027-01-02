import {BlockList} from 'node:net';
import dns from 'node:dns/promises';
import https from 'node:https';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';
import {publicDir} from '../../paths.js';
import {ensure,HttpError} from '../../http/helpers.js';
import {posterUrl} from '../watch/media.js';
import {createWorkLimit} from '../avatars/limits.js';

const workers=createWorkLimit(2);
const max=6*1024*1024;
const blocked=new BlockList();
for(const cidr of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
  '172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16',
  '198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3','168.63.129.16/32']){
  const [addr,len]=cidr.split('/');
  blocked.addSubnet(addr,Number(len));
}
export function publicAddress(ip){
  return !blocked.check(ip,'ipv4');
}

// Resolve each hop once. Connect to the checked IPv4 address, retaining TLS
// verification against the original hostname. No user cookies or credentials.
async function download(source,signal,hops=0){
  const valid=posterUrl(source);
  ensure(valid?.startsWith('https://')&&hops<=3,400,'Нужна прямая HTTPS-ссылка на изображение.');
  const url=new URL(valid);
  const {address}=await dns.lookup(url.hostname,{family:4});
  ensure(publicAddress(address),400,'Этот адрес недоступен.');
  const res=await new Promise((resolve,reject)=>{
    https.get({hostname:address,servername:url.hostname,agent:false,signal,
      path:url.pathname+url.search,headers:{Host:url.hostname,Accept:'image/jpeg,image/webp,image/png'}},
    resolve).on('error',reject);
  });
  const code=res.statusCode;
  if([301,302,303,307,308].includes(code)&&res.headers.location){
    res.destroy();
    return download(new URL(res.headers.location,url).href,signal,hops+1);
  }
  if(code!==200||!/^image\/(?:png|webp|jpeg)(?:;|$)/i.test(res.headers['content-type']||'')||
    Number(res.headers['content-length'])>max){
    res.destroy();throw Error();
  }
  const chunks=[];let size=0;
  for await(const part of res){
    size+=part.length;
    ensure(size<=max,413,'Обложка больше 6 МБ.');
    chunks.push(part);
  }
  return Buffer.concat(chunks,size);
}

export async function poster({source,image}){
  const release=workers.enter();
  ensure(release,429,'Подожди, пока загрузится обложка.');
  const bad='Не удалось загрузить обложку. Выбери JPEG, PNG или WebP до 6 МБ.';
  try{
    let data;
    if(image){
      ensure(typeof image==='string'&&image.length<=max*4/3,413,bad);
      data=Buffer.from(image,'base64');
    }else if(typeof source==='string'&&/^posters\/[a-z0-9-]+\.webp$/i.test(source)){
      data=await readFile(join(publicDir,source));
    }else data=await download(source,AbortSignal.timeout(7000));
    // Reject vector/animated images and strip all metadata before storage.
    ensure(data.length<=max&&(data.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))||
      data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||
      (data.toString('latin1',0,4)==='RIFF'&&data.toString('latin1',8,12)==='WEBP')),400,bad);
    const input=sharp(data,{limitInputPixels:20000000,failOn:'warning'});
    const meta=await input.metadata();
    ensure(['jpeg','webp','png'].includes(meta.format)&&!((meta.pages||1)>1)&&Math.min(meta.width,meta.height)>=40,400,bad);
    const result=await input.rotate().resize(720,1080,{fit:'inside',withoutEnlargement:true})
      .webp({quality:86}).toBuffer();
    ensure(result.length<=409600,413,'Выбери менее крупную обложку.');
    return result;
  }catch(e){
    if(e instanceof HttpError)throw e;
    throw new HttpError(400,bad);
  }finally{release();}
}
