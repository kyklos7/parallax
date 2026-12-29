# Auth: Email (Resend) + Google OAuth

Quick reference for the mail and Google sign-in setup. Full ops detail lives in
`RUNBOOK.md` (§ Email + Google).

## Compulsory email verification

- New registrations start with `email_verified = 0`. Registration still returns a
  session token plus `emailVerificationRequired: true` and `verifyEmailPath: '/verify-email'`
  — that session can only read `GET /api/users/@me`, request/resend verification and log out.
  Every other authenticated endpoint answers `403 {"error":"Email not verified","code":"EMAIL_NOT_VERIFIED"}`.
- Login for an unverified account returns 200 with `emailVerificationRequired: true` and the client
  lands on `/verify-email` (resend button + token paste). The SPA gates the app shell the same way.
- Existing accounts were marked `email_verified = 1` by migration v26 (`charles`, `charlesbutschool`,
  `kyklos7` and all pre-existing users). Nothing to do manually.
- Google accounts arrive with `email_verified = true` from Google and are created/linked verified.
- Bots (`users.is_bot = 1`) are exempt.

### Endpoints

| Route | Notes |
| --- | --- |
| `POST /api/auth/register` | Creates unverified user, emails verify link. Returns `{token,user,emailVerificationRequired:true,...}` — **no token in the response**. |
| `POST /api/auth/login` | `emailVerificationRequired: true` + restricted token for unverified accounts. |
| `POST /api/auth/email/verify/request` | Auth (pending allowed). Emails a fresh link. Response `{ok, expiresAt, delivery}` — never the token/URL. Idempotent `{alreadyVerified:true}` when verified. Bucket `auth:reset` 20/min/IP. |
| `POST /api/auth/email/verify/resend` | Auth (pending allowed). Per-account `auth:verify-resend` 3/10 min + IP `auth:verify-resend` 6/min. |
| `POST /api/auth/email/verify/confirm` | `{token}` → `{verified:true,user}`; single-use; 24h TTL. |
| `POST /api/auth/password-reset/request` | Emails the reset link; still always `{ok:true}` (enumeration-safe). |
| `POST /api/auth/password-reset/confirm` | `{token,newPassword}`; single-use; 30 min TTL. |

### QA mailbox (tests only)

Mails to reserved domains (`example.com/.org/.net`, `*.test`, `*.invalid`, `localhost`) are **never
sent to Resend** — they are stored in the DB `mail_outbox` and readable at
`GET /api/qa/mailbox?to=<reserved address>` with header `X-QA-Key: $QA_INBOX_KEY`.
With `QA_INBOX_KEY` unset the route is 404. Key file: `/home/ubuntu/parallax-ops/qa_inbox.key`
(and in `oauth.env`). Nothing else is exposed; real-domain mail is never stored there.

## Resend

Env (in `/home/ubuntu/parallax-ops/oauth.env`, loaded via `EnvironmentFile` in the unit):

- `RESEND_KEY` — send-only key.
- `RESEND_FROM` — default `Parallax <noreply@kyklos.dev>`.
- `RESEND_API_URL` — optional override (default `https://api.resend.com/emails`).

Domain `kyklos.dev` must be verified in Resend. DNS records Resend issues (Cloudflare zone
`a15e111fbbf1c78130b8b5283b723ebc`, all DNS-only):

- `resend._domainkey` TXT (DKIM)
- `send.kyklos.dev` MX → `feedback-smtp.<region>.amazonses.com` (priority 10)
- `send.kyklos.dev` TXT → `v=spf1 include:amazonses.com ~all`

Sends are fire-and-forget from the request path: a Resend failure is logged
(`[parallax] mailer: send failed ...`) and the API still returns its normal success shape.

## Google OAuth

Env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
(default/required value `https://parallax-api.kyklos.dev/api/auth/google/callback`).

Google Cloud console → APIs & Services → Credentials → OAuth client (Web):
Authorized redirect URI **`https://parallax-api.kyklos.dev/api/auth/google/callback`**, and the
OAuth consent screen must include scopes `openid email profile` and the app's test users / publishing
state as needed.

Routes (all 503 `GOOGLE_NOT_CONFIGURED` when the client id/secret are unset; the UI hides the button
via `GET /api/auth/google/status` → `{configured:false}`):

| Route | Notes |
| --- | --- |
| `GET /api/auth/google/start?returnTo=/path` | Generates a 10-min single-use `state`, 302s to Google. |
| `POST /api/auth/google/link {returnTo}` | Auth. Same, with intent=link and the signed-in user id in the state. |
| `GET /api/auth/google/callback` | Consumes `state`, exchanges code, fetches userinfo (requires `email_verified`), links/creates, stores a 2-min single-use ticket, 302s to `{web}{returnTo}?google_ticket=...`; errors come back as `?google_error=...&google_error_message=...`. |
| `POST /api/auth/google/exchange {ticket}` | Swaps the ticket for `{token,user,emailVerificationRequired,returnTo}` (normal login shape). |
| `GET /api/auth/google/status` | Public `{configured, linked, googleEmail, linkedAt}` (linked only when a session is presented). |
| `POST /api/auth/google/unlink` | Auth. Removes `google_id`; refuses if the account would be left without any sign-in method (no password and no passkey). |

Rules: match by `google_id`, then by verified email → link to the existing account (one account, never
a silent merge). A Google email already linked to a different `google_id` is a conflict error. New
accounts get `email_verified=1`, `google_id`, `google_linked_at` and a username/display name derived
from the Google profile. Disabled/deleted accounts are refused. Unlinking never leaves an account
unable to sign in.

## Test

```bash
node tests/run.mjs                         # full suite
QA_ONLY=01,13 node tests/run.mjs           # auth + verify endpoints
```

The suite reads verification links from the QA mailbox (reserved domains only), so it needs no live
mail. Manual end-to-end mail check (real recipient, e.g. a QA gmail you own):

```bash
curl -s -X POST https://parallax-api.kyklos.dev/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"username":"mailtest_…","email":"<your real inbox>","password":"…","displayName":"Mail Test"}'
# response: emailVerificationRequired=true, emailDelivery=sent  → check inbox
```