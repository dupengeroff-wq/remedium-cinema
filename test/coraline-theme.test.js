import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DEFAULT_THEME,themeChoices,profileThemes,displayTheme,themePreference,browserThemeContract} from '../src/server/modules/profiles/theme-contract.js';
import {migrationFiles,migrationAllowed} from '../src/server/db/migrations.js';

test('Coraline is an independent persistable theme, without changing Default or legacy display',()=>{
  assert.equal(DEFAULT_THEME,'none');
  assert.equal(themeChoices.coraline,'Коралина в Стране Кошмаров');
  assert(profileThemes.has('coraline'));
  assert.equal(displayTheme('coraline'),'coraline');
  assert.deepEqual(themePreference('coraline'),{theme:'coraline',themeKey:'coraline'});
  assert.equal(displayTheme('COSMOS'),'none');
  assert.equal(displayTheme('sakura'),'sakura-night');
  assert.equal(browserThemeContract.choices.none,'Default');
  assert(migrationFiles.includes('020_coraline_theme.sql'));
  assert.equal(migrationAllowed({NODE_ENV:'production',REMEDIUM_RUN_MIGRATIONS:'1',DATABASE_URL:'postgres://localhost/test'}),false);
});
test('Coraline migration only expands the previous allowed values and does not update rows/defaults',async()=>{
  const read=name=>readFile(new URL('../migrations/'+name,import.meta.url),'utf8');
  const keys=sql=>[...sql.matchAll(/'([a-z][a-z-]+)'/g)].map(m=>m[1]).sort();
  const prior=await read('010_zero_two.sql');
  const before=keys(prior.slice(prior.indexOf('CHECK ('),prior.indexOf(');')+2));
  const next=await read('020_coraline_theme.sql');
  assert.deepEqual(keys(next),[...before,'coraline'].sort());
  assert.doesNotMatch(next,/\b(?:UPDATE\s+users|DELETE\s+FROM|INSERT\s+INTO|SET\s+DEFAULT|DROP\s+TABLE)\b/i);
});
test('all separate Coraline graphic assets exist and WebP files are genuine',async()=>{
  const assets=['coraline-avatar.webp','coraline-background.webp','coraline-background-mobile.webp','coraline-preview.webp','coraline-cinema.webp','coraline-button.svg','coraline-thread.svg'];
  for(const name of assets){
    const data=await readFile(new URL('../public/assets/profile-themes/'+name,import.meta.url));
    assert(data.length>100,name);
    if(name.endsWith('.webp')){assert.equal(data.subarray(0,4).toString(),'RIFF');assert.equal(data.subarray(8,12).toString(),'WEBP');}
    else assert.match(data.toString(),/^<svg\b/);
  }
  for(const [page,version] of [['index.html','6'],['social.html','3']]){
    const html=await readFile(new URL('../public/'+page,import.meta.url),'utf8');
    assert.ok(html.includes('/assets/profile-themes/coraline.css?v='+version),page+' Coraline stylesheet cache version');
  }
  const css=await readFile(new URL('../public/assets/profile-themes/coraline.css',import.meta.url),'utf8');
  assert.match(css,/\.placeholder::before[\s\S]*coraline-cinema\.webp/);
  assert.match(css,/\.placeholder \.planet\s*\{\s*display:none!important/);
  assert.match(css,/#cinemaChat \.messages\s*\{\s*background:transparent!important/);
});
