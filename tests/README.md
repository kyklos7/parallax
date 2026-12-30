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
summary and exit `1`. Runtime is ~5-6 minutes for the full 37-suite run
(348 checks; green baseline **347 passed, 1 skipped**).

Browser checks wait on conditions, not sleeps. The app root exposes its gateway
state (`.app[data-ws-status="connected"][data-ws-ready="1"][data-booted="1"]`),
and `waitGatewayReady` / `waitMemberRow` / `waitForCondition` in
`tests/lib/helpers.mjs` poll that DOM/API assertion with a generous timeout.
Make sure the gateway has processed its `READY` frame before asserting on
presence, member rows, unread badges or DM header status. Suite 27 records
toasts with a `MutationObserver` (`installToastRecorder` /
`waitRecordedToast`) so 4 s auto-dismiss toasts are never missed under load, and
waits for the crosspost response before checking the crossposted copy. If a
branch adds an async server push, subscribe to or poll for the event rather than
adding a fixed timeout. Re-run a failing suite alone with `QA_ONLY=NN` before
treating it as a regression; suite 02 depends on suite 01's seeded world
(`world.tokens.A`).

Standalone scripts:

```bash
node tests/load/load-test.mjs    # K8 load test (100 users/WS clients, ~16s)
node tests/cross-browser.mjs     # K5 Firefox + WebKit smoke (~16s)
node tests/ui-tour.mjs           # screenshot tour (before/after UI captures)
```

K1 latency (`22-latency`) and K4 axe accessibility (`23-a11y`) run inside
`node tests/run.mjs`.

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `QA_WEB_URL` | `https://parallax.kyklos.dev` | Frontend base URL |
| `QA_API_URL` | `https://parallax-api.kyklos.dev` | API / WSS base URL |
| `PLAYWRIGHT_PATH` | auto-resolved (`/home/ubuntu/.npm/_npx/*/node_modules/playwright`) | Playwright package directory |
| `QA_HEADED=1` | headless | Show the browser window for debugging |
| `QA_ONLY` | (all suites) | Comma-separated suite name/prefix filter, e.g. `QA_ONLY=24,25` or `QA_ONLY=26` |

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
   visibility grant, mention counts/ack/mute (inbox endpoints removed, 404),
   webhook create/execute/invalid
   token, bot app + slash command + interaction callback. Tags: E1, E2, E3,
   E6, E10, E15, E16, E17, E18, E22, E30, H1, H8, H10, J1, J7, J8.
9. **09-voice** — WS voice relay: VOICE_JOIN state list + update, second join
   list, selfMute update, VOICE_SIGNAL peer-only relay, permission gating +
   non-participant error, VOICE_LEAVE and disconnect cleanup. Tags: F1, F2, K2.
10. **10-ui-phase2** — Ctrl+K quick switcher navigate/Esc, settings modal +
    theme Onyx/Dark persistence, channel/message/member context menus +
    profile popout, markdown/embed XSS inert, uploaded image in message.
    Tags: I10, I13, I1, I11, K2, E5, E26, A11.
11. **11-quirks** — plain English re-checks of earlier flags: typing
    indicator immediately after sending and self-presence on fresh loads (2
    runs). The typing check now passes after the frontend fix. Tags: E23, A14,
    K2.
12. **12-auth-2fa-sessions** — TOTP 2FA setup/enable, login challenge + TOTP
    completion (challenge single-use; next-step code because audit-2 rejects
    same-step replay), backup codes single-use + remaining count, disable with
    password, sessions list + revoke other session (REST 401 + WS rejected),
    log out all other sessions. Tags: A3, A6, A9.
13. **13-auth-qr-passkeys-reset** — QR login create/pending/approve/consume
    (single-use, TTL), deny path, passkey registration/login options +
    bogus attestation/assertion rejection, password reset request
    enumeration-safety (uniform `{ok:true}`, no token leak) + password change
    (wrong current 401, old session revoked, old/new login), email verify
    request/confirm single-use, rate limit 429 + Retry-After (auth:reset IP
    bucket, main auth:login bucket unaffected), per-account login failure
    lockout (10→429). Tags: A2, A3, A4, A5, A7, A8, K2.
