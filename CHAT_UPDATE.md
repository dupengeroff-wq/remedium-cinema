# Cinema chat update — 30 November

Canonical served files: public/index.html, public/js/cinema/app.js, public/css/pages/player.css; server realtime/index.js and room-view.js. Root legacy copies intentionally untouched (HTTP mapping uses public/). No migration: reply metadata uses existing JSONB transcript. Existing message deduplication remains.

Portrait chat height: clamp(410px,64svh,680px), instead of 290px on the approved layout; lower blocks remain in document flow. Landscape/desktop layout unchanged. Pause request is guest-only, requires active playback and online owner, rate limited to one per room per minute. Notification is text only, 5 seconds, never changes playback. Audio best effort after user gesture. Site fullscreen supports DOM overlay; native video/iframe fullscreen and Safari audio require device testing. System events are live, retained in client memory until chat changes, not persisted in database; reconnect can produce real presence transitions. Replies via reaction menu or horizontal swipe, quote validated server-side against current transcript. No long-press-specific handler added.

Checks: npm run check passed; isolated chat-update tests run separately. Full suite blocked by missing @electric-sql/pglite and dependencies; no browser/device verification or production changes. Release remains unverified.
