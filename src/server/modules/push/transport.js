import {BlockList} from 'node:net';
import {lookup} from 'node:dns';
import {Agent} from 'node:https';
import {createECDH} from 'node:crypto';
import {sendNotification} from 'web-push';

const providers=new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com']);
const apple=/^(?:[a-z0-9-]+\.)*push\.apple\.com$/;

export function pushEndpoint(value) {
  if(typeof value!=='string'||value.length>2048||!/^[\x21-\x7e]+$/.test(value))return null;
  let url;
  try{url=new URL(value);}catch{return null;}
  if(url.href!==value||url.protocol!=='https:'||url.username||url.password||url.port||url.hash||
    !url.pathname.startsWith('/')||url.pathname==='/'||(!providers.has(url.hostname)&&!apple.test(url.hostname)))return null;
  return url.href;
}

export function subscriptionKeys(keys) {
  const valid=(str,n,bytes)=>typeof str==='string' && str.length===n && /^[\w-]+$/.test(str) &&
    Buffer.from(str,'base64url').length===bytes && Buffer.from(str,'base64url').toString('base64url')===str;
  if(!valid(keys?.p256dh,87,65)||!valid(keys?.auth,22,16))return false;
  const point=Buffer.from(keys.p256dh,'base64url');
  if(point[0]!==4)return false;
  try{
    const curve=createECDH('prime256v1');
    curve.setPrivateKey(Buffer.from([1]));
    curve.computeSecret(point);
    return true;
  }catch{return false;}
}

const nonPublic=new BlockList();
for(const [address,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]
])nonPublic.addSubnet(address,bits,'ipv4');
for(const [address,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]])
  nonPublic.addSubnet(address,bits,'ipv6');
const globalIPv6=new BlockList();
globalIPv6.addSubnet('2000::',3,'ipv6');
export function publicDestination(address,family) {
  if(family===4)return !nonPublic.check(address,'ipv4');
  return family===6 && globalIPv6.check(address,'ipv6') && !nonPublic.check(address,'ipv6');
}

const agent=new Agent({
  lookup(host,options,callback){
    lookup(host,{all:true,order:'verbatim'},(error,addresses)=>{
      if(error)return callback(error);
      const safe=addresses.filter(entry=>publicDestination(entry.address,entry.family));
      if(!safe.length||safe.length!==addresses.length)
        return callback(Object.assign(new Error('Push destination unavailable'),{code:'PUSH_DESTINATION'}));
      if(options.all)return callback(null,safe);
      callback(null,safe[0].address,safe[0].family);
    });
  }
});

export function pushConfiguration(env=process.env) {
  const {REMEDIUM_VAPID_PUBLIC:publicKey,REMEDIUM_VAPID_PRIVATE:privateKey,REMEDIUM_VAPID_SUBJECT:subject}=env;
  if(![publicKey,privateKey,subject].some(Boolean))return null;
  try {
    if(!/^mailto:[^\s@]+@[^\s@]+$/.test(subject||'')&&!/^https:\/\/[a-z\d][a-z\d.-]+\/?$/i.test(subject||''))return null;
    const curve=createECDH('prime256v1');
    curve.setPrivateKey(Buffer.from(privateKey,'base64url'));
    if(curve.getPublicKey().toString('base64url')!==publicKey)return null;
    return {publicKey,privateKey,subject};
  }catch{return null;}
}

export function sendWebPush(row,details,topic) {
  if(!pushEndpoint(row.endpoint)||!subscriptionKeys({p256dh:row.p256dh,auth:row.auth_key}))
    return Promise.reject(Object.assign(new Error('Invalid stored subscription'),{statusCode:410}));
  // web-push issues a single HTTPS request and treats non-2xx as an error.
  return sendNotification({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth_key}},
    JSON.stringify({id:row.id}),{vapidDetails:details,TTL:900,urgency:'normal',topic,agent,timeout:8000});
}
