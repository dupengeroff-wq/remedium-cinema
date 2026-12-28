// Local HTTP, Socket.IO and VK browser fixture on schema 029.
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {reserveFixture} from '../test/reserve-fixture.js';

if(process.stdout.isTTY||process.stdin.isTTY)throw Error('Use the SDK browser harness');
const pem=execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
  '-subj','/CN=localhost','-keyout','-','-out','-'],{stdio:['ignore','pipe','ignore']});
const reviews=Object.fromEntries([20,23].map(id=>['-10_'+id,
  {rights:true,available:true,embed:'https://vkvideo.ru/video_ext.php?oid=-10&id='+id}]));
reviews['-10_21']={available:false};
let shutdown;
const f=await reserveFixture({cert:pem,key:pem},{reviews,withVK:true,async setup(io){
  const {installRealtime}=await import('../src/server/realtime/index.js');
  ({shutdown}=installRealtime(io,async()=>{}));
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
