# Parallax Runbook

Last updated: 2026-12-28 (UTC)

## Architecture

- **Frontend:** React + Vite static build. Source on `main` under `web/`; production build committed to `main` under `docs/` (Vite `base: '/'`). Served by **GitHub Pages** at https://parallax.kyklos.dev (custom domain via `docs/CNAME` + repo Pages setting).
- **Backend:** Node 24, Express + `ws` + better-sqlite3. Single process listening on **HTTPS port 2053** (origin TLS cert in `/home/ubuntu/parallax/certs/origin.{key,pem}`). Public API: https://parallax-api.kyklos.dev (Cloudflare proxied, origin rule → port 2053, SSL mode Full). WebSocket: `wss://parallax-api.kyklos.dev/ws?token=<JWT>`.
- **Host:** Oracle VM `kykloserver`, public IP `129.158.46.192`, Ubuntu arm64. Gateway/nginx/other services share this host — do not touch them for Parallax work.
- **Data:** SQLite `/home/ubuntu/parallax/data/parallax.db`, uploads `/home/ubuntu/parallax/uploads`, JWT secret `/home/ubuntu/parallax/data/jwt_secret`.
- **Security:** OCI ingress for TCP 2053 is restricted to Cloudflare IPv4 ranges only; TLS terminates at Cloudflare (Full) and again at the origin.

## URLs

- App: https://parallax.kyklos.dev
- API health: https://parallax-api.kyklos.dev/api/health
- WS: `wss://parallax-api.kyklos.dev/ws?token=<JWT>`
- Repo: https://github.com/kyklos7/parallax
- Local checkout: `/home/ubuntu/parallax` (temporary compatibility symlink: `/home/ubuntu/relink` → `/home/ubuntu/parallax`)

## Service

- User unit: `parallax.service` (`~/.config/systemd/user/parallax.service`), enabled, `Restart=always`.
- WorkingDirectory: `/home/ubuntu/parallax/server`
- ExecStart: `/usr/bin/node /home/ubuntu/parallax/server/src/index.js`
- Environment: `NODE_ENV=production`, `PORT=2053`, `HOST=0.0.0.0`, `PARALLAX_ROOT=/home/ubuntu/parallax`
- Secret env file: `~/.config/systemd/user/parallax.service` contains `EnvironmentFile=/home/ubuntu/parallax-ops/oauth.env` (chmod 600; holds `RESEND_KEY`, `RESEND_FROM`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `QA_INBOX_KEY`).
- Config defaults (`server/src/config.js`): `PARALLAX_DATA_DIR`, `PARALLAX_UPLOAD_DIR`, `PARALLAX_CERT_DIR`, `PARALLAX_DB`, `JWT_SECRET`, `TLS_KEY`, `TLS_CERT`, `JWT_TTL`.

Commands:

```bash
systemctl --user status parallax.service
systemctl --user restart parallax.service
systemctl --user stop parallax.service
systemctl --user start parallax.service
systemctl --user is-enabled parallax.service

# logs (follow / recent)
journalctl --user -u parallax.service -f
journalctl --user -u parallax.service -n 100 --no-pager

# local origin health (origin is HTTPS, cert is origin-only so -k)
curl -sk https://127.0.0.1:2053/api/health

# public health (use --resolve if local DNS lags)
curl -s https://parallax-api.kyklos.dev/api/health
```

## Auth: email (Resend) + Google OAuth

See also `AUTH_MAIL.md` for the endpoint tables and behaviour rules.

### Env vars

Set in `/home/ubuntu/parallax-ops/oauth.env` (chmod 600), loaded by the unit via
`EnvironmentFile=/home/ubuntu/parallax-ops/oauth.env`. After editing the file, either
`systemctl --user restart parallax.service` (env files are re-read on start) or
`daemon-reload` + restart if the unit file also changed.

| Var | Value / default | Purpose |
| --- | --- | --- |
| `RESEND_KEY` | `re_...` (send scope) | Resend API key |
| `RESEND_FROM` | `Parallax <noreply@kyklos.dev>` | From header |
| `RESEND_API_URL` | `https://api.resend.com/emails` | Optional override |
| `GOOGLE_CLIENT_ID` | `...apps.googleusercontent.com` | OAuth client |
| `GOOGLE_CLIENT_SECRET` | `GOCSPX-...` | OAuth secret |
| `GOOGLE_REDIRECT_URI` | `https://parallax-api.kyklos.dev/api/auth/google/callback` | Must match Google console exactly |
| `QA_INBOX_KEY` | random hex (also in `/home/ubuntu/parallax-ops/qa_inbox.key`) | Auth for the reserved-domain QA mailbox |

