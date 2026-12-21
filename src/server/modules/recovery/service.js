import {permitted,members} from '../../config/private.js';
import {randomUUID,randomBytes,createHash,createHmac,timingSafeEqual} from 'node:crypto';
export const publicResult=Object.freeze({ok:true,message:'Если запрос может быть принят, он будет обработан. Потребуется подтверждение личности. Сохрани этот браузер и cookies.'});
export function normalizedLogin(value){
  if(typeof value!=='string'||value.length>100)return '';
  const login=value.normalize('NFKC').trim().toLowerCase();
  return /^[\p{L}\p{N}_.-]{3,40}$/u.test(login)?login:'';
}
export const browserCookie='__Host-rc-recovery';
export const browserCookieOptions=Object.freeze({httpOnly:true,secure:true,sameSite:'strict',path:'/'});
export const browserCookieAge=24*60*60*1000;
export const grantLifetime=30*60*1000;
export function validBrowserSecret(secret){return typeof secret==='string'&&/^[A-Za-z0-9_-]{43}$/.test(secret);}
// A distinct server-only key authenticates cookie issuance; the identity
// provider never receives it. An arbitrary client-selected secret is rejected.
export function createBrowserCookieCodec(key){
  if(!validBrowserSecret(key))return null;
  const bytes=Buffer.from(key,'base64url');
  if(bytes.length!==32||bytes.toString('base64url')!==key)return null;
  const mac=secret=>createHmac('sha256',bytes).update('rc-recovery-cookie-v1\0').update(secret).digest('base64url');
  return Object.freeze({
    issue(secret){if(!validBrowserSecret(secret))throw Error('Invalid browser secret');return secret+'.'+mac(secret);},
    read(header){
      if(typeof header!=='string')return null;
      const matches=header.split(';').map(x=>x.trim()).filter(x=>x.startsWith(browserCookie+'='));
      if(matches.length!==1)return null;
      const [secret,signature,extra]=matches[0].slice(browserCookie.length+1).split('.');
      if(extra!==undefined||!validBrowserSecret(secret)||!validBrowserSecret(signature))return null;
      const expected=mac(secret);
      return timingSafeEqual(Buffer.from(signature),Buffer.from(expected))?secret:null;
    }
  });
}
export function browserSecret(){return randomBytes(32).toString('base64url');}
export function browserBinding(secret){return validBrowserSecret(secret)?createHash('sha256').update('remedium-recovery-browser-v1\0').update(secret).digest('hex'):null;}
const open="('pending_identity','challenge_sent','approved')";
const validId=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const generic='Запрос или подтверждение недоступны.';
export function createRecoveryService({transaction,query,ensure,lockOwner,audit,channel,contact,available=()=>false,hashPassword,revokeSocket=()=>{},now=Date.now}){
  const enabled=()=>available()&&!!(contact||channel);
  const contactMode=!!contact;
  const grantMatchesMode=binding=>contactMode?contact.matches(binding):typeof binding==='string'&&!binding.startsWith('contact-v1:');
  const settings=async(db,lock=false)=>(await db.query('SELECT enabled FROM admin_recovery_settings WHERE singleton=true'+(lock?' FOR UPDATE':''))).rows[0];
  const auditUser=(db,r,action)=>db.query('INSERT INTO control_audit(request_id,actor,action,target,result) VALUES($1,$2,$3,$4,$5)',[randomUUID(),r.user_id,action,r.id,'ok']);
  async function expire(db){
    await db.query(`UPDATE admin_recovery_requests SET status='cancelled',browser_hash=NULL,binding_id=NULL,grant_expires_at=NULL,decided_at=clock_timestamp() WHERE status IN ${open} AND (expires_at<=clock_timestamp() OR grant_expires_at<=clock_timestamp())`);
  }
  async function target(db,id){
    const {rows:[r]}=await db.query(`SELECT r.*,u.recovery_credential_epoch AS current_epoch,u.role FROM admin_recovery_requests r JOIN users u ON u.id=r.user_id WHERE r.id=$1 FOR UPDATE OF r,u`,[id]);
    ensure(permitted(r?.user_id)&&r.role==='member'&&String(r.current_epoch)===String(r.credential_epoch)&&new Date(r.expires_at).getTime()>now(),409,generic);return r;
  }
  async function ownerWrite(req,proof,fn){return transaction(async db=>{await lockOwner(req,db,proof);ensure(enabled()&&(await settings(db,true))?.enabled,409,generic);await expire(db);return fn(db);});}
  async function provider(work){try{return await work();}catch{ensure(false,409,'Независимое подтверждение личности и браузера недоступно.');}}
  return {
    async submit(login,secret){
      const browser=browserBinding(secret);
      if(!enabled()||!normalizedLogin(login)||!browser)return publicResult;
      await transaction(async db=>{
        if(!(await settings(db,true))?.enabled)return;
        await expire(db);
        const {rows:[u]}=await db.query("SELECT id,recovery_credential_epoch FROM users WHERE login=$1 AND role='member' FOR UPDATE",[normalizedLogin(login)]);
        if(!permitted(u?.id))return;
        // Never rebind an existing request to another browser. Generic response for all logins.
        await db.query(`INSERT INTO admin_recovery_requests(id,user_id,credential_epoch,browser_hash) SELECT $1,$2,$3,$4 WHERE NOT EXISTS (SELECT 1 FROM admin_recovery_requests WHERE user_id=$2 AND (status IN ${open} OR created_at>clock_timestamp()-interval '1 hour')) ON CONFLICT DO NOTHING`,[randomUUID(),u.id,u.recovery_credential_epoch,browser]);
      });return publicResult;
    },
    async status(login,secret){
      const browser=browserBinding(secret);
      if(!enabled()||!normalizedLogin(login)||!browser)return {ready:false};
      if(!(await settings({query}))?.enabled)return {ready:false};
      const {rows:[r]}=await query(`SELECT r.user_id,r.grant_expires_at,r.binding_id FROM admin_recovery_requests r JOIN users u ON u.id=r.user_id WHERE r.browser_hash=$1 AND u.login=$2 AND u.role='member' AND r.status='approved' AND r.credential_epoch=u.recovery_credential_epoch AND r.expires_at>clock_timestamp() AND r.grant_expires_at>clock_timestamp()`,[browser,normalizedLogin(login)]);
      return permitted(r?.user_id)&&grantMatchesMode(r.binding_id)?{ready:true,expiresAt:r.grant_expires_at,...(contactMode?{requiresCode:true}:{})}:{ready:false};
    },
    async list(page=0){
      ensure(Number.isSafeInteger(page)&&page>=0&&page<=10000,400,'Некорректная страница.');
      const state=await settings({query});
      const {rows}=await query(`SELECT r.id,u.nickname,u.public_id::text AS public_id,u.login,r.created_at,CASE WHEN r.status IN ${open} AND (r.expires_at<=clock_timestamp() OR r.grant_expires_at<=clock_timestamp()) THEN 'expired' ELSE r.status END AS status FROM admin_recovery_requests r JOIN users u ON u.id=r.user_id WHERE r.user_id=ANY($2::uuid[]) ORDER BY r.created_at DESC,r.id DESC LIMIT 21 OFFSET $1`,[page*20,members]);
      return {enabled:enabled()&&!!state?.enabled,canEnable:enabled(),verificationAvailable:enabled(),identityMode:contactMode?'trusted-contact':'independent',items:rows.slice(0,20),more:rows.length>20};
    },
    async decide(req,proof){
      const {id,decision}=req.body||{};ensure(validId(id)&&['challenge','approve','deny'].includes(decision),400,'Некорректное решение.');req.target=id;req.operation='recovery_decision';
      if(decision==='deny')return ownerWrite(req,proof,async db=>{
        const changed=await db.query(`UPDATE admin_recovery_requests SET status='denied',browser_hash=NULL,binding_id=NULL,grant_expires_at=NULL,decided_at=clock_timestamp() WHERE id=$1 AND status IN ${open} RETURNING id`,[id]);ensure(changed.rowCount===1,409,generic);await audit(req,'recovery_deny','ok',null,db);return {ok:true};
      });
      if(decision==='challenge')return ownerWrite(req,proof,async db=>{
        const r=await target(db,id);ensure(!contactMode&&r.status==='pending_identity',409,generic);
        const p=await provider(()=>channel.challenge(r));
        ensure(new Date(r.expires_at).getTime()>now(),409,generic);
        await db.query("UPDATE admin_recovery_requests SET status='challenge_sent',binding_id=$2 WHERE id=$1",[id,p.bindingId]);
        await audit(req,'recovery_challenge','ok',null,db);return {ok:true};
      });
      if(contactMode)return ownerWrite(req,proof,async db=>{
        const r=await target(db,id);
        ensure(r.status==='pending_identity'&&req.body?.identityConfirmed===true,409,'Подтверди личность через ранее известный контакт.');
        const expiry=new Date(now()+grantLifetime);
        ensure(new Date(r.expires_at).getTime()>expiry.getTime(),409,'Срок запроса слишком близок к завершению.');
        const handoff=contact.issue(r);
        await db.query("UPDATE admin_recovery_requests SET status='approved',binding_id=$2,grant_expires_at=$3,decided_at=clock_timestamp() WHERE id=$1",[id,handoff.bindingId,expiry]);
        await audit(req,'recovery_approve','ok',null,db);
        return {ok:true,status:'approved',handoffCode:handoff.code};
      });
      // Owner approval is NOT identity evidence. Require an independently signed
      // assertion of claimant authentication AND authorization of this browser binding.
      return ownerWrite(req,proof,async db=>{
        const r=await target(db,id);ensure(r.status==='challenge_sent',409,generic);
        await provider(()=>channel.verified(r,r.binding_id));
        const expiry=new Date(now()+grantLifetime);
        ensure(new Date(r.expires_at).getTime()>expiry.getTime(),409,'Срок запроса слишком близок к завершению.');
        await db.query("UPDATE admin_recovery_requests SET status='approved',grant_expires_at=$2,decided_at=clock_timestamp() WHERE id=$1",[id,expiry]);
        await audit(req,'recovery_approve','ok',null,db);return {ok:true,status:'approved'};
      });
    },
    async complete({login,secret,password,confirmation,code}){
      const browser=browserBinding(secret);
      ensure(enabled()&&normalizedLogin(login)&&browser&&typeof password==='string'&&password.length>=12&&password.length<=128&&password===confirmation,400,'Проверь данные восстановления.');
      const revoked=await transaction(async db=>{
        ensure(enabled()&&(await settings(db,true))?.enabled,403,generic);
        const {rows:[candidate]}=await db.query("SELECT r.id FROM admin_recovery_requests r JOIN users u ON u.id=r.user_id WHERE r.browser_hash=$1 AND u.login=$2 AND r.status='approved'",[browser,normalizedLogin(login)]);
        ensure(candidate,403,generic);
        const r=await target(db,candidate.id);
        ensure(r.status==='approved'&&r.browser_hash===browser&&new Date(r.grant_expires_at).getTime()>now(),403,generic);
        ensure(grantMatchesMode(r.binding_id),403,generic);
        if(contactMode)ensure(contact.verify(r,typeof code==='string'?code.trim():code),403,'Код восстановления неверен или недоступен.');
        else await provider(()=>channel.active(r,r.binding_id));
        const hash=await hashPassword(password);
        ensure(enabled()&&new Date(r.grant_expires_at).getTime()>now()&&new Date(r.expires_at).getTime()>now(),403,generic);
        await db.query('UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2',[hash,r.user_id]);
        const sessions=await db.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL RETURNING id',[r.user_id]);
        await db.query('DELETE FROM recovery_codes WHERE user_id=$1',[r.user_id]);
        await db.query("UPDATE admin_recovery_requests SET status='completed',browser_hash=NULL,binding_id=NULL,grant_expires_at=NULL,decided_at=clock_timestamp() WHERE id=$1",[r.id]);
        await auditUser(db,r,'recovery_completed');return sessions.rows;
      });
      for(const row of revoked)try{revokeSocket(row.id);}catch{/* DB sessions already revoked */}
      return {ok:true};
    },
    async setEnabled(req,proof){
      const value=req.body?.enabled;ensure(typeof value==='boolean',400,'Некорректное состояние.');req.operation='recovery_toggle';
      return transaction(async db=>{
        await lockOwner(req,db,proof);await settings(db,true);ensure(!value||enabled(),409,'Подтверждение личности не настроено.');
        await db.query('UPDATE admin_recovery_settings SET enabled=$1 WHERE singleton=true',[value]);
        if(!value)await db.query(`UPDATE admin_recovery_requests SET status='cancelled',browser_hash=NULL,binding_id=NULL,grant_expires_at=NULL,decided_at=clock_timestamp() WHERE status IN ${open}`);
        await audit(req,value?'recovery_enable':'recovery_disable','ok',null,db);return {ok:true,enabled:value};
      });
    }
  };
}
