# Parallax

A web-based chat app: servers, text channels, realtime messaging, and (in later milestones) voice, video and screen share — with every feature free. (Placeholder product name; the final name is pending.)

- **Live app:** https://parallax.kyklos.dev (legacy alias: https://parallax.kyklos.dev)
- **API + gateway:** https://parallax-api.kyklos.dev (`/api/*`, `wss://parallax-api.kyklos.dev/ws?token=JWT`; legacy: `parallax-api.kyklos.dev`)
- **Repo:** https://github.com/kyklos7/parallax

## Layout

```
server/   Node 24 backend — Express + ws + better-sqlite3 (port 2053)
web/      Vite + React frontend (plain JSX, hand-written CSS)
docs/     Production build of web/, served by GitHub Pages (main → /docs)
PROGRESS.md  Milestone checklist and current status
```

Runtime state lives outside git on the VM: `data/parallax.db`, `data/jwt_secret`, `uploads/`, `certs/` (Cloudflare Origin CA cert for `*.kyklos.dev`).

## Backend

```bash
cd server
npm install
npm start        # https://0.0.0.0:2053 (TLS via certs/origin.{key,pem}; plain HTTP if no cert)
```

Environment: `PORT` (2053), `HOST` (0.0.0.0), `Parallax_ROOT` (`/home/ubuntu/parallax`), `JWT_SECRET` (auto-generated into `data/jwt_secret`).

REST (all JSON, `Authorization: Bearer <JWT>` unless noted):

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health` | public |
| POST | `/api/auth/register` | `{username,email,password,displayName}` → `{token,user}` |
| POST | `/api/auth/login` | `{login,password}` (email or username) → `{token,user}` |
| GET | `/api/users/@me` | current user |
| GET/POST | `/api/guilds` | list / create (`{name}` → guild with default `#general`) |
| GET | `/api/guilds/:id` | guild with channels + members |
| GET/POST | `/api/guilds/:id/channels` | list / create text channel (`{name,type?}`) |
| POST | `/api/guilds/:id/invites` | create invite (`{channelId?}`) → `{code,...}` |
| GET/POST | `/api/invites/:code` | preview / join guild |
| GET | `/api/channels/:id/messages?limit=50&before=<msgId>` | newest-first, cursor by message id |
| POST | `/api/channels/:id/messages` | `{content,nonce?}` → message |
| PATCH/DELETE | `/api/messages/:id` | edit (author) / delete (author or guild owner) |

WebSocket: `/ws?token=JWT`. Server events (`{type,data}`): `READY`, `MESSAGE_CREATE`, `MESSAGE_UPDATE`, `MESSAGE_DELETE`, `CHANNEL_CREATE`, `GUILD_CREATE`, `GUILD_MEMBER_ADD`, `PRESENCE_UPDATE`, `TYPING_START`, `PONG`, `ERROR`. Client events: `PING`, `TYPING_START {channelId}`, `PRESENCE_UPDATE {status}`.

CORS allows `https://parallax.kyklos.dev` and `http://localhost:*` / `http://127.0.0.1:*`.

## Frontend

```bash
cd web
npm install
npm run dev      # Vite dev server
npm run build    # writes ../docs (index.html, 404.html fallback, CNAME, fonts)
```

Routes: `/login`, `/register`, `/channels/:guildId/:channelId`, `/invite/:code` (redirects through auth). The API base is `VITE_API_URL` or `https://parallax-api.kyklos.dev`; token is kept in `localStorage.parallax_token`.

## End-to-end check

`scripts/e2e-m0.mjs` drives two Chromium contexts against the live site (register A, create server, post, invite, register B through the invite link, join, realtime message/edit/delete/typing, refresh persistence, layout token checks):

```bash
node scripts/e2e-m0.mjs                      # uses env PLAYWRIGHT_PATH, the host npx cache, or 'playwright'
```

## Deployment

- Push to `main`. GitHub Pages serves `main` → `/docs` with custom domain `parallax.kyklos.dev` (`docs/CNAME`).
- Backend runs as a `systemd --user` unit on the Oracle VM:

```bash
systemctl --user status parallax.service
systemctl --user restart parallax.service
journalctl --user -u parallax.service -n 50 --no-pager
```

- Cloudflare: `parallax` CNAME → `kyklos7.github.io` (DNS only); `parallax-api` A → 129.158.46.192 (proxied) with an origin rule to port 2053; SSL mode Full.
- OCI security list snapshot before the M0 change: `/home/ubuntu/parallax-infra-backups/security-list-before.json` (one added ingress rule: TCP 2053).