14. **14-messaging-p3** — slash command registry, message forward,
    bookmarks/reminders/scheduled endpoints removed (404),
    polls (multiselect vote/replace/retract/close + WS POLL_UPDATE,
    single-select rejection, validation), FTS guild/channel search (sort,
    from/in filters, hidden channel excluded), DM/guild/all search scopes +
    outsider privacy, slowmode 429 + owner bypass, Web Push config/subscribe/
    list/test/unsubscribe, app install/uninstall + slash-command gating.
    Tags: E4, E14, E20, E25, E30, E31, H7, J4, J8.
15. **15-server-extras** — boosts (one per member, duplicate 409, level/perks,
    removal), insights shape + permission, onboarding/welcome/community-defaults gone
    (404, legacy fields ignored), server rules configure + accept, reports create/list + validation, server theme, per-server
    profile, badges. Tags: C10, C15, C16, C21, C22, A20, A21, J18.
16. **16-events-recurrence** — recurring event create + up to 10 materialized
    occurrences (count semantics, idempotent reads), RSVP copy/propagation/
    removal to occurrences, cancel root cancels future occurrences, delete
    root + permission checks. Tags: C20.
17. **17-mobile** — 390×844 mobile shell: `.app.is-mobile`, mobile topbar,
    full-width chat (desktop header hidden, no horizontal overflow), bottom
    tabs (messages/friends/you; notifications tab removed) switching + active
    state, full-width slide-over drawer (server rail + sidebar no bleed) open →
    channel navigate → close, member slide-in sheet; pinch-zoom lock (viewport
    meta `maximum-scale=1.0, user-scalable=no`, `touch-action: pan-x pan-y`,
    `gesturestart` + multi-touch `touchmove` prevented, single-finger scroll
    untouched); no horizontal overflow on chat/friends/you/settings; Friends
    tabs not clipped and not overlapping actions; You profile stack
    (banner/avatar/name/Edit Profile) non-overlapping; full-screen settings with
    mobile header close + search + tab strip and no dead entries; Messages
    header (title, search, Add Friends, +, rows under header, search filters,
    Escape closes drawer).
    Tags: I18, K5, K2.
18. **18-friends-dms-ui** — Friends home tabs, add friend by username, accept
    incoming request, open DM from friend row + realtime both-ways messages +
    DM header presence, unread badge + read ack (`PUT /api/channels/:id/read`
    + `CHANNEL_ACK` WS), group DM create/add/remove/rename/leave via UI,
    block/unblock via UI, logout POSTs `/api/auth/logout` + token rejected,
    in-app 401 routes to `/login`; Friends kebab menu has Blocked and no
    Message Requests entry (no requests tab). Tags: B1, B2, B3, B5, B7, B8,
    H10, E22, A3, H2, K2.
19. **19-mobile-deeper** — 360×800 shell/composer-in-viewport/no overflow,
    full-width drawer + Escape close, member sheet, bottom tabs; 390×844 drawer
    channel switch + send message from mobile composer; pointer long-press
    opens the message context menu. Tags: I18, I11, E1, K2.
20. **20-audit-regressions** — audit-1 locks: generic duplicate-register 409,
    non-admin cannot grant ADMIN via role create/@everyone/assign, lower-role
    kick/ban/timeout 403 (positive lower targets allowed), HTML/SVG uploads
    rejected regardless of MIME, revoking a session closes its live WS with
    4001, `/api/auth/logout` + `/api/auth/logout-all` (WS 4001 + REST 401).
    Tags: m1, C2, G4, G9, M2, H1, H2, A3, A9.
21. **21-voice-ui** — browser voice smoke with fake media: two clients join a
    voice channel → 2 tiles + names, mute in A propagates mute badge to B
    (and clears on unmute), DM voice strip shows both participants (probes WS
    `VOICE_JOIN` on the DM channel first and skips with a reason if DM voice
    is unavailable). Tags: F1, F2, F5, F10, B7, F13, K2.
22. **22-latency** — K1: two clients on one channel; 15 API sends measured
    send→WS-receive latency and in-page DOM render time (WS wrapper +
    MutationObserver). Asserts receive p95 < 3000ms, DOM p95 < 2000ms. Writes
    `latency-report.json`.
