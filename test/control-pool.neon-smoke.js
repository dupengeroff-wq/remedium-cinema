import test from 'node:test';
import assert from 'node:assert/strict';
import {isolatedNeonUrl} from './native-postgres-fixture.js';

test('dedicated pool connects through the isolated Neon QA PgBouncer endpoint', async () => {
  assert.ok(process.env.REMEDIUM_QA_DATABASE_URL,
    'REMEDIUM_QA_DATABASE_URL is required; the Neon QA smoke test must not be skipped.');
  const direct = isolatedNeonUrl(process.env.REMEDIUM_QA_DATABASE_URL);
  const pooled = new URL(direct);
  const endpoint = pooled.hostname.match(/^(ep-[^.]+)(\..+)$/);
  assert(endpoint, 'The allowlisted QA endpoint hostname is malformed.');
  pooled.hostname = endpoint[1] + '-pooler' + endpoint[2];

  process.env.DATABASE_URL = direct.toString();
  process.env.CONTROL_DATABASE_URL = pooled.toString();

  const {query, transaction, close} = await import('../src/server/db/control-pool.js');
  try {
    const {rows: [identity]} = await query(
      'SELECT current_database() AS database, current_user AS role, 1::int AS ok'
    );
    assert.equal(identity.database, 'remedium_qa');
    assert.equal(identity.role, 'remedium_qa_owner');
    assert.equal(identity.ok, 1);

    const committed = await transaction(async client => {
      const {rows: [row]} = await client.query('SELECT 1::int AS value');
      return row.value;
    });
    assert.equal(committed, 1);

    await assert.rejects(
      transaction(async client => {
        await client.query('SELECT 1');
        throw new Error('expected rollback sentinel');
      }),
      /expected rollback sentinel/
    );

    const {rows: [afterRollback]} = await query('SELECT 1::int AS value');
    assert.equal(afterRollback.value, 1);
  } finally {
    await close();
  }
});
