# Parallax — full Discord feature checklist (Kyklos: "every damn feature, don't leave out one")

Source basis: Scout `research/parallax-discord-spec.md` (live 2026-12-27 Discord CSS + support docs) + Discord's feature surface. **Everything is free** — every ★ (former Nitro) item ships unlocked for all users. No commerce (nothing to buy), no paywall, no ads.

Owners: `api` = backend lane (`server/**`) · `web` = frontend lane (`web/**`, `docs/**`) · `rtc` = voice lane (`web/src/voice/**`, `server/voice/**`) · `qa` = test lane (`tests/**`). MegaBoss owns this file; lanes report completed IDs, QA verifies.

## A. Account, auth & profile
- [x] A1 Register: display name, username, email, password, DOB, terms/consent, inline validation, invite-aware signup
- [ ] A2 Login: email / phone / username + password, remember me, error states, rate limiting
- [x] A3 Logout (this device + all devices)
- [ ] A4 Password change + forgot-password/reset via email token
- [ ] A5 Email verification flow
- [x] A6 Two-factor auth (TOTP), backup codes, 2FA login challenge
- [x] A7 Passkeys / WebAuthn sign-in + add/remove
- [x] A8 QR-code login (desktop ↔ phone-style paired session approval)
- [x] A9 Sessions/devices list, revoke individual session, "log out all known devices"
- [x] A10 Account disable + delete with confirmation
- [x] A11 Profile: avatar upload (+cropping), banner upload, accent color, bio/about me, pronouns
- [x] A12 Display name, username, nickname rules (unique handles)
- [x] A13 Custom status: text + emoji + expiry/clear-after
- [x] A14 Presence: online / idle (auto after 5 min) / dnd / invisible / offline, manual override
- [x] A15 Activity status (current activity, "Listen to Spotify"-style rich presence fields)
- [x] A16 Profile popout card: avatar, banner, status, custom status, about me, mutual friends, mutual servers, message/voice buttons
- [x] A17 ★Animated avatars & animated banners
- [ ] A18 ★Profile themes/accent gradients, avatar decorations, nameplates
- [ ] A19 ★Display name styles (font/effect presets)
- [x] A20 Per-server profiles: server avatar, server banner, server bio
- [x] A21 Badges (cosmetic, earnable, all free) + badge picker
- [x] A22 Connections: link external accounts (GitHub/Steam/Twitch/YouTube/X/etc. via OAuth or URL), show on profile
- [x] A23 Authorized apps (OAuth grants list, revoke)
- [x] A24 Data export ("request my data" → downloadable JSON/zip)
- [x] A25 User settings modal shell (full-screen, left nav, section search, Esc close, unsaved-change footer)
- [x] A26 Contact/support & feedback entry points

## B. Friends, DMs & group DMs
- [x] B1 Add friend by username (case-insensitive, friend code optional)
- [x] B2 Friend requests: send, accept, decline, cancel, incoming/outgoing lists
- [x] B3 Friend list tabs: Online / All / Pending / Blocked, search, sort
- [x] B4 Remove friend, friend nicknames? (no) → friend note, friend request privacy rules
- [x] B5 Block/unblock user, blocked-user list; blocked users hidden from DMs/mentions/member lists
- [x] B6 Message requests (DM from non-friends/server members), accept/ignore/block, request inbox
- [x] B7 1:1 DMs: open, send/edit/delete/reply/react/pin, attachments, typing, read state
- [x] B8 Group DMs: create, up to 25 members, add/remove members, leave, edit group name, group icon, owner rules
- [x] B9 DM list/sidebar with presence dots, unread badges, last-activity sort
- [x] B10 DM home: Friends tabs + "Active Now" activity cards + empty states
- [x] B11 DM calls: ring, accept/decline, missed call, mute/deafen, camera, screen share
- [x] B12 DM conversation header: avatar, name, presence/custom status, call/video buttons
- [x] B13 Quick DM from profile/context menu (message icon)

