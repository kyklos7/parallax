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
  const { devices, audioInputId, audioOutputId, canSelectOutput, setAudioInput, setAudioOutput, refreshDevices } =
    useVoiceDevices(voice);
  const [volume, setVolume] = useState(() => {
    try {
      const raw = localStorage.getItem(kind === 'input' ? 'voice_input_volume' : 'voice_output_volume');
      return raw == null ? 100 : Number(raw);
    } catch {
      return 100;
    }
  });
  const ref = useRef(null);

  useEffect(() => {
    refreshDevices?.();
  }, [refreshDevices]);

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

  return (
    <div className="device-menu" ref={ref} role="menu" aria-label={isInput ? 'Input device' : 'Output device'}>
      <div className="device-menu-head">{isInput ? 'Input Device' : 'Output Device'}</div>
      <div className="device-menu-current">{currentLabel}</div>
      {canPickOutput ? (
        <label className="device-menu-field">
          <span>{isInput ? 'Input Device' : 'Output Device'}</span>
          <select
            aria-label={isInput ? 'Input device' : 'Output device'}
            value={activeId || ''}
            onChange={(e) => (isInput ? setAudioInput(e.target.value) : setAudioOutput(e.target.value))}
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
          <div className="device-menu-row">
            <span>Input Profile</span>
            <span className="device-menu-muted">Voice Isolation</span>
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
