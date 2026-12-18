import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {themeChoices,themePreference,legacyDisplay} from '../src/server/modules/profiles/theme-contract.js';
import {migrationFiles,migrationAllowed} from '../src/server/db/migrations.js';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');

test('New Year is selectable without altering any other theme or legacy fallback',async()=>{
  assert.equal(themeChoices['new-year-night'],'Новогодняя ночь');
  for(const key of Object.keys(themeChoices)) assert.deepEqual(themePreference(key),{theme:key,themeKey:key});
  for(const key of Object.keys(legacyDisplay)) assert.deepEqual(themePreference(key),{theme:legacyDisplay[key],themeKey:key});
  assert.deepEqual(migrationFiles.slice(-2),['026_new_year_night_theme.sql','027_admin_recovery.sql']);
  assert.equal(migrationAllowed({NODE_ENV:'production',REMEDIUM_RUN_MIGRATIONS:'1',DATABASE_URL:'postgres://localhost/test'}),false);
  for(const file of ['index.html','social.html']) {
    assert.match(await read('public/'+file),/\/assets\/profile-themes\/new-year-v1\/season-v1\.css/);
  }
  const styles=await read('public/assets/profile-themes/new-year-v1/season-v1.css');
  assert.match(styles,/prefers-reduced-motion/);
  for(const name of ["chat-night","messages-night","welcome-night","night-photo","snowcap","corner"]){
    const asset=await readFile(new URL("../public/assets/profile-themes/new-year-v1/"+name+".webp",import.meta.url));
    assert.equal(asset.subarray(8,12).toString(),"WEBP",name);
  }
  assert.match(styles,/\.profile-theme-card\[data-theme="new-year-night"\]/);
});

test('Database allows new theme and retains all old values without editing user records',async()=>{
  const db=new PGlite();
  try{
    const path='migrations/';
    const before=(await read(path+'025_remove_zero_two_white_theme.sql')).match(/profile_theme IN \(([^)]+)\)/)[1];
    await db.exec(`CREATE TABLE users (id text PRIMARY KEY, profile_theme text NOT NULL DEFAULT 'none', CONSTRAINT users_profile_theme_check CHECK (profile_theme IN (${before}))); INSERT INTO users VALUES ('u','zero-two');`);
    await assert.rejects(db.exec("UPDATE users SET profile_theme='new-year-night' WHERE id='u'"),{code:'23514'});
    await db.exec(await read(path+'026_new_year_night_theme.sql'));
    assert.equal((await db.query("SELECT profile_theme FROM users WHERE id='u'")).rows[0].profile_theme,'zero-two');
    for(const key of [...Object.keys(themeChoices),...Object.keys(legacyDisplay)]){
      await db.query("UPDATE users SET profile_theme=$1 WHERE id='u'",[key]);
    }
    await assert.rejects(db.exec("UPDATE users SET profile_theme='unrelated' WHERE id='u'"),{code:'23514'});
  }finally{await db.close();}
});

test('winter materials used by other stylesheets resolve from the public root',async()=>{
  const base='/assets/profile-themes/new-year-v1/';
  const css=await read('public'+base+'finish-materials.css');
  const tokens=[...css.matchAll(/--(?:cap-left|cap-right|cap-fill|ice-left|ice-right)\s*:\s*url\(['"]?([^'")]+)/g)];
  assert.ok(tokens.length>=5);
  for(const [,asset] of tokens){
    assert.ok(asset.startsWith(base),asset);
    const image=await readFile(new URL('../public'+asset,import.meta.url));
    assert.equal(image.subarray(8,12).toString(),'WEBP',asset);
  }
});
