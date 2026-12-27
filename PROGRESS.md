# Parallax progress

**Live:** https://parallax.kyklos.dev · **API:** https://parallax-api.kyklos.dev · **Repo:** https://github.com/kyklos7/parallax

_Updated: 2026-12-27 (M0 verified live)_

## M0 — live skeleton

- [x] Public GitHub repo, incremental commits, PROGRESS.md
- [x] Backend: Node 24 + Express + ws + better-sqlite3 on `0.0.0.0:2053`
- [x] Auth: register/login (scrypt + JWT), `GET /api/users/@me`
- [x] Guilds, text channels, invites (create/preview/join), messages REST (list 50 + `before` cursor, send, edit, delete)
- [x] WS gateway `/ws?token=JWT`: `MESSAGE_CREATE/UPDATE/DELETE`, `CHANNEL_CREATE`, `GUILD_CREATE`, `GUILD_MEMBER_ADD`, `PRESENCE_UPDATE`, `TYPING_START`
- [x] CORS for `https://parallax.kyklos.dev` + `http://localhost:*`
- [x] systemd --user `parallax.service` (`Restart=always`, enabled)
- [x] Frontend: Vite + React JSX, Discord Dark shell (rail, channel sidebar, chat, member list, user panel), login/register, invite + join flows, live WS updates, history on refresh
- [x] Build committed to `docs/` with `404.html` fallback + CNAME; Pages from `main` /docs
- [x] Cloudflare DNS (`parallax` CNAME → kyklos7.github.io DNS-only; `parallax-api` A → 129.158.46.192 proxied + origin rule → 2053; SSL Full)
- [x] OCI ingress: security list snapshotted, one TCP 2053 rule added
- [x] Design tokens: Discord Dark per Scout's measured spec (frame #202024, rail/chat #121214, sidebar #1A1A1E, modals #242429, composer #383A43; rail 76 / sidebar 268 / members 268 / header 49 / user panel 44; Inter + JetBrains Mono)
- [x] Live verification (curl + headless Chromium): 38/38 Playwright checks + REST/WS curl smoke

## Next — M1 (core chat)

- [ ] Message markdown/mentions, edit/delete UI polish, replies, reactions, pins
- [ ] Typing indicator polish, presence, avatars upload
- [ ] Friends + DMs, unread badges, attachments, emoji picker
- [ ] Guild create + invite join UX polish, channel/category management

## M2 — voice / video / screen share

- [ ] Voice channels join/leave, mute/deafen, WebRTC mesh audio, video, screen share (+ system audio), speaking rings, participant tiles, in-call controls

## M3 — server admin & settings

- [ ] Roles + permission bitfields + channel overwrites, kick/ban/timeout, audit log, server settings, user settings, themes, context menus, Ctrl+K quick switcher, keyboard shortcuts

## M4 — depth & pixel polish

- [ ] Threads, search, custom emoji, stickers/GIFs, soundboard, group DMs, notification settings, profile popouts/banners/activities, mobile layout, side-by-side visual QA vs Discord

## Verification log

_2026-12-27, against the live URLs unless noted._

- `curl https://parallax-api.kyklos.dev/api/health` → `200 {"status":"ok","service":"parallax",...,"db":true}`.
- REST smoke: register → login/me → create guild → `#general` → post/list/edit/delete message → create invite → second user joins via invite → reads history → cross-user edit rejected (403).
- WS smoke: `MESSAGE_CREATE`, `MESSAGE_UPDATE`, `MESSAGE_DELETE`, `TYPING_START`, `CHANNEL_CREATE`, `PRESENCE_UPDATE` delivered to the other guild member.
- Headless Chromium (Playwright, `scripts/e2e-m0.mjs`): **38/38 passed** — register user A, create server (`#general` + `#random`), post message, create invite; user B opens the invite link → registers → joins → sees A's history; refresh persists session + history; A posts → B sees it in realtime over `wss://parallax-api.kyklos.dev`; edit/delete/typing/presence update in realtime; member list shows both; signed-in `/login` redirects to the first channel; computed layout matches tokens (rail 76, sidebar 268, members 268, header 49, user panel 44, rail/chat #121214, sidebar #1A1A1E, composer #383A43, message 16px/22px).
- Deep links (`/channels/...`, `/login`) are served by Pages via `404.html` so the document status is 404 while the SPA renders; expected with hash-free routing on GitHub Pages legacy.
- Note: GitHub Pages ACME certificate for `parallax.kyklos.dev` reported `bad_authz` after the M0 cut-over; the existing Let's Encrypt cert is valid until 2027-01-07 and HTTPS serves 200. Custom domain was re-set once to trigger re-issuance — check `GET /repos/kyklos7/parallax/pages` before that date.
