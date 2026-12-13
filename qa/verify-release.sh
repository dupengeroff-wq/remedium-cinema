#!/usr/bin/env bash
# Run from a disposable checkout of the candidate. Never targets a remote database.
set -uo pipefail
cd "$(dirname "$0")/.."
unset DATABASE_URL REMEDIUM_RUN_MIGRATIONS REMEDIUM_PGLITE REMEDIUM_TEST_NATIVE_PG REMEDIUM_TEST_NEON_QA REMEDIUM_QA_DATABASE_URL
export NODE_ENV=test
# npm ci needs dev dependencies even if NODE_ENV was set by the caller.
export npm_config_include=dev
export CI=true
logs="${RC_QA_LOG_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/rc-release-logs.XXXXXX")}"
mkdir -p "$logs"
logs="$(cd "$logs" && pwd)"
status="$logs/status.tsv"
printf 'check\texit\n' > "$status"
failed=0
run(){
  local name="$1"; shift
  printf '\n=== %s ===\n' "$name"
  "$@" 2>&1 | tee "$logs/$name.log"
  local code=${PIPESTATUS[0]}
  printf '%s\t%s\n' "$name" "$code" >> "$status"
  if (( code != 0 )); then failed=1; fi
  return 0
}
# PostgreSQL binaries may not be on PATH on Debian/Ubuntu.
if command -v pg_config >/dev/null; then export PATH="$(pg_config --bindir):$PATH"; fi
{ node --version; npm --version; command -v initdb || true; command -v pg_ctl || true; sha256sum package-lock.json; } > "$logs/environment.txt"
run npm-ci npm ci --include=dev --no-audit
ci_exit=$(awk -F '\t' '$1=="npm-ci" {print $2}' "$status")
run npm-check npm run check
run npm-audit npm audit --audit-level=moderate
if [[ "$ci_exit" == 0 ]]; then
  run npm-test npm test
  # Both tests create a new loopback-only cluster themselves, never accept a DB URL.
  run postgres-native node scripts/test-achievements-postgres.mjs
  run socketio-native env REMEDIUM_TEST_NATIVE_PG=1 node --test test/cinema.test.js
else
  for name in npm-test postgres-native socketio-native; do printf '%s\tBLOCKED: npm ci\n' "$name" >> "$status"; done
fi
run chromium env REMEDIUM_QA_ENGINE=chromium python3 qa/update-browser.py "$logs/chromium-screenshots"
run webkit env REMEDIUM_QA_ENGINE=webkit python3 qa/update-browser.py "$logs/webkit-screenshots"
printf '\nResults: %s\n' "$logs"
cat "$status"
exit "$failed"
