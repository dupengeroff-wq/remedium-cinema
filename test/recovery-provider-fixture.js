// Test preload only. Refuses any nonlocal database and any nonfixture account.
import {sign,createPrivateKey} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const db=new URL(process.env.DATABASE_URL||'invalid:'), dir=process.env.RC_RECOVERY_FIXTURE_DIR;
if(process.env.NODE_ENV!=='test'||!['127.0.0.1','localhost','[::1]'].includes(db.hostname)||!dir||!process.env.RC_RECOVERY_FIXTURE_USERS)throw Error('Recovery fixture is local-test only');
const users=new Set(process.env.RC_RECOVERY_FIXTURE_USERS.split(','));
const priv=createPrivateKey(process.env.RC_RECOVERY_FIXTURE_PRIVATE_KEY), native=globalThis.fetch;
const provider='https://recovery-provider.example.invalid';
const no=()=>new Response('{}',{status:403});
globalThis.fetch=async (input,options)=>{
  const url=new URL(input instanceof Request?input.url:input);
  if(url.origin!==provider)return native(input,options);
  if(options?.headers?.Authorization!=='Bearer '+process.env.REMEDIUM_RECOVERY_PROVIDER_KEY)return no();
  const b=JSON.parse(options.body),step=url.pathname.split('/').at(-1);
  if(!users.has(b.accountId)||!/^[-a-f0-9]{36}$/.test(b.requestId)||b.aud!=='remedium-recovery-browser-v2'||!/^([a-f0-9]{64})$/.test(b.browserBinding))return no();
  const bindingId='fixture-binding-'+b.accountId;
  if(step==='challenge')await writeFile(join(dir,b.requestId+'.challenge'),JSON.stringify({accountId:b.accountId,browserBinding:b.browserBinding}),{mode:0o600});
  if(step!=='challenge'){
    const proof=await readFile(join(dir,b.requestId+'.verified'),'utf8').then(JSON.parse).catch(()=>null);
    if(b.bindingId!==bindingId||proof?.accountId!==b.accountId||proof?.browserBinding!==b.browserBinding)return no();
  }
  const time=Date.now(),purpose={challenge:'challenge',verify:'verified',active:'active'}[step];
  if(!purpose)return no();
  const data=Buffer.from(JSON.stringify({aud:b.aud,purpose,requestId:b.requestId,accountId:b.accountId,browserBinding:b.browserBinding,bindingId,enrolledAt:b.requestedAt-100000,issuedAt:time,expiresAt:time+60000,...(step==='challenge'?{}:{browserVerified:true,authenticatedAt:time})}));
  return Response.json({payload:data.toString('base64url'),signature:sign(null,data,priv).toString('base64url')});
};
