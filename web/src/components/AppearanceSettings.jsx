import React, { useRef, useState } from 'react';
import { CheckIcon } from '../icons.jsx';
import { THEMES } from '../lib/theme.js';
import {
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

const COLOR_THEMES = [
  ['#a9d9c8', '#f6d6a8'], ['#f7c8d0', '#c8d6f7'], ['#f3e4b3', '#d4b3f3'], ['#b3f3d4', '#f3b3b3'],
  ['#d9c8f7', '#8fd6c9'], ['#f2e7c9', '#f0c9e7'], ['#b9c6f7', '#7fc7f7'], ['#f8e1f8', '#f9e6b3'],
  ['#e9e7f7', '#f7c9c0'], ['#f4a261', '#7c3aed'], ['#5fa8d3', '#c04b8f'], ['#8bbf6f', '#4a4f8a'],
  ['#b76e9c', '#4d7ea8'], ['#c98b4a', '#5b8a72'], ['#7a6bb5', '#c25b5b'], ['#5b8ab5', '#c9a24a'],
  ['#8f5bb5', '#4ac2a2'], ['#2f6fed', '#1b2a6b'],
];

function Toggle({ label, hint, checked, onChange, testId }) {
  return (
    <label className="settings-toggle-row app-toggle-row" data-testid={testId}>
      <span className="settings-toggle-copy">
        <span className="settings-row-label">{label}</span>
        {hint ? <span className="settings-row-hint">{hint}</span> : null}
      </span>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="settings-switch">
        <span />
      </span>
    </label>
  );
}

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
    <div className="appearance-settings">
      <div className="settings-section">
          <h3 className="app-h1">Theme</h3>

          <Toggle
            label="Same as Device Theme"
            hint="Match your device's light or dark mode."
            checked={theme === 'sync'}
            onChange={(v) => onThemeChange?.(v ? 'sync' : 'dark')}
            testId="app-same-as-device"
          />

          <div className="settings-subhead">Default Themes</div>
          <div className="app-theme-swatches" role="radiogroup" aria-label="Default themes">
            {THEMES.filter((t) => t.id !== 'sync').map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={theme === t.id}
                aria-label={t.label}
                title={t.label}
                className={`app-theme-swatch theme-card ${theme === t.id ? 'active' : ''}`}
                style={{ background: (THEME_SWATCHES[t.id] || THEME_SWATCHES.dark).frame }}
                onClick={() => onThemeChange?.(t.id)}
              >
                <span className="sr-only app-theme-label">{t.label}</span>
                {theme === t.id ? (
                  <span className="app-theme-check" aria-hidden="true">
                    <CheckIcon size={14} />
                  </span>
                ) : null}
              </button>
            ))}
            <button
              type="button"
              className="app-theme-swatch app-theme-sync"
              aria-label="Sync with computer"
              title="Sync with computer"
              data-testid="theme-sync-tile"
              onClick={() => onThemeChange?.('sync')}
            >
              <span className="app-theme-sync-icon" aria-hidden="true">
                ⟳
              </span>
            </button>
          </div>

          <div className="app-color-themes">
            <div className="app-color-themes-head">
              <span className="app-color-themes-title">Color Themes</span>
              <span className="app-color-themes-sub">All themes are free here — pick any palette.</span>
            </div>
            <div className="app-color-themes-grid">
              {THEME_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="theme-preset app-color-theme"
                  data-testid={`color-theme-${preset.id}`}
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
            <div className="app-color-swatches" aria-hidden="true">
              {COLOR_THEMES.map(([a, b], i) => (
                <span key={i} className="app-color-swatch" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} />
              ))}
            </div>
          </div>

          <Toggle
            label="Sync theme across my devices"
            checked={!!draft.syncWithComputer}
            onChange={(v) => set({ syncWithComputer: v })}
            testId="app-sync-devices"
          />
          <Toggle
            label="Apply theme to other users' profiles"
            checked={!!draft.applyToOtherProfiles}
            onChange={(v) => set({ applyToOtherProfiles: v })}
            testId="app-apply-other-profiles"
          />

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

          <div className="settings-subhead">Custom Colours</div>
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

          <div className="settings-subhead">Accessibility</div>
          <div className="field">
            <label htmlFor="a11y-chat-size">
              TEXT SIZE IN CHAT — {Number(draft.chatFontSize) || 16}px
            </label>
            <input
              id="a11y-chat-size"
              type="range"
              min="12"
              max="24"
              step="1"
              value={Number(draft.chatFontSize) || 16}
              onChange={(e) => set({ chatFontSize: Number(e.target.value) })}
              data-testid="a11y-chat-size"
            />
            <div className="settings-row-hint">Adjust the size of the chat font.</div>
          </div>
          <Toggle
            label="Always underline links"
            hint="Make links stand out more."
            checked={!!draft.underlineLinks}
            onChange={(v) => set({ underlineLinks: v })}
            testId="a11y-underline-links"
          />
          <Toggle
            label="Display Name Styles"
            hint="Enable display name styles — including font, effect, and color — across Parallax."
            checked={draft.displayNameStyles !== false}
            onChange={(v) => set({ displayNameStyles: v })}
            testId="a11y-display-name-styles"
          />
          <div className="field">
            <label htmlFor="a11y-saturation">
              SATURATION — {draft.saturation == null ? 100 : Number(draft.saturation)}%
            </label>
            <input
              id="a11y-saturation"
              type="range"
              min="0"
              max="100"
              step="5"
              value={draft.saturation == null ? 100 : Number(draft.saturation)}
              onChange={(e) => set({ saturation: Number(e.target.value) })}
              data-testid="a11y-saturation"
            />
            <div className="settings-row-hint">
              Reduce the saturation of colors within the app, for those with color sensitivities. Does not affect images, videos or role colors.
            </div>
          </div>
          <Toggle
            label="Apply saturation setting to custom colors"
            hint="Apply the above setting to custom color choices, like role colors."
            checked={!!draft.applySaturationCustom}
            onChange={(v) => set({ applySaturationCustom: v })}
            testId="a11y-saturation-custom"
          />
          <Toggle
            label="Enable High Contrast Mode"
            hint="Enhance visibility with bold colors and sharp contrast."
            checked={!!draft.highContrast}
            onChange={(v) => {
              set({ highContrast: v });
              toast?.(v ? 'High contrast enabled' : 'High contrast disabled', 'success');
            }}
            testId="a11y-high-contrast"
          />
          <div className="field">
            <label htmlFor="a11y-message-display-label">{'CHAT MESSAGE DISPLAY'}</label>
            <select
              id="a11y-message-display-label"
              value={messageDisplay === 'compact' ? 'compact' : 'cozy'}
              onChange={(e) => onMessageDisplayChange?.(e.target.value)}
            >
              <option value="cozy">Cozy</option>
              <option value="compact">Compact</option>
            </select>
          </div>
      </div>
    </div>
  );
}
