import {uuid} from '../http/helpers.js';

// Never fall back to logins, nicknames, public numbers or order of registration.
export function readPair(value=''){
  const ids=value.split(',').map(s=>s.trim().toLowerCase());
  return ids.length===2 && ids.every(uuid) && ids[0]!==ids[1] ? ids : [];
}
export const members=Object.freeze(readPair(process.env.REMEDIUM_PRIVATE_IDS));
export const permitted=id=>typeof id==='string' && members.includes(id.toLowerCase());
