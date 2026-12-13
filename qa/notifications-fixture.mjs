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
  const videoFile=join(directory,'movie.mp4');
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=128x72:rate=15',
    '-t','32','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',videoFile]);
  const videos=new Map([['/qa-video.mp4',await readFile(videoFile)]]);
  if(process.env.REMEDIUM_QA_WEBM==='1'){
    const webm=join(directory,'movie.webm');
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=128x72:rate=15',
      '-t','32','-c:v','libvpx','-deadline','realtime',webm]);
    videos.set('/qa-video.webm',await readFile(webm));
  }
  const pwa=process.argv.includes('--pwa');
  const appKeys=pwa?generateVAPIDKeys():null;
  const appOptions=appKeys?{preload:fileURLToPath(new URL('../test/push-transport-fixture.js',import.meta.url)),env:{
    REMEDIUM_TEST_PUSH_LOG:join(directory,'push-log'),
    REMEDIUM_VAPID_PUBLIC:appKeys.publicKey,REMEDIUM_VAPID_PRIVATE:appKeys.privateKey,
    REMEDIUM_VAPID_SUBJECT:'https://fixture.invalid/'
  }}:{};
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
      if(videos.has(req.url)){
        const video=videos.get(req.url);
        const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
        const start=range?Number(range[1]):0;
        const end=range?.[2]?Math.min(Number(range[2]),video.length-1):video.length-1;
        if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+video.length}).end();return;}
        const headers={'Content-Type':req.url.endsWith('.webm')?'video/webm':'video/mp4','Accept-Ranges':'bytes','Content-Length':end-start+1};
        if(range)headers['Content-Range']=`bytes ${start}-${end}/${video.length}`;
        res.writeHead(range?206:200,headers).end(video.subarray(start,end+1));
        return;
      }
      if(!target){res.writeHead(503).end();return;}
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
  await db.query("INSERT INTO friendships(user_a_id,user_b_id,requester_id,status,accepted_at) VALUES(least($1::uuid,$2),greatest($1,$2),$2,'accepted',now())",[alice,bob]);
  await db.query("INSERT INTO friendships(user_a_id,user_b_id,requester_id,status) VALUES(least($1::uuid,$2),greatest($1,$2),$2,'pending')",[alice,eve]);
  await db.query('INSERT INTO conversations(id,user_a_id,user_b_id) VALUES($1,least($2::uuid,$3),greatest($2,$3))',[dialog,alice,bob]);
  await db.query('INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3)',[dialog,alice,bob]);
  await db.query("INSERT INTO direct_messages(conversation_id,sender_id,client_id,body) VALUES($1,$2,$3,'Тестовое сообщение для проверки диалога'),($1,$2,$4,'Второе сообщение')",[dialog,bob,randomUUID(),randomUUID()]);
  await db.query("INSERT INTO user_achievements(user_id,achievement_id,notified_at) VALUES($1,'first-frame',now())",[alice]);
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
