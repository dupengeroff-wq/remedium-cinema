import {randomUUID} from 'node:crypto';
import {authFor,verifyCurrentPassword} from '../auth/index.js';
import {query} from '../../db/control-pool.js';
import {HttpError,ensure,limiter,sameOrigin,wrap} from '../../http/helpers.js';

const traffic=limiter(120,60000,r=>r.ip);
const attempts=limiter(10,60000,r=>r.user.id);
export async function audit(req,action,result='ok',reason=null,db={query}){
  const {rows:[row]}=await db.query(`INSERT INTO control_audit(request_id,actor,action,target,result,reason)
    VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
    [req.controlId,req.user?.id||null,action,req.target||null,result,reason]);
  return row.id;
}
export const guard=wrap(async(req,res,next)=>{
  req.controlId=randomUUID();
  res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
    'X-Robots-Tag':'noindex, nofollow','Cross-Origin-Resource-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    'X-Frame-Options':'SAMEORIGIN','Permissions-Policy':'camera=(), microphone=(), geolocation=()'});
  traffic(req);
  req.user=await authFor(req,{touch:false,db:query});
  ensure(req.user,401,'Войди на сайт.');
  ensure(req.user.can_control,403,'Доступ закрыт.');
  ensure(!req.get('Sec-Fetch-Site')||['same-origin','none'].includes(req.get('Sec-Fetch-Site')),403,'Открой панель с сайта.');
  ensure(sameOrigin(req,req.method==='POST'),403,'Недопустимый источник.');
  if(req.method==='POST')ensure(req.is('application/json'),415,'Нужен JSON.');
  next();
});

// Recheck inside every write, serializing against logout, session replacement
// and password rotation. No elevated cookie, bearer credential or client role.
export async function lockOwner(req,db,proof){
  const {rowCount}=await db.query(`SELECT 1 FROM users u JOIN control_owner o ON o.user_id=u.id
    JOIN auth_sessions s ON s.user_id=u.id
    WHERE u.id=$1 AND s.id=$2 AND u.role='creator' AND s.revoked_at IS NULL
      AND s.push_detached_at IS NULL AND s.expires_at>clock_timestamp()
      AND ($3::text IS NULL OR u.password_hash=$3) FOR UPDATE OF u,s`,
    [req.user.id,req.user.session_id,proof?.hash||null]);
  ensure(rowCount,403,'Войди снова.');
  if(proof)ensure(Date.now()-proof.at<60000,403,'Подтверди действие ещё раз.');
}
export async function verify(req){
  ensure(req.body.confirm===true,400,'Подтверди отправку.');
  req.operation='verify';
  attempts(req);
  const recent=await query(`SELECT 1 FROM control_audit WHERE actor=$1 AND action='verify'
    AND result='denied' AND reason='403' AND happened_at>now()-interval '10 minutes' OFFSET 4 LIMIT 1`,[req.user.id]);
  ensure(!recent.rowCount,429,'Повтори подтверждение через 10 минут.');
  const hash=await verifyCurrentPassword(req.user.id,req.body.password,query);
  await audit(req,'verify');
  req.operation='publish';
  return {hash,at:Date.now()};
}
export function failure(error,req,res,next){
  if(!req.controlId||res.headersSent)return next(error);
  const status=error.status>=400&&error.status<500?error.status:503;
  const message=status===503?'Проверка недоступна. Повтори позже.':
    error instanceof HttpError?error.message:'Некорректный запрос.';
  // Do not turn a flood above the ingress limit into unlimited database writes.
  const log=status===429&&!req.user?Promise.resolve():audit(req,req.operation||'access',status===503?'failed':'denied',String(status));
  log.catch(()=>{}).finally(()=>res.status(status).json({error:message}));
}
