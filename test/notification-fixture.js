import argon2 from 'argon2';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {PGLiteSocketServer} from '@electric-sql/pglite-socket';
import {migrationFiles} from '../src/server/db/migrations.js';
import {fixtureMigration} from './fixture-migrations.js';
import {nativePostgresFixture} from './native-postgres-fixture.js';

const root=fileURLToPath(new URL('../',import.meta.url));
export async function notificationFixture({preMigration}={}) {
  const native=process.env.REMEDIUM_TEST_NATIVE_PG==='1';
  let db,database,closeDB;
  if(native)({db,database,close:closeDB}=await nativePostgresFixture());
  else {
    db=await PGlite.create();
    let bridge;
    closeDB=async()=>{try{await bridge?.stop();}finally{await db.close();}};
    try{
      bridge=new PGLiteSocketServer({db,port:0,host:'127.0.0.1',maxConnections:12});
      await bridge.start();
      const endpoint=new URL('postgresql://'+bridge.getServerConn().split('://').at(-1));
      database='postgresql://postgres:postgres@'+endpoint.host+'/postgres';
    }catch(error){
      try{await closeDB();}
      catch(cleanup){throw new AggregateError([error,cleanup],'Loopback fixture startup and cleanup failed');}
      throw error;
    }
  }
  const password=randomBytes(24).toString('hex');
  const owner=randomUUID(),alice=randomUUID(),bob=randomUUID(),eve=randomUUID();
  const running=new Set();
  async function close() {
    try{await Promise.all([...running].map(app=>app.stop()));}
    finally{await closeDB();}
  }
  try{
    await db.exec('CREATE TABLE schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    for(const name of migrationFiles) {
      if(name==='021_notifications.sql')await preMigration?.({db,owner,alice,bob,eve});
      await db.exec(await fixtureMigration(name,owner)+"\nINSERT INTO schema_migrations(name) VALUES ('"+name+"');");
      if(name==='001_accounts.sql'){
        for(const [id,login,nickname] of [[owner,'qa_owner','Владелец QA'],[alice,'qa_alice','Алиса'],[bob,'qa_bob','Борис'],[eve,'qa_eve','Ева']]){
          await db.query("INSERT INTO users(id,login,nickname,password_hash,friend_code,created_at) VALUES($1,$2,$3,'$argon2id$fixture',$2,now()-$4::int*interval '1 minute')",
            [id,login,nickname,4-[owner,alice,bob,eve].indexOf(id)]);
        }
      }
    }
    await db.query('UPDATE users SET password_hash=$1 WHERE id=$2',[await argon2.hash(password),owner]);
  } catch(error){await close();throw error;}

  async function session(id) {
    const raw=randomBytes(32).toString('base64url');
    const sessionId=randomUUID();
    await db.query("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
      [sessionId,id,createHash('sha256').update(raw).digest('hex')]);
    return {id,cookie:'__Host-rc-session='+raw};
  }

  async function start(cwd=root,appOrigin,{preload,env={}}={}) {
    const listener=net.createServer().listen(0,'127.0.0.1');
    await once(listener,'listening');
    const {port}=listener.address();
    await new Promise(resolve=>listener.close(resolve));
    const origin='http://127.0.0.1:'+port;
    const args=preload?['--import',preload,'server.js']:['server.js'];
    const ensemble=!Object.hasOwn(env,'REMEDIUM_PRIVATE_IDS');
    if(ensemble)args.unshift('--import',fileURLToPath(new URL('./ensemble-fixture.js',import.meta.url)));
    const child=spawn(process.execPath,args,{cwd,env:{...process.env,NODE_ENV:'test',
      RC_FIXTURE_IDS:[owner,alice,bob,eve].join(','),REMEDIUM_VK_REVIEWS:'',DATABASE_URL:database,REMEDIUM_PGLITE:native?'0':'1',PORT:String(port),APP_ORIGIN:appOrigin||origin,
      CINEMA_DATA_DIR:'',CINEMA_ADMIN_LOGIN:'',CINEMA_ADMIN_SECRET:'',SUPABASE_URL:'',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:'',
      UPSTASH_REDIS_REST_URL:'',UPSTASH_REDIS_REST_TOKEN:'',
      REMEDIUM_VAPID_PUBLIC:'',REMEDIUM_VAPID_PRIVATE:'',REMEDIUM_VAPID_SUBJECT:'',...env},stdio:['ignore','pipe','pipe']});
    let logs='';
    for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{logs=(logs+data).slice(-6000);});
    const app={origin,async stop(){
      if(child.exitCode===null&&child.signalCode===null){
        const exited=once(child,'exit');
        child.kill('SIGTERM');
        if(!await Promise.race([exited.then(()=>true),delay(5000,false,{ref:false})])){
          child.kill('SIGKILL');await exited;
        }
      }
      running.delete(app);
    }};
    running.add(app);
    for(let i=0;i<100;i++){
      const ready=await fetch(origin+'/ready',{signal:AbortSignal.timeout(800)}).then(res=>res.ok).catch(()=>false);
      if(ready)return app;
      if(child.exitCode!==null)break;
      await delay(80);
    }
    await app.stop();
    throw new Error('Isolated server failed readiness: '+logs);
  }

  return {db,password,owner,alice,bob,eve,session,start,close};
}
