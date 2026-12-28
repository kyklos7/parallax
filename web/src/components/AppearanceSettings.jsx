import React, { useRef } from 'react';
import { CheckIcon } from '../icons.jsx';
import { THEMES } from '../lib/theme.js';
import {
  APP_ICONS,
  COLOR_KEYS,
  FONT_STACKS,
  THEME_PRESETS,
  exportTheme,
  importTheme,
} from '../lib/prefs.js';

const THEME_SWATCHES = {
  sync: { frame: 'linear-gradient(90deg, #FBFBFB 0 50%, #202024 50% 100%)', low: 'linear-gradient(90deg, #F3F3F4 0 50%, #121214 50% 100%)', lower: 'linear-gradient(90deg, #FBFBFB 0 50%, #1A1A1E 50% 100%)', text: '#96979E' },
  light: { frame: '#FBFBFB', low: '#F3F3F4', lower: '#FBFBFB', text: '#2E2E34' },
  ash: { frame: '#36373E', low: '#2C2D32', lower: '#323339', text: '#F3F3F4' },
  dark: { frame: '#202024', low: '#121214', lower: '#1A1A1E', text: '#EFEFF1' },
  onyx: { frame: '#000000', low: '#000000', lower: '#000000', text: '#D4D5D8' },
};

export default function AppearanceSection({
  draft,
  onChange,
  theme,
  onThemeChange,
  messageDisplay,
  onMessageDisplayChange,
  toast,
}) {
  const fileRef = useRef(null);
  const set = (patch) => onChange({ ...draft, ...patch });

  function setColor(key, value) {
    onChange({ ...draft, colors: { ...(draft.colors || {}), [key]: value } });
  }

  function applyPreset(preset) {
    onChange({ ...draft, colors: { ...preset.colors } });
    toast?.(`${preset.name} palette applied — save to keep it`, 'success');
  }

  function handleExport() {
    const text = exportTheme(draft);
    try {
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'parallax-theme.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast?.('Theme exported as parallax-theme.json', 'success');
    } catch {
      toast?.('Could not export the theme', 'error');
    }
  }

  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const next = importTheme(String(reader.result || ''));
        onChange({ ...draft, ...next });
        toast?.('Theme imported — save to keep it', 'success');
      } catch (err) {
        toast?.(err.message || 'Could not import that theme', 'error');
      }
    };
    reader.onerror = () => toast?.('Could not read that file', 'error');
    reader.readAsText(file);
  }

  return (
    <div className="settings-section appearance-settings">
      <div className="settings-subhead">Theme</div>
      <div className="theme-grid">
        {THEMES.map((t) => {
          const sw = THEME_SWATCHES[t.id] || THEME_SWATCHES.dark;
          return (
            <button
              key={t.id}
              className={`theme-card ${theme === t.id ? 'active' : ''}`}
              onClick={() => onThemeChange?.(t.id)}
              aria-pressed={theme === t.id}
            >
              <span className="theme-preview" style={{ background: sw.frame }}>
                <span className="theme-preview-rail" style={{ background: sw.low }} />
                <span className="theme-preview-side" style={{ background: sw.lower }} />
                <span className="theme-preview-chat" style={{ background: sw.low }}>
                  <span className="theme-preview-line" style={{ background: sw.text }} />
                  <span className="theme-preview-line short" style={{ background: sw.text }} />
                </span>
              </span>
              <span className="theme-card-label">
                {theme === t.id ? <CheckIcon size={14} /> : null} {t.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="settings-subhead">Theme Settings</div>
      <label className="settings-toggle-row">
        <span className="settings-toggle-copy">
          <span className="settings-row-label">Sync across my devices</span>
          <span className="settings-row-hint">Keep your theme settings in sync wherever you sign in.</span>
        </span>
        <input
          type="checkbox"
          checked={!!draft.syncWithComputer}
          onChange={(e) => set({ syncWithComputer: e.target.checked })}
        />
        <span className="settings-switch">
          <span />
        </span>
      </label>
      <label className="settings-toggle-row">
        <span className="settings-toggle-copy">
          <span className="settings-row-label">Apply theme to other users&apos; profiles</span>
          <span className="settings-row-hint">Use your theme colours when you view other people&apos;s profiles.</span>
        </span>
        <input
          type="checkbox"
          checked={!!draft.applyToOtherProfiles}
          onChange={(e) => set({ applyToOtherProfiles: e.target.checked })}
        />
        <span className="settings-switch">
          <span />
        </span>
      </label>

      <div className="settings-subhead">Message Display</div>
      <div className="display-grid">
        <button
          className={`display-card ${messageDisplay === 'cozy' ? 'active' : ''}`}
          onClick={() => onMessageDisplayChange?.('cozy')}
          aria-pressed={messageDisplay === 'cozy'}
        >
          <div className="display-preview cozy">
            <span className="dp-avatar" />
            <span className="dp-lines">
              <span className="dp-line strong" />
              <span className="dp-line" />
            </span>
          </div>
          <div className="display-card-title">Cozy</div>
          <div className="display-card-sub">Comfortable spacing with avatars and timestamps.</div>
        </button>
        <button
          className={`display-card ${messageDisplay === 'compact' ? 'active' : ''}`}
          onClick={() => onMessageDisplayChange?.('compact')}
          aria-pressed={messageDisplay === 'compact'}
        >
          <div className="display-preview compact">
            <span className="dp-time" />
            <span className="dp-lines">
              <span className="dp-line strong" />
              <span className="dp-line short" />
            </span>
          </div>
          <div className="display-card-title">Compact</div>
          <div className="display-card-sub">Fit more messages on screen, single-line groups.</div>
        </button>
      </div>

      <div className="settings-subhead">Text &amp; Zoom</div>
      <div className="field">
        <label htmlFor="font-scale">
          FONT SCALE — {draft.fontScale}%{' '}
          {draft.fontScale !== 100 ? (
            <button type="button" className="link-btn" onClick={() => set({ fontScale: 100 })}>
              Reset
            </button>
          ) : null}
        </label>
        <input
          id="font-scale"
          type="range"
          min="80"
          max="140"
          step="5"
          value={draft.fontScale}
          onChange={(e) => set({ fontScale: Number(e.target.value) })}
        />
        <div className="settings-row-hint">Scales the whole interface, like browser zoom.</div>
      </div>
      <div className="field">
        <label htmlFor="appearance-font">FONT</label>
        <select id="appearance-font" value={draft.font} onChange={(e) => set({ font: e.target.value })}>
          {FONT_STACKS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <div className="settings-row-hint">Used for chat, menus and settings.</div>
      </div>

      <div className="settings-subhead">Colour Filters</div>
      <div className="field">
        <label htmlFor="appearance-saturation">
          SATURATION — {draft.saturation}%{' '}
          {draft.saturation !== 100 ? (
            <button type="button" className="link-btn" onClick={() => set({ saturation: 100 })}>
              Reset
            </button>
          ) : null}
        </label>
        <input
          id="appearance-saturation"
          type="range"
          min="0"
          max="200"
          step="5"
          value={draft.saturation}
          onChange={(e) => set({ saturation: Number(e.target.value) })}
        />
      </div>
      <div className="field">
        <label htmlFor="appearance-contrast">
          CONTRAST — {draft.contrast}%{' '}
          {draft.contrast !== 100 ? (
            <button type="button" className="link-btn" onClick={() => set({ contrast: 100 })}>
              Reset
            </button>
          ) : null}
        </label>
        <input
          id="appearance-contrast"
          type="range"
          min="50"
          max="175"
          step="5"
          value={draft.contrast}
          onChange={(e) => set({ contrast: Number(e.target.value) })}
        />
      </div>

      <div className="settings-subhead">App Icon</div>
      <div className="app-icon-grid" role="radiogroup" aria-label="App icon">
        {APP_ICONS.map((icon) => (
          <button
            key={icon.id}
            type="button"
            role="radio"
            aria-checked={(draft.appIcon || 'default') === icon.id}
            aria-label={icon.label}
            title={icon.label}
            data-testid={`app-icon-${icon.id}`}
            className={`app-icon-option ${(draft.appIcon || 'default') === icon.id ? 'active' : ''}`}
            style={{ background: `linear-gradient(135deg, ${icon.from}, ${icon.to})` }}
            onClick={() => {
              set({ appIcon: icon.id });
              toast?.(`App icon: ${icon.label} — save to keep it`, 'success');
            }}
          >
            <span className="app-icon-glyph">
              <i />
              <i />
            </span>
            <span className="app-icon-label">{icon.label}</span>
          </button>
        ))}
      </div>
      <div className="settings-subhead">Custom Colours</div>
      <div className="theme-presets">
        {THEME_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="theme-preset"
            onClick={() => applyPreset(preset)}
            title={`Apply the ${preset.name} palette`}
          >
            <span className="theme-preset-swatches" aria-hidden="true">
              {['frame', 'lowest', 'lower', 'accent', 'composer'].map((k) => (
                <i key={k} style={{ background: preset.colors[k] }} />
              ))}
            </span>
            <span className="theme-preset-name">{preset.name}</span>
          </button>
        ))}
      </div>
      <div className="color-grid">
        {COLOR_KEYS.map(({ key, label }) => {
          const value = (draft.colors && draft.colors[key]) || '';
          const shown = value || '#202024';
          return (
            <div className="color-field" key={key}>
              <label htmlFor={`custom-${key}`}>{label.toUpperCase()}</label>
              <div className="color-field-row">
                <input
                  id={`custom-${key}`}
                  type="color"
                  value={shown}
                  onChange={(e) => setColor(key, e.target.value)}
                  aria-label={`${label} colour`}
                />
                <code>{value || 'theme default'}</code>
                {value ? (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      const next = { ...(draft.colors || {}) };
                      delete next[key];
                      onChange({ ...draft, colors: next });
                    }}
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      <div className="settings-row-actions">
        <button
          type="button"
          className="btn btn-ghost btn-small"
          onClick={() => onChange({ ...draft, colors: {} })}
          disabled={!draft.colors || Object.keys(draft.colors).length === 0}
        >
          Reset Colours
        </button>
        <button type="button" className="btn btn-ghost btn-small" onClick={handleExport}>
          Export Theme
        </button>
        <label className="btn btn-ghost btn-small">
          Import Theme
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label="Import theme file"
            onChange={(e) => {
              const f = e.target.files && e.target.files[0];
              e.target.value = '';
              handleImportFile(f);
            }}
          />
        </label>
      </div>
      <p className="settings-muted">
        Custom surfaces apply to dark-style themes. Light theme keeps its own palette so text stays readable.
      </p>
    </div>
  );
}
