# Voice lane → frontend integration contract

Scope: everything here lives in `web/src/voice/**`. No files outside this folder
are required to compile or run the module. React/ReactDOM are imported as peer
dependencies (already in `web/node_modules`); everything else is browser APIs.
Import once with:

```js
import {
  createVoiceClient,
  useVoice,
  VoiceCallView,
  VoiceStrip,
  VoiceConnectedPanel,
  VoiceControls,
  VoiceDeviceSettings,
} from './voice/index.js';
```

`index.js` imports `voice.css` itself (Vite/esbuild handle it); all classes are
prefixed `voice-` and inherit the app's `--lowest/--lower/--modal/--composer/--text/--muted/--border/--font`
tokens, falling back to the measured dark palette. User-facing copy uses the
product name **"Parallax"** (no logos/wordmarks).

---

## 1. What the voice client needs from the app

Create **one** `VoiceClient` per signed-in user (a ref/state at app shell level,
kept for the lifetime of the session):

```js
const voice = createVoiceClient({
  userId: currentUser.id,       // required
  // optional:
  // wsSend,                    // can also be attached later with attachTransport()
  // iceServers: [...],         // explicit list; omit to GET /api/voice/config
  // apiBase: 'https://parallax-api.kyklos.dev',
  // speaking: { threshold, releaseThreshold, remoteThreshold, hangoverMs },
});
```

Inputs / wiring:

| Input | How it is used |
|---|---|
| `currentUser` | `userId` for the client + passed to UI components for self tile name/avatar. |
| `wsSend` | `voice.attachTransport((message) => ws.send(JSON.stringify(message)))`. Messages are `{ type, data }`. Re-attach whenever the socket instance changes. |
| incoming WS messages | In your existing `ws.onmessage` JSON handler, add **one line before your own switch**: `if (voice.handleWsMessage(msg)) { /* optional: keep your own voiceStates map in sync too */ }`. The handler consumes only `VOICE_*` messages and returns `true` for them. If the server answers a join with `ERROR` (`Missing Access`, `Unknown voice channel`), call `voice.leave()` so the UI does not sit in a phantom call. |
| socket lifecycle | `ws.onopen` → `voice.handleSocketOpen()`; `ws.onclose` → `voice.handleSocketClose()`. Close tears down peers/media and marks `connectionStatus: 'reconnecting'`; open automatically re-joins the desired channel. |
| `voiceStates` | Optional external map (`{ [userId]: state }`, array, or `Map`) for rendering people already sitting in a channel before you join — the backend sends the initial set in `READY.data.voiceStates` and updates it via `VOICE_STATE_UPDATE`. After joining, the client snapshot is authoritative and is merged over this prop. All components accept `voiceStates`. |
| `guildId`, `channelId` | Passed to `voice.join(guildId, channelId)` (call from a **click** so audio playback/mic permissions are allowed). Components accept `channel` and/or explicit `guildId`/`channelId` props. |
| `users` | Optional map/array of `{ id, username, displayName, avatar }` for names/avatars. Falls back to `displayName || username || "User abcd"`. |

### Required WS-layer / backend events

Outbound (client → server, wrapped as `{ type, data }`):

```json
{ "type": "VOICE_JOIN",         "data": { "guildId": "…", "channelId": "…" } }
{ "type": "VOICE_LEAVE",        "data": {} }
{ "type": "VOICE_STATE_UPDATE", "data": { "selfMute": false, "selfDeaf": false, "video": false, "streaming": false } }
{ "type": "VOICE_SIGNAL",       "data": { "toUserId": "…", "data": { "type": "offer", "sdp": "…" } } }
```

Inbound (server → client; the client accepts either `{type, data}` or flat fields):

```json
{ "type": "VOICE_STATE_LIST",   "data": { "states": [ { "userId": "…", "guildId": "…", "channelId": "…|null", "selfMute": false, "selfDeaf": false, "video": false, "streaming": false } ] } }
{ "type": "VOICE_STATE_UPDATE", "data": { "userId": "…", "guildId": "…", "channelId": "…|null", "selfMute": false, "selfDeaf": false, "video": false, "streaming": false } }
{ "type": "VOICE_SIGNAL",       "data": { "fromUserId": "…", "data": { …signal… } } }
```

Backend status: `server/src/hub.js` + `server/src/routes/uploads.js` already implement this relay and `/api/voice/config` (voice relay landed in `709a1ac`, audience filtering in `732f1ea`) and match the payloads above. `VOICE_STATE_LIST` is sent to the joiner with `{guildId, channelId, states}` (handled); initial occupancy for the sidebar comes from `READY.data.voiceStates`.

