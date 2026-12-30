import React, { useEffect, useState } from 'react';
import { useVoice, useVoiceDevices } from '../voice/useVoice.js';
import { VideoSurface } from '../voice/voice-ui.jsx';
import { fetchSoundboard } from '../api.js';
import { playSound } from '../lib/sounds.js';
import { storageGet, storageSet, storageSetJson, storageJson } from '../lib/storage.js';
import { HeadphonesIcon, MicIcon, VolumeIcon, VideoIcon } from '../icons.jsx';

const PREF_KEY = 'voice_video_prefs';

const DEFAULT_PREFS = {
  inputProfile: 'isolation',
  pushToTalk: false,
  pttKey: 'Space',
  showAdvancedVoice: false,
  advanced: {
    deviceSuggestions: true,
    noAudioWarning: true,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    audioBitrate: 'auto',
    showDiagnostics: false,
    debugLogging: false,
    audioRecording: false,
  },
  camera: {
    alwaysPreview: false,
  },
  stream: {
    showPreviews: true,
    showAdvanced: false,
    attenuation: true,
    strength: 50,
    advancedCapture: true,
    quality: '720p30',
  },
  soundboard: {
    volume: 80,
    server: 'all',
    sound: '',
  },
};

function mergePrefs(raw) {
  const out = JSON.parse(JSON.stringify(DEFAULT_PREFS));
  if (!raw || typeof raw !== 'object') return out;
  for (const k of Object.keys(DEFAULT_PREFS)) {
    if (raw[k] === undefined) continue;
    if (typeof out[k] === 'object' && out[k] && !Array.isArray(out[k]) && typeof raw[k] === 'object' && raw[k]) {
      out[k] = { ...out[k], ...raw[k] };
    } else {
      out[k] = raw[k];
    }
  }
  return out;
}

function loadPrefs() {
  return mergePrefs(storageJson(PREF_KEY, null));
}

function savePrefs(prefs) {
  storageSetJson(PREF_KEY, prefs);
}

/** Discord-style toggle row: label + hint on the left, switch on the right. */
function VvToggle({ label, hint, checked, onChange, testId, disabled }) {
  return (
    <label className={`vv-row vv-toggle-row ${disabled ? 'disabled' : ''}`} data-testid={testId}>
      <span className="vv-row-copy">
        <span className="vv-row-label">{label}</span>
        {hint ? <span className="vv-row-hint">{hint}</span> : null}
      </span>
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="vv-switch" aria-hidden="true">
        <span />
      </span>
    </label>
  );
}

/** Expandable row (Show / Hide with chevron). */
function VvExpand({ label, hint, expanded, onToggle, testId }) {
  return (
    <button type="button" className="vv-row vv-expand" onClick={onToggle} aria-expanded={expanded} data-testid={testId}>
      <span className="vv-row-copy">
        <span className="vv-row-label">{label}</span>
        {hint ? <span className="vv-row-hint">{hint}</span> : null}
      </span>
      <span className={`vv-chevron ${expanded ? 'open' : ''}`} aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </button>
  );
}

function VvSlider({ label, value, onChange, min = 0, max = 100, testId, ariaLabel }) {
  return (
    <label className="vv-slider-field">
      {label ? <span className="vv-row-label">{label}</span> : null}
      <span className="vv-slider-track" style={{ '--vv-pct': `${((value - min) / (max - min)) * 100}%` }}>
        <input
          type="range"
          aria-label={ariaLabel || label}
          data-testid={testId}
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </span>
    </label>
  );
}

const VOICE_TABS = [
  { id: 'voice', label: 'Voice' },
  { id: 'camera', label: 'Camera' },
  { id: 'streaming', label: 'Streaming' },
  { id: 'soundboard', label: 'Soundboard' },
  { id: 'advanced', label: 'Advanced' },
];

export { VOICE_TABS };

