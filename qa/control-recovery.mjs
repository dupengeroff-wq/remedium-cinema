// Only disposable local clusters. Exercise the project's real verification SQL
// and launch the prior application against the expanded synthetic schema.
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {nativePostgresFixture} from '../test/native-postgres-fixture.js';
import {fixtureMigrate} from '../test/fixture-migrations.js';
import {notificationFixture} from '../test/notification-fixture.js';
import pg from 'pg';
assert.equal(process.env.REMEDIUM_TEST_NEON_QA,undefined);
assert(process.argv[2]);
const previous=await notificationFixture();
try{
  const owner=await previous.session(previous.owner);
  const old=await previous.start(process.argv[2]);
  for(const path of ['/ready','/api/auth/me','/api/notifications','/api/push/settings']){
    const r=await fetch(old.origin+path,{headers:{Cookie:owner.cookie}});
    assert.equal(r.status,200,path);
  }
  console.log('Previous application reads expanded schema');
}finally{await previous.close();}
const a=await nativePostgresFixture(),b=await nativePostgresFixture();
const pool=new pg.Pool({connectionString:a.database});
try{
  const owner=randomUUID();
  await pool.query(await readFile('migrations/001_accounts.sql','utf8'));
  await pool.query("INSERT INTO users(id,login,nickname,password_hash,friend_code) VALUES($1,'qa','QA','$argon2id$fixture','fixture')",[owner]);
  await pool.query('CREATE TABLE schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  await pool.query("INSERT INTO schema_migrations(name) VALUES('001_accounts.sql')");
  await fixtureMigrate(()=>pool,owner);
  await fixtureMigrate(()=>pool,owner);
  const dump=execFileSync('pg_dump',['-Fc','--dbname',a.database]);
  execFileSync('pg_restore',['--exit-on-error','--single-transaction','--no-owner','--no-privileges','--dbname',b.database],{input:dump});
  const verify=await readFile('scripts/verify-restore.sql','utf8');
  await b.db.exec(verify);
  const target=new pg.Client({connectionString:b.database});
  await target.connect();
  try{
    await target.query('BEGIN');
    await target.query('ALTER TABLE admin_recovery_settings RENAME TO qa_hidden_settings');
    await assert.rejects(target.query(verify),/Missing restored table/);
  }finally{
    await target.query('ROLLBACK');
    await target.end();
  }
  await b.db.exec(verify);
  assert.equal((await b.db.query('SELECT user_id FROM control_owner')).rows[0].user_id,owner);
  console.log('Repeated migration and isolated pg_dump, pg_restore, verify-restore.sql passed');
}finally{await pool.end();await a.close();await b.close();}