Backend duties:
1. `VOICE_STATE_LIST` sent to the joiner after `VOICE_JOIN` (also accepted on connect or as a bare array `data: [...]`).
2. On `VOICE_JOIN`: validate, store membership, **broadcast** `VOICE_STATE_UPDATE` for that user to the guild (or DM participants); reply to the joiner with `VOICE_STATE_LIST`.
3. On `VOICE_STATE_UPDATE`: update `selfMute/selfDeaf/video/streaming` and broadcast to peers in the same channel/guild.
4. On `VOICE_LEAVE` and on WS close: clear the user's state, close their voice peers, broadcast `VOICE_STATE_UPDATE` with `channelId: null` so peers tear down.
5. On `VOICE_SIGNAL`: relay `data.data` to `data.toUserId` as `{ type: 'VOICE_SIGNAL', data: { fromUserId, data } }` (only to sockets of that user; drop if not in a voice channel).
6. Optional but recommended: `GET /api/voice/config` → `{ "iceServers": [ { "urls": ["stun:…", "turn:…"], "username": "…", "credential": "…" } ] }`. If it 404s / times out (2.5 s), the client falls back to `stun:stun.l.google.com:19302`.

DM calls: pass the DM channel id as `channelId`; `guildId` can be `null`, `''`, or the DM channel id (the backend stores `guildId: null` for DM channels and routes by `channelId`). The client mesh works identically.

### WebRTC signalling payloads (opaque to the server)

`VOICE_SIGNAL.data.data` is one of:

```json
{ "type": "offer", "sdp": "…" }
{ "type": "answer", "sdp": "…" }
{ "type": "candidate", "candidate": { "candidate": "…", "sdpMid": "…", "sdpMLineIndex": 0 } }
{ "type": "renegotiate" }
{ "type": "ice-restart-request" }
{ "type": "meta", "tracks": { "audio": "trackId|null", "video": "…", "screenVideo": "…", "screenAudio": "…" } }
```

Initiator rule: the peer with the lexicographically smaller `userId` creates
offers; the other answers. This is deterministic and avoids glare (a polite
rollback path also exists).

---

## 2. Mounting the UI

### Server voice channel (full-area call view in the chat pane)

```jsx
// channel sidebar: on click of a voice channel row
onClick={() => voiceClient.join(guild.id, channel.id)}

// chat pane: replace the message list while connected to this channel's call
const snap = useVoice(voiceClient);
const inThisCall = snap.joined && snap.guildId === guild.id && snap.channelId === channel.id;

{inThisCall ? (
  <VoiceCallView
    client={voiceClient}
    currentUser={currentUser}
    users={usersById}
    channel={channel}
    className="voice-call-pane"
    onDisconnect={() => {/* navigation/state cleanup if needed */}}
  />
) : (
  <MessageList … />
)}
```

`VoiceCallView` fills its parent: give the chat pane a fixed/flex height
(`height: 100%` or `flex: 1; min-height: 0`). It ships its own header, grid/focus
toggle, screen-share stage with LIVE badge + watcher count, filmstrip, controls
strip (mic, deafen, camera, screen share, red disconnect) and hidden remote
audio sinks.

Sidebar / user panel:

```jsx
<VoiceConnectedPanel client={voiceClient} channel={voiceChannel} />
// user panel mic / headphones buttons:
const snap = useVoice(voiceClient);
<button onClick={() => voiceClient.toggleMute()} data-active={snap.selfMute}>…</button>
<button onClick={() => voiceClient.toggleDeaf()} data-active={snap.selfDeaf}>…</button>
```

Voice occupants in the channel sidebar: `snap.members` (array of
`{ userId, selfMute, selfDeaf, video, streaming }`) when joined, or filter the
app's `voiceStates` map by `channelId`. Speaking ring state is `snap.speaking[userId]`.
You can also render per-user call avatars using `VoiceAvatar` + speaking class.

### DM / group DM (compact strip)

```jsx
{snap.joined && snap.channelId === dmChannel.id ? (
  <VoiceStrip
    client={voiceClient}
    currentUser={currentUser}
    users={usersById}
    channel={dmChannel}
    voiceStates={voiceStates}
    onExpand={() => {/* optional: open full call view */}}
  />
) : null}
```

`VoiceStrip` is a horizontal strip (96×72 tiles with speaking ring, mute badge,
LIVE badge, compact controls, no-system-audio note, latency readout) meant to sit
above the DM message list. It renders `null` when there are no members and the
client is not joined.

### Optional: device settings

