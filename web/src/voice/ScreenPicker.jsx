import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CloseIcon } from '../icons.jsx';
import {
  MonitorIcon,
  WindowIcon,
  WebcamIcon,
  GearIcon,
  CheckIcon,
  MicIcon,
} from './voice-ui.jsx';

const RESOLUTIONS = [
  { id: '720', label: '720p', width: 1280, height: 720 },
  { id: '1080', label: '1080p', width: 1920, height: 1080 },
  { id: '1440', label: '1440p', width: 2560, height: 1440 },
];

const FRAMERATES = [15, 30, 60];

function currentMode(quality) {
  const q = quality || {};
  const isGaming = (q.width || 1280) === 1280 && (q.frameRate || 30) === 30;
  return isGaming ? 'gaming' : 'custom';
}

/**
 * Discord-style screen share source picker. Browsers only expose one generic
 * getDisplayMedia surface, so the thumbnails here are illustrative placeholders;
 * the actual source is chosen in the browser's own picker when Stream is hit.
 */
export default function ScreenPicker({ snapshot, callPrefs = {}, patchCallPrefs, onClose, onStart }) {
  const [tab, setTab] = useState('applications');
  const [mode, setMode] = useState(() => currentMode(snapshot && snapshot.screenQuality));
  const [quality, setQuality] = useState(() => {
    const q = (snapshot && snapshot.screenQuality) || {};
    return {
      width: q.width || 1280,
      height: q.height || 720,
      frameRate: q.frameRate || 30,
    };
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sub, setSub] = useState(null); // 'resolution' | 'fps' | 'audio' | 'advanced'
  const [selectedApp, setSelectedApp] = useState('app-1');
  const [muteAudio, setMuteAudio] = useState(false);
  const [hidePreview, setHidePreview] = useState(!!callPrefs.hideStreamPreview);
  const popRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    const onDown = (e) => {
      if (popRef.current && !popRef.current.contains(e.target) && !e.target.closest?.('[data-testid="screen-settings-toggle"]')) {
        setSettingsOpen(false);
        setSub(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [settingsOpen]);

  const applications = useMemo(() => {
    try {
      return [
        { id: 'app-1', label: 'Settings' },
        { id: 'app-2', label: 'Browser' },
      ];
    } catch {
      return [];
    }
  }, []);

  const screens = [
    { id: 'screen-1', label: 'Screen 1' },
    { id: 'screen-2', label: 'Screen 2' },
  ];
  const cams = ((snapshot && snapshot.devices && snapshot.devices.videoinput) || []).map((d, i) => ({
    id: d.deviceId || `cam-${i}`,
    label: d.label || `Camera ${i + 1}`,
  }));
  const deviceCams = cams.length ? cams : [{ id: 'cam-0', label: 'Default Camera' }];

  const summary = mode === 'gaming' ? 'Smoother video' : 'Custom';
  const resLabel = `${quality.height >= 1440 ? '1440p' : quality.height >= 1080 ? '1080p' : '720p'}`;
  const fpsLabel = `${quality.frameRate}fps`;

  function pickResolution(r) {
    const next = { width: r.width, height: r.height, frameRate: quality.frameRate };
    setQuality(next);
    setMode(currentMode(next));
    setSub(null);
  }
  function pickFps(fps) {
    const next = { ...quality, frameRate: fps };
    setQuality(next);
    setMode(currentMode(next));
    setSub(null);
  }
  function pickMode(nextMode) {
    setMode(nextMode);
    if (nextMode === 'gaming') {
      setQuality({ width: 1280, height: 720, frameRate: 30 });
    }
  }

  function start() {
    if (patchCallPrefs && hidePreview !== !!callPrefs.hideStreamPreview) patchCallPrefs({ hideStreamPreview: hidePreview });
    onStart?.({
      width: quality.width,
      height: quality.height,
      frameRate: quality.frameRate,
      withAudio: !muteAudio,
    });
  }

  const audioLabel = (() => {
    const outs = (snapshot && snapshot.devices && snapshot.devices.audiooutput) || [];
    const found = outs.find((d) => d.deviceId === (snapshot && snapshot.audioOutputId)) || outs[0];
    return found?.label || 'Default';
  })();

  return (
    <div className="sp-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="sp-modal" role="dialog" aria-modal="true" aria-label="Share your screen" data-testid="screen-picker">
        <div className="sp-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'applications'}
            className={`sp-tab ${tab === 'applications' ? 'active' : ''}`}
            data-testid="screen-tab-applications"
            onClick={() => setTab('applications')}
          >
            <WindowIcon size={16} /> Applications
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'screens'}
            className={`sp-tab ${tab === 'screens' ? 'active' : ''}`}
            data-testid="screen-tab-screens"
            onClick={() => setTab('screens')}
          >
            <MonitorIcon size={16} /> Entire Screen
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'devices'}
            className={`sp-tab ${tab === 'devices' ? 'active' : ''}`}
            data-testid="screen-tab-devices"
            onClick={() => setTab('devices')}
          >
            <WebcamIcon size={16} /> Devices
          </button>
        </div>

        <div className="sp-grid">
          {tab === 'applications'
            ? applications.map((app) => (
                <button
                  type="button"
                  key={app.id}
                  className={`sp-thumb ${selectedApp === app.id ? 'active' : ''}`}
                  onClick={() => setSelectedApp(app.id)}
                >
                  <span className="sp-thumb-art sp-art-app">
                    <span className="sp-art-window" />
                  </span>
                  <span className="sp-thumb-label">
                    <span className={`sp-check ${selectedApp === app.id ? 'on' : ''}`} />
                    {app.label}
                  </span>
                </button>
              ))
            : null}
          {tab === 'screens'
            ? screens.map((s, i) => (
                <button
                  type="button"
                  key={s.id}
                  className={`sp-thumb ${selectedApp === s.id || (!selectedApp && i === 0) ? 'active' : ''}`}
                  onClick={() => setSelectedApp(s.id)}
                >
                  <span className="sp-thumb-art sp-art-screen">
                    <span className="sp-art-desk" />
                  </span>
                  <span className="sp-thumb-label">
                    <MonitorIcon size={16} />
                    {s.label}
                  </span>
                </button>
              ))
            : null}
          {tab === 'devices'
            ? deviceCams.map((cam, i) => (
                <button
                  type="button"
                  key={cam.id}
                  className={`sp-thumb ${selectedApp === cam.id ? 'active' : ''}`}
                  onClick={() => setSelectedApp(cam.id)}
                >
                  <span className="sp-thumb-art sp-art-cam">
                    <span className="sp-art-blur" />
                  </span>
                  <span className="sp-thumb-label">
                    <WebcamIcon size={16} />
                    {cam.label}
                  </span>
                </button>
              ))
            : null}
        </div>

        <div className="sp-bar">
          <div className="sp-bar-copy">
            <div className="sp-bar-title">{mode === 'gaming' ? 'Gaming' : 'Custom'}</div>
            <div className="sp-bar-meta">
              <span>{summary}</span>
              <span className="sp-dot">•</span>
              <span>{resLabel}</span>
              <span className="sp-dot">•</span>
              <span>{fpsLabel}</span>
              {tab === 'devices' ? (
                <>
                  <span className="sp-dot">•</span>
                  <span>Microphone ({audioLabel})</span>
                </>
              ) : null}
            </div>
          </div>
          <div className="sp-bar-actions">
            <div className="sp-quality-toggle" role="group" aria-label="Stream quality">
              <button
                type="button"
                className={mode === 'gaming' ? 'active' : ''}
                data-testid="screen-quality-sd"
                onClick={() => pickMode('gaming')}
              >
                SD
              </button>
              <button
                type="button"
                className={mode !== 'gaming' ? 'active' : ''}
                data-testid="screen-quality-hd"
                onClick={() => pickMode('custom')}
              >
                HD
              </button>
            </div>
            <button type="button" className="sp-stream-btn" data-testid="screen-stream-btn" onClick={start}>
              Stream
            </button>
            <button
              type="button"
              className={`sp-gear ${settingsOpen ? 'active' : ''}`}
              aria-label="Stream settings"
              aria-expanded={settingsOpen}
              data-testid="screen-settings-toggle"
              onClick={() => {
                setSettingsOpen((v) => !v);
                setSub(null);
              }}
            >
              <GearIcon size={18} />
            </button>
          </div>
        </div>

        {settingsOpen ? (
          <div className="sp-mode-pop" role="dialog" aria-label="Stream settings" ref={popRef} data-testid="stream-mode-popover">
            {sub === 'resolution' ? (
              <>
                <button type="button" className="sp-back" onClick={() => setSub(null)}>‹ Screen Resolution</button>
                {RESOLUTIONS.map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className={`sp-option ${quality.width === r.width && quality.height === r.height ? 'active' : ''}`}
                    data-testid={`screen-res-${r.id}`}
                    onClick={() => pickResolution(r)}
                  >
                    <span>{r.label}</span>
                    {quality.width === r.width && quality.height === r.height ? <CheckIcon size={15} /> : null}
                  </button>
                ))}
              </>
            ) : sub === 'fps' ? (
              <>
                <button type="button" className="sp-back" onClick={() => setSub(null)}>‹ Frame Rate</button>
                {FRAMERATES.map((fps) => (
                  <button
                    type="button"
                    key={fps}
                    className={`sp-option ${quality.frameRate === fps ? 'active' : ''}`}
                    data-testid={`screen-fps-${fps}`}
                    onClick={() => pickFps(fps)}
                  >
                    <span>{fps}fps</span>
                    {quality.frameRate === fps ? <CheckIcon size={15} /> : null}
                  </button>
                ))}
              </>
            ) : (
              <>
                <div className="sp-pop-title">Stream Mode</div>
                <button type="button" className="sp-option sp-option-copy" onClick={() => pickMode('gaming')}>
                  <span>
                    <strong>Gaming</strong>
                    <small>Smoother video (720p, 30fps)</small>
                  </span>
                  <span className={`sp-radio ${mode === 'gaming' ? 'on' : ''}`} />
                </button>
                <button type="button" className="sp-option sp-option-copy" onClick={() => pickMode('custom')}>
                  <span>
                    <strong>Custom</strong>
                  </span>
                  <span className={`sp-radio ${mode === 'custom' ? 'on' : ''}`} />
                </button>
                {mode === 'custom' ? (
                  <>
                    <div className="sp-pop-divider" />
                    <button type="button" className="sp-option sp-option-nav" data-testid="screen-res-menu" onClick={() => setSub('resolution')}>
                      <span>Screen Resolution</span>
                      <span className="sp-caret">›</span>
                    </button>
                    <button type="button" className="sp-option sp-option-nav" data-testid="screen-fps-menu" onClick={() => setSub('fps')}>
                      <span>Frame Rate</span>
                      <span className="sp-caret">›</span>
                    </button>
                  </>
                ) : null}
                <div className="sp-pop-divider" />
                <label className="sp-checkrow">
                  <span>Mute stream audio</span>
                  <input type="checkbox" checked={muteAudio} onChange={(e) => setMuteAudio(e.target.checked)} />
                </label>
                <button type="button" className="sp-option sp-option-nav" onClick={() => setSub('audio')}>
                  <span>
                    <strong>Audio Device</strong>
                  </span>
                  <span className="sp-caret">›</span>
                </button>
                <div className="sp-audio-sub">
                  <MicIcon size={13} /> {audioLabel}
                </div>
                <button type="button" className="sp-option sp-option-nav" onClick={() => setSub('advanced')}>
                  <span>Advanced</span>
                  <span className="sp-caret">›</span>
                </button>
                <label className="sp-checkrow sp-checkrow-indent">
                  <span>Hide stream preview</span>
                  <input
                    type="checkbox"
                    checked={hidePreview}
                    data-testid="screen-hide-preview"
                    onChange={(e) => setHidePreview(e.target.checked)}
                  />
                </label>
              </>
            )}
          </div>
        ) : null}

        <button type="button" className="sp-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
      </div>
    </div>
  );
}
