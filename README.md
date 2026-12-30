# Parallax

A self-hosted, Discord-shaped chat platform: servers, text/voice/video channels, threads, DMs and
group DMs, roles and permissions, events, AutoMod, a community app directory and a Discover
directory — with every feature free. React + Vite frontend, Node 24 backend (Express + `ws` +
better-sqlite3), WebRTC mesh voice/video/screen share.

- **App:** https://parallax.kyklos.dev
- **API + gateway:** https://parallax-api.kyklos.dev (`/api/*`, `wss://parallax-api.kyklos.dev/ws?token=<JWT>`)
- **Health:** https://parallax-api.kyklos.dev/api/health
- **Repo:** https://github.com/kyklos7/parallax

## Features

- **Servers & channels:** guilds with icon/banner/splash, categories, text, voice, stage, forum,
  announcement and spoiler channels, channel overwrites, invites (including temporary invites),
  vanity URLs, opt-in server tags (members adopt a server's tag in Profiles → Server Tags, or
  `POST /api/guilds/:id/tag/adopt`; nobody has it by default), folders + drag reordering on
  the server rail. New servers are
  created blank with a default `#general` channel.
- **Messaging:** realtime text chat, replies, reactions (including super reactions), mentions,
  pins, spoilers, attachments (100 MB cap) with gallery/lightbox, link previews,
  stickers (16 built-in), GIF picker (KLIPY), custom emoji (the emoji picker shows server
  emojis by default and unicode only through search), soundboard, voice messages, slash
  commands, polls, forward, slowmode, TTS `/tts`, message
  search (full-text with filters), threads + threads inbox, forums, and announcement
  follow/crosspost.
- **Voice, video & screen share:** WebRTC mesh calls with mute/deafen, push-to-talk and voice
  activity, mic test + level meter, participant tiles with speaking rings, camera on/off,
  Go Live screen share with picker and viewer controls, stage channels (audience/speaker,
  raise hand), DM and group-DM calls, soundboard playback in call, RTT/jitter/loss connection
  stats, and p2p DTLS-SRTP with safety-code verification. TURN is available for relay
  (`TURN_URL` / `TURN_SECRET`).
- **Social:** friends (requests, notes, privacy rules, transactional email on request and
  accept), DMs, group DMs (up to 25), blocks, presence (online/idle/dnd/invisible), custom status with expiry, profiles
  with one global profile (avatar/banner/bio), earned badges, connections, profile widgets/effects and
  the multi-account switcher (Switch Accounts / Manage Accounts in the user panel, switch
  without re-login).
- **Server administration:** roles with bitfield permissions + hierarchy, channel overwrites,
  kick/ban/timeout (device-associated accounts are moderated together — see Auth), audit log,
  AutoMod rules (mention spam + spam detection, with block/alert/timeout actions), server rules (accept-before-posting gate: scrollable rules list must be read to the bottom before accepting; the gate also appears at join time),
  reports, insights, app directory
  + installed apps, webhooks, integrations and the Discover directory (Servers + Apps tabs).
- **Account & settings:** email+password auth, 2FA (TOTP only, no backup codes), passkeys/WebAuthn,
  QR-code login, sessions/devices, data export, account disable/delete, themes and appearance,
  accessibility controls consolidated into Appearance, keybinds, privacy controls, notifications
  (single condensed page), built-in synthesized UI/notification sounds (Web Audio, default on,
  no sound settings UI), the What's New changelog panel, and the legal pages (terms, privacy,
  support).
- **Mobile web:** CSS/media-query phone shell (`<768px`) with a top bar, bottom tabs
  (Messages / Friends / You — only real destinations), full-screen slide-over drawer
  (server rail + channel list) that closes on navigation or Escape, a Discord-style You
  profile header (banner, overlapping avatar, name/tags, Edit Profile), a Messages list
  with title + search + Add Friends + new-group row, a two-row Friends header, and a
  full-screen settings page with its own header/close, search pill and scrollable section
  tabs. Panels are padded so content clears the bottom nav and safe-area insets.
  **Pinch-zoom is disabled on purpose** for the app shell (viewport meta
  `maximum-scale=1.0, user-scalable=no` plus `gesturestart`/multi-touch `touchmove`
  guards and `touch-action: pan-x pan-y`), like Discord; text scaling is left to the OS
  via `-webkit-text-size-adjust: 100%`.
- **Out of scope (intentional):** games — including the removed "games the server plays"
  server-profile field (no `guilds.games` column since migration v32) — music/activities,
  boosts (retired, stub returns 410 on write), wishlist, phone verification, date of birth /
  age groups, adult content filters and age-restricted channels, per-server profiles, server
  templates (including the starter gallery), saved messages/bookmarks, reminders, scheduled
  messages, and the inbox (notifications drawer). There is no paywall, Nitro or commerce.

## Auth

- **Email + password** registration (display name, username, email, password, terms) and
  login by email or username. Passwords use scrypt; sessions are JWT (`Authorization: Bearer`).
