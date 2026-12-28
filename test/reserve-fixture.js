// Disposable HTTP fixture for the recovery routes. No bootstrap, live pool, worker or external service.
import {PGlite} from '@electric-sql/pglite';
import {randomBytes,randomUUID} from 'node:crypto';
import {registerHooks} from 'node:module';
import {once} from 'node:events';
import http from 'node:http';
import https from 'node:https';
import express from 'express';
import {Server} from 'socket.io';
import argon2 from 'argon2';
import {migrationFiles} from '../src/server/db/migrations.js';
import {fixtureMigration} from './fixture-migrations.js';

let db,before;
function client(connection){
  return {async query(sql,params){
    const r=await connection.query(sql,params);
    return {...r,rowCount:r.rows.length||r.affectedRows||0};
  }};
}
export const query=(...args)=>client(db).query(...args);
export async function transaction(work){
  const first=before;before=null;
  await first?.();
  return db.transaction(tx=>work(client(tx)));
}

export async function reserveFixture(tls,{reviews={},setup,withVK=false}={}){
  if(db||process.env.REMEDIUM_TEST_NEON_QA==='1')throw Error('Requires a fresh local test process');
  const owner=randomUUID(),member=randomUUID(),outside=randomUUID();
  const secret=()=>randomBytes(24).toString('base64url');
  const passwords=[secret(),secret(),secret()];
  delete process.env.DATABASE_URL;
  for(const name of Object.keys(process.env))if(/^(REMEDIUM_|SUPABASE_|UPSTASH_|CINEMA_)/.test(name))delete process.env[name];
  Object.assign(process.env,{NODE_ENV:'test',REMEDIUM_VK_REVIEWS:JSON.stringify(reviews),REMEDIUM_PRIVATE_IDS:owner+','+member,
    REMEDIUM_RECOVERY_REQUESTS:'1',REMEDIUM_RECOVERY_IDENTITY_MODE:'trusted-contact',
    REMEDIUM_RECOVERY_BROWSER_KEY:randomBytes(32).toString('base64url')});
  db=await PGlite.create();
  const app=express();
  const server=tls?https.createServer(tls,app):http.createServer(app);
  const io=new Server(server);
  const close=async()=>{await io.close();await db.close();};
  try{
    const end=migrationFiles.indexOf(withVK?'029_vk_source_reviews.sql':'027_admin_recovery.sql');
    if(end<0)throw Error('Missing recovery schema');
    for(const name of migrationFiles.slice(0,end+1)){
      if(Number(name.slice(0,3))>(withVK?29:27))throw Error('Unexpected migration');
      await db.exec(await fixtureMigration(name,owner));
      if(name==='001_accounts.sql'){
        for(const [i,id] of [owner,member,outside].entries()){
          await query(`INSERT INTO users(id,login,nickname,password_hash,friend_code,created_at)
            VALUES($1,$2,$2,$3,$2,now()-$4::int*interval '1 minute')`,
            [id,'fixture_'+i,await argon2.hash(passwords[i]),3-i]);
        }
      }
    }
    // Substitute the database adapter only. Use actual pair checks, middleware, routes and SQL.
    const pool=new URL('../src/server/db/pool.js',import.meta.url).href;
    const hooks=registerHooks({resolve(spec,context,next){
      const result=next(spec,context);
      return result.url===pool?{...result,url:import.meta.url}:result;
    }});
    try{
      const {registerHttp}=await import('../src/server/http/app.js');
      const {registerPublicAssets}=await import('../src/server/http/public-assets.js');
      registerHttp(app,io,express);
      if(tls)registerPublicAssets(app,express);
      await setup?.(io);
    }finally{hooks.deregister();}
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin=(tls?'https':'http')+'://127.0.0.1:'+server.address().port;
    process.env.APP_ORIGIN=origin;
    return {origin,owner,member,outside,passwords,close,query,beforeTransaction(fn){before=fn;}};
  }catch(error){await close();throw error;}
}