23. **23-a11y** — K4: axe-core 4.10.2 (vendored at `tests/vendor/axe.min.js`)
    on login, server view, settings modal, DM chat and mobile chat 390×844;
    report by impact in `a11y-report.json`. Each page asserts zero
    critical/serious violations (run 6: 0/0/0/0 on all 5 pages).
24. **24-phase7** — phase-7 API: scheduled messages removed
    (create/list/cancel 404, nothing delivered after a scheduler tick, no
    `SCHEDULED_MESSAGE*` WS frames), reminders/bookmarks removed (all
    endpoints 404, no `REMINDER_FIRE`), pinned DMs/channels roundtrip via
    PATCH/GET/READY +
    invalid types 400, private profile visibility (`everyone` /
    `small_servers` only; `friends` rejected 400; hidden bio/connections +
    self always sees),
    friend request note (trim, 140 cap, DTO + `FRIEND_REQUEST` WS), and the
    20MB upload cap (`>20MB` → 413 `File too large`). Tags: P7.
25. **25-audit2** — audit-2 locks: announcement follow/crosspost VIEW
    re-check (non-viewer follow 403, GET messages 403, stale follower skipped,
    restore delivers copy with `forwardedFrom.crossposted`), anonymous poll
    `voters: null` before/after close (public poll exposes voters), TOTP
    same-step replay rejected for enable/login (backup-codes endpoint 404) +
    next step accepted, webhook scope (public thread OK; private/locked/foreign thread
    400; foreign attachment 403; other-channel 400; reused 400), voice-mod
    hierarchy (higher role 403, lower role 200 + WS `serverMute`) and
    serverMute persistence across leave/rejoin + unmute persistence, and
    new-endpoint 429s (transfer 5/min, passkey options 30/min) with
    `Retry-After`. Tags: A2.
26. **26-frontend4** — frontend-4 browser flows: register UI sends
    no-DOB register body + terms; forgot-password uniform notice for known/unknown emails;
    reset-password token route rejects bogus token; passkey registration with
    a CDP virtual authenticator + settings logout + passkey sign-in; QR login
    create → approve signed-in → consume token; attachments (file picker +
    progress, multi preview/remove, send/render image+file, drag-drop, paste
    image); server rail folders (prompt create/rename/color, collapse tile,
    drag server into folder, debounced PATCH `guildFolders`/`guildOrder`
    persistence); rail unread dot + mention badge after reload; blocked
    message hidden + click reveal + blocked member hidden; profile popout
    activity/badge/connection/mutual server/Message/Call; status expiry via
    settings + expired status hiding; auto-idle via `page.clock` fast-forward.
    Tags: F4.
27. **27-frontend5-ui** — frontend-5 browser UI: forums (New Post modal,
    tagged post list/filter by tag, API `appliedTags`); announcement channel
    Follow into target + message Publish/crosspost rendered in target; message
    Bookmark/Reminder/Schedule absent from message and composer menus; no
    Saved panel/link/tab; no top-bar Inbox button + inbox APIs 404 (Threads
    intact); pinned channel and pinned DM sorted to top of their
    lists; friend request optional note (Pending row + DTO); private profile
    visibility effect in profile popout (friends-only hides bio/connections);
    spoiler channel gate + Reveal Channel persistence; `/join/:code`
    logged-out invite landing + login handoff (`pending_invite`) and invite
    preview card. Tags: F5.
28. **28-frontend5-voice-admin** — frontend-5 voice/admin: `/tts` message
    playback button (speech synthesis stub); stage UI (join audience, raise
    hand, moderator Accept → speaker); Watch Together start + host Pause sync
    across two voice contexts; soundboard upload + playback event reaches
    another participant (fake media, `HTMLMediaElement.play` spy); attachment
    20MB UI cap (>20MB picker rejected before upload); role color on member
    list name; admin smoke: AutoMod rule listed in Server Settings (SPAM rule; keyword/regex/link
    trigger types rejected) and report creation still stored server-side (My
    Reports UI removed; no Data & Privacy or Messaging Permissions sections,
    no Message Requests block in Privacy & Safety). Tags: F5.
