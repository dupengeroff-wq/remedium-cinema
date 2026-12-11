import {event} from '../modules/control/diagnostics.js';
import pg from 'pg';

let pool;

function getPool() {
  if (pool) return pool;
  const url = process.env.CONTROL_DATABASE_URL;
  if (!url) throw new Error('CONTROL_DATABASE_URL is missing');
  const connection = new URL(url);
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing; cannot verify pool separation');
  const primary = new URL(process.env.DATABASE_URL);

  if (!['postgres:', 'postgresql:'].includes(connection.protocol)) {
    throw new Error('CONTROL_DATABASE_URL must be a PostgreSQL URL');
  }
  if (connection.hostname === primary.hostname) {
    throw new Error('CONTROL_DATABASE_URL must use a distinct Neon pool endpoint');
  }
  if (!connection.hostname.includes('-pooler.')) {
    throw new Error('CONTROL_DATABASE_URL must use a Neon pooled endpoint');
  }

  const testLocal = process.env.NODE_ENV === 'test' && connection.hostname === 'ep-control-pooler.test';
  for (const option of ['sslmode','sslcert','sslkey','sslrootcert']) connection.searchParams.delete(option);
  pool = new pg.Pool({
    connectionString: connection.toString(),
    ssl: testLocal ? false : {rejectUnauthorized: true},
    enableChannelBinding: !testLocal,
    max: testLocal ? 1 : 2,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 8000,
    statement_timeout: 10000,
    query_timeout: 12000,
    keepAlive: true,
    application_name: 'remedium-cinema-control'
  });
  pool.on('error', () => event('database'));
  return pool;
}

// Deliberately independent of the primary pool: no DATABASE_URL fallback,
// shared readiness state, or automatic schema migration.
export async function query(text, params) {
  try { return await getPool().query(text, params); }
  catch (error) { event('database'); throw error; }
}

export async function transaction(work) {
  let client;
  try {
    client = await getPool().connect();
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (!client || error.code) event('database');
    throw error;
  } finally {
    client?.release();
  }
}

export async function close() {
  if (pool) {
    const current = pool;
    pool = null;
    await current.end();
  }
}
