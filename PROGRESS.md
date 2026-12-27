# PARALLAX progress

**Live:** https://parallax.kyklos.dev · **API:** https://parallax-api.kyklos.dev · **Repo:** https://github.com/kyklos7/parallax

_Updated: 2026-12-27 (M0 in progress)_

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
- [ ] Live verification (curl + headless Chromium): pending

## M1 — core chat (next)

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

- Pending M0 live checks (curl + Playwright/Chromium against https://parallax.kyklos.dev and wss://parallax-api.kyklos.dev).
