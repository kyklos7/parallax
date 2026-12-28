import React, { useEffect, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { ChevronIcon, GearIcon, HeadphonesIcon, MicIcon } from '../icons.jsx';
import { useVoiceDevices } from '../voice/index.js';

function deviceLabel(devices, kind, activeId) {
  const list = (devices && devices[kind]) || [];
  const found = list.find((d) => d.deviceId === (activeId || ''));
  if (found) return found.label || 'Default';
  return list[0]?.label || 'Default';
}

function DeviceMenu({ kind, voice, onOpenSettings, onClose }) {
  const {
    devices,
    audioInputId,
    audioOutputId,
    canSelectOutput,
    processing,
    setAudioInput,
    setAudioOutput,
    setProcessing,
    refreshDevices,
  } = useVoiceDevices(voice);
  const [volume, setVolume] = useState(() => {
    try {
      const raw = localStorage.getItem(kind === 'input' ? 'voice_input_volume' : 'voice_output_volume');
      return raw == null ? 100 : Number(raw);
    } catch {
      return 100;
    }
  });
  const [profile, setProfile] = useState(() => {
    try {
      return localStorage.getItem('voice_input_profile') || 'isolation';
    } catch {
      return 'isolation';
    }
  });
  const [level, setLevel] = useState(0);
  const ref = useRef(null);

  useEffect(() => {
    refreshDevices?.();
  }, [refreshDevices]);

  // Live input level meter: own mic analyser when connected, otherwise a
  // browser getUserMedia probe while the menu is open (best effort).
  useEffect(() => {
    if (kind !== 'input') return undefined;
    let alive = true;
    let raf = 0;
    let stream = null;
    let ctx = null;
    let analyser = null;
    let buf = null;
    const client = voice;
    const tick = () => {
      if (!alive) return;
      let rms = 0;
      if (client && typeof client._localRms === 'function' && client._analyser) {
        rms = client._localRms() || 0;
      } else if (analyser && buf) {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i += 1) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        rms = Math.sqrt(sum / buf.length);
      }
      setLevel(Math.min(100, Math.max(0, Math.round(Math.sqrt(rms) * 420))));
      raf = window.requestAnimationFrame(tick);
    };
    (async () => {
      try {
        if (voice && voice._analyser) {
          tick();
          return;
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!alive) return;
        const AC = window.AudioContext || window.webkitAudioContext;
        ctx = new AC();
        const src = ctx.createMediaStreamSource(stream);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        buf = new Uint8Array(analyser.fftSize);
        src.connect(analyser);
        tick();
      } catch {
        // No mic permission: leave the meter at 0 rather than throwing.
        setLevel(0);
      }
    })();
    return () => {
      alive = false;
      window.cancelAnimationFrame(raf);
      if (stream) {
        try {
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          /* ignore */
        }
      }
      if (ctx) {
        try {
          ctx.close();
        } catch {
          /* ignore */
        }
      }
    };
  }, [kind, voice]);

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  function changeVolume(next) {
    setVolume(next);
    try {
      localStorage.setItem(kind === 'input' ? 'voice_input_volume' : 'voice_output_volume', String(next));
    } catch {
      /* ignore */
    }
  }

  const isInput = kind === 'input';
  const list = isInput ? devices?.audioinput || [] : devices?.audiooutput || [];
  const activeId = isInput ? audioInputId : audioOutputId;
  const currentLabel = deviceLabel(devices, isInput ? 'audioinput' : 'audiooutput', activeId);
  const canPickOutput = !isInput && canSelectOutput;

  async function chooseProfile(id) {
    setProfile(id);
    try {
      localStorage.setItem('voice_input_profile', id);
    } catch {
      /* ignore */
    }
    // Map the radios onto the existing WebRTC processing flags.
    const map = {
      isolation: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      studio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      custom: null,
    };
    if (map[id] && typeof setProcessing === 'function') {
      try {
        await setProcessing(map[id]);
      } catch {
        /* ignore */
      }
    }
  }

  return (
    <div className="device-menu" ref={ref} role="menu" aria-label={isInput ? 'Input device' : 'Output device'}>
      <div className="device-menu-head">{isInput ? 'Input Device' : 'Output Device'}</div>
      <div className="device-menu-current">{currentLabel}</div>
      {isInput ? (
        <label className="device-menu-field">
          <span>Input Device</span>
          <select
            aria-label="Input device"
            value={activeId || ''}
            onChange={(e) => setAudioInput(e.target.value)}
          >
            <option value="">Default</option>
            {list.map((d) => (
              <option key={d.deviceId || d.label} value={d.deviceId}>
                {d.label || 'Device'}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {canPickOutput ? (
        <label className="device-menu-field">
          <span>Output Device</span>
          <select
            aria-label="Output device"
            value={activeId || ''}
            onChange={(e) => setAudioOutput(e.target.value)}
          >
            <option value="">Default</option>
            {list.map((d) => (
              <option key={d.deviceId || d.label} value={d.deviceId}>
                {d.label || 'Device'}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {isInput ? (
        <>
          <div className="device-menu-section" role="radiogroup" aria-label="Input Profile">
            <div className="device-menu-section-title">Input Profile</div>
            {[
              { id: 'isolation', label: 'Voice Isolation', hint: 'Suppresses background noise and echo.' },
              { id: 'studio', label: 'Studio', hint: 'Clean mic for music and streaming.' },
              { id: 'custom', label: 'Custom', hint: 'Use the Voice Settings processing toggles.' },
            ].map((opt) => (
              <label
                key={opt.id}
                className={`device-menu-radio ${profile === opt.id ? 'active' : ''}`}
                data-testid={`input-profile-${opt.id}`}
              >
                <input
                  type="radio"
                  name="voice-input-profile"
                  value={opt.id}
                  checked={profile === opt.id}
                  onChange={() => chooseProfile(opt.id)}
                />
                <span className="device-menu-radio-copy">
                  <span className="device-menu-radio-label">{opt.label}</span>
                  <span className="device-menu-radio-hint">{opt.hint}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="device-menu-meter" data-testid="input-level-meter" aria-label="Input Level">
            <div className="device-menu-meter-head">
              <span>Input Level</span>
              <span className="device-menu-muted">{level}%</span>
            </div>
            <div className="device-menu-meter-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={level}>
              <span className="device-menu-meter-fill" style={{ width: `${level}%` }} />
            </div>
          </div>
          <div className="device-menu-row">
            <span>Input Processing</span>
            <span className="device-menu-muted">
              {[processing?.echoCancellation && 'Echo', processing?.noiseSuppression && 'Noise', processing?.autoGainControl && 'AGC']
                .filter(Boolean)
                .join(' · ') || 'Off'}
            </span>
          </div>
        </>
      ) : null}
      <label className="device-menu-range">
        <span>{isInput ? 'Input Volume' : 'Output Volume'}</span>
        <span className="device-menu-value">{Math.round(volume)}%</span>
        <input
          type="range"
          min="0"
          max="200"
          step="5"
          value={volume}
          aria-label={isInput ? 'Input Volume' : 'Output Volume'}
          onChange={(e) => changeVolume(Number(e.target.value))}
        />
      </label>
      <button
        type="button"
        className="device-menu-settings"
        onClick={() => {
          onClose?.();
          onOpenSettings?.();
        }}
      >
        <GearIcon size={15} /> Voice Settings
      </button>
    </div>
  );
}

export default function UserPanel({ user, voice, voiceSnap, onUserMenu, onUserStatusMenu, onUserContextMenu }) {
  const [deviceMenu, setDeviceMenu] = useState(null); // 'input' | 'output' | null

  useEffect(() => {
    if (!deviceMenu) return undefined;
    const close = () => setDeviceMenu(null);
    const t = setTimeout(() => window.addEventListener('click', close), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener('click', close);
    };
  }, [deviceMenu]);

  return (
    <div className="user-panel">
      <button
        className="user-panel-main"
        aria-label="User menu"
        onClick={onUserStatusMenu}
        onContextMenu={(e) => {
          if (!onUserContextMenu) return;
          e.preventDefault();
          onUserContextMenu(e);
        }}
      >
        <Avatar user={user} size={32} status="online" />
        <div className="user-panel-text">
          <div className="user-panel-name">{user.displayName || user.username}</div>
          <div className="user-panel-tag">
            {user.customStatus && user.customStatus.text
              ? `${user.customStatus.emoji ? `${user.customStatus.emoji} ` : ''}${user.customStatus.text}`
              : `@${user.username}`}
          </div>
        </div>
      </button>
      <div className="user-panel-actions">
        <div className="user-panel-device-wrap">
          <button
            className={`icon-btn ${voiceSnap && voiceSnap.selfMute ? 'voice-btn-active' : ''}`}
            aria-label="Mute"
            title={voiceSnap && voiceSnap.selfMute ? 'Unmute' : 'Mute'}
            onClick={(e) => {
              e.stopPropagation();
              if (voice && voice.toggleMute) voice.toggleMute();
              setDeviceMenu((v) => (v === 'input' ? null : 'input'));
            }}
          >
            <MicIcon size={20} muted={!!(voiceSnap && voiceSnap.selfMute)} />
          </button>
          <button
            type="button"
            className="icon-btn device-menu-chevron"
            aria-label="Input device menu"
            title="Input device"
            onClick={(e) => {
              e.stopPropagation();
              setDeviceMenu((v) => (v === 'input' ? null : 'input'));
            }}
          >
            <ChevronIcon size={12} />
          </button>
          {deviceMenu === 'input' ? (
            <DeviceMenu
              kind="input"
              voice={voice}
              onOpenSettings={onUserMenu}
              onClose={() => setDeviceMenu(null)}
            />
          ) : null}
        </div>
        <div className="user-panel-device-wrap">
          <button
            className={`icon-btn ${voiceSnap && voiceSnap.selfDeaf ? 'voice-btn-active' : ''}`}
            aria-label="Deafen"
            title={voiceSnap && voiceSnap.selfDeaf ? 'Undeafen' : 'Deafen'}
            onClick={(e) => {
              e.stopPropagation();
              if (voice && voice.toggleDeaf) voice.toggleDeaf();
              setDeviceMenu((v) => (v === 'output' ? null : 'output'));
            }}
          >
            <HeadphonesIcon size={20} />
          </button>
          <button
            type="button"
            className="icon-btn device-menu-chevron"
            aria-label="Output device menu"
            title="Output device"
            onClick={(e) => {
              e.stopPropagation();
              setDeviceMenu((v) => (v === 'output' ? null : 'output'));
            }}
          >
            <ChevronIcon size={12} />
          </button>
          {deviceMenu === 'output' ? (
            <DeviceMenu
              kind="output"
              voice={voice}
              onOpenSettings={onUserMenu}
              onClose={() => setDeviceMenu(null)}
            />
          ) : null}
        </div>
        <button className="icon-btn" aria-label="User settings" title="User settings" onClick={onUserMenu}>
          <GearIcon size={20} />
        </button>
      </div>
    </div>
  );
}
