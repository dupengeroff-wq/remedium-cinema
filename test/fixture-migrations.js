// Test-only adapter. Migration 017 intentionally names the production creator.
// A disposable database must instead use a newly generated fixture UUID.
// No migration on disk, production module, or connection configuration is changed.
import {readFile} from 'node:fs/promises';
import {migrate} from '../src/server/db/migrations.js';

const ownerMigration='017_public_ids_owner.sql';
const migrationSource=name=>readFile(new URL('../migrations/'+name,import.meta.url),'utf8');

function substituteFixtureOwner(sql,owner){
  const pattern=/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
  const matches=[...sql.matchAll(pattern)].map(m=>m[0]);
  if(matches.length!==3||new Set(matches).size!==1)throw new Error('Review owner migration before adapting fixture.');
  if(typeof owner!=='string'||!/^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(owner)||owner.toLowerCase()===matches[0].toLowerCase())throw new Error('A distinct synthetic v4 UUID is required.');
  return sql.replaceAll(matches[0],owner);
}

export async function fixtureMigration(name,owner){
  const sql=await migrationSource(name);
  return name===ownerMigration?substituteFixtureOwner(sql,owner):sql;
}

// Keep the real migration runner, transactions and advisory lock. Only the exact
// SQL string read from the owner migration is adapted in the local test client.
export async function fixtureMigrate(getPool,owner){
  const original=await migrationSource(ownerMigration);
  const adapted=substituteFixtureOwner(original,owner);
  return migrate(()=>({async connect(){
    const client=await getPool().connect();
    return {
      query(sql,...params){return client.query(sql===original?adapted:sql,...params);},
      release(){return client.release();}
    };
  }}));
}
