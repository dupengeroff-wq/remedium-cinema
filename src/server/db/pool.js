import {event} from '../modules/control/diagnostics.js';
import {migrate, assertSchemaReady, migrationAllowed} from './migrations.js';
import pg from 'pg';
import {members,permitted} from '../config/private.js';

// Keep both original identities pinned. An additional member must match
// its configured UUID and cannot displace either identity or control the site.
export async function assertPrivateRoster(db,allowed=permitted,additional=members.length===3?members[2]:null) {
  const {rows}=await db.query(`SELECT u.id FROM users u
    WHERE (u.public_id=1 AND u.role='creator' AND EXISTS
      (SELECT FROM control_owner WHERE user_id=u.id))
       OR (u.role='member' AND NOT EXISTS (SELECT FROM control_owner WHERE user_id=u.id)
           AND (u.public_id=2 OR (u.public_id>2 AND u.id=$1::uuid)))`,[additional]);
  if(rows.length!==(additional?3:2)||!rows.every(row=>allowed(row.id)))throw new Error('Private roster mismatch');
}

const url = process.env.DATABASE_URL;
let pool;
let initializing;

function getPool() {
  if (pool) return pool;
  if (!url) throw new Error('DATABASE_URL is missing');
  const connection = new URL(url);
  const testLocal = process.env.NODE_ENV === 'test' && ['localhost','127.0.0.1','[::1]'].includes(connection.hostname);
  for (const option of ['sslmode','sslcert','sslkey','sslrootcert']) connection.searchParams.delete(option);
  pool = new pg.Pool({
    connectionString: connection.toString(),
    ssl: testLocal ? false : {rejectUnauthorized: true},
    enableChannelBinding: !testLocal,
    // The isolated PGlite socket gateway multiplexes one PostgreSQL backend.
    max: testLocal && process.env.REMEDIUM_PGLITE==='1' ? 1 : 5,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 8000,
    statement_timeout: 10000,
    query_timeout: 12000,
    keepAlive: true,
    application_name: 'remedium-cinema'
  });
  pool.on('error', () => event('database'));
  return pool;
}

export function ready() {
  if (!initializing) initializing = assertSchemaReady(getPool).then(()=>assertPrivateRoster(getPool())).catch(error => { initializing = null; throw error; });
  return initializing;
}

export async function query(text, params) {
  await ready();
  try {return await getPool().query(text,params);} catch(error){event('database');throw error;}
}

export async function transaction(work) {
  await ready();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if(error.code)event('database');
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

export async function close() { if (pool) await pool.end(); }

// This stage permits only an explicitly opted-in local test database.
export async function runMigrations() {
  if(!migrationAllowed(process.env))throw new Error('Migrations require an approved isolated local test database and explicit opt-in.');
  await migrate(getPool);
  initializing=null;
}