29. **29-phase8** — phase-8 API: discovery join
    (`POST /api/discovery/guilds/:id/join` discoverable join, idempotent,
    memberCount, private 404, banned 403), guild banner/splash upload PATCH
    + GET/READY serialization + non-upload URL 400, role icon emoji +
    uploaded URL create/patch + GET/READY serialization + invalid 400/clear,
    temporary invite (flag persisted, member removed on last WS disconnect
    unless holding a role), interaction components (bot message with
    action-row buttons + string select, component invoke → type-3
    `INTERACTION_CREATE` with bot-only token, bot-only invoke 403, select
    values, type-7 `UPDATE_MESSAGE` persisted + `MESSAGE_UPDATE` + single
    acknowledgement). Tags: P8.
30. **30-frontend7-ui** — frontend-7 UI: `/discover` Join Server joins and
    navigates into the guild; Server Settings Overview banner + splash upload
    with previews/persistence; Profiles → Server Tags opt-in Adopt/Unadopt
    toggle persists; Server Profile has no Games section/chip controls (PATCH `games`
    ignored, guild payload has no `games` key, Server Splash intact); role editor emoji
    icon saves and renders on
    the member list; invite modal temporary-membership toggle generates a
    temp invite + `/join` temporary note; bot message components render and
    button/select clicks post component interactions with type-7 UI updates;
    thread panel Joined badge; scrollbar mention ping markers. Tags: F7.
31. **31-phase11** — phase-11 API: super reactions (normal add, super upgrade
    via query/body, `superCount`/`meSuper`/`superUsers`, WS `super` flag,
    normal re-add no downgrade, DELETE removes), friend-request privacy rule
    (`everyone`/`server_members` only; `friends_of_friends` rejected 400;
    shared-guild check, invalid 400, `READY.friendRequestRule`), priority speaker
    (permission-gated self toggle, WS broadcast, non-holder ERROR, reset on
    leave/rejoin). Tags: P11.
32. **32-frontend8** — frontend-8 UI: voice-message record with fake mic →
    send/render/play (WAV + waveform); optimistic pending→ack and failed
    Retry/Delete; 4000-char counter + @mention autocomplete insertion; link
    preview card Hide/Show; Threads inbox + Joined filter; high-contrast,
    app-icon save/favicon, What's New panel; keyboard context-menu navigation
    + sidebar resizer persistence; discovery + invite landing banners;
    Move-to-category; avatar crop; multi-image gallery + lightbox
    zoom/download; event RSVP No + sidebar Upcoming Events; rules 403 gate
    + Agree & Continue; scroll-to-bottom lock in the rules gate (long rules
    disabled until scrolled, short rules immediately enabled); rules gate shown
    at invite join time before the channel; no developer settings in Advanced
    (no Developer Tools subhead, Show IDs or Debug info). Tags: F8.
33. **33-final-ui** — frontend-10 final checks: voice safety code identical for
    two peers and changes when a third joins; voice Region: Automatic + RTT/
    Jitter/Loss stats and mic/speaker test controls; event recurrence
    interval/count/byWeekday/until save + reload; mention as-you-type mirror
    and title flash; Active Now cards; opt-in server tag (default off, adopt →
    member-list chip + DM `serverTag`, unadopt → gone, non-member 403, click
    opens server info modal); create-server
    icon upload on a blank server (no template picker; /templates + /api/templates gone); Enable Community/Onboarding tabs,
    Server Profile row and /guide page gone (Access = Server Rules only); markdown bio preview; badge slot progress; Video Background
    settings; Remember-me session/local storage; Terms/Privacy/Support pages;
    apps context submenu. Tags: F10.
34. **34-audit3** — audit-3 API locks: link-preview safe URL fields +
    private/loopback URLs return null fields + non-http 400; anonymous public
    invite/discovery banner fields; type-7 cross-user edit 403; discovery join
    10/min → 429 + Retry-After. Tags: A3.
35. **35-final10** — frontend-13/phase-12 final checks: spoiler attachment
    upload toggle → API `spoiler=true` + blurred cover/reveal; single GIF URL
    renders proxied embed with raw URL + link-preview hidden and non-KLIPY
    proxy URL rejected; display-name style saved from settings and applied in
    message/popout with nameplate, profile effect layer and Profile Board;
    offline gateway queue → reconnect flush; event-end WS
    `GUILD_SCHEDULED_EVENT_NOTIFY kind=end` (inbox removed, 404);
    `POST /api/auth/refresh` fresh
    token same `sid`, old token valid, bad token 401, bot 403; emoji picker defaults
    to server emojis only (unicode through search, composer + reaction picker);
    channel menu has no favorites/Set Channel Status, voice status line removed,
    channel `status` field/API/permission bit dropped. Tags: F10b.

