import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVoice, useVoiceDevices } from './useVoice.js';
import { playSound } from '../lib/sounds.js';

// ---------------------------------------------------------------------------
// shared helpers
// ---------------------------------------------------------------------------

const PALETTE = ['#5865f2', '#3ba55c', '#faa81a', '#ed4245', '#eb459e', '#7289da', '#00a8fc', '#9b59b6', '#1abc9c'];

export function colorForUser(id = '') {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function initials(name = '?') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function normalizeUsers(users) {
  if (!users) return {};
  if (Array.isArray(users)) {
    const out = {};
    for (const u of users) {
      if (u && (u.id != null || u.userId != null)) out[String(u.id != null ? u.id : u.userId)] = u;
    }
    return out;
  }
  if (typeof Map !== 'undefined' && users instanceof Map) return Object.fromEntries(users);
  return users;
}

/** Accepts a plain map, a Map, or an array of voice states. */
export function normalizeVoiceStates(states) {
  if (!states) return {};
  if (Array.isArray(states)) {
    const out = {};
    for (const s of states) {
      if (s && s.userId != null) out[String(s.userId)] = s;
    }
    return out;
  }
  if (typeof Map !== 'undefined' && states instanceof Map) {
    const out = {};
    for (const [k, v] of states) {
      if (v) out[String(k)] = v;
    }
    return out;
  }
  return states;
}

/** Merge external WS voiceStates (lower priority) with the client's states. */
export function mergeVoiceStates(external, internal) {
  const ext = normalizeVoiceStates(external);
  const out = { ...ext };
  const int = internal || {};
  for (const [uid, s] of Object.entries(int)) out[uid] = { ...(ext[uid] || {}), ...s };
  return out;
}

function filterMembers(states, guildId, channelId) {
  if (!channelId) return [];
  return Object.values(states).filter((s) => {
    if (!s || !s.channelId || String(s.channelId) !== String(channelId)) return false;
    if (guildId && s.guildId && String(s.guildId) !== String(guildId)) return false;
    return true;
  });
}

function personName(user, userId) {
  if (user) {
    const n = user.displayName || user.display_name || user.globalName || user.global_name || user.username;
    if (n) return n;
  }
  return userId ? `User ${String(userId).slice(-4)}` : 'Unknown';
}

function sortedMembers(list, currentUserId, users) {
  const seen = new Set();
  const out = [];
  for (const m of list) {
    const uid = String(m.userId);
    if (seen.has(uid)) continue;
    seen.add(uid);
    out.push({ ...m, userId: uid });
  }
  out.sort((a, b) => {
    if (a.userId === currentUserId) return 1;
    if (b.userId === currentUserId) return -1;
    return personName(users[a.userId], a.userId).localeCompare(personName(users[b.userId], b.userId));
  });
  return out;
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.floor((ms || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// inline icons (self-contained; 20 px default, currentColor stroke)
// ---------------------------------------------------------------------------

function Svg({ size = 20, children, className = '', ...rest }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const MicIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M5 10a7 7 0 0 0 14 0" />
    <path d="M12 17v5M8 22h8" />
  </Svg>
);

export const MicOffIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M9 9v2a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.8-1" />
    <path d="M5 10a7 7 0 0 0 11.2 5.6M19 10a7 7 0 0 1-.6 2.8" />
    <path d="M12 17v5M8 22h8" />
    <path d="M3 3l18 18" />
  </Svg>
);

export const HeadphonesIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
    <rect x="2" y="14" width="5" height="8" rx="2" />
    <rect x="17" y="14" width="5" height="8" rx="2" />
  </Svg>
);

export const HeadphonesOffIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M4 14v-2a8 8 0 0 1 12.9-6.2M20 12v2" />
    <rect x="2" y="14" width="5" height="8" rx="2" />
    <rect x="17" y="14" width="5" height="8" rx="2" />
    <path d="M3 3l18 18" />
  </Svg>
);

export const CameraIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <rect x="2" y="6" width="13" height="12" rx="2" />
    <path d="M15 10l7-4v12l-7-4z" />
  </Svg>
);

export const CameraOffIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M10.7 6H13a2 2 0 0 1 2 2v1.5l7-3.5v12l-7-4V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h1.3" />
    <path d="M3 3l18 18" />
  </Svg>
);

export const ScreenIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <rect x="2" y="4" width="20" height="13" rx="2" />
    <path d="M8 21h8M12 17v4" />
    <path d="M12 12V8M10 10l2-2 2 2" />
  </Svg>
);

export const PhoneOffIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M3 14c5-4 13-4 18 0l-2.2 2.4a1.5 1.5 0 0 1-1.8.3l-2.4-1.3a1.5 1.5 0 0 1-.8-1.5l.2-1.4a12.6 12.6 0 0 0-4 0l.2 1.4a1.5 1.5 0 0 1-.8 1.5l-2.4 1.3a1.5 1.5 0 0 1-1.8-.3z" />
  </Svg>
);

export const EyeIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

export const GridIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </Svg>
);

export const FocusIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M7 20h10" />
  </Svg>
);

export const FullscreenIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />
  </Svg>
);

export const SpeakerOffIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M11 5L6 9H2v6h4l5 4z" />
    <path d="M22 9l-6 6M16 9l6 6" />
  </Svg>
);

export const SignalIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M4 20v-3M9 20v-7M14 20V9M19 20V4" />
  </Svg>
);

export const PipIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <rect x="2" y="4" width="20" height="16" rx="2" />
    <rect x="12" y="11" width="8" height="6" rx="1" />
  </Svg>
);

export const HandIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M7 11V6a2 2 0 0 1 4 0v4M11 10V4a2 2 0 0 1 4 0v6M15 10V6a2 2 0 0 1 4 0v8a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3l-2-3a2 2 0 0 1 3-2l1 1" />
  </Svg>
);

export const PrioritySpeakerIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M4 8.5 8.5 12 12 5l3.5 7L20 8.5V18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8.5Z" />
  </Svg>
);

export const ShieldIcon = ({ size, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 3l7 3v5.2c0 4.3-2.9 8-7 9.3-4.1-1.3-7-5-7-9.3V6z" />
    <path d="M9 12l2 2 4-4" />
  </Svg>
);

// ---------------------------------------------------------------------------
// avatars + media surfaces
// ---------------------------------------------------------------------------

export function VoiceAvatar({ user, userId, size = 80, className = '' }) {
  const name = personName(user, userId);
  const accent = user && typeof user.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(user.accentColor) ? user.accentColor : null;
  const bg = accent || colorForUser((user && (user.id || user.userId)) || userId || name);
  return (
    <div
      className={`voice-avatar ${className}`}
      style={{ width: size, height: size, background: bg, fontSize: Math.max(11, Math.round(size * 0.4)) }}
      title={name}
      aria-label={name}
    >
      {user && user.avatar ? <img src={user.avatar} alt="" /> : <span>{initials(name)}</span>}
    </div>
  );
}

export function VideoSurface({ stream, muted = false, mirror = false, className = '', ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream || null;
    if (stream && typeof el.play === 'function') {
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }, [stream]);
  return (
    <video
      ref={ref}
      className={`voice-video ${mirror ? 'voice-mirror' : ''} ${className}`}
      autoPlay
      playsInline
      muted={muted}
      {...rest}
    />
  );
}

function RemoteAudio({ stream, muted, sinkId, volume = 1 }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream || null;
    if (stream && typeof el.play === 'function') {
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }, [stream]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = !!muted;
    el.volume = Math.max(0, Math.min(1, Number(volume)));
    if (sinkId && typeof el.setSinkId === 'function') {
      el.setSinkId(sinkId).catch(() => {});
    }
  }, [muted, sinkId, volume]);
  return <audio ref={ref} autoPlay playsInline />;
}

