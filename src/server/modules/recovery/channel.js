// Independent, pre-enrolled identity provider. No admin-supplied recipient/proof.
// v2 requires independent authentication AND authorization of the exact browser.
import {createPublicKey,verify,randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
const audience='remedium-recovery-browser-v2';
const exact=(x,y)=>typeof x==='string'&&x===y;
export function createChannel({origin,key,publicKey,transport=fetch,now=Date.now}={}){
  let base,pub;
  try{
    base=new URL(origin);pub=createPublicKey(publicKey);
    if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash||pub.asymmetricKeyType!=='ed25519'||typeof key!=='string'||key.length<32)throw Error();
  }catch{return null;}
  async function call(path,body){
    const response=await transport(new URL('/v2/recovery/'+path,base),{method:'POST',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw Error('Trusted channel unavailable');
    const raw=await response.text();if(raw.length>16000)throw Error('Invalid channel response');
    return JSON.parse(raw);
  }
  function check(envelope,request,purpose,binding){
    const {payload,signature}=envelope||{};
    if(typeof payload!=='string'||payload.length>10000||!/^[-_A-Za-z0-9]+$/.test(payload)||typeof signature!=='string'||!/^[-_A-Za-z0-9]{86}$/.test(signature))throw Error('Invalid channel proof');
    const bytes=Buffer.from(payload,'base64url');
    if(!verify(null,bytes,pub,Buffer.from(signature,'base64url')))throw Error('Invalid channel proof');
    const p=JSON.parse(bytes.toString('utf8')),time=now(),created=new Date(request.created_at).getTime();
    if(!exact(p.aud,audience)||!exact(p.purpose,purpose)||!exact(p.requestId,request.id)||!exact(p.accountId,request.user_id)||!exact(p.browserBinding,request.browser_hash)||!/^([a-f0-9]{64})$/.test(request.browser_hash||'')||typeof p.bindingId!=='string'||!/^[-_A-Za-z0-9]{16,128}$/.test(p.bindingId)||binding&&p.bindingId!==binding||!Number.isSafeInteger(p.enrolledAt)||p.enrolledAt>=created||!Number.isSafeInteger(p.issuedAt)||p.issuedAt<created||p.issuedAt>time+5000||!Number.isSafeInteger(p.expiresAt)||p.expiresAt<=time||p.expiresAt<=p.issuedAt||p.expiresAt-p.issuedAt>300000)throw Error('Invalid channel proof');
    // These are claims by an INDEPENDENT verifier, never accepted from an admin or user request body.
    // The provider must actually authenticate a previously enrolled claimant and bind the
    // claimant's authorization to this browser; echoing the challenge is NOT verification.
    if(purpose!=='challenge'&&(p.browserVerified!==true||!Number.isSafeInteger(p.authenticatedAt)||p.authenticatedAt<created||p.authenticatedAt>p.issuedAt||p.authenticatedAt>time))throw Error('Browser authorization missing');
    return p;
  }
  const body=r=>({aud:audience,requestId:r.id,accountId:r.user_id,browserBinding:r.browser_hash,requestedAt:new Date(r.created_at).getTime()});
  return Object.freeze({
    async challenge(r){return check(await call('challenge',body(r)),r,'challenge');},
    async verified(r,binding){return check(await call('verify',{...body(r),bindingId:binding}),r,'verified',binding);},
    async active(r,binding){return check(await call('active',{...body(r),bindingId:binding}),r,'active',binding);}
  });
}

// Explicit small-site recovery policy: trust the owner to reach a contact
// established before the incident. Possession of the handoff code AND the
// original browser is required; owner approval alone cannot redeem a request.
export function createContactHandoff(key){
  if(typeof key!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(key))return null;
  const bytes=Buffer.from(key,'base64url');
  if(bytes.length!==32||bytes.toString('base64url')!==key)return null;
  const validCode=code=>typeof code==='string'&&/^[-_A-Za-z0-9]{16}$/.test(code);
  const digest=(r,code)=>'contact-v1:'+createHmac('sha256',bytes).update(JSON.stringify(['rc-contact-handoff-v1',r.id,r.user_id,r.browser_hash,String(r.credential_epoch),code])).digest('hex');
  return Object.freeze({
    issue(r){const code=randomBytes(12).toString('base64url');return {code,bindingId:digest(r,code)};},
    verify(r,code){
      if(!validCode(code)||typeof r.binding_id!=='string'||!/^contact-v1:[a-f0-9]{64}$/.test(r.binding_id))return false;
      return timingSafeEqual(Buffer.from(r.binding_id),Buffer.from(digest(r,code)));
    },
    matches(binding){return typeof binding==='string'&&/^contact-v1:[a-f0-9]{64}$/.test(binding);}
  });
}
