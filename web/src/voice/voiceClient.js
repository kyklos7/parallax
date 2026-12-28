/**
 * Parallax voice client — self-contained, dependency-free WebRTC mesh + signalling.
 *
 * Owns: voice channel membership over the app WebSocket, per-peer RTCPeerConnection
 * (deterministic initiator = lexicographically smaller userId), audio/video/screen
 * tracks, mute/deafen, speaking detection (~10 Hz), device switching, ICE restart,
 * stats and full cleanup.
 *
 * Wire protocol (all through the app's WebSocket; see INTEGRATION.md):
 *   -> { type: 'VOICE_JOIN',         data: { guildId, channelId } }
 *   -> { type: 'VOICE_LEAVE',        data: {} }
 *   -> { type: 'VOICE_STATE_UPDATE', data: { selfMute, selfDeaf, video, streaming } }
 *   -> { type: 'VOICE_SIGNAL',       data: { toUserId, data: <signal> } }
 *   <- { type: 'VOICE_STATE_UPDATE', data: { userId, guildId, channelId|null, selfMute, selfDeaf, video, streaming } }
 *   <- { type: 'VOICE_STATE_LIST',   data: { states: [...] } }  (or data = [...])
 *   <- { type: 'VOICE_SIGNAL',       data: { fromUserId, data: <signal> } }
 *
 * <signal> is a plain JSON object:
 *   { type:'offer', sdp } | { type:'answer', sdp } | { type:'candidate', candidate }
 *   { type:'renegotiate' } | { type:'ice-restart-request' }
 *   { type:'meta', tracks: { audio, video, screenVideo, screenAudio } }  // local track ids
 */

export const DEFAULT_ICE_SERVERS = Object.freeze([{ urls: 'stun:stun.l.google.com:19302' }]);
export const DEFAULT_VOICE_API_BASE = 'https://parallax-api.kyklos.dev';

const ROLES = ['audio', 'video', 'screenVideo', 'screenAudio'];
const SPEAKING_INTERVAL_MS = 100;
const STATS_INTERVAL_MS = 2000;

const EMPTY_DEVICES = Object.freeze({ audioinput: [], audiooutput: [], videoinput: [] });

export const EMPTY_VOICE_SNAPSHOT = Object.freeze({
  userId: null,
  guildId: null,
  channelId: null,
  desiredGuildId: null,
  desiredChannelId: null,
  joined: false,
  connectionStatus: 'idle',
  selfMute: false,
  selfDeaf: false,
  prioritySpeaker: false,
  video: false,
  streaming: false,
  screenShareAudio: null,
  screenShareNote: '',
  screenShareError: null,
  screenShareStarting: false,
  error: null,
  states: {},
  members: [],
  peers: {},
  speaking: {},
  localSpeaking: false,
  devices: EMPTY_DEVICES,
  audioInputId: '',
  audioOutputId: '',
  videoInputId: '',
  canSelectOutput: false,
  processing: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  localVideoStream: null,
  localScreenStream: null,
  localHasAudio: false,
  iceServers: [],
  rttMs: null,
  jitterMs: null,
  packetLoss: null,
  safety: null,
  startedAt: null,
  inputMode: 'activity',
  sensitivity: 50,
  pttKey: 'Space',
  pttHeld: false,
  localMuted: {},
  localDeaf: {},
  localVolumes: {},
  videoBackground: { mode: 'none', image: '' },
  camQuality: '720',
  screenQuality: { width: 1280, height: 720, frameRate: 30, label: '720p30' },
  stage: null,
  activity: null,
  previewStream: null,
});

function friendlyMediaError(err, fallback) {
  const name = err && err.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Permission denied — allow microphone/camera access in your browser.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No suitable device was found.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The device is busy or could not be started.';
  return (err && err.message) || fallback || 'Media error';
}

function cloneDevices(devices) {
  return {
    audioinput: devices.audioinput ? [...devices.audioinput] : [],
    audiooutput: devices.audiooutput ? [...devices.audiooutput] : [],
    videoinput: devices.videoinput ? [...devices.videoinput] : [],
  };
}

function normalizeStatesPayload(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.states)) return payload.states;
  if (payload && Array.isArray(payload.voiceStates)) return payload.voiceStates;
  if (payload && Array.isArray(payload.voice_states)) return payload.voice_states;
  return [];
}

function isDisplayMediaCancel(err) {
  const name = err && err.name;
  return name === 'NotAllowedError' || name === 'AbortError';
}

/** Draw a video/image source into the canvas with "cover" cropping. */
function drawCover(ctx, source, sw, sh, dx, dy, dw, dh, radius = 0) {
  if (!sw || !sh) return;
  const scale = Math.max(dw / sw, dh / sh);
  const cw = sw * scale;
  const ch = sh * scale;
  const x = dx + (dw - cw) / 2;
  const y = dy + (dh - ch) / 2;
  ctx.save();
  if (radius > 0) {
    ctx.beginPath();
    const r = Math.min(radius, dw / 2, dh / 2);
    ctx.moveTo(dx + r, dy);
    ctx.arcTo(dx + dw, dy, dx + dw, dy + dh, r);
    ctx.arcTo(dx + dw, dy + dh, dx, dy + dh, r);
    ctx.arcTo(dx, dy + dh, dx, dy, r);
    ctx.arcTo(dx, dy, dx + dw, dy, r);
    ctx.closePath();
    ctx.clip();
  }
  ctx.drawImage(source, x, y, cw, ch);
  ctx.restore();
}

/**
 * Canvas-processed video track: blur / custom background image / no effect.
 * Returns { stream, stop }. The caller owns the raw stream lifecycle.
 */
const SAFETY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SAFETY_EMOJI = [
  '🦊', '🌊', '🔭', '🎵', '🌵', '🍀', '🦉', '🐙',
  '🐝', '🦋', '🌈', '⚡', '🔥', '🌙', '⭐', '🍄',
  '🐳', '🦕', '🍉', '🎲', '🧭', '🔑', '🛰️', '🎯',
  '🧩', '🎨', '🚀', '🪐', '🐢', '🦩', '🌻', '🍋',
];

/** Extracts DTLS certificate fingerprints from an SDP blob. */
function sdpFingerprints(sdp) {
  const out = [];
  for (const raw of String(sdp || '').split(/\r?\n/)) {
    const m = /^a=fingerprint:(\S+)\s+([0-9A-Fa-f:]{20,})/.exec(raw.trim());
    if (m) out.push(`${m[1].toLowerCase()} ${m[2].toUpperCase()}`);
  }
  return out;
}

/** Turns SHA-256 digest bytes into 12 base32 chars (3 groups of 4) + 4 emoji. */
function safetyCodeFromDigest(bytes) {
  let bits = 0;
  let acc = 0;
  let chars = '';
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5 && chars.length < 12) {
      chars += SAFETY_ALPHABET[(acc >>> (bits - 5)) & 31];
      bits -= 5;
      acc &= (1 << bits) - 1;
    }
    if (chars.length >= 12) break;
  }
  const emoji = [];
  for (let i = 0; i < 4; i += 1) emoji.push(SAFETY_EMOJI[bytes[16 + i] & 31]);
  const groups = [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)];
  return { code: groups.join('-'), groups, emoji };
}

function createProcessedVideo(rawStream, { mode = 'none', imageUrl = '', width = 1280, height = 720, fps = 30 } = {}) {
  if (typeof document === 'undefined') return null;
  const rawTrack = rawStream && rawStream.getVideoTracks ? rawStream.getVideoTracks()[0] : null;
  if (!rawTrack || mode === 'none') return null;
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = rawStream;
    const playP = video.play();
    if (playP && playP.catch) playP.catch(() => {});
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    let img = null;
    if (mode === 'image' && imageUrl) {
      img = new Image();
      try { img.crossOrigin = 'anonymous'; } catch { /* ignore */ }
      img.src = imageUrl;
    }
    let stopped = false;
    const draw = () => {
      if (stopped) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      if (video.videoWidth && video.videoHeight) {
        if (mode === 'image' && img && img.complete && img.naturalWidth) {
          drawCover(ctx, img, img.naturalWidth, img.naturalHeight, 0, 0, w, h);
          // Foreground video in a rounded frame so the background stays visible.
          const fw = Math.round(w * 0.68);
          const fh = Math.round(h * 0.68);
          drawCover(ctx, video, video.videoWidth, video.videoHeight, Math.round((w - fw) / 2), Math.round((h - fh) / 2), fw, fh, Math.round(Math.min(fw, fh) * 0.05));
        } else {
          // Blur the whole frame (no segmentation available in-browser).
          const blur = Math.max(8, Math.round(w / 80));
          ctx.filter = `blur(${blur}px)`;
          ctx.drawImage(video, -blur * 2, -blur * 2, w + blur * 4, h + blur * 4);
          ctx.filter = 'none';
        }
      } else {
        ctx.fillStyle = '#1a1a1e';
        ctx.fillRect(0, 0, w, h);
      }
      raf = requestAnimationFrame(draw);
    };
    let raf = requestAnimationFrame(draw);
    const stream = canvas.captureStream(fps);
    const track = stream.getVideoTracks()[0] || null;
    if (track) {
      try { track.contentHint = 'motion'; } catch { /* ignore */ }
    }
    return {
      stream,
      track,
      stop() {
        stopped = true;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
        try { video.srcObject = null; } catch { /* ignore */ }
      },
    };
  } catch {
    return null;
  }
}

