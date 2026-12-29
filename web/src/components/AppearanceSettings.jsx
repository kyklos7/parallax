import React, { useRef, useState } from 'react';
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

// Discord's default theme swatch order (the 5 shipped themes, with Sync as the
// mixed light/dark swatch and a "refresh" style sync-to-device tile).
const DEFAULT_SWATCHES = [
  { id: 'light', label: 'Light', bg: '#FBFBFB' },
  { id: 'ash', label: 'Ash', bg: '#36373E' },
  { id: 'dark', label: 'Dark', bg: '#202024' },
  { id: 'onyx', label: 'Onyx', bg: '#000000' },
  { id: 'sync', label: 'Sync with computer', bg: null },
];

const COLOR_THEMES = [
  ['#a9d9c8', '#f6d6a8'], ['#f7c8d0', '#c8d6f7'], ['#f3e4b3', '#d4b3f3'], ['#b3f3d4', '#f3b3b3'],
  ['#d9c8f7', '#8fd6c9'], ['#f2e7c9', '#f0c9e7'], ['#b9c6f7', '#7fc7f7'], ['#f8e1f8', '#f9e6b3'],
  ['#e9e7f7', '#f7c9c0'], ['#f4a261', '#7c3aed'], ['#5fa8d3', '#c04b8f'], ['#8bbf6f', '#4a4f8a'],
  ['#b76e9c', '#4d7ea8'], ['#c98b4a', '#5b8a72'], ['#7a6bb5', '#c25b5b'], ['#5b8ab5', '#c9a24a'],
  ['#8f5bb5', '#4ac2a2'], ['#2f6fed', '#1b2a6b'],
];

const TYPING_TEXT_OPTIONS = ['is typing...', 'is thinking...', 'is vibing...', 'is cooking...'];
const TYPING_ANIMATIONS = ['None', 'Glow', 'Wiggle', 'Pulse'];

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

function Radio({ name, label, checked, onChange }) {
  return (
    <label className="app-radio">
      <input type="radio" name={name} checked={!!checked} onChange={() => onChange(true)} />
      <span className="app-radio-dot" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}

function Subnav({ tabs, active, onSelect }) {
  return (
    <div className="app-subnav" role="tablist" aria-label="Appearance sections">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          className={`app-subnav-item ${active === t.id ? 'active' : ''}`}
          data-testid={`appearance-tab-${t.id}`}
          onClick={() => onSelect(t.id)}
        >
          {t.label}
          {t.beta ? <span className="app-beta">BETA</span> : null}
        </button>
      ))}
    </div>
  );
}