- **Compulsory email verification:** new accounts start `email_verified = 0`. Registration and
  login return a restricted session plus `emailVerificationRequired: true` and
  `verifyEmailPath: '/verify-email'`; that session can only call `GET /api/users/@me`, request
  or resend verification, and log out. Everything else answers `403 EMAIL_NOT_VERIFIED`. The
  `/verify-email?token=` page (and the SPA shell gate) handles confirming and resending. No API
  response ever returns a verification or reset token.
- **Email delivery:** Resend (`RESEND_KEY`, `RESEND_FROM`, default
  `Parallax <noreply@kyklos.dev>`). Sends are fire-and-forget: a delivery failure is logged and
  the API still returns its normal success shape. Mail to reserved domains
  (`example.com`, `*.test`, …) is never sent; it is stored in the DB `mail_outbox` and readable
  at `GET /api/qa/mailbox?to=<addr>` with `X-QA-Key: $QA_INBOX_KEY` for the test suite.
- **Password reset:** `POST /api/auth/password-reset/request` always answers `{ok:true}`
  (enumeration-safe) and emails a single-use 30-minute reset link; `/reset-password?token=`
  confirms it.
- **Google OAuth:** optional. Configured when `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` are
  set (otherwise the Google routes return 503 and the UI hides the button;
  `GET /api/auth/google/status` reports `{configured}`). Redirect URI is
  `https://parallax-api.kyklos.dev/api/auth/google/callback` (the API host — the web host is
  static Pages). State is a random server-side value with a short TTL. Accounts link by verified
  Google email; a brand-new Google identity does **not** auto-create a user: the callback
  mints a single-use 15-minute signup ticket and redirects to `/finish-signup?ticket=`, where
  the user picks a username and display name (`POST /api/auth/google/complete`); the resulting
  account is created verified. A signed-in user can connect/unlink Google from account
  settings, and unlinking is refused if it would leave the account without any auth method.
  Full detail: [`AUTH_MAIL.md`](AUTH_MAIL.md).
- **Device-based account association:** the web client keeps a random `parallax_device_id`
  in localStorage and sends it as `X-Device-Id` on every API call; sign-in records
  `(user_id, device_id)` in `user_devices` (migration v43). Moderation follows the device:
  banning, kicking or timing out a member applies to every account reachable through shared
  devices (up to 2 hops, capped at 20 accounts), skipping the actor, never escalating past
  the actor's rank, and recording `associatedAccounts: n` on the primary audit entry. The
  device id is **client-asserted** and is not a security boundary; it is a moderation aid.
- Existing accounts were backfilled `email_verified = 1` by migration v26; bots are exempt.
- **No phone verification anywhere.**

## Stack & layout

```
server/         Node 24 backend — Express + ws + better-sqlite3 (HTTPS port 2053)
  src/app.js      Express app, middleware, route mounting
  src/hub.js      WebSocket gateway (/ws), presence, voice/stage relay, broadcasts
  src/db.js       SQLite schema + forward-only migrations (PRAGMA user_version)
  src/routes/     REST route modules (auth, google, social, guilds, channels, messages,
                  threads, search, voice, events, automod, apps, webhooks, account,
                  notifications, uploads, push, gifs, linkpreview, …)
web/            Vite + React 18 frontend (plain JSX, hand-written CSS)
  src/App.jsx     SPA router + auth/verify-email screens
  src/AppShell.jsx  app shell (rail, sidebar, chat, members, calls, modals)
  src/components/ feature components
  src/voice/      WebRTC voice client + UI (see src/voice/INTEGRATION.md)
docs/           Production build of web/ (Vite outDir), served by GitHub Pages
tests/          Playwright/Chromium E2E suite against the live deployment
```

Runtime state is outside git on the host: `data/parallax.db` (SQLite), `data/jwt_secret`,
`uploads/`, `certs/` (Cloudflare Origin CA cert for `*.kyklos.dev`).

## Local run

Backend:

```bash
cd server
npm install
npm start                # https://0.0.0.0:2053 (TLS from certs/origin.{key,pem}; plain HTTP without)
```

Frontend:

```bash
cd web
npm install
npm run dev              # Vite dev server on :5173, API defaults to https://parallax-api.kyklos.dev
VITE_API_URL=http://127.0.0.1:2053 npm run dev   # point the dev UI at a local backend
npm run build            # writes ../docs (index.html, 404.html fallback, .nojekyll, CNAME)
```

Environment (server; see `server/src/config.js` for the full list and defaults):

| Var | Default | Purpose |
| --- | --- | --- |
| `PARALLAX_ROOT` | repo root | Base for `data/`, `uploads/`, `certs/` |
| `PORT` / `HOST` | `2053` / `0.0.0.0` | Listen address |
| `JWT_SECRET` | generated into `data/jwt_secret` | Session signing secret |
| `RESEND_KEY` | (unset) | Resend API key; without it mail is logged only |
| `RESEND_FROM` | `Parallax <noreply@kyklos.dev>` | From header (domain must be verified in Resend) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | (unset) | Enables Google OAuth |
| `GOOGLE_REDIRECT_URI` | `https://parallax-api.kyklos.dev/api/auth/google/callback` | Must match Google console |
| `PARALLAX_WEB_URL` | `https://parallax.kyklos.dev` | Web origin for email links / OAuth redirects |
| `KLIPY_APP_KEY` | (unset) | GIF picker |
| `TURN_URL`, `TURN_SECRET` | (unset) | TURN relay for calls |
| `QA_INBOX_KEY` | (unset) | Enables the reserved-domain QA mailbox route |

