import {createServer} from 'node:https';
import {request} from 'node:http';
import {connect} from 'node:net';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {generateVAPIDKeys} from 'web-push';
import {notificationFixture} from '../test/notification-fixture.js';

const fixture=await notificationFixture();
const {db,alice,bob,eve,owner}=fixture;
const directory=await mkdtemp(join(tmpdir(),'rc-browser-tls-'));
const proxies=[];
try{
  const key=join(directory,'key.pem'),cert=join(directory,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
    '-keyout',key,'-out',cert],{stdio:'ignore'});
  const tls={key:await readFile(key),cert:await readFile(cert)};
  const pwa=process.argv.includes('--pwa');
  const appKeys=pwa?generateVAPIDKeys():null;
  const appOptions=appKeys?{preload:fileURLToPath(new URL('../test/push-transport-fixture.js',import.meta.url)),env:{
    REMEDIUM_TEST_PUSH_LOG:join(directory,'push-log'),
    REMEDIUM_VAPID_PUBLIC:appKeys.publicKey,REMEDIUM_VAPID_PRIVATE:appKeys.privateKey,
    REMEDIUM_VAPID_SUBJECT:'https://fixture.invalid/'
  }}:{};
  appOptions.env={...appOptions.env,REMEDIUM_VK_REVIEWS:JSON.stringify({
    '-10_20':{rights:true,available:true,embed:'https://vkvideo.ru/video_ext.php?oid=-10&id=20'},
    '-10_23':{rights:true,available:true,embed:'https://vkvideo.ru/video_ext.php?oid=-10&id=23'},
    '-10_21':{available:false}
  })};
  if(process.env.RC_PAIR_BROWSER==='1')appOptions.env.REMEDIUM_PRIVATE_IDS=[owner,alice].join(',');
  // Existing profiles have already answered the one-time invitation. Controls
  // QA separately covers the first visit and the actual authenticated choice.
  if(process.env.RC_FIRST_THEME_OFFER!=='1'){
    await db.query(`INSERT INTO profile_privacy(user_id,settings) VALUES($1,$2::jsonb)
      ON CONFLICT(user_id) DO UPDATE SET settings=profile_privacy.settings||excluded.settings`,
      [alice,JSON.stringify({remediumThemeInvitation20261208:'keep'})]);
  }
  const fresh=process.env.RC_FRESH_BROWSER==='1';
  if(fresh){
    appOptions.preload=fileURLToPath(new URL('../test/avatar-storage-fixture.js',import.meta.url));
    Object.assign(appOptions.env,{SUPABASE_URL:'https://cinema-avatar-fixture.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture-only',TEST_AVATAR_DIR:directory});
    for(const [id,name] of [[alice,'Кинозритель'],[bob,'Ева'],[eve,'Александр С Очень Длинным Именем']])
      await db.query('UPDATE users SET nickname=$1 WHERE id=$2',[name,id]);
  }
  const worker=pwa?await readFile(new URL('../public/remedium-sw.js',import.meta.url),'utf8'):'';
  async function browserSite(cwd){
    let target, update=false, offline=false;
    const connections=new Set();
    const proxy=createServer(tls,(req,res)=>{
      if(pwa&&!cwd&&req.method==='POST'&&['/qa-offline','/qa-online'].includes(req.url)){
        offline=req.url==='/qa-offline';res.writeHead(204).end();return;
      }
      if(offline){res.destroy();return;}
      if(pwa&&!cwd&&req.url==='/qa-sw-update'&&req.method==='POST'){
        update=true;res.writeHead(204).end();return;
      }
      if(pwa&&!cwd&&update&&req.url==='/remedium-sw.js'){
        res.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'no-cache','Service-Worker-Allowed':'/'})
          .end(worker.replace("prefix+'v1'","prefix+'v2'"));
        return;
      }
      const upstream=request(target+req.url,{method:req.method,headers:req.headers},reply=>{
        res.writeHead(reply.statusCode,reply.headers);
        reply.pipe(res);
      });
      upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
      req.pipe(upstream);
    });
    proxy.on('connection',socket=>{
      connections.add(socket);socket.once('close',()=>connections.delete(socket));
    });
    proxy.on('upgrade',(req,socket,head)=>{
      if(!target){socket.destroy();return;}
      const upstream=connect(Number(new URL(target).port),'127.0.0.1',()=>{
        const headers=Object.entries(req.headers).map(([name,value])=>name+': '+value);
        upstream.write([req.method+' '+req.url+' HTTP/1.1',...headers,'',''].join('\r\n'));
        if(head.length)upstream.write(head);
        socket.pipe(upstream).pipe(socket);
      });
      upstream.on('error',()=>socket.destroy());
      socket.on('error',()=>upstream.destroy());
      socket.on('close',()=>upstream.destroy());
    });
    proxy.listen(0,'127.0.0.1');
    await once(proxy,'listening');
    proxies.push(()=>{for(const socket of connections)socket.destroy();proxy.close();});
    const origin='https://127.0.0.1:'+proxy.address().port;
    target=(await fixture.start(cwd,origin,cwd?undefined:appOptions)).origin;
    return origin;
  }
  const dialog=randomUUID();
  if(!fresh){
  await db.query("INSERT INTO friendships(user_a_id,user_b_id,requester_id,status,accepted_at) VALUES(least($1::uuid,$2),greatest($1,$2),$2,'accepted',now())",[alice,bob]);
  await db.query("INSERT INTO friendships(user_a_id,user_b_id,requester_id,status) VALUES(least($1::uuid,$2),greatest($1,$2),$2,'pending')",[alice,eve]);
  await db.query('INSERT INTO conversations(id,user_a_id,user_b_id) VALUES($1,least($2::uuid,$3),greatest($2,$3))',[dialog,alice,bob]);
  await db.query('INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3)',[dialog,alice,bob]);
  await db.query("INSERT INTO direct_messages(conversation_id,sender_id,client_id,body) VALUES($1,$2,$3,'Тестовое сообщение для проверки диалога'),($1,$2,$4,'Второе сообщение')",[dialog,bob,randomUUID(),randomUUID()]);
  await db.query("INSERT INTO user_achievements(user_id,achievement_id,notified_at) VALUES($1,'first-frame',now())",[alice]);
  }
  if(process.env.RC_HISTORY_SCROLL==='1'){
    // Three pages of local history with duplicate titles, long captions and ratings.
    await db.query("INSERT INTO cinema_rooms(id,owner_id) VALUES('scroll-qa',$1)",[alice]);
    await db.query(`INSERT INTO watch_sessions(id,room_id,movie_id,movie_title,poster_key,media_type,started_at,updated_at,ended_at,status)
      SELECT gen_random_uuid(),'scroll-qa','test-'||n,
        CASE n WHEN 1 THEN 'Один дома' WHEN 2 THEN 'Интерстеллар' WHEN 3 THEN 'Чёрное зеркало'
          WHEN 4 THEN 'Аватар: Пламя и пепел' WHEN 5 THEN repeat('Длинноеназвание',12)
          WHEN 6 THEN 'Один дома' ELSE 'Фильм '||n END,
        (ARRAY['posters/home-alone-771.webp','posters/interstellar-157336.webp',
          'posters/black-mirror-42009.webp','posters/avatar-fire-and-ash-83533.webp'])[(n-1)%4+1],
        'video',now()-n*interval '1 day',now()-n*interval '1 day'+interval '2 hours',
        now()-n*interval '1 day'+interval '2 hours','completed' FROM generate_series(1,106) n`);
    await db.query(`INSERT INTO watch_participants(watch_session_id,user_id,credited_seconds)
      SELECT id,$1,5731 FROM watch_sessions WHERE room_id='scroll-qa'`,[process.env.RC_INVITATION_BROWSER==='1'?owner:alice]);
    await db.query("INSERT INTO film_ratings(user_id,movie_id,score) VALUES($1,'test-3',10),($1,'test-5',7)",[alice]);
  }
  if(process.env.RC_INVITATION_BROWSER==='1'){
    const argon2=await import('argon2');
    await db.query('UPDATE users SET password_hash=$1 WHERE id=$2',[await argon2.hash(fixture.password),alice]);
  }
  const [a,a2,b,e,o]=await Promise.all([alice,alice,bob,eve,owner].map(fixture.session));
  const origin=await browserSite();
  const baseline=process.argv[2]?await browserSite(process.argv[2]):null;
  console.log(JSON.stringify({password:fixture.password,origin,baseline,alice:a,alice2:a2,bob:b,eve:e,owner:o,dialog}));
  await new Promise(resolve=>{
    process.once('SIGINT',resolve);
    process.once('SIGTERM',resolve);
    process.stdin.resume();
    process.stdin.once('end',resolve);
  });
} finally {
  for(const stop of proxies)stop();
  try{await fixture.close();}finally{await rm(directory,{recursive:true,force:true});}
}
