import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createVoiceClient, useVoice, VoiceCallView, VoiceStrip } from '../index.js';
import './harness.css';

const params = new URLSearchParams(window.location.search);
const userId = params.get('user') || 'alice';
const displayName = params.get('name') || userId;
const view = params.get('view') || 'call';
const guildId = params.get('guild') || 'guild-1';
const channelId = params.get('channel') || 'voice-1';
const spkThreshold = Number(params.get('spk') || '0.012');

const userSpec = (params.get('peers') || 'alice:Alice,bob:Bob,carol:Carol,dave:Dave')
  .split(',')
  .map((entry) => {
    const [id, name] = entry.split(':');
    return [id, { id, username: id, displayName: name || id }];
  });
const users = Object.fromEntries(userSpec);

window.__events = [];
window.__renders = 0;
window.__trackStops = 0;
if (typeof MediaStreamTrack !== 'undefined' && MediaStreamTrack.prototype && !MediaStreamTrack.prototype.__voicePatched) {
  const origStop = MediaStreamTrack.prototype.stop;
  MediaStreamTrack.prototype.stop = function patchedStop(...args) {
    window.__trackStops += 1;
    return origStop.apply(this, args);
  };
  MediaStreamTrack.prototype.__voicePatched = true;
}

function log(entry) {
  if (window.__events.length < 2000) window.__events.push({ t: Date.now(), ...entry });
}

const client = createVoiceClient({
  userId,
  iceServers: [], // host candidates only — everything is on one machine in the loopback test
  apiBase: window.location.origin,
  fetchIceConfig: false,
  speaking: {
    threshold: spkThreshold,
    releaseThreshold: spkThreshold * 0.6,
    remoteThreshold: spkThreshold,
    remoteReleaseThreshold: spkThreshold * 0.6,
    hangoverMs: 300,
  },
});

const wsProto = window.location.protocol === 'https:' ? 'wss' : 'ws';
let ws = null;
let wsRetry = 0;

function connectWs() {
  ws = new WebSocket(`${wsProto}://${window.location.host}/ws?user=${encodeURIComponent(userId)}`);
  ws.onopen = () => {
    wsRetry = 0;
    log({ type: 'ws-open' });
    client.attachTransport((message) => {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    });
    client.handleSocketOpen();
  };
  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (msg && msg.type === 'ERROR') log({ type: 'ws-error', message: msg.data && msg.data.message });
    client.handleWsMessage(msg);
  };
  ws.onclose = () => {
    log({ type: 'ws-close' });
    client.handleSocketClose();
    const delay = Math.min(4000, 500 * Math.pow(1.6, wsRetry++));
    setTimeout(connectWs, delay);
  };
  ws.onerror = () => {
    try {
      ws.close();
    } catch {
      /* ignore */
    }
  };
}
connectWs();

let prevSpeaking = {};
let prevPeers = {};
let prev = { members: 0, joined: false, streaming: false, screenNote: '', video: false, selfMute: false, selfDeaf: false };