On the server these live in `/home/ubuntu/parallax-ops/oauth.env` (chmod 600), loaded by the
systemd unit via `EnvironmentFile=`.

## Deployment

- **Frontend:** push to `main`; GitHub Pages serves `main` → `/docs` with custom domain
  `parallax.kyklos.dev` (`docs/CNAME`). The build is committed: run `cd web && npm run build`
  before pushing UI changes.
- **Backend:** `systemd --user` unit `parallax.service` on the Oracle VM:

```bash
systemctl --user status parallax.service
systemctl --user restart parallax.service
journalctl --user -u parallax.service -n 50 --no-pager
```

- **Cloudflare:** `parallax` CNAME → `kyklos7.github.io` (DNS only); `parallax-api` A →
  `129.158.46.192` (proxied) with an origin rule to port 2053; SSL mode Full. OCI ingress for
  TCP 2053 allows Cloudflare IPv4 ranges only.
- Backups, restore, DNS records, Google console steps and teardown: [`RUNBOOK.md`](RUNBOOK.md).

## Testing

The E2E suite drives Chromium against the **live** deployment (override with `QA_WEB_URL` /
`QA_API_URL`); no npm dependencies — it reuses the host Playwright install.

```bash
node tests/run.mjs               # full suite, 37 suites / ~348 checks, ~5-6 min
QA_ONLY=15 node tests/run.mjs    # one suite (or prefix list: QA_ONLY=01,13)
QA_ONLY=26,27,28 node tests/run.mjs
node tests/load/load-test.mjs    # K8 load test (100 users / WS clients)
node tests/cross-browser.mjs     # K5 Firefox/WebKit smoke
node tests/ui-tour.mjs           # screenshot tour
```

Baseline: **347 passed, 1 skipped** (348 checks; the skip is a known conditional check, e.g. DM voice when unavailable).
Browser suites wait on DOM/API conditions (`waitGatewayReady`, `waitMemberRow`,
`waitForCondition` in `tests/lib/helpers.mjs`) rather than fixed sleeps; suite 27 records
toasts with a `MutationObserver` so auto-dismiss does not race the assertion. If a suite
fails, re-run it alone with `QA_ONLY=NN` before treating it as a regression. Reports and screenshots land in `tests/artifacts/` (gitignored):
`results.json`, `layout-report.json`, `latency-report.json`, `a11y-report.json`,
`cross-browser-report.json`, `load-report.json`. Per-suite coverage is documented in
[`tests/README.md`](tests/README.md).

## API & WebSocket

REST is JSON under `/api/*` (`Authorization: Bearer <JWT>` unless public). Errors are
`{ "error": "..." }` with 400/401/403/404/409/410/413/429. IDs are decimal snowflake strings,
timestamps epoch milliseconds. Route modules live in `server/src/routes/` (auth, google, social,
guilds, channels, messages, threads, search, voice, events, automod, apps, webhooks,
notifications, uploads, push, gifs, linkpreview, guildmeta, account, serverextras,
messaging, announcements, qa); `server/src/app.js` mounts them and lists the public health
shape. The WebSocket gateway is `/ws?token=<JWT>` in `server/src/hub.js`; events are
`{type, data}` (`READY`, `MESSAGE_CREATE/UPDATE/DELETE`, `PRESENCE_UPDATE`, `TYPING_START`,
`VOICE_*`, `CHANNEL_*`, `GUILD_*`, and more). Check the route files for the authoritative
endpoint list and payload shapes.

## More docs

- [`RUNBOOK.md`](RUNBOOK.md) — architecture, service, env, Resend/Google setup, backups, DNS,
  deploy flow, risks, teardown.
- [`AUTH_MAIL.md`](AUTH_MAIL.md) — email verification, password reset, Resend and Google OAuth
  reference.
- [`tests/README.md`](tests/README.md) — E2E suite coverage and environment.
- [`web/src/voice/INTEGRATION.md`](web/src/voice/INTEGRATION.md) — voice/signaling protocol.

### Notification emails

Transactional emails respect the recipient's persisted `email_prefs` (JSON on
`users.email_prefs`, exposed as `emailPrefs` on `/api/users/@me`, PATCHable with
`communication` / `social` / `announcements` booleans; missing key = enabled):

- friend request received → email to recipient (`sendFriendRequestEmail`)
- friend request accepted → email to requester (`sendFriendAcceptedEmail`)
- mentions → one digest email per 10-minute window once ≥3 mentions accumulate
  (`noteMentionForEmail`, recorded in memory)

`/api/qa/mailbox` exposes reserved-domain mail (`@example.com` etc.) to the QA
harness only; real domains go through Resend when `RESEND_KEY` is set.
