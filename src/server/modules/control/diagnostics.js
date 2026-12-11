// Fixed vocabulary only. Never accept a raw error, URL, body, user ID or stack.
const codes={
  start:['info','Запуск процесса'],api:['error','Ошибка API'],server:['error','Ответ сервера 5xx'],
  database:['critical','Ошибка PostgreSQL'],socket:['warning','Сбой соединения Socket.IO'],
  auth:['warning','Отказ при входе'],push:['warning','Ошибка отправки Web Push'],
  queue:['error','Ошибка фоновой очереди'],external:['warning','Нет ответа GitHub']
};
const buckets=new Map();
let requests=0,errors=0,apiCount=0,elapsed=0,disconnects=0;
function prune(now){
  for(const [key,row] of buckets){
    if(now-row.at<=86400000&&buckets.size<=360)break;
    buckets.delete(key);
  }
}
export function event(code){
  if(!Object.hasOwn(codes,code))return;
  const at=Date.now(),key=code+Math.floor(at/300000);
  const [level,label]=codes[code];
  const row=buckets.get(key)||{code,level,label,count:0};
  buckets.set(key,{...row,at,count:row.count+1});
  if(code==='socket')disconnects++;
  prune(at);
}
event('start');
export function observe(req,res,next){
  const start=performance.now(),api=req.path.startsWith('/api/'),login=req.path==='/api/auth/login';
  res.once('finish',()=>{
    requests++;
    if(api){apiCount++;elapsed+=performance.now()-start;}
    if(res.statusCode>=500){errors++;event(api?'api':'server');}
    if(login&&[401,403,429].includes(res.statusCode))event('auth');
  });
  next();
}
export function diagnosticRows(){
  prune(Date.now());
  return [...buckets.values()].sort((a,b)=>b.at-a.at);
}
export function performanceData(io){
  const sockets=[...io.sockets.sockets.values()].filter(s=>s.connected&&s.data.auth&&Date.parse(s.data.auth.expires_at)>Date.now());
  const participants=sockets.filter(s=>s.data.room);
  const cpu=process.cpuUsage(),uptime=process.uptime();
  return {requests,errors,apiCount,latency:apiCount?Math.round(elapsed/apiCount):null,disconnects,
    uptime:Math.floor(uptime),memory:Math.round(process.memoryUsage().rss/1048576),
    cpu:Math.round((cpu.user+cpu.system)/Math.max(1,uptime)/10000*10)/10,
    sockets:sockets.length,online:new Set(sockets.map(s=>s.data.auth.id)).size,
    rooms:new Set(participants.map(s=>s.data.room)).size,
    participants:new Set(participants.map(s=>s.data.auth.id)).size,connections:participants.length};
}
