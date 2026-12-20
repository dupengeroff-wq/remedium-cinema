import {personalValues} from '../config/personal-symbols.js';
import {badges} from '../config/room.js';
import {HttpError} from '../http/helpers.js';

export function symbolFor(room,token,host,previous){
  const current=room.symbols?.get(token)?.value;
  if(current!=null)return current;
  // No account preference yet. Do not lose a retired guest symbol.
  const legacy=room.badges?.[token]??previous;
  return host?'👑':badges.has(legacy)?legacy:'🎀';
}

export function cacheSymbol(room,token,row){
  if(!token || (room.symbols.get(token)?.revision??-1)>=row.revision)return false;
  room.symbols.set(token,row);
  return true;
}

export async function loadSymbols(query,room){
  const {rows}=await query(`SELECT id,cinema_symbol AS value,cinema_symbol_revision AS revision
    FROM users WHERE id=$1 OR id=$2`,[room.ownerId,room.guestId]);
  for(const key of room.symbols.keys()){
    if(key!==room.hostToken&&key!==room.guestToken)room.symbols.delete(key);
  }
  for(const {id,value,revision} of rows){
    cacheSymbol(room,id===room.ownerId?room.hostToken:room.guestToken,{value,revision});
  }
}

export async function saveSymbol(query,auth,payload){
  if(!payload||Object.keys(payload).length!==2||!Number.isInteger(payload.revision)||
     payload.revision<0||payload.revision>2147483646||
     (payload.symbol!==''&&!personalValues.has(payload.symbol))){
    throw new HttpError(400,'Недопустимый персональный символ.');
  }
  // Optimistic concurrency across tabs and rooms. Author comes only from the session.
  const {rows}=await query(`UPDATE users SET cinema_symbol=$3,cinema_symbol_revision=cinema_symbol_revision+1
    WHERE id=$1 AND cinema_symbol_revision=$4 AND EXISTS
    (SELECT 1 FROM auth_sessions WHERE id=$2 AND user_id=$1 AND revoked_at IS NULL AND expires_at>now())
    RETURNING cinema_symbol AS value,cinema_symbol_revision AS revision`,
    [auth.id,auth.session_id,payload.symbol,payload.revision]);
  if(!rows.length)throw new HttpError(409,'Символ или сессия изменились. Открой коллекцию заново.');
  return rows[0];
}