## Suites 36-37 (added after the original 35-suite list)

36. **36-hotfix** — server rail guild icon resolves through the API origin and loads;
    message after a system line gets a fresh author header; `GET /api/stickers/builtin`
    returns 16 seeded rows (auth required); server dropdown matches Discord structure +
    submenus. Tags: HF.
37. **37-auth-google** — Google status shape + `configured` flag; `start` redirects to
    Google with state when configured (503 otherwise); callback without valid state
    redirects to web login with `google_error`; exchange rejects missing/unknown ticket
    400; link requires auth and unlink guards passwordless accounts; QA mailbox 403
    without key, reserved-domain only, 400 for real domains; UI Google button shows
    only when configured and `/verify-email` renders. Tags: auth-google.

Note: suite 28 still exercises legacy Watch Together / stage paths; the activity-era
UI itself was removed from the product (see the [M2] check) — the suite locks that
removal in place.

## Launch quality baseline (2026-12-28 00:19 UTC)

**K8 load** (`node tests/load/load-test.mjs`, `tests/artifacts/load-report.json`):
100 unique users registered (0 auth-429 retries), 3 guilds × 2 channels,
100/100 WS clients connected (p50 1200ms / p95 1575ms); 36 paced messages ×
~33 recipients = 1200/1200 fan-out deliveries, latency **p50 71ms / p95 152ms /
p99 190ms** (REST send p50 81ms / p95 166ms); reconnect storm 50 dropped +
50 reconnected = **50/50 success** (p50 594ms / p95 815ms), post-storm 100/100
deliveries p50 58ms / p95 98ms. Client-side only: Node RSS 58.9 → 88.6 MB
(max RSS 88.6 MB), 5487 WS frames, 0 WS/HTTP errors. Test data: `qa_ld_<tag>_0..99`,
3 load guilds; sockets all closed, no message loops.

**K1 latency** (`22-latency`, `tests/artifacts/latency-report.json`, n=15):
send→WS receive **p50 30ms / p95 83ms**; DOM render **p50 15.4ms / p95 64.2ms**;
end-to-end p50 52.4ms / p95 98.2ms.

**K4 accessibility** (`23-a11y`, `a11y-report.json`): baseline at launch was
0 critical / 5 serious / 0 moderate / 0 minor (auth links + avatar/palette
contrast + `.dm-row-sub`). Frontend 4 fixes landed after that baseline; run 6
re-ran the suite and now reports **0 critical / 0 serious / 0 moderate / 0
minor across all 5 pages** (login, server view, settings modal, DM chat, mobile
chat), with `fixWorthy: []`.

**K5 cross-browser** (`node tests/cross-browser.mjs`,
`cross-browser-report.json`): **Firefox 159.0 PASS** — login, open server,
send message, realtime receive, DM send, mobile 390×844 + mobile shell. Two
console warnings: the first `wss://` connect at login fails then the app's
reconnect succeeds (realtime check passes). **WebKit BLOCKED**: `webkit-2388`
was downloaded to `~/.cache/ms-playwright`, but launch fails because host
system libraries are missing (`libharfbuzz-icu0`, `libwayland-server0`,
`libmanette-0.2-0`, `libenchant-2-2`, `libhyphen0`,
`gstreamer1.0-libav`, `libgstreamer-plugins-bad1.0-0`); needs
`sudo npx playwright install-deps` / apt (not run).

## Artifacts

Everything under `tests/artifacts/` is gitignored except `.gitkeep`:

- `login.png`, `register.png`, `server-view.png` — visual baseline (1440×900)
- `layout-report.json` — measured values, expected values, drift per token
- `results.json` — full check results + summary for the last run
- `load-report.json`, `latency-report.json`, `a11y-report.json`,
  `cross-browser-report.json` — K8/K1/K4/K5 launch-quality reports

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
- The K8 load script registers 100 uniquely named users (`qa_ld_<tag>_<n>`) and
  3 `Load Guild <k> <tag>` guilds per run (no delete endpoint; data remains,
  uniquely tagged, no repeated messaging after the script exits).
