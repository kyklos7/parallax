import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVoice } from './useVoice.js';
import {
  VoiceTile,
  VoiceAvatar,
  VoiceAudioSinks,
  VoiceControls,
  MicOffIcon,
  PhoneOffIcon,
  HandIcon,
  PipIcon,
  ScreenIcon,
  FullscreenIcon,
  EyeIcon,
  HeadphonesOffIcon,
  formatDuration,
} from './voice-ui.jsx';
import { VolumeIcon } from '../icons.jsx';
import { playSound } from '../lib/sounds.js';
import { mediaUrl } from '../api.js';

function nameOf(user, uid) {
  if (user) return user.displayName || user.username || uid;
  return uid ? `User ${String(uid).slice(-4)}` : 'Unknown';
}

function normalizeUsers(users) {
  if (!users) return {};
  if (Array.isArray(users)) {
    const out = {};
    for (const u of users) if (u && (u.id != null || u.userId != null)) out[String(u.id || u.userId)] = u;
    return out;
  }
  return users;
}

function normalizeStates(states) {
  if (!states) return {};
  if (Array.isArray(states)) {
    const out = {};
    for (const s of states) if (s && s.userId != null) out[String(s.userId)] = s;
    return out;
  }
  return states;
}

// ---------------------------------------------------------------------------
// Voice channel status line (editable by members in the call or channel mods)
// ---------------------------------------------------------------------------
export function VoiceStatusLine({ channel, canEdit = false, onSave, onToast }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(channel?.status || '');
  useEffect(() => {
    setValue(channel?.status || '');
  }, [channel?.id, channel?.status]);

  const status = channel?.status || '';
  if (!canEdit && !status) return null;
  return (
    <div className="voice-status-line" data-testid="voice-status-line">
      {editing ? (
        <form
          className="voice-status-form"
          onSubmit={(e) => {
            e.preventDefault();
            const next = value.trim();
            Promise.resolve(onSave?.(next || null))
              .then(() => setEditing(false))
              .catch((err) => {
                onToast?.(err?.message || 'Could not update the status');
                setEditing(false);
              });
          }}
        >
          <input
            autoFocus
            maxLength={200}
            value={value}
            aria-label="Voice channel status"
            placeholder="What's happening in this call?"
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setEditing(false);
                setValue(status);
              }
            }}
          />
          <button type="submit" className="btn btn-primary btn-small">
            Save
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => {
              setEditing(false);
              setValue(status);
            }}
          >
            Cancel
          </button>
        </form>
      ) : (
        <>
          <span className="voice-status-text" title={status}>
            {status || 'No status set'}
          </span>
          {canEdit ? (
            <button
              type="button"
              className="voice-status-edit"
              aria-label="Edit voice channel status"
              title="Edit status"
              onClick={() => setEditing(true)}
            >
              Edit
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stage view (audience / speakers / raise hand / request queue)
// ---------------------------------------------------------------------------
export function StageView({
  client,
  currentUser,
  users,
  voiceStates,
  channel,
  guildId,
  stage,
  canRequest = true,
  canModerate = false,
  onRequest,
  onCancelRequest,
  onApprove,
  onDeny,
  onPromote,
  onDemote,
  onDisconnect,
  onMemberMenu,
  headerExtra,
  canPrioritySpeaker = false,
  hideNames = false,
  onOpenSettings,
}) {
  const snapshot = useVoice(client);
  const userMap = useMemo(() => normalizeUsers(users), [users]);
  const selfId = String((currentUser && currentUser.id) || snapshot.userId || '');
  const cid = String(channel?.id || snapshot.channelId || '');
  const gid = String(guildId || channel?.guildId || snapshot.guildId || '');
  const merged = useMemo(() => {
    const out = { ...normalizeStates(voiceStates), ...(snapshot.states || {}) };
    return out;
  }, [voiceStates, snapshot.states]);

  const st = stage || snapshot.stage || { speakers: [], requests: [], audienceCount: 0 };
  const inChannel = useMemo(
    () =>
      Object.values(merged).filter(
        (s) => s && s.channelId && String(s.channelId) === cid && (!gid || !s.guildId || String(s.guildId) === gid)
      ),
    [merged, cid, gid]
  );
  const speakerIds = new Set((st.speakers || []).map(String));
  const speakers = inChannel.filter((s) => speakerIds.has(String(s.userId)) || s.suppress === false);
  const audience = inChannel.filter((s) => s.suppress !== false && !speakerIds.has(String(s.userId)));
  const requests = st.requests || [];
  const isSelfSpeaker = speakerIds.has(selfId);
  const isSelfInStage = inChannel.some((s) => String(s.userId) === selfId);
  const selfRequested = requests.some((r) => String(r.userId) === selfId);
  const speakingMap = snapshot.speaking || {};

  const memberFor = (uid) => merged[String(uid)] || { userId: String(uid), selfMute: false, selfDeaf: false };
  const isSpeaking = (m) => !(m.selfMute || m.selfDeaf || m.serverMute || m.serverDeaf) && !!speakingMap[String(m.userId)];
  const userName = (uid) => (hideNames ? (uid === selfId ? 'You' : 'Hidden') : nameOf(uid === selfId ? currentUser : userMap[String(uid)], String(uid)));

  const [live, setLive] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setLive((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  void live;

  return (
    <div className="voice-root stage-root" data-stage-view data-stage-channel={cid}>
      <VoiceAudioSinks snapshot={snapshot} />
      <div className="stage-head">
        <div className="stage-head-left">
          <span className="stage-kicker">Stage Channel</span>
          <h2 className="stage-title">{channel?.name || 'Stage'}</h2>
          <span className="stage-meta">
            {speakers.length} speaker{speakers.length === 1 ? '' : 's'} · {st.audienceCount != null ? st.audienceCount : audience.length} listening
            {snapshot.startedAt ? ` · ${formatDuration(Date.now() - snapshot.startedAt)}` : ''}
          </span>
        </div>
        <div className="stage-head-actions">
          {headerExtra}
          {!isSelfInStage || !snapshot.joined ? (
            <button
              type="button"
              className="btn btn-primary btn-small"
              data-testid="stage-join"
              onClick={() => client?.join?.(guildId || null, cid)}
            >
              Join Audience
            </button>
          ) : null}
          {snapshot.joined && (isSelfInStage || snapshot.channelId === cid) ? (
            <button
              type="button"
              className="btn btn-ghost btn-small stage-leave"
              data-testid="stage-leave"
              onClick={() => {
                client?.leave?.();
                onDisconnect?.();
              }}
            >
              Leave Stage
            </button>
          ) : null}
        </div>
      </div>

      {snapshot.connectionStatus === 'reconnecting' ? (
        <div className="voice-status-pill voice-status-reconnecting">Reconnecting…</div>
      ) : null}

      <div className="stage-speakers">
        {speakers.length ? (
          speakers.map((m) => (
            <VoiceTile
              key={m.userId}
              member={m}
              user={String(m.userId) === selfId ? currentUser : userMap[String(m.userId)]}
              peer={snapshot.peers[String(m.userId)]}
              snapshot={snapshot}
              isSelf={String(m.userId) === selfId}
              speaking={isSpeaking(m)}
              variant="grid"
              hideNames={hideNames}
              onContextMenu={
                onMemberMenu
                  ? (e) => {
                      e.preventDefault();
                      onMemberMenu(m, e);
                    }
                  : undefined
              }
            />
          ))
        ) : (
          <div className="stage-empty">
            <div className="stage-empty-title">No speakers on stage yet</div>
            <div className="stage-empty-sub">
              {canModerate ? 'Invite an audience member to speak, or approve a raised hand.' : 'Raise your hand to ask to speak.'}
            </div>
          </div>
        )}
      </div>

      {requests.length ? (
        <div className="stage-requests" data-testid="stage-requests">
          <div className="stage-section-label">Requests to speak — {requests.length}</div>
          {requests.map((r) => (
            <div className="stage-request-row" key={r.userId}>
              <VoiceAvatar user={userMap[String(r.userId)]} userId={r.userId} size={28} />
              <span className="stage-request-name">{userName(r.userId)}</span>
              {String(r.userId) === selfId ? <span className="stage-request-self">You</span> : null}
              {canModerate ? (
                <span className="stage-request-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-small"
                    onClick={() => onApprove && onApprove(r.userId)}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => onDeny && onDeny(r.userId)}
                  >
                    Deny
                  </button>
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="stage-audience">
        <div className="stage-section-label">Audience — {audience.length}</div>
        <div className="stage-audience-grid">
          {audience.map((m) => {
            const uid = String(m.userId);
            const u = uid === selfId ? currentUser : userMap[uid];
            return (
              <div
                className="stage-audience-row"
                key={uid}
                onContextMenu={
                  onMemberMenu
                    ? (e) => {
                        e.preventDefault();
                        onMemberMenu(m, e);
                      }
                    : undefined
                }
              >
                <VoiceAvatar user={u} userId={uid} size={32} />
                <span className="stage-audience-name">{userName(uid)}{uid === selfId ? ' (You)' : ''}</span>
                {m.selfMute || m.serverMute ? <MicOffIcon size={14} /> : null}
                {m.selfDeaf || m.serverDeaf ? <HeadphonesOffIcon size={14} /> : null}
                {canModerate && uid !== selfId ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => onPromote && onPromote(uid)}
                    title="Invite to speak"
                  >
                    Invite
                  </button>
                ) : null}
              </div>
            );
          })}
          {!audience.length ? <div className="stage-audience-empty">Nobody in the audience yet.</div> : null}
        </div>
      </div>

      {snapshot.joined && snapshot.channelId === cid ? (
        <div className="stage-controls">
          {!isSelfSpeaker ? (
            <button
              type="button"
              className={`btn ${selfRequested ? 'btn-ghost' : 'btn-primary'} stage-hand-btn`}
              data-testid="stage-raise-hand"
              disabled={!canRequest && !selfRequested}
              onClick={() => (selfRequested ? onCancelRequest && onCancelRequest() : onRequest && onRequest())}
            >
              <HandIcon size={16} />
              {selfRequested ? 'Lower hand' : 'Raise Hand'}
            </button>
          ) : canModerate ? (
            <button type="button" className="btn btn-ghost stage-hand-btn" onClick={() => onDemote && onDemote(selfId)}>
              Move me to audience
            </button>
          ) : null}
          <VoiceControls
            client={client}
            snapshot={snapshot}
            compact
            onDisconnect={onDisconnect}
            canPrioritySpeaker={canPrioritySpeaker}
            onOpenSettings={onOpenSettings}
          />
        </div>
      ) : null}

      {snapshot.error ? (
        <div className="voice-error-toast" role="alert">
          {snapshot.error}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Watch Together activity panel
// ---------------------------------------------------------------------------
function parseYouTube(url) {
  const m = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,20})/i.exec(url || '');
  return m ? m[1] : null;
}

function activityPosition(activity) {
  if (!activity) return 0;
  let pos = Number(activity.positionMs) || 0;
  if (activity.playing) {
    const base = Number(activity.updatedAt || activity.startedAt || 0);
    if (base) pos += Math.max(0, Date.now() - base);
  }
  return Math.max(0, pos);
}

export function WatchTogetherPanel({
  activity,
  channelId,
  client,
  userId,
  canStart = true,
  canModerate = false,
  onToast,
  onClose,
  className = '',
}) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const videoRef = useRef(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => (n + 1) % 100000), 1000);
    return () => clearInterval(t);
  }, []);
  void tick;

  const active = activity && activity.url;
  const isHost = active && String(activity.hostId) === String(userId);
  const canControl = isHost || canModerate;
  const pos = activityPosition(activity);
  const ytId = active ? parseYouTube(activity.url) : null;
  const ytStartRef = useRef({ key: '', sec: 0 });
  const ytKey = active ? `${activity.url}|${activity.updatedAt || 0}|${activity.playing ? 1 : 0}` : '';
  if (active && ytId && ytStartRef.current.key !== ytKey) {
    ytStartRef.current = { key: ytKey, sec: Math.floor(pos / 1000) };
  }

  useEffect(() => {
    if (!active || ytId) return;
    const el = videoRef.current;
    if (!el) return;
    try {
      const target = pos / 1000;
      if (Math.abs((el.currentTime || 0) - target) > 1.5) el.currentTime = target;
      if (activity.playing && el.paused) el.play().catch(() => {});
      if (!activity.playing && !el.paused) el.pause();
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, activity && activity.updatedAt, activity && activity.playing, ytId]);

  async function start(e) {
    e?.preventDefault?.();
    const v = url.trim();
    if (!v) return;
    if (!/^https?:\/\//i.test(v)) {
      onToast && onToast('Enter a full http(s) video link.');
      return;
    }
    setBusy(true);
    try {
      client?.startActivity?.(v, { positionMs: 0, playing: true });
      setUrl('');
    } finally {
      setBusy(false);
    }
  }

  function send(patch) {
    if (!canControl) return;
    client?.updateActivity?.({ ...patch, positionMs: patch.positionMs != null ? patch.positionMs : pos + 1000 });
  }

  function popOut() {
    if (!active) return;
    const embed = ytId
      ? `https://www.youtube.com/embed/${ytId}?autoplay=1&start=${Math.floor(pos / 1000)}`
      : activity.url;
    try {
      window.open(embed, 'parallax-activity', 'popup=yes,width=960,height=600');
    } catch {
      onToast && onToast('Pop-out was blocked by the browser.');
    }
  }

  return (
    <div className={`voice-root watch-together ${className}`} data-testid="watch-together">
      <div className="watch-head">
        <span className="watch-title">
          <ScreenIcon size={16} /> Watch Together
        </span>
        <div className="watch-head-actions">
          {active ? (
            <button type="button" className="voice-icon-btn" title="Pop out" aria-label="Pop out" onClick={popOut}>
              <PipIcon size={16} />
            </button>
          ) : null}
          {onClose ? (
            <button type="button" className="voice-icon-btn" title="Close" aria-label="Close activity" onClick={onClose}>
              ×
            </button>
          ) : null}
        </div>
      </div>

      {!active ? (
        canStart ? (
          <form className="watch-start" onSubmit={start}>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste a YouTube or video URL"
              aria-label="Watch Together video URL"
            />
            <button type="submit" className="btn btn-primary btn-small" disabled={busy || !url.trim()}>
              Start
            </button>
            <div className="watch-hint">Everyone in the call can watch along. Only you control playback.</div>
          </form>
        ) : (
          <div className="watch-empty">No activity running. Someone in the call can start Watch Together.</div>
        )
      ) : (
        <>
          <div className="watch-stage">
            {ytId ? (
              <iframe
                key={ytKey}
                title="Watch Together"
                src={`https://www.youtube.com/embed/${ytId}?autoplay=${activity.playing ? 1 : 0}&start=${ytStartRef.current.sec}&rel=0`}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
              />
            ) : (
              <video
                key={activity.url}
                ref={videoRef}
                src={mediaUrl(activity.url)}
                controls={canControl}
                playsInline
                onPlay={(e) => {
                  if (canControl && !activity.playing) send({ playing: true, positionMs: Math.round(e.currentTarget.currentTime * 1000) });
                }}
                onPause={(e) => {
                  if (canControl && activity.playing) send({ playing: false, positionMs: Math.round(e.currentTarget.currentTime * 1000) });
                }}
              />
            )}
          </div>
          <div className="watch-meta">
            <span className="watch-pos">{formatDuration(pos)}</span>
            <span className="watch-state">{activity.playing ? 'Playing' : 'Paused'}</span>
            <span className="watch-host">
              {isHost ? 'You are hosting' : 'Host controls playback'}
            </span>
          </div>
          {canControl ? (
            <div className="watch-controls">
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => send({ playing: !activity.playing, positionMs: pos })}
              >
                {activity.playing ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => send({ positionMs: Math.max(0, pos - 10000), playing: activity.playing })}
              >
                −10s
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => send({ positionMs: pos + 10000, playing: activity.playing })}
              >
                +10s
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => {
                  try { videoRef.current && (videoRef.current.currentTime = pos / 1000); } catch { /* ignore */ }
                }}
              >
                Sync
              </button>
              <button type="button" className="btn btn-ghost btn-small btn-danger" onClick={() => client?.stopActivity?.()}>
                Stop
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Text-in-voice chat panel
// ---------------------------------------------------------------------------
export function VoiceTextPanel({ channel, messages, user, onSend, onToast, onClose, className = '', mentionRequest, onMentionHandled }) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef(null);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages && messages.length]);

  useEffect(() => {
    if (!mentionRequest) return;
    setDraft((prev) => `<@${mentionRequest.userId}> ${prev}`);
    onMentionHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mentionRequest]);

  async function submit(e) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await onSend?.(text);
      setDraft('');
    } catch (err) {
      onToast?.(err?.message || 'Could not send that message');
    } finally {
      setSending(false);
    }
  }

  return (
    <aside className={`voice-root voice-text-panel ${className}`} data-testid="voice-text-panel" aria-label="Text chat">
      <div className="voice-text-head">
        <span>Text Chat · #{channel?.name || 'voice'}</span>
        {onClose ? (
          <button type="button" className="voice-icon-btn" aria-label="Close text chat" onClick={onClose}>
            ×
          </button>
        ) : null}
      </div>
      <div className="voice-text-list" ref={listRef}>
        {(!messages || !messages.length) ? (
          <div className="voice-text-empty">No messages yet — say something.</div>
        ) : (
          messages
            .filter((m) => m && (m.type === 0 || m.type == null) && m.author)
            .map((m) => (
              <div className="voice-text-msg" key={m.id} data-message-id={m.id}>
                <span className="voice-text-author" style={{ color: m.author.id === user?.id ? '#b9bbbe' : undefined }}>
                  {m.author.displayName || m.author.username}
                </span>
                <span className="voice-text-body">{m.content}</span>
              </div>
            ))
        )}
      </div>
      <form className="voice-text-composer" onSubmit={submit}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Message #${channel?.name || 'voice'}`}
          aria-label="Message voice channel"
          maxLength={2000}
        />
        <button type="submit" className="btn btn-primary btn-small" disabled={sending || !draft.trim()}>
          Send
        </button>
      </form>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Incoming DM call ring modal
// ---------------------------------------------------------------------------
export function IncomingCallModal({ caller, channel, onAccept, onDecline, timeoutMs = 35000 }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const tick = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(tick);
  }, []);
  useEffect(() => {
    let cancelled = false;
    const ring = () => {
      if (cancelled) return;
      playSound('ring');
    };
    ring();
    const t = setInterval(ring, 2200);
    const to = setTimeout(() => {
      if (!cancelled) onDecline && onDecline('missed');
    }, timeoutMs);
    return () => {
      cancelled = true;
      clearInterval(t);
      clearTimeout(to);
    };
  }, [onDecline, timeoutMs]);
  const name = caller ? caller.displayName || caller.username : 'Someone';
  return (
    <div className="modal-overlay incoming-call-overlay" role="presentation">
      <div className="incoming-call-modal" role="alertdialog" aria-modal="true" aria-label="Incoming call" data-testid="incoming-call">
        <div className="incoming-call-pulse">
          <VoiceAvatar user={caller} userId={caller?.id} size={84} />
        </div>
        <div className="incoming-call-kicker">Incoming call</div>
        <div className="incoming-call-name">{name}</div>
        <div className="incoming-call-sub">
          {channel?.type === 3 ? 'Group call' : 'Voice call'}
          {channel?.name ? ` · ${channel.name}` : ''} · {seconds}s
        </div>
        <div className="incoming-call-actions">
          <button type="button" className="incoming-call-btn decline" onClick={() => onDecline && onDecline('declined')}>
            <PhoneOffIcon size={20} /> Decline
          </button>
          <button type="button" className="incoming-call-btn accept" onClick={() => onAccept && onAccept()}>
            <VolumeIcon size={20} /> Accept
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Per-user voice context menu helper (used by AppShell)
// ---------------------------------------------------------------------------
export function voiceMemberMenuItems({
  member,
  snapshot,
  currentUser,
  canMute = false,
  canDeafen = false,
  canMove = false,
  canDisconnect = false,
  canStageModerate = false,
  onServerMute,
  onServerDeafen,
  onMove,
  onDisconnect,
  onVolume,
  onLocalMute,
  onPromote,
  onDemote,
}) {
  const uid = String(member.userId);
  const self = currentUser && String(currentUser.id) === uid;
  const localMuted = !!(snapshot.localMuted && snapshot.localMuted[uid]);
  const localVol = snapshot.localVolumes && snapshot.localVolumes[uid] != null ? snapshot.localVolumes[uid] : 100;
  const items = [];
  if (!self) {
    items.push({
      kind: 'volume',
      label: 'User Volume',
      value: localVol,
      onChange: (v) => onVolume && onVolume(uid, v),
    });
    items.push({
      label: localMuted ? 'Unmute User Locally' : 'Mute User Locally',
      onClick: () => onLocalMute && onLocalMute(uid, !localMuted),
    });
    items.push({ divider: true });
  }
  if (!self && canMute) {
    items.push({
      label: member.serverMute ? 'Remove Server Mute' : 'Server Mute',
      onClick: () => onServerMute && onServerMute(uid, !member.serverMute),
    });
  }
  if (!self && canDeafen) {
    items.push({
      label: member.serverDeaf ? 'Remove Server Deafen' : 'Server Deafen',
      onClick: () => onServerDeafen && onServerDeafen(uid, !member.serverDeaf),
    });
  }
  if (canStageModerate && !self) {
    if (member.suppress === false) {
      items.push({ label: 'Move to Audience', onClick: () => onDemote && onDemote(uid) });
    } else {
      items.push({ label: 'Invite to Speak', onClick: () => onPromote && onPromote(uid) });
    }
  }
  if (!self && canMove) {
    items.push({ label: 'Move to Channel…', onClick: () => onMove && onMove(uid) });
  }
  if (!self && canDisconnect) {
    items.push({ label: 'Disconnect', danger: true, onClick: () => onDisconnect && onDisconnect(uid) });
  }
  if (!items.length) items.push({ label: 'No actions available', disabled: true });
  return items;
}

// ---------------------------------------------------------------------------
// Call sound effects (join / leave / mute / camera-on)
// ---------------------------------------------------------------------------
export function useCallSounds(snapshot) {
  const prevRef = useRef({ joined: false, mute: false, video: false });
  useEffect(() => {
    const prev = prevRef.current;
    const joined = !!(snapshot && snapshot.joined);
    const mute = !!(snapshot && snapshot.selfMute);
    const video = !!(snapshot && snapshot.video);
    if (joined && !prev.joined) playSound('join');
    else if (!joined && prev.joined) playSound('leave');
    else if (joined && mute !== prev.mute) playSound('mute');
    if (joined && video && !prev.video) playSound('camera');
    prevRef.current = { joined, mute, video };
  }, [snapshot && snapshot.joined, snapshot && snapshot.selfMute, snapshot && snapshot.video]);
}

export default StageView;
