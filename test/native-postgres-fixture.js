// A real PostgreSQL server owned by this test process, or an explicitly opted-in
// schema inside the existing, independently verified Neon QA project.
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';

// proud-pond-74026893 / br-wandering-dream-bgrzavok / remedium_qa.
// This is an exact, direct QA compute allowlist, not a generic Neon URL check.
const qaHost='ep-holy-sunset-bg0p98bz.c-9.eu-central-1.aws.neon.tech';
export function isolatedNeonUrl(value){
  let input;
  try{input=new URL(value);}catch{throw new Error('A valid isolated QA connection URL is required.');}
  if(!['postgres:','postgresql:'].includes(input.protocol)||input.hostname!==qaHost||
    !['','5432'].includes(input.port)||input.pathname!=='/remedium_qa'||
    input.username!=='remedium_qa_owner'||!input.password||input.hash){
    throw new Error('Refusing database URL: it is not the verified Neon QA endpoint, database and role.');
  }
  // Reconstruct from the approved endpoint. Discard arbitrary supplied connection
  // options (including search_path), enforce TLS, and never print the password.
  const approved=new URL(`postgresql://remedium_qa_owner@${qaHost}:5432/remedium_qa`);
  approved.password=input.password;
  approved.searchParams.set('sslmode','verify-full');
  return approved;
}

async function isolatedNeonFixture(pg){
  const approved=isolatedNeonUrl(process.env.REMEDIUM_QA_DATABASE_URL);
  const schema='rc_integration_'+randomUUID().replaceAll('-','');
  const ident='"'+schema+'"'; // generated identifier: ASCII letters, underscores and hex only
  const admin=new pg.Pool({connectionString:approved.toString(),max:1,connectionTimeoutMillis:10000});
  let pool,created=false;
  async function close(){
    try{await pool?.end();}
    finally{try{if(created)await admin.query(`DROP SCHEMA ${ident} CASCADE`);}
    finally{await admin.end();}}
  }
  try{
    const {rows:[identity]}=await admin.query(`SELECT current_database() AS database,current_user AS role,
      to_regclass('public.schema_migrations') IS NOT NULL AS initialized,
      to_regclass('qa_pre018.schema_migrations') IS NOT NULL AS historical_fixture`);
    if(identity.database!=='remedium_qa'||identity.role!=='remedium_qa_owner'||!identity.initialized||!identity.historical_fixture){
      throw new Error('Verified QA database markers are missing; refusing writes.');
    }
    await admin.query(`CREATE SCHEMA ${ident}`);created=true;
    approved.searchParams.set('options',`-c search_path=${schema},pg_catalog`);
    const database=approved.toString();
    pool=new pg.Pool({connectionString:database,max:4,connectionTimeoutMillis:10000});
    const {rows:[scope]}=await pool.query('SELECT current_schema() AS schema,current_schemas(false) AS path');
    if(scope.schema!==schema||scope.path.includes('public'))throw new Error('QA search_path isolation failed.');
    return {database,db:{query:(...args)=>pool.query(...args),exec:sql=>pool.query(sql)},close};
  }catch(error){await close();throw error;}
}

export async function nativePostgresFixture(){
  // Validate target before loading pg or opening any connection.
  const remote=process.env.REMEDIUM_TEST_NEON_QA==='1';
  if(remote)isolatedNeonUrl(process.env.REMEDIUM_QA_DATABASE_URL);
  const {default:pg}=await import('pg');
  if(remote)return isolatedNeonFixture(pg);
  if(process.getuid?.()===0)throw new Error('Run isolated PostgreSQL tests as a non-root user.');
  const dir=await mkdtemp(join(tmpdir(),'rc-native-test-'));
  const command=(name,...args)=>execFileSync(name,['-D',dir,...args],{stdio:'pipe'});
  let started=false,pool;
  async function close(){
    try{await pool?.end();}
    finally{try{if(started)command('pg_ctl','-m','fast','-w','stop');}
    finally{await rm(dir,{recursive:true,force:true});}}
  }
  try{
    const listener=net.createServer().listen(0,'127.0.0.1');
    await once(listener,'listening');
    const {port}=listener.address();
    await new Promise((resolve,reject)=>listener.close(error=>error?reject(error):resolve()));
    command('initdb','-U','fixture','-A','trust','-E','UTF8','--locale=C');
    command('pg_ctl','-l',join(dir,'server.log'),'-o',`-h 127.0.0.1 -p ${port} -c unix_socket_directories=''`,'-w','start');
    started=true;
    const database=`postgresql://fixture@127.0.0.1:${port}/postgres`;
    pool=new pg.Pool({connectionString:database,max:4,ssl:false});
    await pool.query('SELECT 1');
    return {database,db:{query:(...args)=>pool.query(...args),exec:sql=>pool.query(sql)},close};
  }catch(error){await close();throw error;}
}