function RelatedAccessibility({ onOpenAccessibility }) {
  return (
    <div className="app-related">
      <div className="app-related-title">Related Settings</div>
      <button type="button" className="app-related-card" onClick={() => onOpenAccessibility?.()}>
        <span className="app-related-icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-1 5h2l.6 3.2 3.4 1.1-.6 1.9-2.6-.8L13 19h-2l-.8-6.6-2.6.8-.6-1.9 3.4-1.1L11 7Z" />
          </svg>
        </span>
        <span className="app-related-copy">
          <span className="app-related-title2">Accessibility</span>
          <span className="app-related-sub">Change saturation of colors, enable high-contrast mode, and more</span>
        </span>
        <span className="app-related-chevron" aria-hidden="true">
          ›
        </span>
      </button>
    </div>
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
  onOpenAccessibility,
}) {
  const fileRef = useRef(null);
  const [tab, setTab] = useState('theme');
  const set = (patch) => onChange({ ...draft, ...patch });

  const TABS = [
    { id: 'theme', label: 'Theme' },
    { id: 'app-icon', label: 'App Icon' },
    { id: 'messages', label: 'Messages' },
    { id: 'chat-box', label: 'Chat Box' },
    { id: 'typing', label: 'Typing Indicator', beta: true },
    { id: 'search', label: 'Search' },
    { id: 'streamer', label: 'Streamer Mode' },
  ];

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
    <div className="appearance-settings app-with-subnav">
      <Subnav tabs={TABS} active={tab} onSelect={setTab} />

      {tab === 'theme' ? (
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

          <div className="app-promo-card">
            <span className="app-promo-art" aria-hidden="true" />
            <span className="app-promo-copy">
              <span className="app-promo-title">Make Parallax look juuust right</span>
              <span className="app-promo-sub">Create your own custom theme to make Parallax uniquely yours.</span>
            </span>
            <button type="button" className="btn btn-primary btn-small" onClick={() => setTab('theme')}>
              Try it out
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

          <RelatedAccessibility onOpenAccessibility={onOpenAccessibility} />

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
        </div>
      ) : null}

      {tab === 'app-icon' ? (
        <div className="settings-section">
          <h3 className="app-h1">App Icon</h3>
          <p className="app-sub">Change the Parallax in-app icon.</p>
          <div className="app-icon-head">
            <span className="app-icon-preview">
              <span className="app-icon-preview-glyph" />
            </span>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => toast?.('Icon preview refreshed', 'success')}>
              Preview Icon
            </button>
          </div>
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
          <p className="settings-muted">Every icon is available — no unlocks needed.</p>
          <div className="settings-subhead">Messages</div>
          <Toggle
            label="Show images, videos, and lolcats..."
            hint="When posted as links to chat"
            checked={draft.showImagesLinks !== false}
            onChange={(v) => set({ showImagesLinks: v })}
            testId="app-show-links-media"
          />
          <Toggle
            label="When uploaded directly to Parallax"
            checked={draft.showImagesUploads !== false}
            onChange={(v) => set({ showImagesUploads: v })}
            testId="app-show-upload-media"
          />
          <Toggle
            label="Show embeds and link previews"
            checked={draft.showEmbeds !== false}
            onChange={(v) => set({ showEmbeds: v })}
            testId="app-show-embeds"
          />
        </div>
      ) : null}

      {tab === 'messages' ? (
        <div className="settings-section">
          <h3 className="app-h1">Messages</h3>
          <div className="settings-subhead">Show images, videos, and lolcats...</div>
          <Toggle
            label="When posted as links to chat"
            checked={draft.showImagesLinks !== false}
            onChange={(v) => set({ showImagesLinks: v })}
          />
          <Toggle
            label="When uploaded directly to Parallax"
            checked={draft.showImagesUploads !== false}
            onChange={(v) => set({ showImagesUploads: v })}
          />
          <Toggle
            label="Show embeds and link previews"
            checked={draft.showEmbeds !== false}
            onChange={(v) => set({ showEmbeds: v })}
          />
          <Toggle
            label="Show emoji reactions"
            checked={draft.showEmojiReactions !== false}
            onChange={(v) => set({ showEmojiReactions: v })}
          />
          <div className="app-select-row">
            <span className="settings-row-label">Show spoiler content</span>
            <select value={draft.spoilerContent || 'click'} onChange={(e) => set({ spoilerContent: e.target.value })}>
              <option value="click">On click</option>
              <option value="always">Always</option>
              <option value="never">Never</option>
            </select>
          </div>
          <Toggle
            label="Open threads in split view"
            checked={draft.openThreadsSplit !== false}
            onChange={(v) => set({ openThreadsSplit: v })}
          />
          <Toggle
            label="Show user avatars"
            hint="To hide avatars, go to Accessibility and select Compact under Chat Message Display."
            checked={draft.showUserAvatars !== false}
            onChange={(v) => set({ showUserAvatars: v })}
          />
          <Toggle
            label="Show Favorites server"
            hint="Your Favorites stay saved, even if you toggle this off. Learn more."
            checked={!!draft.showFavoritesServer}
            onChange={(v) => set({ showFavoritesServer: v })}
          />
          <RelatedAccessibility onOpenAccessibility={onOpenAccessibility} />
        </div>
      ) : null}

      {tab === 'chat-box' ? (
        <div className="settings-section">
          <h3 className="app-h1">Chat Box</h3>
          <Toggle
            label="Preview emoji, mentions, and markdown syntax as you type"
            checked={draft.previewMarkdown !== false}
            onChange={(v) => set({ previewMarkdown: v })}
          />
          <Toggle
            label="Automatically convert emoticons in your messages to emoji"
            hint="For example, when you type :) Parallax will convert it to 🙂"
            checked={draft.convertEmoticons !== false}
            onChange={(v) => set({ convertEmoticons: v })}
          />
          <Toggle
            label="Show stickers in autocomplete results"
            checked={!!draft.stickerAutocomplete}
            onChange={(v) => set({ stickerAutocomplete: v })}
          />
          <Toggle
            label="Show send message button"
            checked={!!draft.showSendButton}
            onChange={(v) => set({ showSendButton: v })}
          />
        </div>
      ) : null}

      {tab === 'typing' ? (
        <div className="settings-section">
          <h3 className="app-h1">
            Typing Indicator <span className="app-beta">BETA</span>
          </h3>
          <p className="app-sub">When you're typing, others will see this instead of the default typing indicator.</p>
          <div className="settings-subhead">Preview</div>
          <div className="typing-preview-card">
            <div className="typing-preview-head">
              <span className="typing-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="typing-preview-name">Kyklos</span>{' '}
              <span className="typing-preview-text">{draft.typingText || 'is typing...'}</span>
            </div>
            <div className="typing-preview-composer">
              <span className="typing-preview-plus" aria-hidden="true">
                +
              </span>
              <span className="typing-preview-placeholder">Message @Kyklos</span>
            </div>
            <div className="typing-preview-promo">Add emojis and swap "is typing..." for something that fits your vibe.</div>
          </div>
          <div className="app-select-row">
            <span className="settings-row-label">
              Emojis{' '}
              <span className="app-hint-icon" aria-hidden="true">
                ?
              </span>
            </span>
            <div className="typing-emoji-slots">
              {(draft.typingEmojis || ['', '', '']).slice(0, 3).map((em, i) => (
                <span key={i} className="typing-emoji-slot">
                  {em || '🙂'}
                </span>
              ))}
            </div>
          </div>
          <div className="app-select-row">
            <span className="settings-row-label">Animation</span>
            <select
              value={draft.typingAnimation || 'none'}
              onChange={(e) => set({ typingAnimation: e.target.value })}
            >
              {TYPING_ANIMATIONS.map((a) => (
                <option key={a} value={a.toLowerCase()}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <div className="app-select-row">
            <span className="settings-row-label">Typing text</span>
            <select value={draft.typingText || 'is typing...'} onChange={(e) => set({ typingText: e.target.value })}>
              {TYPING_TEXT_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      {tab === 'search' ? (
        <div className="settings-section">
          <h3 className="app-h1">Search</h3>
          <div className="settings-subhead">By default, searching in DMs...</div>
          <Radio
            name="search-dms"
            label="Searches only in the selected DM"
            checked={(draft.searchDmsDefault || 'selected') === 'selected'}
            onChange={() => set({ searchDmsDefault: 'selected' })}
          />
          <Radio
            name="search-dms"
            label="Searches across all my DMs"
            checked={draft.searchDmsDefault === 'all'}
            onChange={() => set({ searchDmsDefault: 'all' })}
          />
        </div>
      ) : null}

      {tab === 'streamer' ? (
        <div className="settings-section">
          <h3 className="app-h1">Streamer Mode</h3>
          <Toggle
            label="Enable Streamer Mode"
            hint="Streamer Mode hides your personal info so others watching your stream can't see it."
            checked={!!draft.streamerMode}
            onChange={(v) => set({ streamerMode: v })}
            testId="streamer-enable"
          />
          <Toggle
            label="Automatically enable Streamer Mode if OBS or XSplit are running"
            checked={!!draft.streamerAuto}
            onChange={(v) => set({ streamerAuto: v })}
          />
          <div className="settings-subhead">If Streamer Mode is enabled...</div>
          <Toggle
            label="Hide my personal information, such as email, connected accounts, and notes"
            checked={draft.streamerHidePersonal !== false}
            onChange={(v) => set({ streamerHidePersonal: v })}
          />
          <Toggle
            label="Hide invite links to my Parallax servers"
            checked={draft.streamerHideInvites !== false}
            onChange={(v) => set({ streamerHideInvites: v })}
          />
          <Toggle
            label="Disable all sound effects"
            checked={draft.streamerDisableSounds !== false}
            onChange={(v) => set({ streamerDisableSounds: v })}
          />
          <Toggle
            label="Disable notifications"
            checked={draft.streamerDisableNotifications !== false}
            onChange={(v) => set({ streamerDisableNotifications: v })}
          />
          <Toggle
            label="Hide Parallax Window from Screen Capture"
            hint="Hides most Parallax windows from most screen capture software."
            checked={!!draft.streamerHideWindow}
            onChange={(v) => set({ streamerHideWindow: v })}
          />
          <div className="app-select-row">
            <span className="settings-row-label">Hide overlay widgets</span>
            <select
              value={draft.streamerHideWidgets || 'all'}
              onChange={(e) => set({ streamerHideWidgets: e.target.value })}
            >
              <option value="all">Select...</option>
              <option value="all">Hide all</option>
              <option value="voice">Hide voice widgets</option>
              <option value="none">Don't hide</option>
            </select>
          </div>
        </div>
      ) : null}
    </div>
  );
}