client.subscribe((snap) => {
  window.__snap = snap;
  const speaking = snap.speaking || {};
  const keys = new Set([...Object.keys(prevSpeaking), ...Object.keys(speaking)]);
  for (const uid of keys) {
    if (!!prevSpeaking[uid] !== !!speaking[uid]) log({ type: 'speaking', userId: uid, value: !!speaking[uid] });
  }
  prevSpeaking = { ...speaking };

  const nextPeers = {};
  for (const [uid, peer] of Object.entries(snap.peers || {})) {
    const flags = {
      a: !!peer.audioStream && peer.hasAudio,
      v: !!peer.videoStream && peer.hasVideo,
      s: !!peer.screenStream && peer.hasScreen,
      sa: !!peer.screenShareAudio,
      cs: peer.connectionState,
    };
    const before = prevPeers[uid] || {};
    if (flags.a && !before.a) log({ type: 'peer-audio', userId: uid });
    if (flags.v && !before.v) log({ type: 'peer-video', userId: uid });
    if (flags.s && !before.s) log({ type: 'peer-screen', userId: uid, audio: flags.sa });
    if (before.cs && before.cs !== flags.cs) log({ type: 'peer-connection', userId: uid, state: flags.cs });
    nextPeers[uid] = flags;
  }
  prevPeers = nextPeers;

  if (prev.members !== snap.members.length) {
    log({ type: 'members', count: snap.members.length });
    prev.members = snap.members.length;
  }
  if (prev.joined !== snap.joined) {
    log({ type: 'joined', value: snap.joined });
    prev.joined = snap.joined;
  }
  if (prev.streaming !== snap.streaming) {
    log({ type: 'streaming', value: snap.streaming, audio: snap.screenShareAudio });
    prev.streaming = snap.streaming;
  }
  if (prev.screenNote !== snap.screenShareNote) {
    if (snap.screenShareNote) log({ type: 'screen-note', text: snap.screenShareNote });
    prev.screenNote = snap.screenShareNote;
  }
  if (prev.video !== snap.video) {
    log({ type: 'local-video', value: snap.video });
    prev.video = snap.video;
  }
  if (prev.selfMute !== snap.selfMute) {
    log({ type: 'local-mute', value: snap.selfMute });
    prev.selfMute = snap.selfMute;
  }
  if (prev.selfDeaf !== snap.selfDeaf) {
    log({ type: 'local-deaf', value: snap.selfDeaf });
    prev.selfDeaf = snap.selfDeaf;
  }
});

window.__voice = {
  client,
  snapshot: () => client.getSnapshot(),
  events: () => window.__events,
  renders: () => window.__renders,
  localTracks: () => client.getLocalTracks(),
  trackStops: () => window.__trackStops,
};

function App() {
  const snap = useVoice(client);
  window.__renders += 1;
  const me = users[userId] || { id: userId, username: userId, displayName };
  const channel = { id: channelId, name: 'Voice Lounge', guildId };
  const [joining, setJoining] = useState(false);

  const join = async () => {
    setJoining(true);
    try {
      await client.join(guildId, channelId);
    } finally {
      setJoining(false);
    }
  };

  if (!snap.joined) {
    return (
      <div className="harness-shell harness-landing">
        <div className="harness-card">
          <h1>Parallax voice harness</h1>
          <p className="harness-sub">
            {displayName} · {userId} · {view}
          </p>
          <button type="button" className="harness-join" data-testid="join-button" disabled={joining} onClick={join}>
            {joining ? 'Joining…' : 'Join voice'}
          </button>
          {snap.connectionStatus === 'reconnecting' ? <p className="harness-status">Reconnecting…</p> : null}
          {snap.error ? <p className="harness-error">{snap.error}</p> : null}
        </div>
      </div>
    );
  }

  if (view === 'strip') {
    return (
      <div className="harness-shell harness-dm">
        <div className="harness-dm-head">Direct Message — {displayName}</div>
        <div className="harness-dm-body">
          <VoiceStrip client={client} currentUser={me} users={users} channel={channel} onExpand={() => {}} />
          <div className="harness-messages">
            <div className="harness-message">
              <strong>{displayName}</strong>
              <span>Hey! Joining the call now…</span>
            </div>
            <div className="harness-message">
              <strong>{displayName}</strong>
              <span>Can you hear me?</span>
            </div>
            <div className="harness-message">
              <strong>{displayName}</strong>
              <span>Screen share is on the way.</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="harness-shell harness-call">
      <div className="harness-appbar">
        <span className="harness-appname">Parallax</span>
        <span className="harness-appbar-sub">{channel.name}</span>
      </div>
      <div className="harness-call-pane">
        <VoiceCallView
          client={client}
          currentUser={me}
          users={users}
          channel={channel}
          title={channel.name}
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
