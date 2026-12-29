import React, { useState } from 'react';

function SwitchRow({ label, hint, checked, onChange }) {
  return (
    <label className="settings-toggle-row">
      <span className="settings-toggle-copy">
        <span className="settings-row-label">{label}</span>
        {hint ? <span className="settings-row-hint">{hint}</span> : null}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange?.(e.target.checked)} />
      <span className="settings-switch">
        <span />
      </span>
    </label>
  );
}

export default function AdvancedSettings({ draft, onChange, user, toast }) {
  const [debugOpen, setDebugOpen] = useState(false);
  const set = (patch) => onChange({ ...draft, ...patch });

  const debugInfo = {
    app: 'Parallax web',
    userId: user?.id || null,
    username: user?.username || null,
    viewport: typeof window !== 'undefined' ? `${window.innerWidth}×${window.innerHeight}` : null,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
    serviceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    push: typeof window !== 'undefined' && 'PushManager' in window,
    notifications: typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported',
    screen: typeof window !== 'undefined' && window.screen ? `${window.screen.width}×${window.screen.height}` : null,
    language: typeof navigator !== 'undefined' ? navigator.language : null,
    online: typeof navigator !== 'undefined' ? navigator.onLine : null,
  };

  function copyDebug() {
    try {
      navigator.clipboard.writeText(JSON.stringify(debugInfo, null, 2));
      toast?.('Debug info copied', 'success');
    } catch {
      toast?.('Could not copy debug info', 'error');
    }
  }

  function clearLocalCache() {
    if (
      !window.confirm(
        "Clear local cache? This resets stored preferences (theme, appearance, sounds) and reloads. You'll stay signed in."
      )
    )
      return;
    try {
      const keep = localStorage.getItem('parallax_token');
      const keys = Object.keys(localStorage).filter((k) => k.startsWith('parallax_') && k !== 'parallax_token');
      keys.forEach((k) => localStorage.removeItem(k));
      if (keep) localStorage.setItem('parallax_token', keep);
      window.location.reload();
    } catch {
      toast?.('Could not clear local cache', 'error');
    }
  }

  return (
    <div className="settings-section advanced-settings">
      <div className="settings-subhead">Streamer Mode</div>
      <div className="sec-block">
        <SwitchRow
          label="Enable Streamer Mode"
          hint="Blurs your username and email in the app, hides server invite codes, and silences sounds and desktop notifications while you're live."
          checked={!!draft.streamerMode}
          onChange={(v) => {
            set({ streamerMode: v });
            toast?.(v ? 'Streamer Mode on' : 'Streamer Mode off', 'success');
          }}
        />
        <p className="settings-muted">
          Nothing is hidden from other people — this only changes what's visible on your screen.
        </p>
      </div>

      <div className="settings-subhead">Developer Tools</div>
      <div className="sec-block">
        <SwitchRow
          label="Show IDs"
          hint="Marks elements with their Parallax-style snowflake IDs where available (useful when reporting bugs)."
          checked={!!(draft.advanced && draft.advanced.showIds)}
          onChange={(v) => set({ advanced: { ...(draft.advanced || {}), showIds: v } })}
        />
        <div className="sec-row">
          <span className="sec-row-main">
            <strong>Debug info</strong>
            <span className="settings-muted">Browser, viewport, push and notification support.</span>
          </span>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setDebugOpen((v) => !v)}>
            {debugOpen ? 'Hide' : 'Show'}
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={copyDebug}>
            Copy
          </button>
        </div>
        {debugOpen ? <pre className="debug-pre">{JSON.stringify(debugInfo, null, 2)}</pre> : null}
      </div>

      <div className="settings-subhead">Local Data</div>
      <div className="sec-block">
        <div className="sec-row">
          <span className="sec-row-main">
            <strong>Reset appearance</strong>
            <span className="settings-muted">Back to the default theme, density, fonts and filters.</span>
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => {
              onChange({
                ...draft,
                density: 'default',
                fontScale: 100,
                saturation: 100,
                contrast: 100,
                font: 'inter',
                colors: {},
              });
              toast?.('Appearance reset — save to keep it', 'success');
            }}
          >
            Reset
          </button>
        </div>
        <div className="sec-row">
          <span className="sec-row-main">
            <strong>Clear local cache</strong>
            <span className="settings-muted">Removes stored preferences and reloads. You stay signed in.</span>
          </span>
          <button type="button" className="btn btn-danger btn-small" onClick={clearLocalCache}>
            Clear &amp; Reload
          </button>
        </div>
      </div>

      <div className="settings-subhead">About</div>
      <div className="sec-block">
        <p className="settings-muted">
          Parallax — Different angles. Same room. All features are free; there is nothing to buy.
        </p>
      </div>
      <div className="settings-subhead">Hardware Acceleration</div>
      <div className="sec-block">
        <p className="settings-muted" data-testid="hardware-accel-note">
          Video calls, screen share and animations use your browser&apos;s own GPU acceleration. Parallax cannot
          toggle it from the page — enable &quot;Use hardware acceleration when available&quot; in your browser
          settings (Chrome/Edge: Settings → System, Firefox: Performance) and restart the browser if video feels
          choppy.
        </p>
      </div>
    </div>
  );
}
