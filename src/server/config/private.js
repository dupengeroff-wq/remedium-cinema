import {uuid} from '../http/helpers.js';

// Keep the original pair intact. A separate setting can authorize one more
// UUID, never a login, public number, role or comma-separated extension.
export function readRoster(value='',additional=''){
  if(typeof value!=='string'||typeof additional!=='string')return [];
  const ids=value.split(',').map(s=>s.trim().toLowerCase());
  if(ids.length!==2)return [];
  if(additional!=='')ids.push(additional.trim().toLowerCase());
  return ids.every(uuid)&&new Set(ids).size===ids.length ? ids : [];
}
export const members=Object.freeze(readRoster(
  process.env.REMEDIUM_PRIVATE_IDS,process.env.REMEDIUM_PRIVATE_MEMBER_ID
));
export const permitted=id=>typeof id==='string' && members.includes(id.toLowerCase());