export class VoiceClient {
  /**
   * @param {object} options
   * @param {string} options.userId current user id (required)
   * @param {(message: object) => void} [options.wsSend] sends a {type,data} message on the app WS
   * @param {Array|undefined} [options.iceServers] explicit ICE servers (array, even []) or undefined to load config
   * @param {string} [options.apiBase]
   * @param {boolean} [options.fetchIceConfig=true]
   * @param {object} [options.loadPreview] React hook unused; kept for forward compat
   * @param {object} [options.media] processing defaults
   * @param {object} [options.speaking] thresholds/interval
   * @param {object} [options.screen] default capture quality
   */
  constructor(options = {}) {
    if (!options.userId) throw new Error('VoiceClient requires a userId');
    this.userId = String(options.userId);
    this._wsSend = typeof options.wsSend === 'function' ? options.wsSend : null;
    this._iceServersOption = Array.isArray(options.iceServers) ? options.iceServers : undefined;
    this._iceServers = Array.isArray(options.iceServers) ? options.iceServers : null;
    this._apiBase = String(options.apiBase || DEFAULT_VOICE_API_BASE).replace(/\/+$/, '');
    this._fetchIceConfig = options.fetchIceConfig !== false;
    this._icePromise = null;
    this._certificate = null;
    this._certificatePromise = null;
    this._safety = null;
    this._safetyBusy = false;
    this._safetySnapshot = null;

    this._processing = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(options.media && options.media.processing ? options.media.processing : {}),
      ...(options.media || {}),
    };
    // strip non-processing keys that may have leaked in from options.media
    delete this._processing.processing;

    const sp = options.speaking || {};
    this._speakingConfig = {
      threshold: typeof sp.threshold === 'number' ? sp.threshold : 0.02,
      releaseThreshold: typeof sp.releaseThreshold === 'number' ? sp.releaseThreshold : 0.012,
      remoteThreshold: typeof sp.remoteThreshold === 'number' ? sp.remoteThreshold : 0.015,
      remoteReleaseThreshold: typeof sp.remoteReleaseThreshold === 'number' ? sp.remoteReleaseThreshold : 0.008,
      hangoverMs: typeof sp.hangoverMs === 'number' ? sp.hangoverMs : 300,
      intervalMs: typeof sp.intervalMs === 'number' ? sp.intervalMs : SPEAKING_INTERVAL_MS,
    };

    const scr = options.screen || {};
    this._screenConstraints = {
      width: scr.width || 1280,
      height: scr.height || 720,
      frameRate: scr.frameRate || 30,
    };

    this._iceRestartDelayMs = options.iceRestartDelayMs || 2500;

    // input mode / push to talk / per-user local prefs
    this._inputMode = options.inputMode === 'ptt' ? 'ptt' : 'activity';
    this._sensitivity = typeof options.sensitivity === 'number' ? options.sensitivity : 50;
    // Outgoing audio cap in bits/s (0 = let WebRTC pick). Applied to every
    // audio RTCRtpSender via setParameters({encodings:[{maxBitrate}]}).
    const br = Number(options.audioBitrate);
    this._audioBitrate = [64000, 96000, 128000, 256000].includes(br) ? br : 0;
    this._pttKey = options.pttKey || 'Space';
    this._pttHeld = false;
    this._pttReleaseDelayMs = typeof options.pttReleaseDelayMs === 'number' ? options.pttReleaseDelayMs : 120;
    this._pttReleaseTimer = null;
    this._vadOpen = false;
    this._vadLastLoud = 0;
    this._localMuted = {};
    this._localDeaf = {};
    this._localVolumes = {};

    // video processing
    this._videoBackground = { mode: 'none', image: '' };
    this._camQuality = options.videoQuality === '1080' ? '1080' : '720';
    this._camRawStream = null;
    this._camRawTrack = null;
    this._camProc = null;
    this._previewRawStream = null;
    this._previewProc = null;

    // stage / activity state
    this._stage = null;
    this._activity = null;
    this._onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;

    // membership
    this._guildId = null;
    this._channelId = null;
    this._desired = null;
    this._joined = false;
    this._connectionStatus = 'idle';
    this._connectPromise = null;
    this._socketOpen = true;

    // local flags
    this._selfMute = !!options.selfMute;
    this._selfDeaf = !!options.selfDeaf;
    this._video = false;
    this._streaming = false;
    this._prioritySpeaker = false;
    this._startedAt = null;

    // local media
    this._micStream = null;
    this._micTrack = null;
    this._camStream = null;
    this._camTrack = null;
    this._screenStream = null;
    this._screenTrack = null;
    this._screenAudioTrack = null;
    this._screenShareAudio = null;
    this._screenShareNote = '';
    this._screenShareError = null;
    this._screenShareStarting = false;

    // audio graph
    this._audioCtx = null;
    this._analyser = null;
    this._analyserSource = null;
    this._timeBuf = null;
    this._localAbove = false;
    this._localLastLoud = 0;

    // devices
    this._devices = cloneDevices(EMPTY_DEVICES);
    this._deviceListenerBound = false;
    this._onDeviceChange = () => { this.refreshDevices().catch(() => {}); };
    this._audioInputId = '';
    this._audioOutputId = '';
    this._videoInputId = '';

    // remote state
    this._states = {};
    this._peers = new Map();
    this._speaking = {};
    this._remoteSpk = {};
    this._error = null;

    // timers
    this._speakingTimer = null;
    this._statsTimer = null;
    this._statsBusy = false;
    this._avgRtt = null;

