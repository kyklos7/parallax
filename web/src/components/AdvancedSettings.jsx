import React from 'react';
import { LanguageTimePage } from './SystemSettingsPages.jsx';

export default function AdvancedSettings({ draft, onChange, toast }) {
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
      <div className="settings-subhead">Language &amp; Time</div>
      <LanguageTimePage toast={toast} />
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

    </div>
  );
}