## C. Servers (guilds) & membership
- [x] C1 Create server: name, icon, template choice (friends/club/community), default #general
- [x] C2 Join via invite link (preview card: server name, member count, online count, inviter)
- [x] C3 Join via server discovery directory
- [x] C4 Server rail: 76px, guild icons (image/initials), hover pill, active pill, unread pill/badge, tooltips
- [x] C5 Server folders: create, name, color, drag servers in/out, collapse, folder unread state
- [x] C6 Reorder servers (drag) and folders
- [x] C7 Server dropdown menu: invite, settings, create channel, notifications, leave, etc.
- [x] C8 Server icon/banner/description/splash editing + server profile preview
- [x] C9 Server tags (discovery categories)
- [x] C10 Server themes (accent/gradient, all free)
- [x] C11 Server templates: create from server, browse gallery, apply template
- [x] C12 Vanity URL + custom invite slug
- [x] C13 Invite management: create (expiry, max uses, temporary membership), copy link, revoke, list with uses
- [x] C14 Server discovery: public/listed toggle, directory page, categories, search
- [x] C15 Onboarding: choose channels/roles, server guide, welcome screen, rules screening gate
- [x] C16 Membership screening: accept rules before posting
- [x] C17 Leave server, transfer ownership, delete server (owner confirm)
- [x] C18 Server mutes / notification-level shortcut, mark server read
- [x] C19 Subscribe/follow announcements across servers? (follow announcement channel → target channel)
- [x] C20 Server events: scheduled events (in-channel, external, recurring), RSVP/interest, event list, event cards, upcoming banner
- [x] C21 ★Server boosts as free levels: boost level perks (more emoji/stickers/soundboard slots, audio quality, upload cap) with free "boost" grants
- [x] C22 Server insights/stats (member count, online, messages) for admins

## D. Channels & categories
- [x] D1 Channel types: text, voice, announcement, forum, stage, media, category
- [x] D2 Create / edit / delete channel, clone channel, channel info popout
- [x] D3 Channel names (kebab-case rules), topic, slowmode, NSFW age-gate
- [x] D4 Categories: create, collapse, rename, delete, drag channel in/out, reorder
- [x] D5 Drag-drop reorder channels (persisted)
- [x] D6 Channel sidebar rows: # icon / speaker icon, unread dot, mention badge, hover action buttons, selected state
- [x] D7 Voice channel occupants listed under channel with avatars, speaking ring, mute/deafen icons
- [x] D8 Browse channels / "Show All Channels" + hide-muted view
- [x] D9 Channel permissions overwrite UI (matrix per role/member)
- [x] D10 Channel header: icon, name, topic hover, threads/pins/search/inbox/help/member-toggle buttons
- [x] D11 Announcement channels: crosspost messages to followers
- [x] D12 Voice channel: built-in text chat, voice channel status line, join-by-click
- [x] D13 Forum channels: posts list/grid, tags, sort, guidelines, create post, hide-after-inactivity
- [x] D14 Stage channels: audience/speaker roles, raise hand, request to speak, invite to speak, stage view
- [x] D15 Media channels: attachment-first posting rules
- [ ] D16 Channel "Customize"/channel themes? (server themes + per-channel accent where present)
- [x] D17 Favorites/bookmarks: star channels, favorites section in sidebar, reorder
- [x] D18 Channel link sharing/copy ID