/**
 * Hidden <audio> elements for every remote peer. Deafen mutes every remote
 * audio element here (not just the local mic track); setSinkId is applied when
 * the browser supports output selection.
 */
export function VoiceAudioSinks({ snapshot }) {
  if (!snapshot) return null;
  const peers = snapshot.peers || {};
  const localMuted = snapshot.localMuted || {};
  const localVolumes = snapshot.localVolumes || {};
  const states = snapshot.states || {};
  const speaking = snapshot.speaking || {};
  const selfId = snapshot.userId != null ? String(snapshot.userId) : '';
  const prioritySpeaking = Object.values(states).some(
    (s) =>
      s &&
      String(s.userId) !== selfId &&
      s.prioritySpeaker &&
      speaking[s.userId] &&
      (!snapshot.channelId || !s.channelId || String(s.channelId) === String(snapshot.channelId))
  );
  return (
    <div className="voice-audio-sinks" aria-hidden="true">
      {Object.values(peers).map((peer) => {
        if (!peer || !peer.audioStream) return null;
        const baseVolume =
          localVolumes[peer.userId] != null ? Math.max(0, Math.min(1, localVolumes[peer.userId] / 100)) : 1;
        const peerIsPriority = !!(states[peer.userId] && states[peer.userId].prioritySpeaker);
        const duck = prioritySpeaking && !peerIsPriority ? 0.35 : 1;
        return (
          <RemoteAudio
            key={peer.userId}
            stream={peer.audioStream}
            muted={snapshot.selfDeaf || !!localMuted[peer.userId]}
            sinkId={snapshot.audioOutputId}
            volume={baseVolume * duck}
          />
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// tiles
// ---------------------------------------------------------------------------

function MuteBadge({ member }) {
  const serverMuted = !!member.serverMute;
  const serverDeaf = !!member.serverDeaf;
  const muted = member.selfMute || serverMuted;
  const deaf = (member.selfDeaf || serverDeaf) && !muted;
  if (!muted && !deaf) return null;
  return (
    <span
      className="voice-mute-badge"
      data-voice-mute-badge={member.userId}
      data-server-mute={serverMuted || serverDeaf ? '1' : '0'}
      title={deaf ? (serverDeaf ? 'Server deafened' : 'Deafened') : serverMuted ? 'Server muted' : 'Muted'}
      aria-label={deaf ? 'Deafened' : 'Muted'}
    >
      {deaf ? <HeadphonesOffIcon size={13} /> : <MicOffIcon size={13} />}
    </span>
  );
}

function LiveBadge({ small = false }) {
  return (
    <span className={`voice-live-badge ${small ? 'voice-live-badge-sm' : ''}`}>
      <span className="voice-live-dot" />
      LIVE
    </span>
  );
}

export function VoiceTile({
  member,
  user,
  peer,
  snapshot,
  isSelf,
  speaking,
  variant = 'grid',
  onClick,
  onContextMenu,
  showName = true,
}) {
  const selfCam = snapshot.video && snapshot.localVideoStream ? snapshot.localVideoStream : null;
  const selfScreen = snapshot.localScreenStream || null;
  const camStream = isSelf ? selfCam : member.video && peer && peer.videoStream ? peer.videoStream : null;
  const screenStream = isSelf
    ? selfScreen
    : member.streaming && peer && peer.screenStream
      ? peer.screenStream
      : null;
  const showCam = !!camStream;
  const showScreenThumb = !showCam && !!screenStream && !!member.streaming;
  const media = showCam ? camStream : showScreenThumb ? screenStream : null;
  const name = personName(user, member.userId);
  const tileAccent = user && typeof user.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(user.accentColor) ? user.accentColor : null;
  const CompTag = onClick ? 'button' : 'div';
  return (
    <CompTag
      type={onClick ? 'button' : undefined}
      className={`voice-tile voice-tile-${variant} ${speaking ? 'voice-tile-speaking' : ''} ${
        showCam ? 'voice-tile-camera' : ''
      } ${showScreenThumb ? 'voice-tile-sharing' : ''} ${member.prioritySpeaker ? 'voice-tile-priority' : ''}`}
      data-voice-tile={member.userId}
      data-speaking={speaking ? 'true' : 'false'}
      style={tileAccent ? { '--tile-accent': tileAccent } : undefined}
      onClick={onClick}
      onContextMenu={onContextMenu}
      title={onClick ? `Focus ${name}` : undefined}
    >
      {media ? (
        <VideoSurface stream={media} muted mirror={isSelf && showCam} className="voice-tile-media" />
      ) : (
        <div className="voice-tile-avatar">
          <VoiceAvatar user={user} userId={member.userId} size={variant === 'strip' ? 40 : variant === 'focus' ? 104 : 76} />
        </div>
      )}
      {showCam && isSelf ? <span className="voice-mirror-tag">You</span> : null}
      {member.streaming ? (
        <span className="voice-tile-live">
          <LiveBadge small={variant === 'strip'} />
        </span>
      ) : null}
      {member.prioritySpeaker ? (
        <span className="voice-tile-priority-badge" title="Priority Speaker" aria-label="Priority Speaker">
          <PrioritySpeakerIcon size={variant === 'strip' ? 15 : 18} />
        </span>
      ) : null}
      {showName ? (
        <span className="voice-tile-bottom">
          <span className="voice-name-pill">
            <span className="voice-name-text">
              {name}
              {isSelf ? ' (You)' : ''}
            </span>
          </span>
        </span>
      ) : null}
      <MuteBadge member={member} />
      {speaking ? <span className="voice-speak-caption">Speaking</span> : null}
    </CompTag>
  );
}

// ---------------------------------------------------------------------------
// controls
// ---------------------------------------------------------------------------

export function VoiceControls({
  client,
  snapshot,
  compact = false,
  onDisconnect,
  className = '',
  canPrioritySpeaker = false,
}) {
  const live = useVoice(client);
  const snap = snapshot || live;
  const leave = () => {
    try {
      client && client.leave && client.leave();
    } catch {
      /* ignore */
    }
    if (onDisconnect) onDisconnect();
  };
  const toggleMute = () => client && client.toggleMute && client.toggleMute();
  const toggleDeaf = () => client && client.toggleDeaf && client.toggleDeaf();
  const toggleVideo = () => client && client.setVideo && client.setVideo(!snap.video);
  const toggleScreen = () => client && client.toggleScreenShare && client.toggleScreenShare();

  return (
    <div className={`voice-controls ${compact ? 'voice-controls-compact' : ''} ${className}`} role="group" aria-label="Call controls">
      <button
        type="button"
        className={`voice-btn ${snap.selfMute ? 'voice-btn-off' : ''}`}
        data-testid="voice-mute"
        aria-pressed={!!snap.selfMute}
        aria-label={snap.selfMute ? 'Unmute microphone' : 'Mute microphone'}
        title={snap.selfMute ? 'Unmute (M)' : 'Mute (M)'}
        onClick={toggleMute}
      >
        {snap.selfMute ? <MicOffIcon size={compact ? 18 : 22} /> : <MicIcon size={compact ? 18 : 22} />}
      </button>
      <button
        type="button"
        className={`voice-btn ${snap.selfDeaf ? 'voice-btn-off' : ''}`}
        data-testid="voice-deaf"
        aria-pressed={!!snap.selfDeaf}
        aria-label={snap.selfDeaf ? 'Undeafen' : 'Deafen'}
        title={snap.selfDeaf ? 'Undeafen (D)' : 'Deafen (D)'}
        onClick={toggleDeaf}
      >
        {snap.selfDeaf ? <HeadphonesOffIcon size={compact ? 18 : 22} /> : <HeadphonesIcon size={compact ? 18 : 22} />}
      </button>
      <button
        type="button"
        className={`voice-btn ${snap.video ? 'voice-btn-on' : 'voice-btn-off'}`}
        data-testid="voice-video"
        aria-pressed={!!snap.video}
        aria-label={snap.video ? 'Turn off camera' : 'Turn on camera'}
        title={snap.video ? 'Stop camera' : 'Start camera'}
        onClick={toggleVideo}
      >
        {snap.video ? <CameraIcon size={compact ? 18 : 22} /> : <CameraOffIcon size={compact ? 18 : 22} />}
      </button>
      <button
        type="button"
        className={`voice-btn ${snap.streaming ? 'voice-btn-share-active' : ''} ${
          snap.screenShareStarting ? 'voice-btn-busy' : ''
        }`}
        data-testid="voice-screen"
        aria-pressed={!!snap.streaming}
        aria-label={snap.streaming ? 'Stop screen share' : 'Share your screen'}
        title={snap.streaming ? 'Stop sharing' : 'Share your screen'}
        onClick={toggleScreen}
        disabled={!!snap.screenShareStarting}
      >
        <ScreenIcon size={compact ? 18 : 22} />
      </button>
      {canPrioritySpeaker ? (
        <button
          type="button"
          className={`voice-btn voice-btn-priority ${snap.prioritySpeaker ? 'voice-btn-on' : ''}`}
          data-testid="voice-priority-speaker"
          aria-pressed={!!snap.prioritySpeaker}
          aria-label={snap.prioritySpeaker ? 'Turn off Priority Speaker' : 'Turn on Priority Speaker'}
          title={snap.prioritySpeaker ? 'Priority Speaker On' : 'Priority Speaker'}
          onClick={() => client && client.setPrioritySpeaker && client.setPrioritySpeaker(!snap.prioritySpeaker)}
        >
          <PrioritySpeakerIcon size={compact ? 18 : 22} />
        </button>
      ) : null}
      <span className="voice-controls-divider" aria-hidden="true" />
      <button
        type="button"
        className="voice-btn voice-btn-leave"
        data-testid="voice-leave"
        aria-label="Disconnect"
        title="Disconnect"
        onClick={leave}
      >
        <PhoneOffIcon size={compact ? 18 : 22} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// screen share focus stage
// ---------------------------------------------------------------------------

function ScreenStage({ member, user, stream, isSelf, peer, snapshot, watcherCount, onGrid }) {
  const stageRef = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);
  const name = personName(user, member.userId);
  const remoteNoAudio = !isSelf && !!peer && !!member.streaming && !peer.screenShareAudio;
  const note = isSelf ? snapshot.screenShareNote : remoteNoAudio ? 'No system audio shared.' : '';
  const togglePip = () => {
    const el = stageRef.current;
    const video = el && el.querySelector('video');
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture && document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled && video.requestPictureInPicture) {
        const p = video.requestPictureInPicture();
        if (p && p.catch) p.catch(() => {});
      }
    } catch {
      /* PiP unavailable */
    }
  };
  const toggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) document.exitFullscreen && document.exitFullscreen();
      else if (el.requestFullscreen) {
        const p = el.requestFullscreen();
        if (p && p.catch) p.catch(() => {});
      }
    } catch {
      /* ignore */
    }
  };
  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  const stepZoom = (delta) => {
    setZoom((z) => {
      const next = Math.max(1, Math.min(4, +(z + delta).toFixed(2)));
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };
  const onStageWheel = (e) => {
    e.preventDefault();
    stepZoom(e.deltaY < 0 ? 0.2 : -0.2);
  };
  const onStageMouseDown = (e) => {
    if (zoom <= 1) return;
    e.preventDefault();
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y };
    const move = (ev) => {
      const d = dragRef.current;
      if (!d) return;
      setPan({ x: d.ox + (ev.clientX - d.sx), y: d.oy + (ev.clientY - d.sy) });
    };
    const up = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  return (
    <div className="voice-screen-stage" ref={stageRef} data-voice-screen-stage data-screen-sharer={member.userId}>
      <div className="voice-screen-top">
        <div className="voice-screen-label">
          <LiveBadge />
          <span className="voice-screen-name">{name} is sharing</span>
        </div>
        <div className="voice-screen-meta">
          <span className="voice-watchers" data-testid="voice-watchers" title={`${watcherCount} watching`}>
            <EyeIcon size={16} />
            <span>{watcherCount}</span>
          </span>
          <span className="voice-screen-zoom-controls" data-testid="screen-zoom-controls">
            <button type="button" className="voice-icon-btn" onClick={() => stepZoom(-0.25)} title="Zoom out" aria-label="Zoom out">
              −
            </button>
            <span className="voice-screen-zoom-label" data-testid="screen-zoom-label">{Math.round(zoom * 100)}%</span>
            <button type="button" className="voice-icon-btn" onClick={() => stepZoom(0.25)} title="Zoom in" aria-label="Zoom in">
              +
            </button>
            <button type="button" className="voice-icon-btn" onClick={resetView} title="Reset zoom" aria-label="Reset zoom">
              1:1
            </button>
          </span>
          <button type="button" className="voice-icon-btn" onClick={onGrid} title="Grid view" aria-label="Grid view">
            <GridIcon size={18} />
          </button>
          <button type="button" className="voice-icon-btn" onClick={togglePip} title="Pop out (Picture-in-Picture)" aria-label="Pop out">
            <PipIcon size={18} />
          </button>
          <button
            type="button"
            className="voice-icon-btn"
            onClick={toggleFullscreen}
            title="Fullscreen"
            aria-label="Fullscreen"
          >
            <FullscreenIcon size={18} />
          </button>
        </div>
      </div>
      <div className="voice-screen-canvas" onWheel={onStageWheel} onMouseDown={onStageMouseDown}>
        {stream ? (
          <VideoSurface
            stream={stream}
            muted={isSelf || snapshot.selfDeaf}
            className="voice-screen-video"
            data-voice-screen-video={member.userId}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              cursor: zoom > 1 ? 'grab' : 'default',
            }}
          />
        ) : (
          <div className="voice-screen-fallback">
            <VoiceAvatar user={user} userId={member.userId} size={112} />
            <span>Starting stream…</span>
          </div>
        )}
      </div>
      {note ? (
        <div className="voice-screen-note" data-testid="voice-screen-note" role="status">
          <SpeakerOffIcon size={14} />
          <span>{note}</span>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// call view (full area in the chat pane)
// ---------------------------------------------------------------------------

function gridColumns(count) {
  if (count <= 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 2;
  if (count <= 6) return 3;
  return 4;
}

function CallTimer({ startedAt }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!startedAt) return undefined;
    const t = setInterval(() => tick((n) => (n + 1) % 100000), 1000);
    return () => clearInterval(t);
  }, [startedAt]);
  if (!startedAt) return null;
  return (
    <span className="voice-call-timer" data-testid="voice-call-timer">
      {formatDuration(Date.now() - startedAt)}
    </span>
  );
}

export function VoiceCallView({
  client,
  currentUser,
  users,
  voiceStates,
  channel,
  guildId,
  channelId,
  className = '',
  onDisconnect,
  showControls = true,
  title,
  initialMode = 'auto',
  onMemberMenu,
  headerExtra,
  canPrioritySpeaker = false,
}) {
  const snapshot = useVoice(client);
  const userMap = useMemo(() => normalizeUsers(users), [users]);
  const merged = useMemo(() => mergeVoiceStates(voiceStates, snapshot.states), [voiceStates, snapshot.states]);
  const selfId = String((currentUser && (currentUser.id != null ? currentUser.id : currentUser.userId)) || snapshot.userId || '');
  const gid = guildId != null ? String(guildId) : channel && channel.guildId != null ? String(channel.guildId) : snapshot.guildId || snapshot.desiredGuildId || '';
  const cid = channelId != null ? String(channelId) : channel && channel.id != null ? String(channel.id) : snapshot.channelId || snapshot.desiredChannelId || '';

  const members = useMemo(() => {
    let list;
    if (snapshot.joined) {
      list = snapshot.members.map((m) => ({
        ...m,
        selfMute: m.userId === selfId ? snapshot.selfMute : m.selfMute,
        selfDeaf: m.userId === selfId ? snapshot.selfDeaf : m.selfDeaf,
        video: m.userId === selfId ? snapshot.video : m.video,
        streaming: m.userId === selfId ? snapshot.streaming : m.streaming,
        prioritySpeaker: m.userId === selfId ? snapshot.prioritySpeaker : m.prioritySpeaker,
      }));
      if (currentUser && selfId && !list.some((m) => m.userId === selfId)) {
        list.push({
          userId: selfId,
          guildId: gid,
          channelId: cid,
          selfMute: snapshot.selfMute,
          selfDeaf: snapshot.selfDeaf,
          video: snapshot.video,
          streaming: snapshot.streaming,
          prioritySpeaker: snapshot.prioritySpeaker,
        });
      }
    } else {
      list = filterMembers(merged, gid, cid);
    }
    return sortedMembers(list, selfId, userMap);
  }, [snapshot.joined, snapshot.members, snapshot.selfMute, snapshot.selfDeaf, snapshot.video, snapshot.streaming, snapshot.states, merged, gid, cid, selfId, currentUser, userMap]);

  const [mode, setMode] = useState(initialMode);
  const prevVideoRef = useRef(false);
  useEffect(() => {
    if (snapshot.video && !prevVideoRef.current) playSound('camera');
    prevVideoRef.current = !!snapshot.video;
  }, [snapshot.video]);
  const [focusId, setFocusId] = useState(null);
  const [hideMembers, setHideMembers] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [safetyCode, setSafetyCode] = useState(null);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!safetyOpen) return undefined;
    let alive = true;
    const load = () => {
      if (!client || typeof client.getSafetyCode !== 'function') return;
      client
        .getSafetyCode()
        .then((code) => {
          if (alive) setSafetyCode(code || null);
        })
        .catch(() => {
          if (alive) setSafetyCode(null);
        });
    };
    load();
    const timer = setInterval(load, 1500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [safetyOpen, client, members.length, snapshot.connectionStatus]);

  useEffect(() => {
    if (focusId && !members.some((m) => m.userId === focusId)) setFocusId(null);
  }, [members, focusId]);

  const speakingMap = snapshot.speaking || {};
  const sharers = members.filter((m) => m.streaming);
  const focusedMember = members.find((m) => m.userId === focusId) || null;
  const focusedSharer = focusedMember && focusedMember.streaming ? focusedMember : null;
  const autoSharer = sharers[0] || null;
  // auto: screen share takes over the call; focus: only when the focused member is
  // the one sharing; grid: tiles only (LIVE badge still marks sharers).
  const screenSharer = mode === 'focus' ? focusedSharer : autoSharer;
  const showStage = !!screenSharer && mode !== 'grid';
  const focusMember = focusedMember || members.find((m) => m.userId !== selfId) || members[0] || null;
  const showFocus = !showStage && mode === 'focus' && !!focusMember;

  const memberName = (uid) => personName(userMap[uid] || (uid === selfId ? currentUser : null), uid);
  const isSpeaking = (m) => (m.selfMute || m.selfDeaf ? false : !!speakingMap[m.userId]);
  const streamFor = (m) => {
    if (m.userId === selfId) return snapshot.localScreenStream;
    const p = snapshot.peers[m.userId];
    return p ? p.screenStream : null;
  };

  const selectTile = (m) => {
    if (m.streaming) {
      setFocusId(m.userId);
      setMode('focus');
    } else {
      setFocusId(m.userId);
      setMode('focus');
    }
  };

  const headerTitle = title || (channel && channel.name) || '';
  const popOut = () => {
    const el = rootRef.current;
    const video = el && el.querySelector('.voice-call-stage video');
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture && document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled && video.requestPictureInPicture) {
        const p = video.requestPictureInPicture();
        if (p && p.catch) p.catch(() => {});
      }
    } catch {
      /* PiP unavailable */
    }
  };

  return (
    <div className={`voice-root voice-call ${className}`} data-voice-call data-members={members.length} ref={rootRef}>
      <VoiceAudioSinks snapshot={snapshot} />

      <div className="voice-call-head">
        <div className="voice-call-head-left">
          {headerTitle ? (
            <>
              <span className="voice-call-title">{headerTitle}</span>
              <span className="voice-call-count">
                {members.length} in call{snapshot.rttMs != null ? ` · ${snapshot.rttMs} ms` : ''}
              </span>
              <CallTimer startedAt={(merged[selfId] && merged[selfId].joinedAt) || snapshot.startedAt} />
              <span className="voice-call-region" data-testid="voice-region">
                Region: Automatic
              </span>
              {snapshot.joined ? (
                <span className="voice-call-stats" data-testid="voice-connection-stats">
                  RTT {snapshot.rttMs != null ? `${snapshot.rttMs} ms` : '—'} · Jitter{' '}
                  {snapshot.jitterMs != null ? `${snapshot.jitterMs} ms` : '—'} · Loss{' '}
                  {snapshot.packetLoss != null ? `${snapshot.packetLoss}%` : '—'}
                </span>
              ) : null}
              <span className="voice-safety-wrap">
                <button
                  type="button"
                  className={`voice-icon-btn voice-safety-btn ${safetyOpen ? 'voice-icon-btn-active' : ''}`}
                  data-testid="voice-safety-open"
                  title="Peer-to-peer encrypted — view safety code"
                  aria-label="Verify call encryption"
                  aria-expanded={safetyOpen}
                  onClick={() => setSafetyOpen((v) => !v)}
                >
                  <ShieldIcon size={16} />
                  <span>Verify</span>
                </button>
                {safetyOpen ? (
                  <div className="voice-safety-popover" role="dialog" aria-label="Call encryption safety code" data-testid="voice-safety-popover">
                    <div className="voice-safety-title">
                      <ShieldIcon size={16} /> Peer-to-peer encrypted
                    </div>
                    <p className="voice-safety-copy">
                      Audio goes straight between browsers (DTLS-SRTP); no server relays media. Compare this code
                      with the others in the call to verify nobody is in the middle:
                    </p>
                    <div className="voice-safety-code" data-testid="voice-safety-code">
                      {safetyCode ? safetyCode.code : '—'}
                    </div>
                    <div className="voice-safety-emoji" data-testid="voice-safety-emoji">
                      {safetyCode && Array.isArray(safetyCode.emoji)
                        ? safetyCode.emoji.map((e, i) => <span key={i}>{e}</span>)
                        : '—'}
                    </div>
                    {!safetyCode ? (
                      <div className="voice-safety-hint">Waiting for everyone in the call to connect…</div>
                    ) : (
                      <div className="voice-safety-hint">
                        Same code on every screen = no one is in the middle.
                      </div>
                    )}
                  </div>
                ) : null}
              </span>
            </>
          ) : null}
          {snapshot.connectionStatus === 'reconnecting' ? (
            <span className="voice-status-pill voice-status-reconnecting">Reconnecting…</span>
          ) : null}
        </div>
        <div className="voice-view-controls">
          {headerExtra}
          <button
            type="button"
            className={`voice-icon-btn ${mode === 'grid' || (showStage && mode !== 'focus') ? 'voice-icon-btn-active' : ''}`}
            data-testid="voice-view-grid"
            title="Grid view"
            aria-label="Grid view"
            onClick={() => setMode('grid')}
          >
            <GridIcon size={18} />
          </button>
          <button
            type="button"
            className={`voice-icon-btn ${showFocus ? 'voice-icon-btn-active' : ''}`}
            data-testid="voice-view-focus"
            title="Focus view"
            aria-label="Focus view"
            onClick={() => {
              if (!focusId && members.length) setFocusId(focusMember ? focusMember.userId : null);
              setMode('focus');
            }}
          >
            <FocusIcon size={18} />
          </button>
          <button
            type="button"
            className={`voice-icon-btn ${hideMembers ? 'voice-icon-btn-active' : ''}`}
            data-testid="voice-toggle-members"
            title={hideMembers ? 'Show members' : 'Hide members'}
            aria-label={hideMembers ? 'Show members' : 'Hide members'}
            aria-pressed={hideMembers}
            onClick={() => setHideMembers((v) => !v)}
          >
            <EyeIcon size={18} />
          </button>
          <button type="button" className="voice-icon-btn" onClick={popOut} title="Pop out (Picture-in-Picture)" aria-label="Pop out">
            <PipIcon size={18} />
          </button>
        </div>
      </div>

      <div className="voice-call-stage">
        {showStage ? (
          <ScreenStage
            member={screenSharer}
            user={screenSharer.userId === selfId ? currentUser : userMap[screenSharer.userId]}
            stream={streamFor(screenSharer)}
            isSelf={screenSharer.userId === selfId}
            peer={snapshot.peers[screenSharer.userId]}
            snapshot={snapshot}
            watcherCount={Math.max(0, members.length - 1)}
            onGrid={() => setMode('grid')}
          />
        ) : showFocus && !hideMembers ? (
          <div className="voice-focus-stage">
            <VoiceTile
              member={focusMember}
              user={focusMember.userId === selfId ? currentUser : userMap[focusMember.userId]}
              peer={snapshot.peers[focusMember.userId]}
              snapshot={snapshot}
              isSelf={focusMember.userId === selfId}
              speaking={isSpeaking(focusMember)}
              variant="focus"
            />
          </div>
        ) : (
          <div
            className={`voice-grid ${members.length === 0 ? 'voice-grid-empty' : ''}`}
            style={members.length ? { gridTemplateColumns: `repeat(${gridColumns(members.length)}, minmax(0, 1fr))` } : undefined}
          >
            {members.length === 0 || hideMembers ? (
              <div className="voice-empty">
                <div className="voice-empty-title">{hideMembers ? 'Members hidden' : 'No one is in this call yet'}</div>
                <div className="voice-empty-sub">
                  {hideMembers
                    ? 'Use the eye button to show participant tiles again.'
                    : 'Join to start talking, turn on your camera, or share your screen.'}
                </div>
              </div>
            ) : (
              members.map((m) => (
                <VoiceTile
                  key={m.userId}
                  member={m}
                  user={m.userId === selfId ? currentUser : userMap[m.userId]}
                  peer={snapshot.peers[m.userId]}
                  snapshot={snapshot}
                  isSelf={m.userId === selfId}
                  speaking={isSpeaking(m)}
                  variant="grid"
                  onClick={() => selectTile(m)}
                  onContextMenu={(e) => {
                    if (!onMemberMenu) return;
                    e.preventDefault();
                    onMemberMenu(m, e);
                  }}
                />
              ))
            )}
          </div>
        )}
      </div>

      {showStage && members.length > 1 && !hideMembers ? (
        <div className="voice-filmstrip voice-filmstrip-stage">
          {members
            .filter((m) => m.userId !== screenSharer.userId)
            .map((m) => (
              <VoiceTile
                key={m.userId}
                member={m}
                user={m.userId === selfId ? currentUser : userMap[m.userId]}
                peer={snapshot.peers[m.userId]}
                snapshot={snapshot}
                isSelf={m.userId === selfId}
                speaking={isSpeaking(m)}
                variant="film"
                onClick={() => selectTile(m)}
              />
            ))}
        </div>
      ) : null}

      {showFocus && members.length > 1 && !hideMembers ? (
        <div className="voice-filmstrip">
          {members.map((m) => (
            <VoiceTile
              key={m.userId}
              member={m}
              user={m.userId === selfId ? currentUser : userMap[m.userId]}
              peer={snapshot.peers[m.userId]}
              snapshot={snapshot}
              isSelf={m.userId === selfId}
              speaking={isSpeaking(m)}
              variant="film"
              onClick={() => setFocusId(m.userId)}
            />
          ))}
        </div>
      ) : null}

      {snapshot.error ? (
        <div className="voice-error-toast" role="alert">
          {snapshot.error}
        </div>
      ) : null}
      {snapshot.screenShareError ? (
        <div className="voice-error-toast" role="alert">
          {snapshot.screenShareError}
        </div>
      ) : null}
      {snapshot.screenShareNote && snapshot.streaming ? (
        <div className="voice-screen-note voice-screen-note-floating" data-testid="voice-screen-note-local" role="status">
          <SpeakerOffIcon size={14} />
          <span>{snapshot.screenShareNote}</span>
        </div>
      ) : null}

      {showControls ? (
        <div className="voice-controls-wrap">
          <VoiceControls
            client={client}
            snapshot={snapshot}
            onDisconnect={onDisconnect}
            canPrioritySpeaker={canPrioritySpeaker}
          />
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// compact strip (DM call UI)
// ---------------------------------------------------------------------------

export function VoiceStrip({
  client,
  currentUser,
  users,
  voiceStates,
  channel,
  guildId,
  channelId,
  className = '',
  onDisconnect,
  onExpand,
  canPrioritySpeaker = false,
}) {
  const snapshot = useVoice(client);
  const userMap = useMemo(() => normalizeUsers(users), [users]);
  const merged = useMemo(() => mergeVoiceStates(voiceStates, snapshot.states), [voiceStates, snapshot.states]);
  const selfId = String((currentUser && (currentUser.id != null ? currentUser.id : currentUser.userId)) || snapshot.userId || '');
  const gid = guildId != null ? String(guildId) : channel && channel.guildId != null ? String(channel.guildId) : snapshot.guildId || snapshot.desiredGuildId || '';
  const cid = channelId != null ? String(channelId) : channel && channel.id != null ? String(channel.id) : snapshot.channelId || snapshot.desiredChannelId || '';

  const members = useMemo(() => {
    let list;
    if (snapshot.joined) {
      list = snapshot.members.map((m) => ({
        ...m,
        selfMute: m.userId === selfId ? snapshot.selfMute : m.selfMute,
        selfDeaf: m.userId === selfId ? snapshot.selfDeaf : m.selfDeaf,
        video: m.userId === selfId ? snapshot.video : m.video,
        streaming: m.userId === selfId ? snapshot.streaming : m.streaming,
        prioritySpeaker: m.userId === selfId ? snapshot.prioritySpeaker : m.prioritySpeaker,
      }));
      if (currentUser && selfId && !list.some((m) => m.userId === selfId)) {
        list.push({
          userId: selfId,
          guildId: gid,
          channelId: cid,
          selfMute: snapshot.selfMute,
          selfDeaf: snapshot.selfDeaf,
          video: snapshot.video,
          streaming: snapshot.streaming,
          prioritySpeaker: snapshot.prioritySpeaker,
        });
      }
    } else {
      list = filterMembers(merged, gid, cid);
    }
    return sortedMembers(list, selfId, userMap);
  }, [snapshot.joined, snapshot.members, snapshot.selfMute, snapshot.selfDeaf, snapshot.video, snapshot.streaming, snapshot.states, merged, gid, cid, selfId, currentUser, userMap]);

  const speakingMap = snapshot.speaking || {};
  const isSpeaking = (m) => (m.selfMute || m.selfDeaf ? false : !!speakingMap[m.userId]);
  const localNote = snapshot.streaming && snapshot.screenShareNote;
  const remoteNoAudio = members.some(
    (m) => m.userId !== selfId && m.streaming && snapshot.peers[m.userId] && !snapshot.peers[m.userId].screenShareAudio
  );

  if (!members.length && !snapshot.joined) return null;

  return (
    <div className={`voice-root voice-strip ${className}`} data-voice-strip data-members={members.length}>
      <VoiceAudioSinks snapshot={snapshot} />
      <div className="voice-strip-tiles">
        {members.map((m) => (
          <VoiceTile
            key={m.userId}
            member={m}
            user={m.userId === selfId ? currentUser : userMap[m.userId]}
            peer={snapshot.peers[m.userId]}
            snapshot={snapshot}
            isSelf={m.userId === selfId}
            speaking={isSpeaking(m)}
            variant="strip"
            onClick={onExpand ? () => onExpand(m.userId) : undefined}
          />
        ))}
      </div>
      <div className="voice-strip-side">
        {localNote || remoteNoAudio ? (
          <div className="voice-strip-note" data-testid="voice-strip-note" role="status">
            <SpeakerOffIcon size={13} />
            <span>Screen share is video only — no system audio</span>
          </div>
        ) : null}
        {snapshot.rttMs != null ? <div className="voice-strip-latency">{snapshot.rttMs} ms</div> : null}
        <VoiceControls
          client={client}
          snapshot={snapshot}
          compact
          onDisconnect={onDisconnect}
          canPrioritySpeaker={canPrioritySpeaker}
        />
      </div>
      {snapshot.screenShareError ? (
        <div className="voice-error-toast voice-error-toast-inline" role="alert">
          {snapshot.screenShareError}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// "Voice Connected" sidebar panel
// ---------------------------------------------------------------------------

export function VoiceConnectedPanel({ client, channel, onDisconnect, className = '', showMembers = true }) {
  const snapshot = useVoice(client);
  const name = (channel && channel.name) || 'Voice';
  const connected = snapshot.joined || snapshot.connectionStatus === 'reconnecting';
  const memberCount = snapshot.members ? snapshot.members.length : 0;
  const disconnect = () => {
    try {
      client && client.leave && client.leave();
    } catch {
      /* ignore */
    }
    if (onDisconnect) onDisconnect();
  };
  return (
    <div
      className={`voice-root voice-connected-panel ${connected ? 'voice-connected-live' : ''} ${className}`}
      data-voice-connected-panel
    >
      <div className="voice-connected-copy">
        <div className="voice-connected-status">
          <SignalIcon size={14} />
          <span>{snapshot.connectionStatus === 'reconnecting' ? 'Voice Reconnecting' : connected ? 'Voice Connected' : 'Voice'}</span>
        </div>
        <div className="voice-connected-channel" title={name}>
          {name}
          {showMembers && memberCount ? <span className="voice-connected-members"> · {memberCount}</span> : null}
        </div>
        <div className="voice-connected-meta">
          {snapshot.rttMs != null ? `${snapshot.rttMs} ms · ` : ''}
          {snapshot.connectionStatus === 'reconnecting' ? 'Reconnecting…' : 'Region: Automatic'}
        </div>
      </div>
      <button
        type="button"
        className="voice-connected-disconnect"
        data-testid="voice-connected-disconnect"
        title="Disconnect"
        aria-label="Disconnect from voice"
        onClick={disconnect}
      >
        <PhoneOffIcon size={18} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// device settings (optional; mount inside user settings "Voice & Video")
// ---------------------------------------------------------------------------

export function VoiceDeviceSettings({ client, className = '' }) {
  const {
    snapshot,
    devices,
    audioInputId,
    audioOutputId,
    videoInputId,
    canSelectOutput,
    processing,
    refreshDevices,
    setAudioInput,
    setAudioOutput,
    setVideoInput,
    setProcessing,
  } = useVoiceDevices(client);
  const [capturing, setCapturing] = useState(false);
  const fileRef = useRef(null);
  const [micState, setMicState] = useState('idle'); // idle | recording | recorded
  const [micUrl, setMicUrl] = useState('');
  const [testError, setTestError] = useState('');
  const [speakerBusy, setSpeakerBusy] = useState(false);
  const micRecorderRef = useRef(null);
  const micStreamRef = useRef(null);
  const micChunksRef = useRef([]);
  const micTimerRef = useRef(null);

  function stopMicTracks() {
    if (micTimerRef.current) {
      clearTimeout(micTimerRef.current);
      micTimerRef.current = null;
    }
    if (micStreamRef.current) {
      try {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
      } catch {
        /* ignore */
      }
      micStreamRef.current = null;
    }
  }

  useEffect(
    () => () => {
      try {
        if (micRecorderRef.current && micRecorderRef.current.state !== 'inactive') {
          micRecorderRef.current.onstop = null;
          micRecorderRef.current.stop();
        }
      } catch {
        /* ignore */
      }
      stopMicTracks();
      if (micUrl) URL.revokeObjectURL(micUrl);
    },
    // only on unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  function stopMicTest() {
    if (micTimerRef.current) {
      clearTimeout(micTimerRef.current);
      micTimerRef.current = null;
    }
    const rec = micRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    } else {
      stopMicTracks();
      setMicState('idle');
    }
  }

  async function startMicTest() {
    setTestError('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setTestError('Microphone access is not available in this browser.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setTestError('Recording is not supported in this browser.');
      return;
    }
    try {
      stopMicTest();
      stopMicTracks();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioInputId ? { deviceId: { exact: audioInputId } } : true,
      });
      micStreamRef.current = stream;
      micChunksRef.current = [];
      const rec = new MediaRecorder(stream);
      micRecorderRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size) micChunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(micChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        micChunksRef.current = [];
        const url = URL.createObjectURL(blob);
        setMicUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        setMicState('recorded');
        stopMicTracks();
      };
      setMicState('recording');
      rec.start();
      // Cap the test clip so nobody records forever by accident.
      micTimerRef.current = setTimeout(() => stopMicTest(), 10000);
    } catch (err) {
      stopMicTracks();
      setMicState('idle');
      setTestError(
        err && err.name === 'NotAllowedError'
          ? 'Microphone permission was blocked.'
          : 'Could not start the microphone test.'
      );
    }
  }

  async function playSpeakerTest() {
    if (speakerBusy) return;
    setTestError('');
    setSpeakerBusy(true);
    const sampleRate = 44100;
    const duration = 0.7;
    const freq = 440;
    const samples = Math.floor(sampleRate * duration);
    const buffer = new ArrayBuffer(44 + samples * 2);
    const view = new DataView(buffer);
    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + samples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, samples * 2, true);
    for (let i = 0; i < samples; i += 1) {
      const fade = Math.min(1, i / 1200, (samples - i) / 1200);
      const s = Math.sin((2 * Math.PI * freq * i) / sampleRate) * 0.28 * fade;
      view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true);
    }
    const url = URL.createObjectURL(new Blob([view], { type: 'audio/wav' }));
    try {
      const audio = new Audio(url);
      if (canSelectOutput && audioOutputId && typeof audio.setSinkId === 'function') {
        try {
          await audio.setSinkId(audioOutputId);
        } catch {
          /* fall back to the default output */
        }
      }
      const done = () => {
        URL.revokeObjectURL(url);
        setSpeakerBusy(false);
      };
      audio.onended = done;
      audio.onerror = done;
      await audio.play();
    } catch {
      URL.revokeObjectURL(url);
      setSpeakerBusy(false);
      setTestError('Could not play the test tone. Check your speakers.');
    }
  }

  useEffect(() => {
    if (!capturing) return undefined;
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const key = e.key === ' ' ? 'Space' : e.key;
      if (key === 'Escape') {
        setCapturing(false);
        return;
      }
      client?.setPttKey?.(key);
      setCapturing(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturing, client]);

  const bg = snapshot.videoBackground || { mode: 'none', image: '' };
  const screenPreset =
    (snapshot.screenQuality && snapshot.screenQuality.width >= 3840)
      ? '4k'
      : snapshot.screenQuality && snapshot.screenQuality.width >= 1920 && snapshot.screenQuality.frameRate >= 50
        ? '1080p60'
        : '720p30';

  const renderSelect = (value, list, onChange, emptyLabel) => (
    <select className="voice-select" value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {list.map((d) => (
        <option key={d.deviceId || d.label} value={d.deviceId}>
          {d.label}
        </option>
      ))}
    </select>
  );

  return (
    <div className={`voice-root voice-device-settings ${className}`} data-voice-device-settings>
      <div className="voice-device-row">
        <label className="voice-field">
          <span className="voice-field-label">
            <MicIcon size={16} /> Microphone
          </span>
          {renderSelect(audioInputId, devices.audioinput || [], (v) => setAudioInput(v || undefined), 'Default microphone')}
        </label>
        <label className="voice-field">
          <span className="voice-field-label">
            <HeadphonesIcon size={16} /> Speakers
          </span>
          {renderSelect(audioOutputId, devices.audiooutput || [], (v) => setAudioOutput(v || undefined), 'Default speakers')}
        </label>
        <label className="voice-field">
          <span className="voice-field-label">
            <CameraIcon size={16} /> Camera
          </span>
          {renderSelect(videoInputId, devices.videoinput || [], (v) => setVideoInput(v || undefined), 'Default camera')}
        </label>
      </div>
      <div className="voice-test-row">
        <div className="voice-test-card">
          <div className="voice-test-title">
            <MicIcon size={15} /> Test microphone
          </div>
          <div className="voice-test-actions">
            {micState === 'recording' ? (
              <button type="button" className="voice-secondary-btn recording" data-testid="mic-test-stop" onClick={stopMicTest}>
                Stop recording…
              </button>
            ) : (
              <button type="button" className="voice-secondary-btn" data-testid="mic-test-start" onClick={startMicTest}>
                {micState === 'recorded' ? 'Record again' : 'Record test'}
              </button>
            )}
            {micState === 'recording' ? <span className="voice-test-live" role="status">Recording…</span> : null}
          </div>
          {micState === 'recorded' && micUrl ? (
            <audio
              className="voice-test-playback"
              data-testid="mic-test-playback"
              src={micUrl}
              controls
              aria-label="Microphone test recording"
            />
          ) : (
            <div className="voice-device-hint">Record a short clip and play it back to check your mic.</div>
          )}
        </div>
        <div className="voice-test-card">
          <div className="voice-test-title">
            <HeadphonesIcon size={15} /> Test speakers
          </div>
          <div className="voice-test-actions">
            <button
              type="button"
              className="voice-secondary-btn"
              data-testid="speaker-test"
              disabled={speakerBusy}
              onClick={playSpeakerTest}
            >
              {speakerBusy ? 'Playing…' : 'Play test tone'}
            </button>
          </div>
          <div className="voice-device-hint">Plays a short tone through the selected speakers.</div>
        </div>
      </div>
      {testError ? (
        <div className="voice-device-hint voice-test-error" role="alert" data-testid="voice-test-error">
          {testError}
        </div>
      ) : null}
      {!canSelectOutput ? (
        <div className="voice-device-hint">Output device selection (setSinkId) is not supported by this browser.</div>
      ) : null}
      <div className="voice-device-toggles">
        {[
          ['echoCancellation', 'Echo cancellation'],
          ['noiseSuppression', 'Noise suppression'],
          ['autoGainControl', 'Auto gain control'],
        ].map(([key, label]) => (
          <label key={key} className="voice-check">
            <input
              type="checkbox"
              checked={!!processing[key]}
              onChange={(e) => setProcessing({ [key]: e.target.checked })}
            />
            <span>{label}</span>
          </label>
        ))}
        <button type="button" className="voice-secondary-btn" onClick={() => refreshDevices()}>
          Refresh devices
        </button>
      </div>

      <div className="voice-settings-grid">
        <label className="voice-field">
          <span>Input mode</span>
          <select
            className="voice-select"
            data-testid="voice-input-mode"
            value={snapshot.inputMode || 'activity'}
            onChange={(e) => client?.setInputMode?.(e.target.value)}
          >
            <option value="activity">Voice Activity</option>
            <option value="ptt">Push to Talk</option>
          </select>
        </label>
        <label className="voice-field voice-field-range">
          <span>Voice sensitivity — {snapshot.sensitivity ?? 50}</span>
          <input
            type="range"
            min="0"
            max="100"
            value={snapshot.sensitivity ?? 50}
            data-testid="voice-sensitivity"
            onChange={(e) => client?.setSensitivity?.(Number(e.target.value))}
          />
        </label>
        <label className="voice-field">
          <span>Audio bitrate</span>
          <select
            className="voice-select"
            data-testid="voice-bitrate"
            aria-label="Voice audio bitrate"
            value={snapshot.audioBitrate ? String(Math.round(snapshot.audioBitrate / 1000)) : '0'}
            onChange={(e) => client?.setAudioBitrate?.(Number(e.target.value))}
          >
            <option value="0">Automatic</option>
            <option value="64">64 kbps</option>
            <option value="96">96 kbps</option>
            <option value="128">128 kbps</option>
            <option value="256">256 kbps</option>
          </select>
        </label>
        <div className="voice-field">
          <span>Push-to-talk keybind</span>
          <button
            type="button"
            className={`voice-secondary-btn ${capturing ? 'recording' : ''}`}
            data-testid="voice-ptt-keybind"
            onClick={() => setCapturing((v) => !v)}
          >
            {capturing ? 'Press a key…' : snapshot.pttKey || 'Space'}
          </button>
        </div>
      </div>

      <div className="voice-settings-subhead">Camera and video</div>
      <div className="voice-camera-row">
        <div className="voice-camera-preview">
          {snapshot.previewStream ? (
            <VideoSurface stream={snapshot.previewStream} muted mirror className="voice-camera-preview-video" />
          ) : snapshot.joined && snapshot.localVideoStream ? (
            <VideoSurface stream={snapshot.localVideoStream} muted mirror className="voice-camera-preview-video" />
          ) : (
            <div className="voice-camera-placeholder">Camera preview is off</div>
          )}
        </div>
        <div className="voice-camera-controls">
          <div className="voice-device-toggles">
            {snapshot.previewStream ? (
              <button type="button" className="voice-secondary-btn" data-testid="voice-camera-preview-stop" onClick={() => client?.stopPreview?.()}>
                Stop preview
              </button>
            ) : (
              <button type="button" className="voice-secondary-btn" data-testid="voice-camera-preview" onClick={() => client?.startPreview?.()}>
                Test camera
              </button>
            )}
          </div>
          <label className="voice-field">
            <span>Camera quality</span>
            <select
              className="voice-select"
              data-testid="voice-camera-quality"
              value={snapshot.camQuality || '720'}
              onChange={(e) => client?.setVideoQuality?.(e.target.value)}
            >
              <option value="720">720p</option>
              <option value="1080">1080p</option>
            </select>
          </label>
          <label className="voice-field">
            <span>Video background</span>
            <select
              className="voice-select"
              data-testid="voice-video-background"
              value={bg.mode || 'none'}
              onChange={(e) => {
                const mode = e.target.value;
                if (mode === 'image' && !bg.image) {
                  if (fileRef.current) fileRef.current.click();
                  return;
                }
                client?.setVideoBackground?.(mode, bg.image || '');
              }}
            >
              <option value="none">None</option>
              <option value="blur">Blur</option>
              <option value="image">Custom image</option>
            </select>
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files && e.target.files[0];
              if (file) {
                const url = URL.createObjectURL(file);
                client?.setVideoBackground?.('image', url);
              }
              e.target.value = '';
            }}
          />
          {bg.mode === 'image' && bg.image ? (
            <button type="button" className="voice-secondary-btn" onClick={() => fileRef.current && fileRef.current.click()}>
              Change image
            </button>
          ) : null}
        </div>
      </div>

      <div className="voice-settings-subhead">Screen share</div>
      <label className="voice-field">
        <span>Stream quality</span>
        <select
          className="voice-select"
          data-testid="voice-screen-quality"
          value={screenPreset}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '4k') client?.setScreenQuality?.({ width: 3840, height: 2160, frameRate: 30 });
            else if (v === '1080p60') client?.setScreenQuality?.({ width: 1920, height: 1080, frameRate: 60 });
            else client?.setScreenQuality?.({ width: 1280, height: 720, frameRate: 30 });
          }}
        >
          <option value="720p30">720p · 30 fps</option>
          <option value="1080p60">1080p · 60 fps</option>
          <option value="4k">4K · 30 fps</option>
        </select>
      </label>
    </div>
  );
}

export default VoiceCallView;

/** Standalone "Video Background" user-settings section (all backgrounds are free). */
export function VideoBackgroundSettings({ client, className = '' }) {
  const snapshot = useVoice(client);
  const fileRef = useRef(null);
  const bg = snapshot.videoBackground || { mode: 'none', image: '' };

  function pickImage(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    client?.setVideoBackground?.('image', url);
  }

  return (
    <div className={`voice-root voice-device-settings video-background-settings ${className}`} data-testid="video-background-settings">
      <p className="settings-muted">
        Blur or replace your camera background in calls. Every background is free — nothing to unlock.
      </p>
      <div className="voice-camera-row">
        <div className="voice-camera-preview">
          {snapshot.previewStream ? (
            <VideoSurface stream={snapshot.previewStream} muted mirror className="voice-camera-preview-video" />
          ) : snapshot.joined && snapshot.localVideoStream ? (
            <VideoSurface stream={snapshot.localVideoStream} muted mirror className="voice-camera-preview-video" />
          ) : (
            <div className="voice-camera-placeholder">Camera preview is off</div>
          )}
        </div>
        <div className="voice-camera-controls">
          <div className="voice-device-toggles">
            {snapshot.previewStream ? (
              <button
                type="button"
                className="voice-secondary-btn"
                data-testid="video-bg-preview-stop"
                onClick={() => client?.stopPreview?.()}
              >
                Stop preview
              </button>
            ) : (
              <button
                type="button"
                className="voice-secondary-btn"
                data-testid="video-bg-preview"
                onClick={() => client?.startPreview?.()}
              >
                Preview camera
              </button>
            )}
          </div>
          <label className="voice-field">
            <span>Background</span>
            <select
              className="voice-select"
              data-testid="video-bg-mode"
              value={bg.mode || 'none'}
              onChange={(e) => {
                const mode = e.target.value;
                if (mode === 'image' && !bg.image) {
                  if (fileRef.current) fileRef.current.click();
                  return;
                }
                client?.setVideoBackground?.(mode, bg.image || '');
              }}
            >
              <option value="none">None</option>
              <option value="blur">Blur</option>
              <option value="image">Custom image</option>
            </select>
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            aria-label="Upload background image"
            onChange={(e) => {
              pickImage(e.target.files && e.target.files[0]);
              e.target.value = '';
            }}
          />
          <div className="voice-device-toggles">
            <button
              type="button"
              className="voice-secondary-btn"
              onClick={() => fileRef.current && fileRef.current.click()}
            >
              {bg.mode === 'image' && bg.image ? 'Change image' : 'Choose image'}
            </button>
            {bg.mode === 'image' && bg.image ? (
              <button
                type="button"
                className="voice-secondary-btn"
                onClick={() => client?.setVideoBackground?.('none', '')}
              >
                Remove background
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
