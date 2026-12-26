// Optional PC.10 SDK test on schema 027. No bootstrap, remote database or migrations beyond 027.
import {execFileSync} from 'node:child_process';
import {registerHooks} from 'node:module';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {reserveFixture} from '../test/reserve-fixture.js';

if(process.stdout.isTTY||process.stdin.isTTY)throw Error('Use the SDK browser harness');
const pem=execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
  '-subj','/CN=localhost','-keyout','-','-out','-'],{stdio:['ignore','pipe','ignore']});
const reviews=Object.fromEntries([20,23].map(id=>['-10_'+id,
  {rights:true,available:true,embed:'https://vkvideo.ru/video_ext.php?oid=-10&id='+id}]));
reviews['-10_21']={available:false};
let shutdown;
const f=await reserveFixture({cert:pem,key:pem},{reviews,async setup(io){
  // The missing 028 preference is unrelated to playback. Use the existing default badges.
  const symbols=new URL('../src/server/realtime/personal-symbols.js',import.meta.url).href;
  const hook=registerHooks({resolve(spec,ctx,next){
    if(spec!=='./personal-symbols.js'||!ctx.parentURL?.endsWith('/realtime/index.js'))return next(spec,ctx);
    const stub='export * from '+JSON.stringify(symbols)+';export async function loadSymbols(){}';
    return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(stub)};
  }});
  try{
    const {installRealtime}=await import('../src/server/realtime/index.js');
    ({shutdown}=installRealtime(io,async()=>{}));
  }finally{hook.deregister();}
}});
async function session(id){
  const token=randomBytes(32).toString('base64url');
  await f.query("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    [randomUUID(),id,createHash('sha256').update(token).digest('hex')]);
  return {cookie:'__Host-rc-session='+token};
}
try{
  for(const id of [f.owner,f.member])await f.query('INSERT INTO profile_privacy(user_id,settings) VALUES($1,$2)',
    [id,JSON.stringify({remediumThemeInvitation20261208:'keep'})]);
  process.stdout.write(JSON.stringify({origin:f.origin,owner:await session(f.owner),alice:await session(f.member)})+'\n');
  for await(const _ of process.stdin)break;
}finally{await shutdown();}