    // listeners / snapshot
    this._listeners = new Set();
    this._emitScheduled = false;
    this._snapshot = EMPTY_VOICE_SNAPSHOT;
    this._snapshot = this._buildSnapshot();
  }

  // -------------------------------------------------------------------------
  // subscription / snapshot (works with React useSyncExternalStore)
  // -------------------------------------------------------------------------

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  getSnapshot() {
    return this._snapshot;
  }

  _scheduleEmit() {
    if (this._emitScheduled) return;
    this._emitScheduled = true;
    Promise.resolve().then(() => {
      this._emitScheduled = false;
      this._emit();
    });
  }

  _emit() {
    this._snapshot = this._buildSnapshot();
    for (const listener of [...this._listeners]) {
      try {
        listener(this._snapshot);
      } catch {
        /* listeners must not break the client */
      }
    }
  }

  _setError(message) {
    this._error = message || null;
    this._emit();
  }

  // -------------------------------------------------------------------------
  // transport
  // -------------------------------------------------------------------------

  attachTransport(wsSend, { socketOpen = true } = {}) {
    this._wsSend = typeof wsSend === 'function' ? wsSend : null;
    this._socketOpen = socketOpen !== false;
  }

  _send(type, data) {
    if (!this._wsSend) return false;
    try {
      this._wsSend({ type, data: data || {} });
      return true;
    } catch {
      return false;
    }
  }

  _event(name, detail) {
    if (!this._onEvent) return;
    try { this._onEvent(name, detail); } catch { /* listener errors are isolated */ }
  }

  _broadcastState() {
    this._send('VOICE_STATE_UPDATE', {
      selfMute: this._selfMute,
      selfDeaf: this._selfDeaf,
      video: this._video,
      streaming: this._streaming,
      prioritySpeaker: this._prioritySpeaker,
    });
  }

  sendSignal(toUserId, data) {
    if (!toUserId) return;
    this._send('VOICE_SIGNAL', { toUserId: String(toUserId), data });
  }

  /** Call when the app WebSocket opens (or reconnects). */
  handleSocketOpen() {
    this._socketOpen = true;
    if (this._desired && !this._joined) {
      this._connect().catch(() => {});
    } else if (this._joined) {
      // Re-announce in case a reconnect happened underneath us.
      this._send('VOICE_JOIN', { guildId: this._guildId, channelId: this._channelId });
      this._broadcastState();
    }
  }

  /** Call when the app WebSocket closes. Tears down media/peers; rejoins on reopen. */
  handleSocketClose() {
    this._socketOpen = false;
    if (!this._desired) return;
    if (this._joined || this._peers.size || this._micTrack) {
      this._cleanupSession({ keepDesired: true });
      this._connectionStatus = 'reconnecting';
      this._emit();
    }
  }

  /** Feed every parsed message from the app WS. Returns true when handled. */
  handleWsMessage(message) {
    if (!message || typeof message !== 'object') return false;
    const type = String(message.type || '').toUpperCase();
    if (type === 'STAGE_STATE_UPDATE') {
      this._stage = message.data || null;
      this._scheduleEmit();
      return true;
    }
    if (type === 'ACTIVITY_STATE_UPDATE') {
      const p = message.data || {};
      if (this._channelId && p.channelId && String(p.channelId) === String(this._channelId)) {
        this._activity = p.activity || null;
      }
      this._scheduleEmit();
      return true;
    }
    if (!type.startsWith('VOICE_')) return false;
    const payload =
      message.data && typeof message.data === 'object' && !Array.isArray(message.data)
        ? message.data
        : message.data !== undefined
          ? message.data
          : message;

    switch (type) {
      case 'VOICE_STATE_LIST':
        this._handleStateList(payload);
        return true;
      case 'VOICE_STATE_UPDATE':
        this._handleStateUpdate(payload);
        return true;
      case 'VOICE_SIGNAL':
        this._handleSignal(payload);
        return true;
      default:
        return false;
    }
  }

  async _loadIceServers() {
    if (Array.isArray(this._iceServersOption)) {
      this._iceServers = this._iceServersOption;
      return this._iceServers;
    }
    if (this._iceServers) return this._iceServers;
    if (this._icePromise) return this._icePromise;
    this._icePromise = (async () => {
      let servers = null;
      if (this._fetchIceConfig && typeof fetch === 'function') {
        try {
          const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
          const res = await fetch(`${this._apiBase}/api/voice/config`, {
            headers: { Accept: 'application/json' },
            signal: ctrl ? ctrl.signal : undefined,
          });
          if (timer) clearTimeout(timer);
          if (res.ok) {
            const body = await res.json();
            const list = Array.isArray(body) ? body : body && (body.iceServers || body.ice_servers || body.ice);
            if (Array.isArray(list) && list.length) servers = list;
          }
        } catch {
          /* fall through to public STUN */
        }
      }
      this._iceServers = servers && servers.length ? servers : DEFAULT_ICE_SERVERS.map((s) => ({ ...s }));
      return this._iceServers;
    })();
    try {
      return await this._icePromise;
    } finally {
      this._icePromise = null;
    }
  }

  // -------------------------------------------------------------------------
  // membership
  // -------------------------------------------------------------------------

  /** join(guildId, channelId) or join({guildId, channelId}) — call from a click. */
  async join(guildIdOrObj, channelIdArg) {
    let guildId;
    let channelId;
    if (guildIdOrObj && typeof guildIdOrObj === 'object') {
      guildId = guildIdOrObj.guildId;
      channelId = guildIdOrObj.channelId;
    } else {
      guildId = guildIdOrObj;
      channelId = channelIdArg;
    }
    if (!channelId) throw new Error('VoiceClient.join requires a channelId');
    guildId = guildId == null ? '' : String(guildId);
    channelId = String(channelId);

    if (this._joined && this._guildId === guildId && this._channelId === channelId) return true;
    if (this._joined || this._desired) {
      this._send('VOICE_LEAVE', {});
      this._cleanupSession({ keepDesired: false });
    }
    this._desired = { guildId, channelId };
    return this._connect();
  }

  async _connect() {
    if (!this._desired) return false;
    if (this._connectPromise) return this._connectPromise;
    this._connectPromise = this._doConnect().finally(() => {
      this._connectPromise = null;
    });
    return this._connectPromise;
  }

  async _doConnect() {
    if (!this._desired) return false;
    const { guildId, channelId } = this._desired;
    this._guildId = guildId;
    this._channelId = channelId;
    this._connectionStatus = 'connecting';
    this._error = null;
    this._emit();

    await this._loadIceServers();
    await this._ensureCertificate();

    if (!this._micTrack) {
      try {
        await this._startLocalAudio(this._audioInputId || undefined);
      } catch (err) {
        // Listen-only is still a valid call state.
        this._error = friendlyMediaError(err, 'Microphone unavailable — joining listen-only.');
      }
    }

    this._joined = true;
    this._startedAt = Date.now();
    this._updateSelfState();
    this._send('VOICE_JOIN', { guildId, channelId });
    this._broadcastState();
    this._connectionStatus = 'connected';
    this._startLoops();
    this._bindDeviceListener();
    this.refreshDevices().catch(() => {});
    this._emit();
    return true;
  }

  /** Leave the current voice channel and release all media/peers. */
  leave() {
    if (!this._joined && !this._desired) return;
    this._send('VOICE_LEAVE', {});
    this._cleanupSession({ keepDesired: false });
    this._desired = null;
    this._guildId = null;
    this._channelId = null;
    this._connectionStatus = 'idle';
    this._error = null;
    this._emit();
  }

  destroy() {
    this.leave();
    this._unbindDeviceListener();
    if (this._audioCtx) {
      try { this._audioCtx.close(); } catch { /* ignore */ }
      this._audioCtx = null;
    }
    this._listeners.clear();
  }

  _cleanupSession({ keepDesired = false } = {}) {
    for (const uid of [...this._peers.keys()]) this._closePeer(uid);
    this._peers.clear();

    this._stopLoops();

    // stop all local media
    this._stopMic();
    this._stopCam();
    this._stopScreenTracks();
    this._screenStream = null;
    this._screenTrack = null;
    this._screenAudioTrack = null;
    this._screenShareAudio = null;
    this._screenShareNote = '';
    this._screenShareError = null;
    this._screenShareStarting = false;

    this._unbindLocalAnalyser();
    if (this._audioCtx) {
      try { this._audioCtx.close(); } catch { /* ignore */ }
      this._audioCtx = null;
    }

    this._speaking = {};
    this._remoteSpk = {};
    this._localAbove = false;
    this._localLastLoud = 0;

    this._video = false;
    this._streaming = false;
    this._prioritySpeaker = false;
    this._joined = false;
    this._startedAt = null;
    this._avgRtt = null;
    this._safety = null;
    this._safetySnapshot = null;
    this._safetyBusy = false;
    this._stage = null;
    this._activity = null;
    this._vadOpen = false;
    this._vadLastLoud = 0;
    this._pttHeld = false;
    if (this._pttReleaseTimer) { clearTimeout(this._pttReleaseTimer); this._pttReleaseTimer = null; }
    this._stopPreview();

    delete this._states[this.userId];

    if (!keepDesired) {
      this._guildId = null;
      this._channelId = null;
      this._connectionStatus = 'idle';
    }
  }

  _updateSelfState() {
    if (!this._joined) {
      delete this._states[this.userId];
      return;
    }
    this._states[this.userId] = {
      userId: this.userId,
      guildId: this._guildId,
      channelId: this._channelId,
      selfMute: this._selfMute,
      selfDeaf: this._selfDeaf,
      video: this._video,
      streaming: this._streaming,
      prioritySpeaker: this._prioritySpeaker,
      suppress: !!(this._stage && Array.isArray(this._stage.speakers) && !this._stage.speakers.includes(this.userId) && this._stage.audienceCount > 0),
    };
  }

  // -------------------------------------------------------------------------
  // inbound state / signals
  // -------------------------------------------------------------------------

  _handleStateList(payload) {
    if (payload && payload.stage !== undefined) this._stage = payload.stage || null;
    if (payload && payload.activity !== undefined) this._activity = payload.activity || null;
    const list = normalizeStatesPayload(payload);
    const next = {};
    for (const raw of list) {
      const state = this._normalizeState(raw);
      if (!state) continue;
      if (state.userId === this.userId) continue; // local self state is authoritative
      next[state.userId] = state;
    }
    this._states = next;
    if (this._joined) this._updateSelfState();
    this._syncPeers();
    this._emit();
  }

  _normalizeState(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const uidRaw = raw.userId != null ? raw.userId : raw.user_id != null ? raw.user_id : raw.id;
    if (uidRaw == null) return null;
    const userId = String(uidRaw);
    const channelId = raw.channelId != null ? raw.channelId : raw.channel_id != null ? raw.channel_id : null;
    const guildId = raw.guildId != null ? raw.guildId : raw.guild_id != null ? raw.guild_id : '';
    return {
      userId,
      guildId: guildId == null ? '' : String(guildId),
      channelId: channelId == null || channelId === '' ? null : String(channelId),
      selfMute: !!(raw.selfMute != null ? raw.selfMute : raw.self_mute),
      selfDeaf: !!(raw.selfDeaf != null ? raw.selfDeaf : raw.self_deaf),
      serverMute: !!raw.serverMute,
      serverDeaf: !!raw.serverDeaf,
      suppress: !!raw.suppress,
      video: !!raw.video,
      streaming: !!raw.streaming,
      prioritySpeaker: !!raw.prioritySpeaker,
    };
  }

  _handleStateUpdate(payload) {
    const raw = payload && typeof payload === 'object' ? payload : null;
    if (!raw) return;
    const state = this._normalizeState(raw);
    if (!state) return;
    const uid = state.userId;

    if (uid === this.userId) {
      // Server echo of our own state: ignore flag echoes. Only react if the server
      // forcibly removed us from the channel (mod disconnect / moved us).
      const removed = raw.channelId === null || raw.channelId === undefined;
      if (removed && this._joined) {
        this._cleanupSession({ keepDesired: true });
        this._connectionStatus = 'idle';
        this._desired = null;
        this._emit();
      }
      return;
    }

    if (!state.channelId) {
      delete this._states[uid];
      this._closePeer(uid);
    } else {
      this._states[uid] = state;
    }
    this._syncPeers();
    this._emit();
  }

  _handleSignal(payload) {
    if (!payload || typeof payload !== 'object') return;
    const fromRaw = payload.fromUserId != null ? payload.fromUserId : payload.from_user_id;
    const data = payload.data && typeof payload.data === 'object' ? payload.data : null;
    if (fromRaw == null || !data) return;
    const fromUserId = String(fromRaw);
    if (fromUserId === this.userId) return;
    if (!this._joined) return;

    // Verify sender is in our voice channel if we know their state; tolerate an
    // offer that races ahead of the VOICE_STATE_UPDATE broadcast.
    const st = this._states[fromUserId];
    if (st && (st.channelId !== this._channelId || (this._guildId && st.guildId && st.guildId !== this._guildId))) {
      return;
    }
    if (!st && !this._peers.has(fromUserId)) {
      // Unknown sender: only accept if this is an offer (the state event may be in flight).
      if (data.type !== 'offer') return;
    }

    let peer = this._peers.get(fromUserId);
    if (!peer && data.type === 'offer') peer = this._ensurePeer(fromUserId);
    if (!peer) return;
    if (st) peer.remoteState = st;

    this._onPeerSignal(peer, data).catch((err) => {
      this._peerError(peer, err);
    });
  }

  async _onPeerSignal(peer, data) {
    const pc = peer.pc;
    if (peer.closed || !pc) return;
    switch (data.type) {
      case 'offer': {
        const sdp = data.sdp || (data.description && data.description.sdp);
        if (!sdp) return;
        const polite = !peer.initiator;
        const collision = peer.makingOffer || pc.signalingState !== 'stable';
        if (collision && !polite) {
          peer.ignoreOffer = true;
          return;
        }
        if (collision && polite) {
          try {
            await pc.setLocalDescription({ type: 'rollback' });
          } catch {
            /* some engines disallow rollback; setRemoteDescription below will surface it */
          }
        }
        await pc.setRemoteDescription({ type: 'offer', sdp });
        peer.remoteSet = true;
        await this._flushCandidates(peer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.sendSignal(peer.userId, { type: 'answer', sdp: pc.localDescription.sdp });
        this._sendMeta(peer);
        return;
      }
      case 'answer': {
        const sdp = data.sdp || (data.description && data.description.sdp);
        if (!sdp) return;
        if (peer.ignoreOffer) {
          peer.ignoreOffer = false;
          return;
        }
        if (pc.signalingState !== 'have-local-offer') return;
        await pc.setRemoteDescription({ type: 'answer', sdp });
        peer.remoteSet = true;
        peer.restartAttempts = 0;
        await this._flushCandidates(peer);
        this._sendMeta(peer);
        if (peer.pendingNegotiate) {
          const pending = peer.pendingNegotiate;
          peer.pendingNegotiate = null;
          this._negotiate(peer, pending).catch(() => {});
        }
        return;
      }
      case 'candidate': {
        const cand = data.candidate;
        if (!cand) return;
        if (!peer.remoteSet) {
          peer.pendingCandidates.push(cand);
          return;
        }
        try {
          await pc.addIceCandidate(cand);
        } catch (err) {
          if (!peer.ignoreOffer) {
            // A candidate arriving after rollback can be stale; ignore quietly.
            if (!/Unknown ufrag|OperationError/i.test(String(err && err.message))) this._peerError(peer, err);
          }
        }
        return;
      }
      case 'renegotiate': {
        if (peer.initiator) this._negotiate(peer).catch(() => {});
        return;
      }
      case 'ice-restart-request': {
        if (peer.initiator) this._negotiate(peer, { iceRestart: true }).catch(() => {});
        return;
      }
      case 'meta': {
        peer.remoteMeta = data.tracks || null;
        this._rebuildPeerStreams(peer);
        return;
      }
      default:
        return;
    }
  }

  async _flushCandidates(peer) {
    if (!peer.pendingCandidates.length) return;
    const list = peer.pendingCandidates.splice(0, peer.pendingCandidates.length);
    for (const cand of list) {
      try {
        await peer.pc.addIceCandidate(cand);
      } catch {
        /* stale candidate after rollback — safe to drop */
      }
    }
  }

  // -------------------------------------------------------------------------
  // peers
  // -------------------------------------------------------------------------

  /** Single DTLS certificate per client so every peer sees the same identity fingerprint. */
  async _ensureCertificate() {
    if (this._certificate) return this._certificate;
    if (this._certificatePromise) return this._certificatePromise;
    if (typeof RTCPeerConnection === 'undefined' || typeof RTCPeerConnection.generateCertificate !== 'function') {
      return null;
    }
    this._certificatePromise = RTCPeerConnection.generateCertificate({ name: 'ECDSA', namedCurve: 'P-256' })
      .then((cert) => {
        this._certificate = cert;
        return cert;
      })
      .catch(() => null);
    return this._certificatePromise;
  }

  _expectedPeerIds() {
    const out = new Set();
    if (!this._joined || !this._channelId) return out;
    for (const [uid, state] of Object.entries(this._states || {})) {
      if (uid === this.userId) continue;
      if (!state || !state.channelId) continue;
      if (String(state.channelId) !== String(this._channelId)) continue;
      if (this._guildId && state.guildId && String(state.guildId) !== String(this._guildId)) continue;
      out.add(uid);
    }
    return out;
  }

  /**
   * Verifies the mesh's DTLS fingerprints and returns a shared human safety
   * code. Every participant computes the same code from the sorted set of
   * fingerprints + channelId. Returns null when alone or still connecting.
   */
  async getSafetyCode() {
    if (!this._joined || !this._channelId) return null;
    const expected = this._expectedPeerIds();
    if (!expected.size) return null;
    if (typeof crypto === 'undefined' || !crypto.subtle || typeof TextEncoder === 'undefined') return null;
    const local = new Set();
    const remote = new Set();
    for (const uid of expected) {
      const peer = this._peers.get(uid);
      if (!peer || peer.closed || !peer.pc) return null;
      const pc = peer.pc;
      const connected =
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed';
      if (!connected) return null;
      const lf = sdpFingerprints(pc.localDescription && pc.localDescription.sdp);
      const rf = sdpFingerprints(pc.remoteDescription && pc.remoteDescription.sdp);
      if (!lf.length || !rf.length) return null;
      lf.forEach((f) => local.add(f));
      rf.forEach((f) => remote.add(f));
    }
    // Any peer connections beyond the expected channel members mean the mesh is
    // still settling; wait for a clean set.
    for (const [uid, peer] of this._peers) {
      if (!peer || peer.closed) continue;
      if (!expected.has(uid) && peer.pc && peer.pc.connectionState === 'connected') return null;
    }
    const fingerprints = Array.from(new Set([...local, ...remote])).sort();
    if (!fingerprints.length) return null;
    const input = `${this._channelId}|${fingerprints.join('|')}`;
    if (this._safety && this._safety.input === input) return this._safety.public;
    let digest;
    try {
      digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    } catch {
      return null;
    }
    const bytes = new Uint8Array(digest);
    const code = safetyCodeFromDigest(bytes);
    const pub = { ...code, fingerprintCount: fingerprints.length };
    this._safety = { input, public: pub };
    return pub;
  }

  _refreshSafetySnapshot() {
    if (this._safetyBusy) return;
    if (!this._joined || !this._channelId) {
      if (this._safetySnapshot !== null) {
        this._safetySnapshot = null;
        this._scheduleEmit();
      }
      return;
    }
    this._safetyBusy = true;
    this.getSafetyCode()
      .then((code) => {
        this._safetyBusy = false;
        const prev = this._safetySnapshot;
        const changed =
          (!prev && !!code) ||
          (prev && !code) ||
          (prev && code && prev.code !== code.code);
        if (changed) {
          this._safetySnapshot = code;
          this._emit();
        }
      })
      .catch(() => {
        this._safetyBusy = false;
      });
  }

  _isInitiator(peerId) {
    return String(this.userId) < String(peerId);
  }

  _syncPeers() {
    if (!this._joined) {
      for (const uid of [...this._peers.keys()]) this._closePeer(uid);
      return;
    }
    const wanted = new Set();
    for (const [uid, state] of Object.entries(this._states)) {
      if (uid === this.userId) continue;
      if (!state || !state.channelId) continue;
      if (state.channelId !== this._channelId) continue;
      if (this._guildId && state.guildId && state.guildId !== this._guildId) continue;
      wanted.add(uid);
    }
    for (const uid of [...this._peers.keys()]) {
      if (!wanted.has(uid)) this._closePeer(uid);
    }
    for (const uid of wanted) {
      const existing = this._peers.get(uid);
      const peer = existing || this._ensurePeer(uid);
      peer.remoteState = this._states[uid] || peer.remoteState;
      if (!existing && peer.initiator) {
        this._negotiate(peer).catch(() => {});
      }
    }
    this._refreshSafetySnapshot();
  }

  _applyAudioBitrate(peer) {
    if (!peer || peer.closed || !this._audioBitrate) return;
    const sender = peer.senders && peer.senders.audio;
    if (!sender || typeof sender.setParameters !== 'function') return;
    try {
      const p = sender.setParameters({ encodings: [{ maxBitrate: this._audioBitrate }] });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* browser may not support changing bitrate mid-connection */
    }
  }

  setAudioBitrate(kbps) {
    const n = Number(kbps) || 0;
    this._audioBitrate = [64, 96, 128, 256].includes(n) ? n * 1000 : 0;
    for (const peer of this._peers.values()) this._applyAudioBitrate(peer);
    this._emit();
  }

  _ensurePeer(userId) {
    const existing = this._peers.get(userId);
    if (existing && !existing.closed) return existing;
    if (typeof RTCPeerConnection === 'undefined') {
      this._setError('WebRTC is not supported in this browser.');
      return null;
    }
    let pc;
    try {
      const pcConfig = { iceServers: this._iceServers || [] };
      if (this._certificate) pcConfig.certificates = [this._certificate];
      pc = new RTCPeerConnection(pcConfig);
    } catch (err) {
      this._setError(`Could not start WebRTC: ${err.message || err}`);
      return null;
    }
    const peer = {
      userId: String(userId),
      pc,
      initiator: this._isInitiator(userId),
      senders: {},
      remoteTracks: new Map(), // trackId -> {track, receiver}
      remoteMeta: null,
      remoteState: this._states[userId] || null,
      streams: { audio: null, video: null, screen: null },
      streamSigs: { audio: '', video: '', screen: '' },
      pendingCandidates: [],
      pendingNegotiate: null,
      makingOffer: false,
      ignoreOffer: false,
      remoteSet: false,
      connectionState: 'new',
      rttMs: null,
      jitterMs: null,
      packetLoss: null,
      closed: false,
      restartAttempts: 0,
      restartTimer: null,
      disconnectedTimer: null,
      error: null,
    };
    this._peers.set(peer.userId, peer);

    // Local tracks present at creation time.
    for (const role of ROLES) {
      const local = this._localRole(role);
      if (!local || !local.track) continue;
      try {
        peer.senders[role] = pc.addTrack(local.track, local.stream || new MediaStream([local.track]));
      } catch {
        /* ignore */
      }
    }
    this._applyAudioBitrate(peer);

    pc.onicecandidate = (e) => {
      if (!e.candidate || peer.closed) return;
      let candidate;
      try {
        candidate = typeof e.candidate.toJSON === 'function' ? e.candidate.toJSON() : e.candidate;
      } catch {
        candidate = e.candidate;
      }
      this.sendSignal(peer.userId, { type: 'candidate', candidate });
    };

    pc.ontrack = (e) => {
      if (peer.closed) return;
      const track = e.track;
      peer.remoteTracks.set(track.id, { track, receiver: e.receiver });
      track.addEventListener('ended', () => {
        if (peer.closed) return;
        peer.remoteTracks.delete(track.id);
        this._rebuildPeerStreams(peer);
      });
      track.addEventListener('mute', () => this._scheduleEmit());
      track.addEventListener('unmute', () => this._scheduleEmit());
      this._rebuildPeerStreams(peer);
    };

    pc.onconnectionstatechange = () => {
      if (peer.closed) return;
      const st = pc.connectionState;
      peer.connectionState = st;
      if (st === 'connected') {
        peer.restartAttempts = 0;
        peer.error = null;
        if (peer.disconnectedTimer) { clearTimeout(peer.disconnectedTimer); peer.disconnectedTimer = null; }
        if (peer.restartTimer) { clearTimeout(peer.restartTimer); peer.restartTimer = null; }
      } else if (st === 'disconnected') {
        if (!peer.disconnectedTimer) {
          peer.disconnectedTimer = setTimeout(() => {
            peer.disconnectedTimer = null;
            if (!peer.closed && peer.pc.connectionState !== 'connected') this._restartPeerIce(peer);
          }, this._iceRestartDelayMs);
        }
      } else if (st === 'failed') {
        this._restartPeerIce(peer);
      }
      if (st === 'connected') this._refreshSafetySnapshot();
      this._emit();
    };

    pc.oniceconnectionstatechange = () => {
      if (peer.closed) return;
      if (pc.iceConnectionState === 'failed') this._restartPeerIce(peer);
    };

    this._scheduleEmit();
    return peer;
  }

  _closePeer(userId) {
    const peer = this._peers.get(String(userId));
    if (!peer) return;
    peer.closed = true;
    if (peer.restartTimer) clearTimeout(peer.restartTimer);
    if (peer.disconnectedTimer) clearTimeout(peer.disconnectedTimer);
    peer.remoteTracks.clear();
    peer.pendingCandidates = [];
    try {
      peer.pc.onicecandidate = null;
      peer.pc.ontrack = null;
      peer.pc.onconnectionstatechange = null;
      peer.pc.oniceconnectionstatechange = null;
      peer.pc.close();
    } catch {
      /* ignore */
    }
    this._peers.delete(peer.userId);
    delete this._speaking[peer.userId];
    delete this._remoteSpk[peer.userId];
    this._scheduleEmit();
  }

  _peerError(peer, err) {
    if (!peer || peer.closed) return;
    peer.error = (err && err.message) || String(err || 'Signalling error');
    this._scheduleEmit();
  }

  async _negotiate(peer, { iceRestart = false } = {}) {
    if (!peer || peer.closed) return;
    if (peer.makingOffer || peer.pc.signalingState !== 'stable') {
      peer.pendingNegotiate = { iceRestart: iceRestart || !!(peer.pendingNegotiate && peer.pendingNegotiate.iceRestart) };
      return;
    }
    peer.makingOffer = true;
    try {
      const offer = await peer.pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      if (peer.closed) return;
      await peer.pc.setLocalDescription(offer);
      if (peer.closed) return;
      this.sendSignal(peer.userId, { type: 'offer', sdp: peer.pc.localDescription.sdp });
      this._sendMeta(peer);
      peer.remoteSet = false;
      peer.pendingCandidates = [];
    } catch (err) {
      this._peerError(peer, err);
      if (peer.initiator) this._restartPeerIce(peer);
    } finally {
      peer.makingOffer = false;
    }
  }

  _requestRenegotiate(peer) {
    if (!peer || peer.closed) return;
    if (peer.initiator) this._negotiate(peer).catch(() => {});
    else this.sendSignal(peer.userId, { type: 'renegotiate' });
  }

  _restartPeerIce(peer) {
    if (!peer || peer.closed || !this._joined) return;
    peer.restartAttempts += 1;
    if (peer.restartAttempts > 4) {
      // Last resort: rebuild the connection from scratch.
      const uid = peer.userId;
      this._closePeer(uid);
      if (this._states[uid] && this._states[uid].channelId === this._channelId) {
        const fresh = this._ensurePeer(uid);
        if (fresh && fresh.initiator) this._negotiate(fresh).catch(() => {});
      }
      return;
    }
    if (peer.initiator) {
      this._negotiate(peer, { iceRestart: true }).catch(() => {});
    } else {
      this.sendSignal(peer.userId, { type: 'ice-restart-request' });
    }
    if (peer.restartTimer) clearTimeout(peer.restartTimer);
    peer.restartTimer = setTimeout(() => {
      peer.restartTimer = null;
      if (!peer.closed && peer.pc.connectionState !== 'connected') this._restartPeerIce(peer);
    }, this._iceRestartDelayMs * 2);
    this._emit();
  }

  /** Current local capture tracks (debugging / tests). */
  getLocalTracks() {
    const out = [];
    const push = (role, track) => {
      if (!track) return;
      out.push({ role, kind: track.kind, id: track.id, readyState: track.readyState, enabled: track.enabled });
    };
    push('audio', this._micTrack);
    push('video', this._camTrack);
    push('screenVideo', this._screenTrack);
    push('screenAudio', this._screenAudioTrack);
    return out;
  }

  /** Force an ICE restart on all peers (used by "Reconnect" UI / tests). */
  forceIceRestart() {
    for (const peer of this._peers.values()) {
      peer.restartAttempts = 0;
      this._restartPeerIce(peer);
    }
  }

  // -------------------------------------------------------------------------
  // remote track classification & streams
  // -------------------------------------------------------------------------

  _roleForTrack(peer, trackId, track) {
    const meta = peer.remoteMeta;
    if (meta) {
      if (meta.audio === trackId) return 'audio';
      if (meta.video === trackId) return 'video';
      if (meta.screenVideo === trackId) return 'screenVideo';
      if (meta.screenAudio === trackId) return 'screenAudio';
    }
    if (track.kind === 'audio') return 'audio';
    return peer.remoteState && peer.remoteState.streaming ? 'screenVideo' : 'video';
  }

  _rebuildPeerStreams(peer) {
    if (!peer || peer.closed) return;
    const buckets = { audio: [], video: [], screen: [] };
    for (const [trackId, entry] of peer.remoteTracks) {
      const role = this._roleForTrack(peer, trackId, entry.track);
      if (role === 'audio') buckets.audio.push(entry.track);
      else if (role === 'video') buckets.video.push(entry.track);
      else if (role === 'screenVideo' || role === 'screenAudio') buckets.screen.push(entry.track);
    }
    const sigOf = (tracks) => tracks.map((t) => t.id).sort().join(',');
    for (const key of ['audio', 'video', 'screen']) {
      const sig = sigOf(buckets[key]);
      if (sig === peer.streamSigs[key] && (sig !== '' || peer.streams[key] === null)) continue;
      peer.streamSigs[key] = sig;
      if (!buckets[key].length) peer.streams[key] = null;
      else {
        const tracks = [...buckets[key]];
        // Keep the previous MediaStream object when the set of tracks is unchanged;
        // rebuild when members change so elements pick up the right tracks.
        const prev = peer.streams[key];
        const prevIds = prev ? prev.getTracks().map((t) => t.id).sort().join(',') : '';
        if (prev && prevIds === sig) continue;
        peer.streams[key] = new MediaStream(tracks);
      }
    }
    this._scheduleEmit();
  }

  _sendMeta(peer) {
    if (!peer || peer.closed) return;
    const tracks = {
      audio: this._micTrack ? this._micTrack.id : null,
      video: this._camTrack ? this._camTrack.id : null,
      screenVideo: this._screenTrack ? this._screenTrack.id : null,
      screenAudio: this._screenAudioTrack ? this._screenAudioTrack.id : null,
    };
    this.sendSignal(peer.userId, { type: 'meta', tracks });
  }

  _sendMetaAll() {
    for (const peer of this._peers.values()) this._sendMeta(peer);
  }

  _localRole(role) {
    switch (role) {
      case 'audio':
        return this._micTrack ? { track: this._micTrack, stream: this._micStream } : null;
      case 'video':
        return this._camTrack ? { track: this._camTrack, stream: this._camStream } : null;
      case 'screenVideo':
        return this._screenTrack ? { track: this._screenTrack, stream: this._screenStream } : null;
      case 'screenAudio':
        return this._screenAudioTrack ? { track: this._screenAudioTrack, stream: this._screenStream } : null;
      default:
        return null;
    }
  }

  /** Push current local tracks for the given roles to every peer. */
  _syncLocalTracks(roles) {
    for (const peer of this._peers.values()) {
      if (peer.closed) continue;
      let added = false;
      for (const role of roles) {
        const local = this._localRole(role);
        const track = local ? local.track : null;
        const sender = peer.senders[role];
        if (sender) {
          try {
            const p = sender.replaceTrack(track || null);
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            /* ignore */
          }
        } else if (track) {
          try {
            peer.senders[role] = peer.pc.addTrack(track, local.stream || new MediaStream([track]));
            if (role === 'audio') this._applyAudioBitrate(peer);
            added = true;
          } catch {
            /* ignore */
          }
        }
      }
      if (added) this._requestRenegotiate(peer);
    }
    this._sendMetaAll();
  }

  // -------------------------------------------------------------------------
  // local audio
  // -------------------------------------------------------------------------

  _audioConstraints(deviceId) {
    const c = {
      echoCancellation: !!this._processing.echoCancellation,
      noiseSuppression: !!this._processing.noiseSuppression,
      autoGainControl: !!this._processing.autoGainControl,
      channelCount: { ideal: 1 },
    };
    if (deviceId) c.deviceId = { exact: deviceId };
    return c;
  }

  async _startLocalAudio(deviceId) {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('getUserMedia is not available in this browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: this._audioConstraints(deviceId),
      video: false,
    });
    const track = stream.getAudioTracks()[0];
    if (!track) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      throw new Error('No microphone track was returned.');
    }
    this._setMic(stream, track);
    return stream;
  }

  _setMic(stream, track) {
    const old = this._micTrack;
    const oldRaw = this._micRawTrack;
    this._micStream = stream;
    this._micTrack = track || null;
    // The analyser listens to a clone so push-to-talk / VAD gating can disable the
    // transmitted track without starving voice activity detection.
    let raw = null;
    if (this._micTrack && typeof this._micTrack.clone === 'function') {
      try { raw = this._micTrack.clone(); } catch { raw = null; }
    }
    this._micRawTrack = raw;
    this._vadOpen = false;
    this._vadLastLoud = 0;
    this._applyMicGate();
    if (oldRaw && oldRaw !== this._micRawTrack) {
      try { oldRaw.stop(); } catch { /* ignore */ }
    }
    if (old && old !== this._micTrack) {
      try { old.stop(); } catch { /* ignore */ }
    }
    this._bindLocalAnalyser();
    this._syncLocalTracks(['audio']);
  }

  _stopMic() {
    if (this._micRawTrack) {
      try { this._micRawTrack.stop(); } catch { /* ignore */ }
      this._micRawTrack = null;
    }
    if (this._micTrack) {
      try { this._micTrack.stop(); } catch { /* ignore */ }
    }
    if (this._micStream) {
      try { this._micStream.getTracks().forEach((t) => { if (t !== this._micTrack) t.stop(); }); } catch { /* ignore */ }
    }
    this._micTrack = null;
    this._micStream = null;
    this._unbindLocalAnalyser();
  }

  _bindLocalAnalyser() {
    this._unbindLocalAnalyser();
    const analysisTrack = this._micRawTrack || this._micTrack;
    if (!analysisTrack) return;
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    try {
      if (!this._audioCtx) this._audioCtx = new AC();
      if (this._audioCtx.state === 'suspended' && typeof this._audioCtx.resume === 'function') {
        this._audioCtx.resume().catch(() => {});
      }
      const src = this._audioCtx.createMediaStreamSource(new MediaStream([analysisTrack]));
      const analyser = this._audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.35;
      src.connect(analyser);
      this._analyserSource = src;
      this._analyser = analyser;
      this._timeBuf = new Uint8Array(analyser.fftSize);
    } catch {
      this._analyser = null;
      this._analyserSource = null;
    }
  }

  _unbindLocalAnalyser() {
    if (this._analyserSource) {
      try { this._analyserSource.disconnect(); } catch { /* ignore */ }
    }
    this._analyserSource = null;
    this._analyser = null;
    this._timeBuf = null;
  }

  _localRms() {
    if (!this._analyser || !this._timeBuf) return 0;
    this._analyser.getByteTimeDomainData(this._timeBuf);
    let sum = 0;
    for (let i = 0; i < this._timeBuf.length; i += 1) {
      const v = (this._timeBuf[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / this._timeBuf.length);
  }

  /** Threshold derived from the 0..100 sensitivity slider (higher = more sensitive). */
  _vadThreshold() {
    const s = Math.max(0, Math.min(100, Number(this._sensitivity) || 0)) / 100;
    return 0.004 + (1 - s) * (1 - s) * 0.18;
  }

  _applyMicGate() {
    if (!this._micTrack) return;
    const blocked = this._selfMute || this._selfDeaf;
    let open = false;
    if (!blocked) {
      open = this._inputMode === 'ptt' ? this._pttHeld || !!this._pttReleaseTimer : this._vadOpen;
    }
    this._micTrack.enabled = open;
  }

  setInputMode(mode) {
    const next = mode === 'ptt' ? 'ptt' : 'activity';
    if (next === this._inputMode) return;
    this._inputMode = next;
    this._vadOpen = false;
    this._vadLastLoud = 0;
    this._applyMicGate();
    this._emit();
  }

  setSensitivity(value) {
    const n = Math.max(0, Math.min(100, Number(value)));
    if (!Number.isFinite(n)) return;
    this._sensitivity = n;
    this._emit();
  }

  setPttKey(key) {
    if (!key) return;
    this._pttKey = String(key);
    this._emit();
  }

  setPttHeld(held) {
    const next = !!held;
    if (next === this._pttHeld) return;
    this._pttHeld = next;
    if (this._pttReleaseTimer) { clearTimeout(this._pttReleaseTimer); this._pttReleaseTimer = null; }
    if (!next && this._pttReleaseDelayMs > 0) {
      // Release delay keeps the tail of the last word from being clipped.
      this._applyMicGate();
      this._pttReleaseTimer = setTimeout(() => {
        this._pttReleaseTimer = null;
        if (!this._pttHeld) {
          this._applyMicGate();
          this._emit();
        }
      }, this._pttReleaseDelayMs);
      this._emit();
      return;
    }
    this._applyMicGate();
    this._emit();
  }

  setLocalMute(userId, muted) {
    const uid = String(userId || '');
    if (!uid) return;
    const next = { ...this._localMuted };
    if (muted) next[uid] = true;
    else delete next[uid];
    this._localMuted = next;
    this._emit();
  }

  setLocalDeaf(userId, deaf) {
    const uid = String(userId || '');
    if (!uid) return;
    const next = { ...this._localDeaf };
    if (deaf) next[uid] = true;
    else delete next[uid];
    this._localDeaf = next;
    this._emit();
  }

  setLocalVolume(userId, volume) {
    const uid = String(userId || '');
    if (!uid) return;
    const v = Math.max(0, Math.min(200, Number(volume)));
    if (!Number.isFinite(v)) return;
    this._localVolumes = { ...this._localVolumes, [uid]: v };
    this._emit();
  }

  // -------------------------------------------------------------------------
  // mute / deafen
  // -------------------------------------------------------------------------

  setSelfMute(value) {
    const next = !!value;
    if (next === this._selfMute) return;
    this._selfMute = next;
    this._applyMicGate();
    this._updateSelfState();
    this._broadcastState();
    this._emit();
  }

  setSelfDeaf(value) {
    const next = !!value;
    if (next === this._selfDeaf) return;
    this._selfDeaf = next;
    this._applyMicGate();
    this._updateSelfState();
    this._broadcastState();
    this._emit();
  }

  toggleMute() {
    this.setSelfMute(!this._selfMute);
    return this._selfMute;
  }

  toggleDeaf() {
    this.setSelfDeaf(!this._selfDeaf);
    return this._selfDeaf;
  }

  // -------------------------------------------------------------------------
  // priority speaker
  // -------------------------------------------------------------------------

  setPrioritySpeaker(value) {
    const next = !!value;
    if (!this._joined) return;
    if (next === this._prioritySpeaker) return;
    this._prioritySpeaker = next;
    this._updateSelfState();
    this._broadcastState();
    this._emit();
  }

  togglePrioritySpeaker() {
    this.setPrioritySpeaker(!this._prioritySpeaker);
    return this._prioritySpeaker;
  }

  // -------------------------------------------------------------------------
  // camera
  // -------------------------------------------------------------------------

  _videoConstraints(deviceId) {
    const hi = this._camQuality === '1080';
    const v = {
      width: { ideal: hi ? 1920 : 1280 },
      height: { ideal: hi ? 1080 : 720 },
      frameRate: { ideal: 30 },
    };
    if (deviceId) v.deviceId = { exact: deviceId };
    return v;
  }

  async _startCamera(deviceId) {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('getUserMedia is not available in this browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      video: this._videoConstraints(deviceId),
      audio: false,
    });
    const track = stream.getVideoTracks()[0];
    if (!track) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      throw new Error('No camera track was returned.');
    }
    this._stopCam();
    this._camRawStream = stream;
    this._camRawTrack = track;
    this._applyCamProcessing();
    return { stream: this._camStream, track: this._camTrack };
  }

  _applyCamProcessing() {
    if (this._camProc) {
      try { this._camProc.stop(); } catch { /* ignore */ }
      this._camProc = null;
    }
    if (!this._camRawStream || !this._camRawTrack) {
      this._camStream = null;
      this._camTrack = null;
      return;
    }
    const bg = this._videoBackground || { mode: 'none' };
    const hi = this._camQuality === '1080';
    let proc = null;
    if (bg.mode && bg.mode !== 'none') {
      proc = createProcessedVideo(this._camRawStream, {
        mode: bg.mode,
        imageUrl: bg.image || '',
        width: hi ? 1920 : 1280,
        height: hi ? 1080 : 720,
        fps: 30,
      });
    }
    if (proc && proc.track) {
      this._camProc = proc;
      this._camStream = proc.stream;
      this._camTrack = proc.track;
    } else {
      this._camStream = this._camRawStream;
      this._camTrack = this._camRawTrack;
    }
  }

  _setCam(stream, track) {
    this._camStream = stream || null;
    this._camTrack = track || null;
    this._syncLocalTracks(['video']);
  }

  _stopCam() {
    if (this._camProc) {
      try { this._camProc.stop(); } catch { /* ignore */ }
      this._camProc = null;
    }
    if (this._camRawStream) {
      try { this._camRawStream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    }
    if (this._camRawTrack) {
      try { this._camRawTrack.stop(); } catch { /* ignore */ }
    }
    if (this._camTrack && this._camTrack !== this._camRawTrack) {
      try { this._camTrack.stop(); } catch { /* ignore */ }
    }
    this._camRawStream = null;
    this._camRawTrack = null;
    this._camTrack = null;
    this._camStream = null;
  }

  setVideoBackground(mode, imageUrl = '') {
    const m = mode === 'image' ? 'image' : mode === 'blur' ? 'blur' : 'none';
    this._videoBackground = { mode: m, image: m === 'image' ? String(imageUrl || '') : '' };
    if (this._camRawTrack) {
      this._applyCamProcessing();
      this._syncLocalTracks(['video']);
    }
    if (this._joined) this._broadcastState();
    this._emit();
  }

  setVideoQuality(quality) {
    const next = quality === '1080' ? '1080' : '720';
    if (next === this._camQuality) return;
    this._camQuality = next;
    this._emit();
    if (this._video && this._camRawTrack) {
      // Re-acquire at the new resolution, keeping background processing.
      this.setVideoInput(this._videoInputId || undefined).catch(() => {});
    }
  }

  setScreenQuality({ width, height, frameRate } = {}) {
    const w = Number(width) || 1280;
    const h = Number(height) || 720;
    const fps = Number(frameRate) || 30;
    this._screenConstraints = { width: w, height: h, frameRate: fps };
    this._emit();
    if (this._screenStream) {
      // Restart capture to apply the new quality immediately.
      this.stopScreenShare();
      this.startScreenShare().catch(() => {});
    }
  }

  async startPreview() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    this._stopPreview();
    try {
      const hi = this._camQuality === '1080';
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: hi ? 1920 : 1280 }, height: { ideal: hi ? 1080 : 720 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      this._previewRawStream = stream;
      const bg = this._videoBackground || { mode: 'none' };
      if (bg.mode && bg.mode !== 'none') {
        const proc = createProcessedVideo(stream, {
          mode: bg.mode,
          imageUrl: bg.image || '',
          width: hi ? 1920 : 1280,
          height: hi ? 1080 : 720,
          fps: 30,
        });
        if (proc && proc.stream) {
          this._previewProc = proc;
          this._previewStream = proc.stream;
        } else {
          this._previewStream = stream;
        }
      } else {
        this._previewStream = stream;
      }
      this._emit();
      return true;
    } catch (err) {
      this._error = friendlyMediaError(err, 'Camera unavailable.');
      this._emit();
      return false;
    }
  }

  _stopPreview() {
    if (this._previewProc) {
      try { this._previewProc.stop(); } catch { /* ignore */ }
      this._previewProc = null;
    }
    if (this._previewRawStream) {
      try { this._previewRawStream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      this._previewRawStream = null;
    }
    this._previewStream = null;
  }

  stopPreview() {
    this._stopPreview();
    this._emit();
  }

  async setVideo(enabled) {
    const next = !!enabled;
    if (next === this._video && (!!this._camTrack === next)) return next;
    if (next) {
      if (!this._camTrack) {
        try {
          const { stream, track } = await this._startCamera(this._videoInputId || undefined);
          this._setCam(stream, track);
        } catch (err) {
          this._error = friendlyMediaError(err, 'Camera unavailable.');
          this._video = false;
          this._updateSelfState();
          this._broadcastState();
          this._emit();
          return false;
        }
      }
      this._video = true;
    } else {
      this._video = false;
      this._stopCam();
      this._syncLocalTracks(['video']);
    }
    this._updateSelfState();
    this._broadcastState();
    this._emit();
    return this._video;
  }

  toggleVideo() {
    return this.setVideo(!this._video).catch(() => false);
  }

  // -------------------------------------------------------------------------
  // screen share
  // -------------------------------------------------------------------------

  async startScreenShare(options = {}) {
    if (!this._joined) {
      this._screenShareError = 'Join a voice channel before sharing your screen.';
      this._emit();
      return false;
    }
    if (this._screenStream) return true;
    if (this._screenShareStarting) return false;

    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (!md || typeof md.getDisplayMedia !== 'function') {
      this._screenShareError = 'Screen sharing is not supported in this browser.';
      this._emit();
      return false;
    }

    const withAudio = options.withAudio !== false;
    const width = options.width || this._screenConstraints.width;
    const height = options.height || this._screenConstraints.height;
    const frameRate = options.frameRate || this._screenConstraints.frameRate;

    const videoConstraints = {
      width: { ideal: width, max: width },
      height: { ideal: height, max: height },
      frameRate: { ideal: frameRate, max: frameRate },
    };
    const audioConstraints = withAudio
      ? {
          systemAudio: 'include',
          suppressLocalAudioPlayback: true,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        }
      : false;

    this._screenShareStarting = true;
    this._screenShareError = null;
    this._emit();

    let stream;
    try {
      stream = await md.getDisplayMedia({
        video: videoConstraints,
        audio: audioConstraints,
        // Picker hints (ignored when unsupported).
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
        monitorTypeSurfaces: 'include',
        systemAudio: withAudio ? 'include' : 'exclude',
        preferCurrentTab: false,
      });
    } catch (err) {
      this._screenShareStarting = false;
      if (isDisplayMediaCancel(err)) {
        // User closed the picker — not an error worth shouting about.
        this._emit();
        return false;
      }
      this._screenShareError = friendlyMediaError(err, 'Could not start screen sharing.');
      this._emit();
      return false;
    }

    const videoTrack = stream.getVideoTracks()[0] || null;
    if (!videoTrack) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      this._screenShareStarting = false;
      this._screenShareError = 'Screen capture returned no video track.';
      this._emit();
      return false;
    }
    try { videoTrack.contentHint = 'detail'; } catch { /* ignore */ }

    const audioTrack = stream.getAudioTracks()[0] || null;

    this._screenStream = stream;
    this._screenTrack = videoTrack;
    this._screenAudioTrack = audioTrack;
    this._screenShareStarting = false;
    this._screenShareAudio = !!audioTrack;
    this._screenShareNote = audioTrack
      ? ''
      : "No system audio was captured — your browser or OS doesn't share system audio, so viewers will get video only.";
    this._streaming = true;

    videoTrack.addEventListener('ended', () => {
      if (this._screenTrack === videoTrack && !this._screenShareStarting) {
        this.stopScreenShare();
      }
    });

    this._syncLocalTracks(['screenVideo', 'screenAudio']);
    this._updateSelfState();
    this._broadcastState();
    this._emit();
    return true;
  }

  stopScreenShare() {
    if (!this._screenStream && !this._screenTrack && !this._streaming) return;
    this._stopScreenTracks();
    this._screenStream = null;
    this._screenTrack = null;
    this._screenAudioTrack = null;
    this._screenShareAudio = null;
    this._screenShareNote = '';
    this._screenShareError = null;
    this._streaming = false;
    this._syncLocalTracks(['screenVideo', 'screenAudio']);
    this._updateSelfState();
    this._broadcastState();
    this._emit();
  }

  _stopScreenTracks() {
    const stream = this._screenStream;
    if (stream) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    }
    if (this._screenTrack) {
      try { this._screenTrack.stop(); } catch { /* ignore */ }
    }
    if (this._screenAudioTrack) {
      try { this._screenAudioTrack.stop(); } catch { /* ignore */ }
    }
  }

  toggleScreenShare() {
    return this._screenStream ? (this.stopScreenShare(), Promise.resolve(false)) : this.startScreenShare();
  }

  // -------------------------------------------------------------------------
  // activities (Watch Together)
  // -------------------------------------------------------------------------

  startActivity(url, { positionMs = 0, playing = true } = {}) {
    if (!this._joined || !this._channelId) return false;
    return this._send('ACTIVITY_START', {
      channelId: this._channelId,
      activity: 'watch_together',
      url: String(url || ''),
      positionMs: Math.max(0, Number(positionMs) || 0),
      playing: playing !== false,
    });
  }

  updateActivity(patch = {}) {
    if (!this._joined || !this._channelId) return false;
    const data = { channelId: this._channelId };
    if (typeof patch.playing === 'boolean') data.playing = patch.playing;
    if (patch.positionMs != null) data.positionMs = Math.max(0, Number(patch.positionMs) || 0);
    if (patch.url) data.url = String(patch.url);
    return this._send('ACTIVITY_UPDATE', data);
  }

  stopActivity() {
    if (!this._joined || !this._channelId) return false;
    return this._send('ACTIVITY_STOP', { channelId: this._channelId });
  }

  // -------------------------------------------------------------------------
  // devices
  // -------------------------------------------------------------------------

  _bindDeviceListener() {
    if (this._deviceListenerBound) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.addEventListener) return;
    navigator.mediaDevices.addEventListener('devicechange', this._onDeviceChange);
    this._deviceListenerBound = true;
  }

  _unbindDeviceListener() {
    if (!this._deviceListenerBound) return;
    try {
      navigator.mediaDevices.removeEventListener('devicechange', this._onDeviceChange);
    } catch { /* ignore */ }
    this._deviceListenerBound = false;
  }

  async refreshDevices() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return cloneDevices(EMPTY_DEVICES);
    }
    let list = [];
    try {
      list = await navigator.mediaDevices.enumerateDevices();
    } catch {
      list = [];
    }
    const next = { audioinput: [], audiooutput: [], videoinput: [] };
    for (const d of list) {
      const kind = d.kind;
      if (!next[kind]) continue;
      next[kind].push({
        deviceId: d.deviceId,
        groupId: d.groupId || '',
        label: d.label || `${kind === 'audioinput' ? 'Microphone' : kind === 'audiooutput' ? 'Speakers' : 'Camera'} ${next[kind].length + 1}`,
      });
    }
    this._devices = next;
    if (!this._audioInputId && next.audioinput[0]) this._audioInputId = ''; // keep "default" until chosen
    if (!this._videoInputId && next.videoinput[0]) this._videoInputId = '';
    this._emit();
    return cloneDevices(next);
  }

  async setAudioInput(deviceId) {
    this._audioInputId = deviceId || '';
    this._emit();
    if (!this._joined) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: this._audioConstraints(deviceId || undefined),
        video: false,
      });
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error('No microphone track was returned.');
      this._setMic(stream, track);
      this._emit();
      return true;
    } catch (err) {
      this._error = friendlyMediaError(err, 'Could not switch microphone.');
      this._emit();
      return false;
    }
  }

  async setVideoInput(deviceId) {
    this._videoInputId = deviceId || '';
    this._emit();
    if (!this._joined || !this._video) return true;
    try {
      const { stream, track } = await this._startCamera(deviceId || undefined);
      this._setCam(stream, track);
      this._emit();
      return true;
    } catch (err) {
      this._error = friendlyMediaError(err, 'Could not switch camera.');
      this._emit();
      return false;
    }
  }

  async setAudioOutput(deviceId) {
    this._audioOutputId = deviceId || '';
    this._emit();
    return true;
  }

  async setProcessing(partial) {
    const next = { ...this._processing, ...(partial || {}) };
    this._processing = {
      echoCancellation: !!next.echoCancellation,
      noiseSuppression: !!next.noiseSuppression,
      autoGainControl: !!next.autoGainControl,
    };
    this._emit();
    if (this._joined && this._micTrack) {
      return this.setAudioInput(this._audioInputId || undefined);
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // speaking detection (~10 Hz)
  // -------------------------------------------------------------------------

  _startLoops() {
    if (!this._speakingTimer) {
      this._speakingTimer = setInterval(() => this._tickSpeaking(), this._speakingConfig.intervalMs);
    }
    if (!this._statsTimer) {
      this._statsTimer = setInterval(() => { this._collectStats().catch(() => {}); }, STATS_INTERVAL_MS);
    }
  }

  _stopLoops() {
    if (this._speakingTimer) { clearInterval(this._speakingTimer); this._speakingTimer = null; }
    if (this._statsTimer) { clearInterval(this._statsTimer); this._statsTimer = null; }
  }

  _suppressed(uid) {
    if (this._selfDeaf) return true;
    const st = this._states[uid];
    if (st && (st.selfMute || st.selfDeaf || st.serverMute || st.serverDeaf)) return true;
    return false;
  }

  _tickSpeaking() {
    if (!this._joined) return;
    const now = Date.now();
    const cfg = this._speakingConfig;
    const next = {};

    // Local: Web Audio AnalyserNode RMS with VAD / push-to-talk gating.
    let localSpeaking = false;
    const localBlocked = this._selfMute || this._selfDeaf || !this._micTrack;
    if (!localBlocked) {
      const rms = this._localRms();
      if (this._inputMode === 'activity') {
        const th = this._vadThreshold();
        if (rms >= th) {
          this._vadOpen = true;
          this._vadLastLoud = now;
        } else if (this._vadOpen && rms >= th * 0.6) {
          this._vadLastLoud = now;
        }
        if (this._vadOpen && now - this._vadLastLoud > Math.max(cfg.hangoverMs, 200)) {
          this._vadOpen = false;
        }
      } else {
        this._vadOpen = false;
      }
      this._applyMicGate();
      const open = !!(this._micTrack && this._micTrack.enabled);
      if (open && rms >= Math.min(cfg.threshold, this._vadThreshold())) {
        this._localAbove = true;
        this._localLastLoud = now;
      } else if (this._localAbove && rms >= cfg.releaseThreshold) {
        this._localLastLoud = now;
      }
      localSpeaking = open && this._localAbove && now - this._localLastLoud <= cfg.hangoverMs;
      if (!localSpeaking) this._localAbove = false;
    } else {
      this._localAbove = false;
      this._vadOpen = false;
      this._applyMicGate();
    }
    next[this.userId] = localSpeaking;

    // Remote: RTCRtpReceiver.getSynchronizationSources().audioLevel (0..1).
    for (const peer of this._peers.values()) {
      if (peer.closed) continue;
      let speaking = false;
      if (!this._suppressed(peer.userId)) {
        let level = 0;
        for (const [trackId, entry] of peer.remoteTracks) {
          if (!entry.track || entry.track.kind !== 'audio') continue;
          if (this._roleForTrack(peer, trackId, entry.track) !== 'audio') continue;
          const receiver = entry.receiver;
          if (!receiver || typeof receiver.getSynchronizationSources !== 'function') continue;
          try {
            const sources = receiver.getSynchronizationSources();
            for (const s of sources || []) {
              if (typeof s.audioLevel === 'number' && s.audioLevel > level) level = s.audioLevel;
            }
          } catch {
            /* receiver may be closed */
          }
        }
        let sp = this._remoteSpk[peer.userId] || (this._remoteSpk[peer.userId] = { above: false, lastLoud: 0 });
        if (level >= cfg.remoteThreshold) {
          sp.above = true;
          sp.lastLoud = now;
        } else if (sp.above && level >= cfg.remoteReleaseThreshold) {
          sp.lastLoud = now;
        }
        speaking = sp.above && now - sp.lastLoud <= cfg.hangoverMs;
        if (!speaking) sp.above = false;
      } else {
        const sp = this._remoteSpk[peer.userId];
        if (sp) sp.above = false;
      }
      next[peer.userId] = speaking;
    }

    // Only emit when the boolean map actually changes (no per-frame rerenders).
    const prev = this._speaking;
    let changed = false;
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    for (const k of keys) {
      if (!!prev[k] !== !!next[k]) { changed = true; break; }
    }
    if (!changed) return;
    this._speaking = next;
    this._emit();
  }

  // -------------------------------------------------------------------------
  // connection stats
  // -------------------------------------------------------------------------

  async _collectStats() {
    if (!this._joined || this._statsBusy || !this._peers.size) return;
    this._statsBusy = true;
    let changed = false;
    let maxRtt = null;
    try {
      for (const peer of this._peers.values()) {
        if (peer.closed) continue;
        let rtt = null;
        let jitter = null;
        let loss = null;
        try {
          const stats = await peer.pc.getStats();
          let selectedPair = null;
          let jitterMax = null;
          let packetsLost = 0;
          let packetsReceived = 0;
          let sawInbound = false;
          stats.forEach((report) => {
            if (report.type === 'transport' && report.selectedCandidatePairId) {
              const pair = stats.get(report.selectedCandidatePairId);
              if (pair) selectedPair = pair;
            }
            if (
              report.type === 'inbound-rtp' &&
              (report.kind === 'audio' || report.mediaType === 'audio')
            ) {
              sawInbound = true;
              if (typeof report.jitter === 'number') {
                jitterMax = jitterMax == null ? report.jitter : Math.max(jitterMax, report.jitter);
              }
              if (typeof report.packetsLost === 'number') packetsLost += Math.max(0, report.packetsLost);
              if (typeof report.packetsReceived === 'number') packetsReceived += Math.max(0, report.packetsReceived);
            }
          });
          if (!selectedPair) {
            stats.forEach((report) => {
              if (report.type === 'candidate-pair' && report.state === 'succeeded' && (report.nominated || report.selected)) {
                selectedPair = report;
              }
            });
          }
          if (selectedPair && typeof selectedPair.currentRoundTripTime === 'number') {
            rtt = Math.max(0, Math.round(selectedPair.currentRoundTripTime * 1000));
          }
          if (jitterMax != null) jitter = Math.max(0, Math.round(jitterMax * 1000 * 10) / 10);
          if (sawInbound && packetsReceived + packetsLost > 0) {
            loss = Math.round((packetsLost / (packetsReceived + packetsLost)) * 1000) / 10;
          }
        } catch {
          rtt = null;
          jitter = null;
          loss = null;
        }
        if (peer.rttMs !== rtt) {
          peer.rttMs = rtt;
          changed = true;
        }
        if (peer.jitterMs !== jitter) {
          peer.jitterMs = jitter;
          changed = true;
        }
        if (peer.packetLoss !== loss) {
          peer.packetLoss = loss;
          changed = true;
        }
        if (rtt != null) maxRtt = maxRtt == null ? rtt : Math.max(maxRtt, rtt);
      }
    } finally {
      this._statsBusy = false;
    }
    if (this._avgRtt !== maxRtt) {
      this._avgRtt = maxRtt;
      changed = true;
    }
    if (changed) this._emit();
    this._refreshSafetySnapshot();
  }

  // -------------------------------------------------------------------------
  // snapshot
  // -------------------------------------------------------------------------

  _buildSnapshot() {
    const states = { ...this._states };
    const gid = this._guildId;
    const cid = this._channelId;
    const members = [];
    if (this._joined && cid) {
      for (const state of Object.values(states)) {
        if (!state || !state.channelId || state.channelId !== cid) continue;
        if (gid && state.guildId && state.guildId !== gid) continue;
        members.push({ ...state });
      }
    }
    const peers = {};
    for (const [uid, peer] of this._peers) {
      const audioTrack = peer.streams.audio ? peer.streams.audio.getAudioTracks()[0] : null;
      const videoTrack = peer.streams.video ? peer.streams.video.getVideoTracks()[0] : null;
      const screenVideoTrack = peer.streams.screen ? peer.streams.screen.getVideoTracks()[0] : null;
      const screenAudioTrack = peer.streams.screen ? peer.streams.screen.getAudioTracks()[0] : null;
      const remoteState = states[uid] || peer.remoteState || null;
      const camWanted = remoteState ? !!remoteState.video : true;
      const screenWanted = remoteState ? !!remoteState.streaming : true;
      peers[uid] = {
        userId: uid,
        connectionState: peer.connectionState,
        audioStream: peer.streams.audio,
        videoStream: peer.streams.video,
        screenStream: peer.streams.screen,
        hasAudio: !!(audioTrack && audioTrack.readyState === 'live'),
        // replaceTrack(null) keeps the receiver track alive (muted) rather than
        // ending it, so trust the remote voice state for camera/share presence.
        hasVideo: !!(camWanted && videoTrack && videoTrack.readyState === 'live'),
        hasScreen: !!(screenWanted && screenVideoTrack && screenVideoTrack.readyState === 'live'),
        screenShareAudio: !!(screenWanted && screenAudioTrack && screenAudioTrack.readyState === 'live'),
        rttMs: peer.rttMs,
        jitterMs: peer.jitterMs ?? null,
        packetLoss: peer.packetLoss ?? null,
        error: peer.error,
      };
    }
    let maxJitter = null;
    let maxLoss = null;
    for (const p of Object.values(peers)) {
      if (p.jitterMs != null) maxJitter = maxJitter == null ? p.jitterMs : Math.max(maxJitter, p.jitterMs);
      if (p.packetLoss != null) maxLoss = maxLoss == null ? p.packetLoss : Math.max(maxLoss, p.packetLoss);
    }
    return {
      userId: this.userId,
      guildId: gid,
      channelId: cid,
      desiredGuildId: this._desired ? this._desired.guildId : null,
      desiredChannelId: this._desired ? this._desired.channelId : null,
      joined: this._joined,
      connectionStatus: this._connectionStatus,
      selfMute: this._selfMute,
      selfDeaf: this._selfDeaf,
      prioritySpeaker: this._prioritySpeaker,
      video: this._video,
      streaming: this._streaming,
      screenShareAudio: this._screenShareAudio,
      screenShareNote: this._screenShareNote,
      screenShareError: this._screenShareError,
      screenShareStarting: this._screenShareStarting,
      error: this._error,
      states,
      members,
      peers,
      speaking: { ...this._speaking },
      localSpeaking: !!this._speaking[this.userId],
      devices: cloneDevices(this._devices),
      audioInputId: this._audioInputId,
      audioOutputId: this._audioOutputId,
      videoInputId: this._videoInputId,
      canSelectOutput: typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype,
      processing: { ...this._processing },
      audioBitrate: this._audioBitrate || 0,
      localVideoStream: this._camStream || null,
      localScreenStream: this._screenStream || null,
      localHasAudio: !!this._micTrack,
      iceServers: this._iceServers ? this._iceServers.map((s) => ({ ...s })) : [],
      rttMs: this._avgRtt,
      jitterMs: maxJitter,
      packetLoss: maxLoss,
      safety: this._safetySnapshot || null,
      startedAt: this._startedAt,
      inputMode: this._inputMode,
      sensitivity: this._sensitivity,
      pttKey: this._pttKey,
      pttHeld: this._pttHeld || !!this._pttReleaseTimer,
      localMuted: { ...this._localMuted },
      localDeaf: { ...this._localDeaf },
      localVolumes: { ...this._localVolumes },
      videoBackground: { ...this._videoBackground },
      camQuality: this._camQuality,
      screenQuality: {
        ...this._screenConstraints,
        label:
          this._screenConstraints.width >= 3840
            ? '4K'
            : this._screenConstraints.width >= 1920
              ? `1080p${this._screenConstraints.frameRate >= 50 ? '60' : '30'}`
              : `720p${this._screenConstraints.frameRate >= 50 ? '60' : '30'}`,
      },
      stage: this._stage ? { ...this._stage } : null,
      activity: this._activity ? { ...this._activity } : null,
      previewStream: this._previewStream || null,
    };
  }
}

export function createVoiceClient(options) {
  return new VoiceClient(options);
}

export default VoiceClient;
