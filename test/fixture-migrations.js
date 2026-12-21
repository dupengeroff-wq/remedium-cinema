// Test only. Supply transaction-local synthetic settings to unchanged SQL.
import {readFile} from 'node:fs/promises';
import {migrate} from '../src/server/db/migrations.js';

const ownerMigration='017_public_ids_owner.sql';
const exclusionMigration='002_room_chat_and_profile_visibility.sql';
const migrationSource=name=>readFile(new URL('../migrations/'+name,import.meta.url),'utf8');

function id(value){
  if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
    throw new Error('A synthetic v4 UUID is required.');
  return value.toLowerCase();
}

export async function fixtureMigration(name,owner,exclusion){
  const sql=await migrationSource(name);
  if(name===ownerMigration)return `SELECT set_config('remedium.bootstrap_owner_id','${id(owner)}',true);\n`+sql;
  if(name!==exclusionMigration)return sql;
  if(exclusion===undefined)return "SELECT set_config('remedium.legacy_exclusion','none',true);\n"+sql;
  if(!Array.isArray(exclusion)||exclusion.length!==2||id(exclusion[0])===id(exclusion[1]))throw new Error('Invalid synthetic pair');
  return `SELECT set_config('remedium.legacy_exclusion','pair',true),
    set_config('remedium.legacy_profile_id','${id(exclusion[0])}',true),
    set_config('remedium.legacy_partner_id','${id(exclusion[1])}',true);\n`+sql;
}

export async function fixtureMigrate(getPool,owner,exclusion){
  const steps=new Map();
  for(const name of [ownerMigration,exclusionMigration])
    steps.set(await migrationSource(name),await fixtureMigration(name,owner,exclusion));
  return migrate(()=>({async connect(){
    const client=await getPool().connect();
    return {
      query(sql,...params){return client.query(steps.get(sql)??sql,...params);},
      release(){return client.release();}
    };
  }}));
}
