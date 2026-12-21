// Only the original multi-party regression suites need 3–6 distinct actors to
// test cross-account isolation. Never loaded by the app or the private-pair suite.
import {registerHooks} from 'node:module';
import {uuid} from '../src/server/http/helpers.js';
const db=new URL(process.env.DATABASE_URL);
const members=process.env.RC_FIXTURE_IDS?.split(',')||[];
if(process.env.NODE_ENV!=='test'||!['127.0.0.1','localhost','[::1]'].includes(db.hostname)||
   !members.length||!members.every(uuid))throw Error('Local synthetic accounts required');
const config=new URL('../src/server/config/private.js',import.meta.url).href;
registerHooks({load(url,context,next){
  if(url!==config)return next(url,context);
  return {shortCircuit:true,format:'module',source:
    'export const members=Object.freeze('+JSON.stringify(members)+');export const permitted=id=>members.includes(id);'};
}});
