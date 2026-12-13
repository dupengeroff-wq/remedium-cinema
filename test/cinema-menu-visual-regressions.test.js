import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Zero Two watchlist count is a quiet pill, not an unread alert block', () => {
  const app = read('../app.js');
  const theme = read('../assets/profile-themes/zero-two.css');
  assert.match(app, /\$\('watchCount'\)\.textContent=String\(watchItems\.length\);/);
  assert.doesNotMatch(app, /\$\('watchCount'\)\.textContent=['"]·\s*['"]/);
  assert.match(theme, /html\[data-site-theme="zero-two"\] \.unread\{background:#a92752;color:#fff\}/);
  assert.match(theme, /html\[data-site-theme="zero-two"\] \.cinema-nav-count:not\(:empty\)\{[^}]*border-radius:999px;[^}]*background:rgba\(169,39,82,\.18\)/);
  assert.doesNotMatch(theme, /:is\(\.unread,\.cinema-nav-count:not\(:empty\)\)/);
});

test('revealed wish in the open inbox stays in normal content flow', () => {
  const app = read('../app.js');
  const styles = read('../social.css');
  assert.match(app, /inbox\.querySelector\('\.cinema-tool-body'\)/);
  assert.match(styles, /\.cinema-tool \.wish-visual\{position:static;[^}]*transform:none/);
  assert.doesNotMatch(styles, /\.cinema-tool \.wish-visual\{position:absolute/);
});