### Resend domain / DNS records (zone `kyklos.dev`)

Resend → Domains → `kyklos.dev`. Status must be **Verified**; these are the records (all DNS-only,
no proxy):

| Type | Name | Value |
| --- | --- | --- |
| TXT | `resend._domainkey` | DKIM key from the Resend dashboard (`p=...`) |
| MX | `send.kyklos.dev` | `feedback-smtp.<region>.amazonses.com` (priority 10) |
| TXT | `send.kyklos.dev` | `v=spf1 include:amazonses.com ~all` |

`kyklos.dev` is verified as of 2026-12-29. If the domain is ever unverified or the key is invalid,
Resend returns 403; the mailer logs the failure and the request still succeeds (no crash).

### Google Cloud console

Credentials → OAuth client (Web application) → **Authorized redirect URIs** must contain:

```
https://parallax-api.kyklos.dev/api/auth/google/callback
```

(API host, not the web host: `parallax.kyklos.dev` is static Pages.) OAuth consent screen: scopes
`openid email profile`; add test users or publish as needed. With `GOOGLE_CLIENT_ID`/
`GOOGLE_CLIENT_SECRET` unset the Google routes return 503 and the UI hides the button
(`GET /api/auth/google/status` → `{configured:false}`).

### Email verification

- New users are `email_verified=0` and gated (`403 EMAIL_NOT_VERIFIED` on all routes except
  `/api/users/@me`, logout and verification requests). Login returns
  `emailVerificationRequired: true`; the SPA goes to `/verify-email`.
- Existing accounts were backfilled `email_verified=1` by migration v26.
- No API response ever contains a verification or reset token; only the email does.
- Reserved domains (`example.com`, `*.test`, …) are not sent via Resend but stored in `mail_outbox`
  and readable at `GET /api/qa/mailbox?to=<addr>` with `X-QA-Key: $QA_INBOX_KEY` (404 if unset).

### How to test

```bash
cd /home/ubuntu/parallax && node tests/run.mjs
QA_ONLY=01,13 node tests/run.mjs          # auth + verification suite
curl -s https://parallax-api.kyklos.dev/api/auth/google/status
curl -s https://parallax-api.kyklos.dev/api/health
```

Live mail check: register with a real inbox you control and confirm `emailDelivery=sent` and the
arrival of the verify link; confirming the token un-gates `/api/guilds`.

## Backups and restore

- Scripts: `/home/ubuntu/parallax-ops/backup.sh` + `backup.mjs` (uses better-sqlite3 online `backup()`; runs `PRAGMA integrity_check`, records user/message counts, compares users to live).
- Backups: `/home/ubuntu/parallax-backups/parallax-<UTC timestamp>.db`; retention **14 days** (pruned on each run); stale `*.tmp-*` cleaned.
- Timer: `parallax-backup.timer` runs daily at **03:15 UTC** (`Persistent=true`, ~5 min randomization), triggers `parallax-backup.service` (oneshot).
- Logs: `journalctl --user -u parallax-backup.service -n 50 --no-pager`

Manual backup / inspect:

```bash
systemctl --user start parallax-backup.service
journalctl --user -u parallax-backup.service -n 10 --no-pager
ls -lh /home/ubuntu/parallax-backups
systemctl --user list-timers parallax-backup.timer --no-pager
```

Restore (destructive; keep a copy of current DB first):

```bash
systemctl --user stop parallax.service
cp -a /home/ubuntu/parallax/data/parallax.db /home/ubuntu/parallax/data/parallax.db.pre-restore-$(date -u +%Y%m%dT%H%M%SZ)
rm -f /home/ubuntu/parallax/data/parallax.db-wal /home/ubuntu/parallax/data/parallax.db-shm
cp /home/ubuntu/parallax-backups/parallax-<stamp>.db /home/ubuntu/parallax/data/parallax.db
chmod 644 /home/ubuntu/parallax/data/parallax.db
# Optional integrity check before start:
node -e "const D=require('/home/ubuntu/parallax/server/node_modules/better-sqlite3');const d=new D('/home/ubuntu/parallax/data/parallax.db',{readonly:true});console.log(d.pragma('integrity_check',{simple:true}));d.close()"
systemctl --user start parallax.service
sleep 2
curl -sk https://127.0.0.1:2053/api/health
```

## Cloudflare (zone `kyklos.dev`, id `a15e111fbbf1c78130b8b5283b723ebc`)

