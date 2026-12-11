import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {browserThemeContract,displayTheme,profileThemes,themePreference} from '../src/server/modules/profiles/theme-contract.js';

test('Zero Two White is a supported persisted and browser theme',()=>{
  assert.equal(browserThemeContract.choices['zero-two-white'],'Zero Two White');
  assert.equal(displayTheme('zero-two-white'),'zero-two-white');
  assert.equal(themePreference('zero-two-white').themeKey,'zero-two-white');
  assert.equal(profileThemes.has('zero-two-white'),true);
});

test('Zero Two White has a real, optimized copy of the supplied artwork',async()=>{
  const path=new URL('../public/assets/profile-themes/zero-two-white.webp',import.meta.url);
  const [bytes,info]=await Promise.all([readFile(path),stat(path)]);
  assert.ok(info.size>10000 && info.size<300000, 'artwork should be present and web-optimized');
  assert.equal(bytes.subarray(0,4).toString(),'RIFF');
  assert.equal(bytes.subarray(8,12).toString(),'WEBP');
});

test('white theme CSS is light, responsive, and uses the supplied artwork',async()=>{
  const css=await readFile(new URL('../public/assets/profile-themes/site.css',import.meta.url),'utf8');
  assert.match(css,/html\[data-site-theme="zero-two-white"\]/);
  assert.match(css,/color-scheme:light/);
  assert.match(css,/zero-two-white\.webp/);
  assert.match(css,/@media\(min-width:700px\)/);
  assert.match(css,/account-appearance-choice/);
});