## E. Text chat & messages
- [x] E1 Send message: autosize composer, Enter send / Shift+Enter newline, 4000-char limit (all free), char counter
- [x] E2 Edit own message (inline editor, "(edited)" marker), delete own message, mod delete
- [x] E3 Reply: quote preview, clickable jump, ping/reply mention behavior, reply from context menu
- [x] E4 Forward message (picker → target DM/channel, forwarded label)
- [x] E5 Markdown: bold, italic, underline, strikethrough, spoiler ||, inline code, code blocks + syntax highlight, blockquotes, headers, lists, subtext, masked links
- [x] E6 Mentions: @user, @role, @everyone, @here (permission + suppress), channel mentions (#), mention chips, mention autocomplete
- [x] E7 Mention highlighting + as-you-type highlight, "@everyone" confirmation when non-admin
- [x] E8 Emoji picker: search, categories, skin tones, frequently used, recently used, custom emojis tab, GIF tab, sticker tab
- [x] E9 Unicode emoji autocomplete (":smile" → 😄) in composer
- [x] E10 Reactions: add/remove, counts, who-reacted tooltip, custom emoji reactions, ★super reactions (animation, free)
- [x] E11 ★Custom emoji: upload (animated GIF), manage in server settings, use anywhere/all servers
- [x] E12 ★Stickers: upload, sticker picker, send as sticker message, manage in server settings
- [x] E13 GIF picker via KLIPY (trending, search, send; KLIPY app key client-side, attribution footer; testing key capped 100 req/h until Production access on partner.klipy.com)
- [ ] E14 Slash commands: "/" autocomplete, built-ins (/gif /tts /spoiler /me /shrug /nick /tableflip /unflip /join? /leave?), command list
- [x] E15 Application command support (bot-registered commands) with args, pickers, response UI
- [x] E16 Pins: pin/unpin, pinned panel, jump, system message on pin
- [x] E17 Attachments: file picker, drag-drop, clipboard paste, multiple files, previews before send, progress, retry/cancel
- [x] E18 Attachment rendering: image (lightbox, zoom, download), video player, audio player, generic file card, size/type, alt text
- [x] E19 Voice messages: record, waveform preview, duration, send, play with progress, playback rate, download
- [x] E20 Polls: question, 2-10 answers, multiselect toggle, duration, anonymous toggle, live results, vote/retract, expired state
- [x] E21 Pings: highlight message row, scrollbar markers, inbox/mention badges
- [x] E22 Unread state: new-messages divider, "New" pill, mark read on view, jump-to-present, read-state sync across tabs
- [x] E23 Typing indicator ("User is typing…" with animated dots, several users, auto-expire)
- [x] E24 Message grouping: consecutive messages by same author, grouped indent, timestamp hover full-date, compact vs cozy
- [x] E25 Message context menu: reply, edit, delete, copy text, copy message link/ID, pin, forward, react, save? (favorites), apps submenu
- [x] E26 Rich embeds: link previews (title/desc/image/favicon), auto-embed for images/GIFs/video/audio links, YouTube/Vimeo/Twitter/Spotify/GitHub cards where feasible
- [x] E27 Embed/link preview hide/show, image gallery layout (multi-image grid, lightbox)
- [x] E28 Spoiler-tagged images/attachments, NSFW channel gate ("Age-Restricted") spoiler
- [x] E29 Timestamps: auto-format <t:...>, local time formatting, date dividers
- [x] E30 Message search: full-text, filters from:/in:/mentions:/has:/before:/after:/during:/pinned:/links:/files:, results panel, jump, highlight
- [x] E31 Slowmode: per-channel interval, cooldown UI, bypass perms
- [x] E32 Text-to-speech /tts message + "played" toggle
- [x] E33 Message requests/channel-level message requests in DMs (from B6)
- [ ] E34 TTS-voice? (no) / voice message transcription (stretch)
- [x] E35 Jump to message (deep link /channels/:g/:c/:m), highlight flash, around-context fetch
- [x] E36 Copy link/copy ID on messages, channels, servers (id'd in context menus)
- [x] E37 System messages: channel created, pins, joins, leaves, boosts, name changes, call started
- [x] E38 Inline emoji rendering, "click to reveal" spoiler text, mentions, links clickable with safety (external rel)
- [x] E39 Composer extras: emoji/GIF/sticker buttons, file attach, reply bar, typing lock while slowmode, disabled for no-permission, autocomplete popups (emoji/mention/command)
- [x] E40 Blocked users' messages hidden ("Blocked message" reveal)
- [x] E41 Streaming/typing state sync over WS; optimistic send with pending/failed/retry states

## F. Voice, video, screen share & stages
- [x] F1 Join/leave voice channel (click, state in sidebar, "Voice Connected" panel with channel, region, latency, disconnect)
- [x] F2 Mute/deafen with user-panel buttons + keybinds + state broadcast
- [x] F3 Input modes: voice activity (sensitivity slider) + push-to-talk (keybind, release delay)
- [x] F4 Audio devices: input/output selection, mic test, speaker test, echo cancel/noise suppression/auto gain toggles, ★advanced processing presets
- [x] F5 Presence/voice state: in-call avatars in sidebar (ring on speech, mute/deafen badges, live/stream badge)
- [x] F6 Speaking detection: audioLevel + Web Audio analyser, 10Hz sampling, threshold/hysteresis/hangover
- [x] F7 Per-user local volume slider, local mute user, server mute/deafen (mod), move user, disconnect user
- [x] F8 Video calls: camera on/off, camera picker, preview, mirror self-view, 720p/★1080p
- [x] F9 Video backgrounds: blur/custom background image (all free)
- [x] F10 Call view: participant tiles (avatar/video), 16px radii, name pill, mute icon, green speaking ring, grid/focus/pop-out/fullscreen, "Hide members"
- [x] F11 Screen share (Go Live): getDisplayMedia with full-screen/window/tab picker, system audio where browser allows, quality/fps selector (720p30/1080p60/★4K), viewer list
- [x] F12 Screen share viewer: LIVE badge, watcher eye count, focused stream view, PiP pop-out, fullscreen, click-to-focus
- [x] F13 DM calls: ring/accept/decline/missed, call UI in DM, screen share, video
- [x] F14 Incoming call UI: ringtone, accept/decline modal, call sounds
- [x] F15 Voice activity in DM/group DM calls
- [x] F16 Stage channels: audience/speaker split, raise hand, request to speak, invite, stage UI, audience count
- [x] F17 Soundboard: upload/manage sounds, trigger in voice, hear in call, per-server + default sounds, permissions
- [x] F18 Voice channel status text; text-in-voice chat
- [x] F19 Ring tones/join/leave/stream sounds + volume
- [x] F20 E2EE voice — DECIDED (Kyklos 2026-12-28): mesh WebRTC is peer-to-peer DTLS-SRTP (no server in media path); ship honest 'peer-to-peer encrypted' label + per-call safety code verification; full DAVE/SFrame deferred until an SFU exists
- [ ] F21 TURN done (coturn on VM, ephemeral HMAC creds via /api/voice/config, turn.parallax.kyklos.dev:3478, relay UDP 49160-49200 open, allocation verified); SFU for >4 video / >8 audio still pending
- [ ] F22 Voice regions selection, connection stats (RTT/loss), reconnect handling
- [x] F23 Streamer mode (hide personal info, disable sounds/notifications)
- [x] F24 Overlay? (web overlay not feasible → in-app mini overlay/PiP; decide)
- [ ] F25 Activities in voice: Watch Together (synced video), in-call mini-apps (e.g. whiteboard/trivia), app launcher in voice channel
- [ ] F26 Game/activity detection & rich presence (manual activity + set current game)

## G. Roles, permissions & member management
- [x] G1 Role create/edit/delete, name, color (preset palette + custom hex + gradient?), hoist, mentionable, position drag-reorder
- [x] G2 Role icons (image/emoji), ★role colors/gradients free
- [x] G3 @everyone + default role, role assignment via member list/context menu/profile, role colors in names/member list
- [x] G4 Permission bitfields (full Discord list): Administrator, View Channels, Manage Channels, Manage Roles, Manage Emojis/Stickers, View Audit Log, Manage Webhooks, Manage Server, Create Invite, Change Nickname, Manage Nicknames, Kick, Ban, Moderate Members (timeout), Manage Events, Manage Threads, Create Public Threads, Create Private Threads, Send Messages in Threads, Send Messages, Embed Links, Attach Files, Add Reactions, Use External Emoji, Use External Stickers, Mention Everyone, Manage Messages, Send Polls, Send Voice Messages, Read Message History, Use Application Commands, Use Activities, Use Soundboard, Use External Sounds, Connect, Speak, Video, Mute Members, Deafen Members, Move Members, Priority Speaker, Stream, Request to Speak, Manage Events, Create Events, View Server Insights
- [x] G5 Channel permission overwrites matrix (role/member allow/deny/inherit), permission calculator preview
- [x] G6 Role hierarchy (drag order, cannot edit above own rank), escalation protections
- [x] G7 Nickname management (change own, manage nicknames), per-server display names
- [x] G8 Member list: role groups in order, online/offline, presence dots, custom status/activity, member search, collapsed offline group
- [x] G9 Member management: kick, ban, unban, timeout (60s/5m/10m/1h/1d/1w/custom), view profile, roles editor
- [x] G10 Server mute/deafen/move/disconnect voice actions
- [x] G11 Bans list with reasons + unban, ban reasons
- [ ] G12 Server settings modal: Overview, Roles, Emoji, Stickers, Soundboard, Expressions, Members, Invites, Integrations, App Directory, Discovery, Server Tags, Server Profile, Onboarding, Safety Setup/AutoMod, Audit Log, Vanity URL, Templates, Boosts
- [x] G13 Audit log: entry list, filters (user, action, date), diffs, reasons, pagination
- [x] G14 AutoMod: keyword filters, mention-spam limit, link filter, presets, custom regex, actions (block/alert/timeout), exempt roles/channels, AutoMod alert channel
- [x] G15 Membership screening / rules acceptance, NSFW server age gate
- [ ] G16 Raid protection / invite rate limits / verification level settings

## H. Notifications, inbox & read state
- [x] H1 Per-guild notification level: All Messages / Only @mentions / None
- [x] H2 Per-channel notification overrides (all/mentions/none/hidden?) + mute durations (15m–24h/forever)
- [x] H3 Suppress @everyone/@here per server
- [x] H4 Highlights: custom words + mention triggers + "show on every message" option
- [x] H5 Notification sounds: on/off, per-type (message, call, join, stream, soundboard), volume
- [x] H6 Desktop notifications (Web Notifications API): permission, click-to-focus/jump, show-content toggle
- [x] H7 Web push notifications (service worker, PWA) for background tabs
- [x] H8 Inbox panel (Ctrl+I): unread + mentions tabs, per-guild groups, jump, mark all read, badges
- [x] H9 Unread badges: rail pill/badge, channel dot/badge, DM badge, tab title "(n) Parallax", favicon badge
- [x] H10 New-messages bar, mark channel read, mark server read
- [x] H11 Tab/Screen flash on highlight, taskbar-style title changes
- [x] H12 Notification settings modal: when to send, notification overrides list, per-guild, channel, mute, highlights, advanced (mobile push once PWA), sounds

## I. Appearance, accessibility & settings
- [x] I1 Themes: Dark, Light, Ash, Onyx, Sync with computer; live switch + persistence
- [x] I2 ★Custom color themes (accent/surface editor) + import/export
- [x] I3 ★App icon choice, custom theme presets
- [x] I4 UI density: compact / default / spacious; message display cozy / compact
- [x] I5 Chat font scaling slider, zoom, saturation (accessibility), contrast/role colors
- [x] I6 Reduced motion, high contrast mode, disable animations
- [x] I7 ★Custom chat font / theme font?
- [ ] I8 Language selection + i18n framework (ship at least EN + a second locale infrastructure; strings externalized)
- [x] I9 Keyboard shortcuts sheet + remappable keybinds (push-to-talk, mute, deafen, quick switcher, etc.)
- [x] I10 Quick switcher (Ctrl+K) with # channels, * servers, @ users, ! commands, recent targets, arrow keys
- [x] I11 Context menus everywhere (guild, channel, user, message, member, role, emoji, etc.) with keyboard accessibility
- [x] I12 Tooltips (300ms delay, 1–2 lines), focus rings, screen-reader labels/ARIA live regions
- [x] I13 User settings: My Account, Profiles, Privacy & Safety, Authorized Apps, Devices, Connections, Notifications, Appearance, Accessibility, Voice & Video, Video Background, Keybinds, Language, Advanced, Activity Status, Streamer Mode, Developer
- [ ] I14 Privacy & Safety: safe DMs (friends only/server members/everyone), friend request rules, blocked users, filtered DMs, analytics/usage toggles, report/block flows
- [ ] I15 Voice & Video settings: input/output devices, mic test, input mode, sensitivity, noise suppression, echo cancel, auto gain, camera preview, video background, stream quality, codec/bitrate
- [x] I16 Advanced: hardware acceleration (browser-level note), dev tools toggle, clear cache/reload
- [x] I17 Desktop-style layout: custom titlebar? (not in browser) → fluid viewport, min 1024 width, drag-resizable sidebar widths
- [x] I18 Mobile/touch responsive layout: slide-over rail + sidebar, back navigation, long-press context menus, bottom sheet settings
- [x] I19 PWA: manifest, installable, service worker cache, offline splash
- [x] I20 Sounds: UI sound effects (send, join/leave voice, mute, call ring, mention) with master volume + per-sound toggles
- [ ] I21 Offline/reconnection UX: reconnecting banner, message queue, resync on reconnect
- [x] I22 Onboarding experience for new users (welcome tour / "get started" checklist)

## J. Extras & Discord's 2025–2026 surface
- [x] J1 Threads: create from message (+), public/private, thread list in sidebar, thread panel, rename, close/reopen/lock, archive after inactivity, members, notification level, "Joined" badge, unread state
- [x] J2 Threads inbox / "Threads" view (all subscribed threads)
- [x] J3 Forum channels (D13): tags, post layout list/grid, guidelines, sort by recent/activity, "hide after inactivity", pin posts, create post modal
- [x] J4 Pins & bookmarks/favorites (Discord "Favorites"): save messages/channels, favorites panel, sidebar section
- [ ] J5 Scheduled events (C20): create/edit/cancel, recurring, location/channel, RSVP (Yes/Interested/No), start/end notifications, event cards
- [x] J6 Stickers & sticker packs, soundboard (E12/F17), super reactions (E10)
- [ ] J7 Slash commands & built-in utility commands (E14), bot/app command framework (E15)
- [x] J8 Bots & apps: bot user accounts, token auth, REST bot API, gateway intents, webhooks (incoming/outgoing?), slash/component interactions, app directory listing page (basic)
- [x] J9 Activities: Watch Together (YouTube sync), in-voice games/apps (trivia/whiteboard), app launcher (F25)
- [x] J10 Quests / Orbs / Nitro-equivalents? → decorative free equivalents: badges, boost levels, cosmetics; **no purchases**
- [x] J11 Server discovery, tags, templates, vanity URL (C3/C9/C11/C12/C14)
- [x] J12 Server showcase/community pages? (public invite landing pages `/invite/:code` with server preview) — yes, public invite page
- [x] J13 Invite landing page (web, logged out): server card, members online, join CTA (part of C2)
- [x] J14 Connections/rich presence integrations (A15/A22)
- [ ] J15 Game detection → activity status (F26)
- [x] J16 Reusable "Server Guide" / welcome screen / onboarding flow (C15)
- [x] J17 "What's New" changelog panel / announcements from Parallax (nice-to-have)
- [x] J18 Report a problem / user & server reporting flow into local admin queue
- [x] J19 Search across DMs + servers (E30)
- [x] J20 Mentions of "new Discord features 2026" gap check: Scout delta pass (server themes, favorites, voice message transcription, etc.) recorded before final parity sign-off

## K. Non-functional / launch quality
- [ ] K1 Performance: <100ms message round-trip, virtualized long message lists, avatars lazy-loaded
- [ ] K2 Security: scrypt passwords, JWT expiry/refresh, rate limits, input validation, XSS-safe markdown, permission checks on every REST/WS action, upload type/size checks
- [x] K3 Data integrity: SQLite migrations, backups, foreign keys, message ordering/IDs
- [ ] K4 Accessibility audit (axe), keyboard-only navigation, focus management in modals
- [ ] K5 Cross-browser check (Chromium, Firefox, Safari-ish via WebKit engine), screen sizes 360px→4K
- [x] K6 E2E regression suite (qa) covering every milestone's golden path
- [ ] K7 Visual parity QA: side-by-side screenshots vs current Discord at 1440×900 (rail/sidebar/header/message tokens), pixel diffs reviewed
- [x] K8 Load test: 100 concurrent WS clients, message fan-out, reconnect storm
- [x] K9 Docs: README, CONTRACT.md, PROGRESS.md, runbook (restart, backups, teardown)
- [x] K10 Cert check: GitHub Pages cert renewal for parallax.kyklos.dev (bad_authz at M0; verify before 2027-01-07)

## L. 2025–2026 Discord delta (Scout `research/parallax-discord-2026-delta.md`, 2026-12-28; build the cheap ones first)
- [x] L1 Bookmarks + Reminders: bookmark message with optional reminder time; Reminders list in inbox; fires a notification/push when due (Now)
- [x] L2 Scheduled messages: send later from + menu; list/cancel scheduled; dispatches as the user at the due time (Now)
- [x] L3 Pinned DMs / group DMs to top of DM list (Now)
- [x] L4 Pin channels to top of server channel list (per user) (Now)
- [ ] L5 Private profile: profile/bio visibility everyone / smaller servers / friends only; bio 300 chars; rich-text (WYSIWYG) bio (Now)
- [x] L6 Friend request note (attach note to request; show in incoming list) (Now, backend)
- [x] L7 "Move to…" server/folder/channel category from context menus; reorder folders (Now)
- [ ] L8 Profile Board / widgets (up to 10: activity, game collection, wishlist) (Next)
- [ ] L9 Profile Effects (animated whole-profile effect) + full-size avatar viewer + "Friends Since" (Next)
- [x] L10 Badge directory: browse badges, rarity labels, hide/show, progress (Next)
- [ ] L11 Server Tag on display name (3 boosts; click opens server info/join) (Next)
- [ ] L12 @game mentions + Game Profile pages (Next/later)
- [x] L13 Spoiler channels: text channel blurred until member reveals (Next)
- [x] L14 Screenshare zoom/pan on streams (Next)
- [ ] L15 VC link preview (no auto-join) + voice invite embed card with member count (Next)
- [x] L16 Profile theme colours applied to call tiles (Next)
- [x] L17 Thread search (`in:` thread names) + always-visible Next Page search paging (Next)
- [x] L18 @time mention composer helper (timezone-aware timestamp chip) (Later)
- [x] L19 Alt text + spoiler-tag image edit AFTER send; markdown file previews; mobile file preview (Later)
- [x] L20 GIF: Shift-click inserts URL instead of sending (via KLIPY picker)
- [x] L21 20MB attachment cap (Later)
- [x] L22 Friend-online notification controls (frequency/off, sender+receiver) (Later)
- [x] L23 E2EE (DAVE) decision — non-goal for now: DAVE deferred until SFU; p2p safety-code verification ships instead (Kyklos approved 2026-12-28)
- [x] L24 Screenshare/voice extras: voice channel active timer, camera-on sound, audio device icons, priority-speaker keybind (Later)
- [ ] L25 Clips + Auto Clips (Defer — desktop capture, big)
- [ ] L26 AutoMod username quarantine + false-positive report; Mod View/audit for non-members; duplicate role; prune admin toggle; permission search bars (Later)
- [x] L27 You Bar (mobile bottom bar refresh), Tap to React (double-tap preset emoji), bulk-leave inactive GDMs, mobile admin parity (Later)
- [ ] L28 Server Web Pages / trending games / discovery extension (Later)
- [x] L29 E2EE text? (not in Discord — skip) · Quests/Orbs/Shop/Frames/Nitro commerce (skip — no paywall)