export default function VoiceVideoSettings({
  client,
  tab = 'voice',
  onTab,
  guilds = [],
  onOpenNotifications,
  toast,
  showSubnav = false,
}) {
  const {
    snapshot,
    audioInputId,
    audioOutputId,
    videoInputId,
    refreshDevices,
    setAudioInput,
    setAudioOutput,
    setVideoInput,
  } = useVoiceDevices(client);
  const [prefs, setPrefs] = useState(loadPrefs);
  const [micVol, setMicVol] = useState(() => Number(storageGet('voice_input_volume') ?? 100));
  const [speakerVol, setSpeakerVol] = useState(() => Number(storageGet('voice_output_volume') ?? 100));

  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  const patch = (part) => setPrefs((prev) => ({ ...prev, ...part }));
  const patchNested = (key, part) => setPrefs((prev) => ({ ...prev, [key]: { ...prev[key], ...part } }));

  // --- Soundboard (choose server + choose sound) -------------------------
  const [serverId, setServerId] = useState(prefs.soundboard.server || 'all');
  const [sounds, setSounds] = useState([]);
  useEffect(() => {
    let cancelled = false;
    if (!serverId || serverId === 'all') {
      setSounds([]);
      return () => {
        cancelled = true;
      };
    }
    fetchSoundboard(serverId)
      .then((list) => {
        if (!cancelled) setSounds(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setSounds([]);
      });
    return () => {
      cancelled = true;
    };
  }, [serverId]);

  // --- Camera --------------------------------------------------------------

  const previewOn = !!snapshot.previewStream;
  const camStream = snapshot.previewStream || snapshot.localVideoStream || null;

  function resetAll() {
    const next = JSON.parse(JSON.stringify(DEFAULT_PREFS));
    // Also reset the audio processing + effects prefs owned by the voice client.
    try {
      client?.setInputMode?.('activity');
      client?.setSensitivity?.(50);
      client?.setPttKey?.('Space');
      client?.setAudioBitrate?.(0);
      client?.setProcessing?.({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
      client?.setVideoQuality?.('720');
      client?.setScreenQuality?.({ width: 1280, height: 720, frameRate: 30 });
      client?.setVideoBackground?.('none', '');
    } catch {
      /* ignore */
    }
    try {
      storageSet(PREF_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    setPrefs(next);
    setMicVol(100);
    setSpeakerVol(100);
    try {
      storageSet('voice_input_volume', 100);
      storageSet('voice_output_volume', 100);
    } catch {
      /* ignore */
    }
    setServerId('all');
    setBgMode('none');
    setBgImage('');
    toast?.('Voice & Video settings reset', 'success');
  }

  const tabContent = (() => {
    if (tab === 'voice') {
      return (
        <>
          <h2 className="vv-title">Voice</h2>
          <div className="vv-field-grid">
            <VvSlider
              label="Microphone Volume"
              ariaLabel="Microphone Volume"
              value={micVol}
              onChange={(v) => {
                setMicVol(v);
                storageSet('voice_input_volume', v);
              }}
              testId="vv-mic-volume"
            />
            <VvSlider
              label="Speaker Volume"
              ariaLabel="Speaker Volume"
              value={speakerVol}
              onChange={(v) => {
                setSpeakerVol(v);
                storageSet('voice_output_volume', v);
              }}
              testId="vv-speaker-volume"
            />
          </div>
          <div className="vv-mic-test-row">
            <button type="button" className="vv-primary-btn" data-testid="mic-test-start" onClick={() => playSound('ui')}>
              Mic Test
            </button>
            <div className="vv-level-meter" aria-hidden="true">
              {Array.from({ length: 68 }).map((_, i) => (
                <span key={i} className={`vv-level-bar ${i < 20 ? 'on' : ''}`} />
              ))}
            </div>
          </div>
          <p className="vv-help">
            Need help? Check out our{' '}
            <a href="https://parallax.kyklos.dev/support" target="_blank" rel="noreferrer" className="vv-link">
              troubleshooting guide
            </a>
            .
          </p>

          <hr className="vv-rule" />

          <VvToggle
            label="Push to Talk"
            checked={prefs.pushToTalk}
            testId="vv-ptt-toggle"
            onChange={(v) => {
              patch({ pushToTalk: v });
              client?.setInputMode?.(v ? 'ptt' : 'activity');
            }}
          />
          {prefs.pushToTalk ? (
            <label className="vv-field vv-field-full">
              <span className="vv-row-label">Push to Talk Keybind</span>
              <select
                className="vv-select"
                data-testid="vv-ptt-keybind"
                value={prefs.pttKey || 'Space'}
                onChange={(e) => {
                  patch({ pttKey: e.target.value });
                  client?.setPttKey?.(e.target.value);
                }}
              >
                {['Space', 'V', 'B', 'C', 'F', 'G', 'Mouse4'].map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
              <span className="vv-row-hint">Hold this key while connected to talk.</span>
            </label>
          ) : null}

          <hr className="vv-rule" />

          <div className="vv-section">
            <h2 className="vv-title">Camera</h2>
            <div className="vv-camera-box" data-testid="vv-camera-box">
              {camStream ? (
                <VideoSurface stream={camStream} muted mirror className="vv-camera-video" />
              ) : (
                <div className="vv-camera-actions">
                  <button
                    type="button"
                    className="vv-primary-btn"
                    data-testid="vv-test-video"
                    onClick={() => (previewOn ? client?.stopPreview?.() : client?.startPreview?.())}
                  >
                    {previewOn ? 'Stop Video' : 'Test Video'}
                  </button>
                </div>
              )}
            </div>
            <VvToggle
              label="Always preview video"
              hint="Pops up preview modal every time you turn on video"
              checked={prefs.camera.alwaysPreview}
              testId="vv-always-preview"
              onChange={(v) => patchNested('camera', { alwaysPreview: v })}
            />
            <p className="vv-help">
              Looking for more camera options?{' '}
              <span className="vv-link">Check out your system camera settings</span>
            </p>

          </div>
        </>
      );
    }

    if (tab === 'camera') {
      return (
        <>
          <h2 className="vv-title">Camera</h2>
          <div className="vv-camera-box vv-camera-box-tall" data-testid="vv-camera-page-box">
            {camStream ? (
              <VideoSurface stream={camStream} muted mirror className="vv-camera-video" />
            ) : (
              <div className="vv-camera-actions">
                <button
                  type="button"
                  className="vv-primary-btn"
                  data-testid="vv-test-video-page"
                  onClick={() => (previewOn ? client?.stopPreview?.() : client?.startPreview?.())}
                >
                  {previewOn ? 'Stop Video' : 'Test Video'}
                </button>
              </div>
            )}
          </div>
          <p className="vv-help">
            Looking for more camera options? <span className="vv-link">Check out your system camera settings</span>
          </p>
        </>
      );
    }

    if (tab === 'streaming') {
      return (
        <>
          <h2 className="vv-title">Streaming</h2>
          <VvToggle
            label="Show Stream Previews"
            hint="Allows others to see a preview of your stream before they join."
            checked={prefs.stream.showPreviews}
            testId="vv-stream-previews"
            onChange={(v) => patchNested('stream', { showPreviews: v })}
          />
          <VvExpand
            label={prefs.stream.showAdvanced ? 'Hide Advanced Stream Settings' : 'Show Advanced Stream Settings'}
            hint="Stream Attenuation, Stream Attenuation Strength, and more"
            expanded={prefs.stream.showAdvanced}
            testId="vv-stream-advanced-toggle"
            onToggle={() => patchNested('stream', { showAdvanced: !prefs.stream.showAdvanced })}
          />
          {prefs.stream.showAdvanced ? (
            <div className="vv-advanced-body">
              <VvToggle
                label="Stream Attenuation"
                hint="Automatically reduce stream volume when people are talking."
                checked={prefs.stream.attenuation}
                testId="vv-stream-attenuation"
                onChange={(v) => patchNested('stream', { attenuation: v })}
              />
              <VvSlider
                label="Stream Attenuation Strength"
                ariaLabel="Stream Attenuation Strength"
                value={prefs.stream.strength}
                onChange={(v) => patchNested('stream', { strength: v })}
                testId="vv-stream-strength"
              />
              <VvToggle
                label="Use our advanced technology to capture your screen"
                hint="Our signed DLL is injected into the application to capture frames."
                checked={prefs.stream.advancedCapture}
                onChange={(v) => patchNested('stream', { advancedCapture: v })}
              />
              <label className="vv-field vv-field-full">
                <span className="vv-row-label">Stream Quality</span>
                <select
                  className="vv-select"
                  data-testid="vv-stream-quality"
                  value={prefs.stream.quality}
                  onChange={(e) => {
                    const v = e.target.value;
                    patchNested('stream', { quality: v });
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
          ) : null}
        </>
      );
    }

    if (tab === 'soundboard') {
      return (
        <>
          <h2 className="vv-title">Soundboard</h2>
          <div className="vv-section">
            <label className="vv-slider-field">
              <span className="vv-row-label">Incoming Soundboard Volume</span>
              <span className="vv-row-hint">
                Control how loud sounds are for you personally.{' '}
                <span className="vv-link">Learn more about Soundboard volume.</span>
              </span>
              <span
                className="vv-slider-track"
                style={{ '--vv-pct': `${prefs.soundboard.volume}%` }}
              >
                <input
                  type="range"
                  aria-label="Incoming Soundboard Volume"
                  data-testid="vv-soundboard-volume"
                  min="0"
                  max="100"
                  value={prefs.soundboard.volume}
                  onChange={(e) => patchNested('soundboard', { volume: Number(e.target.value) })}
                />
              </span>
            </label>
          </div>
          <div className="vv-section">
            <h3 className="vv-subhead">Entrance Sounds</h3>
            <p className="vv-row-hint">
              Choose a Soundboard sound to automatically play whenever you join a voice channel. Right-click on a voice
              channel to join without playing your entrance sound.{' '}
              <span className="vv-link">Learn More.</span>
            </p>
            <label className="vv-field vv-field-full">
              <span className="vv-row-label">Choose a Server</span>
              <select
                className="vv-select"
                data-testid="vv-soundboard-server"
                value={serverId}
                onChange={(e) => {
                  setServerId(e.target.value);
                  patchNested('soundboard', { server: e.target.value, sound: '' });
                }}
              >
                <option value="all">All Servers</option>
                {(guilds || []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="vv-field vv-field-full">
              <span className="vv-row-label">
                Choose a sound{' '}
                <span className="vv-eye" aria-hidden="true" title="Preview">
                  👁
                </span>
              </span>
              <span className="vv-sound-picker">
                <VolumeIcon size={16} />
                <select
                  className="vv-select vv-select-inline"
                  data-testid="vv-entrance-sound"
                  value={prefs.soundboard.sound}
                  onChange={(e) => patchNested('soundboard', { sound: e.target.value })}
                >
                  <option value="">None</option>
                  {sounds.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <span className="vv-pencil" aria-hidden="true">
                  ✎
                </span>
              </span>
            </label>
            {serverId !== 'all' && sounds.length === 0 ? (
              <p className="vv-row-hint">No soundboard sounds in this server yet.</p>
            ) : null}
          </div>
        </>
      );
    }

    // advanced
    return (
      <>
        <h2 className="vv-title">Advanced</h2>
        <VvExpand
          label={prefs.advanced.showDiagnostics ? 'Hide Diagnostic Settings' : 'Show Diagnostic Settings'}
          hint="Settings that collect technical data for Parallax Support to analyze, such as debug logging and audio recording"
          expanded={!!prefs.advanced.showDiagnostics}
          testId="vv-diagnostics-toggle"
          onToggle={() => patchNested('advanced', { showDiagnostics: !prefs.advanced.showDiagnostics })}
        />
        {prefs.advanced.showDiagnostics ? (
          <div className="vv-advanced-body">
            <VvToggle
              label="Debug Logging"
              hint="Collect debug logs for support."
              checked={!!prefs.advanced.debugLogging}
              onChange={(v) => patchNested('advanced', { debugLogging: v })}
            />
            <VvToggle
              label="Audio Recording"
              hint="Record audio diagnostics while in a call."
              checked={!!prefs.advanced.audioRecording}
              onChange={(v) => patchNested('advanced', { audioRecording: v })}
            />
          </div>
        ) : null}
        <hr className="vv-rule" />
        <div className="vv-reset-row">
          <div className="vv-row-copy">
            <span className="vv-row-label">Reset all Voice &amp; Video settings</span>
            <span className="vv-row-hint">Return to the default set of Voice &amp; Video settings.</span>
          </div>
          <button type="button" className="vv-reset-btn" data-testid="vv-reset-all" onClick={resetAll}>
            Reset
          </button>
        </div>
      </>
    );
  })();

  return (
    <div className="vv-page" data-testid="voice-video-settings">
      {showSubnav ? (
        <div className="vv-subnav" role="tablist" aria-label="Voice & Video sections">
          {VOICE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`vv-subnav-item ${tab === t.id ? 'active' : ''}`}
              onClick={() => onTab?.(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="vv-content">{tabContent}</div>
    </div>
  );
}

export { DEFAULT_PREFS, loadPrefs, savePrefs };
