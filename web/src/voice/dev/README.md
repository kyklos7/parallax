# Voice lane dev harness

`run-loopback.mjs` is the self-contained verification for `web/src/voice/**`.

```bash
node web/src/voice/dev/run-loopback.mjs
node web/src/voice/dev/run-safety.mjs   # p2p safety codes: 2 peers match, 3rd peer changes it
```

It does not touch `web/package.json`:

- **Build**: bundles `dev/harness.jsx` (+ the voice module + CSS) in memory with
  `esbuild` resolved from `web/node_modules`.
- **Serve**: tiny Node HTTP server on `127.0.0.1:<random>` serving
  `dev/harness.html`, the JS and CSS bundles.
- **Mock WS hub**: implemented in Node via Playwright `routeWebSocket()` on each
  browser context. It implements the `VOICE_JOIN` / `VOICE_LEAVE` /
  `VOICE_STATE_UPDATE` / `VOICE_STATE_LIST` / `VOICE_SIGNAL` protocol exactly as
  described in `../INTEGRATION.md`, routing signals only to `toUserId`.
- **Browser**: Playwright + Chromium with fake media:
  `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream
  --autoplay-policy=no-user-gesture-required
  --auto-select-desktop-capture-source=Entire screen
  --enable-usermedia-screen-capturing`.
  Playwright is resolved from `PLAYWRIGHT_PATH`, `playwright`, or the host's npx
  cache (`~/.npm/_npx/...`). It is not a dependency of the repo.

## What it asserts (42 checks)

Scenario 1 — two browser contexts (alice/bob) in the full `VoiceCallView`:

- `VOICE_JOIN` from both, `VOICE_STATE_LIST`/`VOICE_STATE_UPDATE` propagation,
  membership = 2 on both sides.
- Real WebRTC mesh connects; remote mic audio tracks arrive (`ontrack` →
  `peer.audioStream` live on both sides).
- Mute click broadcasts `VOICE_STATE_UPDATE`; other peer's state shows
  `selfMute:true` and renders `.voice-mute-badge` on the tile.
- Deafen mutes every remote `<audio>` element in `VoiceAudioSinks` (not just the
  local track).
- Camera toggle adds a live video track on the viewer (`<video>` in tile).
- Screen share via **real** `getDisplayMedia()` (headless capture): video track
  arrives at viewer, stage takes focus, LIVE badge, watcher count = 1, screen
  audio track presence matches the sharer (`screenShareAudio`).
- Grid/focus toggles: grid shows tiles + LIVE badge; focusing a member renders
  the big focus tile.
- Speaking detection: local AnalyserNode RMS (fake beep mic) produces
  `speaking` transitions (true/false cycles); remote speaking via
  `getSynchronizationSources().audioLevel` is observed on the other peer
  (printed as INFO; fake audio is quiet).
- `forceIceRestart()` triggers a new offer/answer and both peers return to
  `connected` with audio still live.
- Disconnect red button sends `VOICE_LEAVE`; local tracks stop (`track.stop`
  called), peers cleared, other peer removes the tile.

Scenario 2 — DM strip (`VoiceStrip`) with a `getDisplayMedia` wrapper that strips
the audio track (simulates Chrome/Linux whole-screen capture with no system
audio):

- `screenShareAudio:false` + non-empty `screenShareNote`; viewer gets video only.
- Strip shows the "Screen share is video only — no system audio" note on both
  sharer and viewer; LIVE badge on the streaming tile.
- Leaving drops the departed tile.

Screenshots are written to `dev/screenshots/`.

## Not verified here

- Live backend relay — the mock hub implements the same contract that
  `server/src/hub.js` now implements (real handlers landed in `709a1ac` /
  `732f1ea`); a live two-account call through the API host still needs the
  frontend mount first.
- Cross-machine NAT traversal / TURN (loopback uses host candidates,
  `iceServers: []`).
- `setSinkId` output switching (browser support in headless is not exercised);
  `canSelectOutput` is surfaced for the UI.
- Mobile browsers / Safari.
