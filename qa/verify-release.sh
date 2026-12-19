#!/usr/bin/env bash
# Run from a disposable checkout of the candidate. Never targets a remote database.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
unset DATABASE_URL REMEDIUM_RUN_MIGRATIONS REMEDIUM_PGLITE REMEDIUM_TEST_NATIVE_PG REMEDIUM_TEST_NEON_QA REMEDIUM_QA_DATABASE_URL
export NODE_ENV=test
# npm ci needs dev dependencies even if NODE_ENV was set by the caller.
export npm_config_include=dev
export CI=true
logs="${RC_QA_LOG_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/rc-release-logs.XXXXXX")}" || exit 1
mkdir -p "$logs" || exit 1
logs="$(cd "$logs" && pwd)" || exit 1
status="$logs/status.tsv"
printf 'check\texit\n' > "$status" || exit 1
failed=0
run(){
  local name="$1"; shift
  printf '\n=== %s ===\n' "$name"
  "$@" 2>&1 | tee "$logs/$name.log"
  local -a codes=("${PIPESTATUS[@]}")
  local code=${codes[0]}
  if (( codes[1] != 0 )); then
    printf 'Failed to write log for %s\n' "$name" >&2
    failed=1
    printf '%s-log\t%s\n' "$name" "${codes[1]}" >> "$status" || exit 1
  fi
  printf '%s\t%s\n' "$name" "$code" >> "$status" || exit 1
  if (( code != 0 )); then failed=1; fi
  return 0
}
# PostgreSQL binaries may not be on PATH on Debian/Ubuntu.
if command -v pg_config >/dev/null; then
  pg_bin="$(pg_config --bindir)" || exit 1
  export PATH="$pg_bin:$PATH"
fi
{ node --version || exit 1; npm --version || exit 1; command -v initdb || true; command -v pg_ctl || true; sha256sum package-lock.json; } > "$logs/environment.txt" || exit 1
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
  for name in npm-test postgres-native socketio-native; do printf '%s\tBLOCKED: npm ci\n' "$name" >> "$status" || exit 1; done
fi
run chromium env REMEDIUM_QA_ENGINE=chromium python3 qa/update-browser.py "$logs/chromium-screenshots"
run webkit env REMEDIUM_QA_ENGINE=webkit python3 qa/update-browser.py "$logs/webkit-screenshots"
printf '\nResults: %s\n' "$logs"
cat "$status" || exit 1
exit "$failed"
