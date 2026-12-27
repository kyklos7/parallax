# Parallax E2E suite (QA lane)

Spec-driven Playwright/Chromium checks against the **live** deployment
(`parallax.kyklos.dev` / `parallax-api.kyklos.dev`).

Branding: the product is **Parallax**. Assertions are branding-neutral
(structure, generic auth headings, layout tokens, host derived from env) and
never depend on the old wordmarks. Visual baselines capture the current UI at
1440×900 and are regenerated on every run.
Package-less Node ESM (`node:test`-free, zero npm deps) — it reuses the
Playwright/Chromium already installed on this host.

## Run

From the repo root:

```bash
node tests/run.mjs
```

Exit code is `0` only when every non-skipped check passes; failures print a
summary and exit `1`. Runtime is ~1–2 minutes for the full M0 + phase-1/2 suite.

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `QA_WEB_URL` | `https://parallax.kyklos.dev` | Frontend base URL |
| `QA_API_URL` | `https://parallax-api.kyklos.dev` | API / WSS base URL |
| `PLAYWRIGHT_PATH` | auto-resolved (`/home/ubuntu/.npm/_npx/*/node_modules/playwright`) | Playwright package directory |
| `QA_HEADED=1` | headless | Show the browser window for debugging |

Hosts are always the canonical Parallax hosts above (or explicit env
overrides); the runner never falls back to the retired legacy hosts. If this
VM's system DNS returns NXDOMAIN for the new hostnames, the runner detects it
and automatically maps them via Chromium `--host-resolver-rules` and a matching
Node lookup table (`tests/lib/net.mjs`).

## Suites / coverage (M0)

1. **01-auth** — `/register` render, register new user via UI, signed-in
   redirect from `/login` and `/register`, logout clears token, wrong password
   rejected in UI, login with existing account, XSS display-name user created,
   zero page errors.
2. **02-guild-invite** — create server via UI (`#general`), create second
   channel, channel-rename availability check (skipped: no M0 UI/API), post
   history message, create invite via UI, XSS display-name member joins and
   renders inert in the member list, second user opens invite link logged out →
   `/login` notice → registers → auto-joins, history visible, member list shows
   both, A gets realtime member add, refresh persistence, signed-in `/login`
   redirect to channel.
3. **03-realtime** — A sees B come online in realtime over the wss API,
   message A→B and B→A in realtime, typing
   indicator, UI edit → `MESSAGE_UPDATE` + `(edited)`, UI delete →
   `MESSAGE_DELETE`, XSS message delivered and rendered inert (no injected
   `<img>`/`<script>`/handlers, no `window.__xss`), no page errors, B closing
   moves B offline for A (offline-group delta).
4. **04-negative** — wrong password (API 401), unauthenticated access (401),
   non-member denied guild/channel reads, posting, invite creation (403),
   non-member cannot edit/delete (403), member cannot edit/delete another
   user's message (403, content unchanged), invalid invite (404 API + UI toast,
   no join), XSS username rejected (400), non-member deep link redirected out of
   guild, no page errors.
5. **05-visual** — 1440×900 dark baseline screenshots (`login.png`,
   `register.png`, `server-view.png`) and layout token assertions with drift
   reporting: rail 76px, sidebar 268px, member list 268px, header 49px, user
   panel 44px, chat `#121214`, sidebar `#1A1A1E`, member list `#1A1A1E`,
   composer `#383A43`. Writes `layout-report.json`.
6. **06-security** — private-channel isolation (REST 403 + no WS
   MESSAGE_CREATE/TYPING for non-viewer, READY/channel list filtering), role
   CRUD permission + hierarchy, channel overwrite permission enforcement,
   kick/ban permissions + owner protection + banned rejoin, non-owner delete
   server (403), DM privacy (third party REST 403/list absent/no WS event),
   upload type rejection + image-only + 8MB oversize (413). Tags: K2, D9, G4,
   G6, G9, C17, B7, E17, A11.
7. **07-social** — friend request/accept/decline, block removes friendship and
   blocks DMs/friend requests, 1:1 DM realtime + reopen + third-party deny,
   group DM create/realtime/owner-only rename. Tags: B2, B5, B7, B8.
8. **08-messaging** — replies, reactions (+realtime), pins/unpin permissions,
   edit/mod-delete, attachment upload+fetch+render data, read ack + alias,
   search (+from filter), thread create/auto-join/rename/lock, private thread
   visibility grant, mention inbox/ack/mute, webhook create/execute/invalid
   token, bot app + slash command + interaction callback. Tags: E1, E2, E3,
   E6, E10, E15, E16, E17, E18, E22, E30, H1, H8, H10, J1, J7, J8.
9. **09-voice** — WS voice relay: VOICE_JOIN state list + update, second join
   list, selfMute update, VOICE_SIGNAL peer-only relay, permission gating +
   non-participant error, VOICE_LEAVE and disconnect cleanup. Tags: F1, F2, K2.
10. **10-ui-phase2** — Ctrl+K quick switcher navigate/Esc, settings modal +
    theme Onyx/Dark persistence, channel/message/member context menus +
    profile popout, markdown/embed XSS inert, uploaded image in message,
    mobile-layout availability (skipped: not shipped). Tags: I10, I13, I1,
    I11, K2, E5, E26, A11, I18.
11. **11-quirks** — re-check of earlier flags: typing indicator immediately
    after sending (expected to FAIL while the 2.5s composer throttle has no
    trailing send) plus control after the window; self-presence on fresh loads
    (2 runs). Tags: E23, A14, K2.

## Artifacts

Everything under `tests/artifacts/` is gitignored except `.gitkeep`:

- `login.png`, `register.png`, `server-view.png` — visual baseline (1440×900)
- `layout-report.json` — measured values, expected values, drift per token
- `results.json` — full check results + summary for the last run

## Data hygiene

- Every run generates a unique tag `qa-<epoch36><rand>`; users are
  `qa_a_<tag>`, `qa_b_<tag>`, `qa_c_<tag>`, `qa_x_<tag>`; guild is
  `QA Guild <tag>`; channel is `qa-chan-<tag>`.
- The suite tolerates pre-existing production data and never deletes data it
  did not create. It only edits/deletes messages authored by its own user A.
  There is no guild/user delete endpoint in M0, so QA entities remain in the DB
  (small, uniquely named).
- Negative checks use throwaway non-member user C and invalid invite codes;
  they never mutate other guilds.