- DNS:
  - `parallax` CNAME → `kyklos7.github.io`, **DNS-only** (GitHub issues Pages cert).
  - `parallax-api` A → `129.158.46.192`, **proxied ON**.
- Origin rule (`http_request_origin` phase): `http.host eq "parallax-api.kyklos.dev"` → origin port **2053**.
- SSL/TLS mode: **Full** (Cloudflare ↔ origin HTTPS on 2053).
- Pages: custom domain `parallax.kyklos.dev`, cert issued, **HTTPS enforced**.
- No `relink*` or `parralax*` DNS records/rules should exist.
- Auth note: `~/.cloudflare/api_token` is invalid; use global key headers (`X-Auth-Email` from `~/.cloudflare/email`, `X-Auth-Key` from `~/.cloudflare/global_api_key`).
- Do not modify unrelated DNS records, redirects, or pagerules (shared zone).

## OCI ingress (TCP 2053 → Cloudflare only)

- Security list: `ocid1.securitylist.oc1.iad.aaaaaaaaqpfw6skjqelrnf4loep6coaqcoedaif3h6te27nar2yksgiww4yq` ("Default Security List for KykloServer").
- TCP 2053 is allowed only from Cloudflare's published IPv4 ranges (`https://www.cloudflare.com/ips-v4`; 15 CIDRs as of 2026-12-27), each as its own ingress rule. Everything else (22/80/443/8443/4000/25565/25576/ICMP/UDP/all-egress) unchanged.
- Snapshots: `/home/ubuntu/parallax-infra-backups/security-list-2053-pre-*.json`, `...-post-*.json`; older backups `security-list-before.json` / `security-list-after.json`.
- CLI: `/home/ubuntu/.local/venvs/oci/bin/oci` (not on PATH), region us-ashburn-1.
- Refresh Cloudflare ranges periodically and replace only the 15 2053 rules if the list changes.

## Pages deploy flow

1. Frontend changes live under `web/`; build with Vite (`base: '/'`) into `docs/`.
2. Ensure `docs/CNAME` = `parallax.kyklos.dev` and `docs/404.html` exists for SPA deep links.
3. Commit (`feat(web): ...`) and push to `main` (repo `kyklos7/parallax`).
4. GitHub Pages (`main` / `/docs`, legacy build) rebuilds automatically.
5. Verify: `curl -s https://parallax.kyklos.dev/ | grep -o '<title>[^<]*</title>'` → `<title>Parallax</title>`; check `/assets/...js` returns 200.
6. Do not commit secrets; `docs/` is public.

## Known risks / gaps

- No SMTP configured: no email verification / password reset email delivery yet.
- No TURN or SFU: voice/video/screen uses WebRTC mesh + public STUN; symmetric NAT / large calls may fail or degrade.
- SQLite single writer; backup is local-only (no offsite copy) and runs daily (up to ~24h data-loss window).
- Rate limiting relies on Cloudflare; origin accepts only Cloudflare IPs but has no independent rate limit.
- Origin TLS cert is origin-only (Cloudflare Full); rotating it requires updating `/home/ubuntu/parallax/certs/` and restarting.
- OCI ingress Cloudflare CIDR list is manual and can go stale.
- Single host, no HA; shared with gateway/nginx — blast radius from host changes is high.
- Temporary `/home/ubuntu/relink` symlink still exists for active lanes; remove once lanes stop.
- Local repo may contain lane work-in-progress/uncommitted changes; DB has been load-tested (row counts change quickly).

## Teardown checklist

1. Stop/disable Parallax units: `systemctl --user disable --now parallax.service parallax-backup.timer parallax-backup.service`; remove `~/.config/systemd/user/parallax*.{service,timer}`; `systemctl --user daemon-reload`.
2. Cloudflare: delete `parallax` and `parallax-api` DNS records, the `parallax-api` origin rule, and any Parallax-specific pagerules/redirect rules. Leave all other zone records untouched.
3. GitHub: disable Pages / delete repo `kyklos7/parallax` (or archive).
4. OCI: restore the pre-change security list snapshot (or delete the 15 TCP 2053 Cloudflare rules); confirm 22/80/443/8443 rules intact.
5. Local: remove symlink `/home/ubuntu/relink`; archive then remove `/home/ubuntu/parallax`, `/home/ubuntu/parallax-backups`, `/home/ubuntu/parallax-ops`, `/home/ubuntu/parallax-*` dirs; handle DB/uploads securely.
6. Revoke GitHub PAT and Cloudflare credential files if no longer needed; remind owner `~/.cloudflare/api_token` was invalid.
