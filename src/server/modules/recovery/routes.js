import {query,transaction} from '../../db/pool.js';
import {wrap,ensure,limiter} from '../../http/helpers.js';
import {audit,verify,lockOwner} from '../control/access.js';
import {hashRecoveryPassword} from '../auth/index.js';
import {createRecoveryService,normalizedLogin,browserCookie,browserCookieOptions,browserCookieAge,createBrowserCookieCodec,browserSecret} from './service.js';
import {createChannel,createContactHandoff} from './channel.js';
const identityMode=process.env.REMEDIUM_RECOVERY_IDENTITY_MODE||'independent';
const contact=identityMode==='trusted-contact'?createContactHandoff(process.env.REMEDIUM_RECOVERY_BROWSER_KEY):null;
const channel=identityMode==='independent'?createChannel({origin:process.env.REMEDIUM_RECOVERY_PROVIDER_ORIGIN,key:process.env.REMEDIUM_RECOVERY_PROVIDER_KEY,publicKey:process.env.REMEDIUM_RECOVERY_PROVIDER_PUBLIC_KEY}):null;
const cookieCodec=createBrowserCookieCodec(process.env.REMEDIUM_RECOVERY_BROWSER_KEY);
const serviceFor=revokeSocket=>createRecoveryService({query,transaction,ensure,lockOwner,audit,channel,contact,hashPassword:hashRecoveryPassword,revokeSocket,available:()=>process.env.REMEDIUM_RECOVERY_REQUESTS==='1'&&!!cookieCodec});
const byIp=limiter(6,60000,r=>r.ip), redeemByIp=limiter(8,60000,r=>r.ip), statusByIp=limiter(30,60000,r=>r.ip);
export function mountRecoveryRequest(app,revokeSocket){
  const service=serviceFor(revokeSocket);
  app.post('/api/auth/recovery-request',wrap(async(req,res)=>{
    ensure(req.is('application/json'),415,'Нужен JSON.');byIp(req);
    ensure(normalizedLogin(req.body?.login),400,'Укажи логин.');
    // Always use the same response/cookie shape, even for an unknown account.
    const secret=cookieCodec?(cookieCodec.read(req.headers.cookie)||browserSecret()):null;
    const result=await service.submit(req.body.login,secret);
    if(cookieCodec)res.cookie(browserCookie,cookieCodec.issue(secret),{...browserCookieOptions,maxAge:browserCookieAge});
    res.status(202).json(result);
  }));
  app.post('/api/auth/recovery-status',wrap(async(req,res)=>{
    ensure(req.is('application/json'),415,'Нужен JSON.');statusByIp(req);
    res.json(await service.status(req.body?.login,cookieCodec?.read(req.headers.cookie)));
  }));
  app.post('/api/auth/recovery-complete',wrap(async(req,res)=>{
    ensure(req.is('application/json'),415,'Нужен JSON.');redeemByIp(req);
    const {login,password,confirmation,code}=req.body||{};
    const result=await service.complete({login,password,confirmation,code,secret:cookieCodec?.read(req.headers.cookie)});
    res.clearCookie(browserCookie,browserCookieOptions).json(result);
  }));
}
export function mountRecoveryControl(app){
  const service=serviceFor();
  app.get('/api/admin/recovery-requests',wrap(async(req,res)=>{
    const page=req.query.page??'0';ensure(typeof page==='string'&&/^\d{1,5}$/.test(page),400,'Некорректная страница.');res.json(await service.list(Number(page)));
  }));
  app.post('/api/admin/recovery-requests/decision',wrap(async(req,res)=>{
    const proof=await verify(req);res.json(await service.decide(req,proof));
  }));
  app.post('/api/admin/recovery-requests/settings',wrap(async(req,res)=>{
    const proof=await verify(req);res.json(await service.setEnabled(req,proof));
  }));
}
