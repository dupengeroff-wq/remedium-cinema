import {query,transaction} from '../../db/pool.js';
import {ensure} from '../../http/helpers.js';
import {audit,lockOwner} from './access.js';

const defaults={poll:true,roulette:true,watchlist:true};

// control_audit is append-only. A successful entry contains the entire
// snapshot (at most 49 characters), so a read needs only the latest entry.
export async function visibility(db={query}){
  const {rows:[row]}=await db.query(
    "SELECT target FROM control_audit WHERE action='visibility' AND result='ok' ORDER BY id DESC LIMIT 1");
  return row?JSON.parse(row.target):{...defaults};
}

export async function setVisibility(req,io){
  const {section,enabled}=req.body||{};
  ensure(typeof section==='string' && Object.hasOwn(defaults,section) &&
    typeof enabled==='boolean' && Object.keys(req.body).length===2,400,'Некорректная настройка.');
  const state=await transaction(async db=>{
    // Serialize edits across owner sessions, including two different devices.
    await lockOwner(req,db);
    const next=await visibility(db);
    next[section]=enabled;
    req.target=JSON.stringify(next);
    await audit(req,'visibility','ok',null,db);
    return next;
  });
  io.emit('section-visibility-changed');
  return state;
}