```jsx
<VoiceDeviceSettings client={voiceClient} />
```

Lists `enumerateDevices()` input/output/camera devices, switches the live mic/camera
(`setAudioInput`/`setVideoInput`), stores the speaker id (`setAudioOutput`, applied
with `setSinkId` on every hidden `<audio>` when supported; snapshot has
`canSelectOutput`), and toggles echo cancellation / noise suppression / auto gain.
Also available headlessly via `useVoiceDevices(client)`.

---

## 3. Client API summary

- `voice.join(guildId, channelId)` / `voice.join({ guildId, channelId })` → Promise (async, join from a user gesture).
- `voice.leave()` — sends `VOICE_LEAVE`, stops local tracks, closes all peers, clears state.
- `voice.setSelfMute(bool)`, `setSelfDeaf(bool)`, `toggleMute()`, `toggleDeaf()` — deafen also disables the outgoing track and mutes all remote audio elements in `VoiceAudioSinks`; flags are broadcast.
- `voice.setVideo(bool)` / `toggleVideo()` — camera getUserMedia; track swapped via `replaceTrack` (no renegotiation when a sender exists).
- `voice.startScreenShare({ withAudio=true, width, height, frameRate })` / `stopScreenShare()` / `toggleScreenShare()` — `getDisplayMedia({ video, audio: { systemAudio: 'include', suppressLocalAudioPlayback: true }, selfBrowserSurface:'exclude', surfaceSwitching:'include', monitorTypeSurfaces:'include' })`. If the browser returns no audio track, `snapshot.screenShareAudio === false`, `snapshot.screenShareNote` explains it, and viewers see a "No system audio shared." note when `peer.screenShareAudio === false`. `contentHint = 'detail'`; browser-bar "Stop sharing" also ends it.
- `voice.setAudioInput(id)`, `setVideoInput(id)`, `setAudioOutput(id)`, `setProcessing({echoCancellation, noiseSuppression, autoGainControl})`, `refreshDevices()`.
- `voice.handleWsMessage(msg)`, `handleSocketOpen()`, `handleSocketClose()`, `attachTransport(fn)`.
- `voice.forceIceRestart()` — manual reconnect; ICE restarts happen automatically on `failed` / 2.5 s `disconnected` with retry/rebuild.
- `voice.destroy()` — leave + remove device listener + close AudioContext (call on sign-out).
- `voice.subscribe(cb)` / `voice.getSnapshot()` — or `useVoice(voice)`.

Snapshot highlights (all components read this):
`joined, connectionStatus, guildId, channelId, desiredGuildId, desiredChannelId,
selfMute, selfDeaf, video, streaming, screenShareAudio, screenShareNote,
screenShareError, screenShareStarting, error, states {userId→state},
members [{userId,selfMute,selfDeaf,video,streaming}], peers {userId→{connectionState,
audioStream, videoStream, screenStream, hasAudio, hasVideo, hasScreen,
screenShareAudio, rttMs}}, speaking {userId→bool}, localSpeaking, devices,
audioInputId, audioOutputId, videoInputId, canSelectOutput, processing,
localVideoStream, localScreenStream, localHasAudio, rttMs, startedAt`.

Performance: speaking is sampled at ~10 Hz (100 ms tick) from the local
AnalyserNode RMS and remote `getSynchronizationSources().audioLevel`, with
threshold/release/hangover (default 300 ms). The snapshot is only rebuilt and
subscribers notified when membership/track flags/speaking booleans change or
stats update every 2 s — never per audio frame.

---

## 4. Notes / not in this lane

- **Backend**: the relay + `/api/voice/config` exist in `server/src` and match this
  contract (checked 2026-12-27). This lane's verification uses a mock WS hub
  (`web/src/voice/dev/run-loopback.mjs`); a live two-account E2E through
  `parallax-api.kyklos.dev` is still to be run once the frontend mounts the module
  (AppShell has no join click / voice view yet).
- **Mesh limits**: audio good to ~8 peers; video calls ≤4–6; screen share one
  sender, ≤4 viewers. An SFU (>4 video) is out of scope for this module.
- **Not included**: stage channels, push-to-talk/voice-activity input modes
  (client exposes RMS/speaking only), soundboard, E2EE, video backgrounds, ring/accept
  flow for incoming DM calls, PiP pop-out (fullscreen is supported on the screen stage),
  per-user local volume/mute, server mute/mod actions. Those need UI/backend work in
  other lanes.
- **Verification**: `node web/src/voice/dev/run-loopback.mjs` (uses Playwright from
  the host cache; see `dev/README.md`).
