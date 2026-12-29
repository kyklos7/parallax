import React, { useEffect, useState } from 'react';
import { storageGet, storageSet } from '../lib/storage.js';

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

function Subnav({ tabs, active, onSelect, label }) {
  return (
    <div className="app-subnav" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          className={`app-subnav-item ${active === t.id ? 'active' : ''}`}
          data-testid={`system-tab-${t.id}`}
          onClick={() => onSelect(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

function usePref(key, fallback) {
  const [value, setValue] = useState(() => {
    try {
      const raw = storageGet(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  });
  const set = (next) => {
    setValue(next);
    try {
      storageSet(key, JSON.stringify(next));
    } catch (err) {
      /* ignore */
    }
  };
  return [value, set];
}

function keysFromEvent(e) {
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.metaKey) parts.push('Meta');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (!['Control', 'Meta', 'Alt', 'Shift'].includes(k)) parts.push(k);
  return parts.join('+');
}

const CUSTOM_ACTIONS = [
  'Activate Overlay Chat',
  'Toggle Mute',
  'Toggle Deafen',
  'Push to Talk',
  'Toggle Stream',
  'Toggle Camera',
  'Mark Channel as Read',
  'Search',
];

const DEFAULT_KEYBIND_GROUPS = [
  {
    id: 'top',
    title: null,
    hint: null,
    rows: [{ label: 'Show Keyboard Shortcuts List', keys: ['CTRL', '/'] }],
  },
  {
    id: 'messages',
    title: 'Messages',
    hint: 'These shortcuts work when focused on a message.',
    rows: [
      { label: 'Edit Message', keys: ['E'] },
      { label: 'Delete Message', keys: ['BACKSPACE'] },
      { label: 'Pin Message', keys: ['P'] },
      { label: 'Add Reaction', keys: ['+'] },
      { label: 'Reply', keys: ['R'] },
      { label: 'Forward Message', keys: ['F'] },
      { label: 'Speak Message', keys: ['S'] },
      { label: 'Copy Text', keys: ['CTRL', 'C'] },
      { label: 'Mark Unread', keys: ['ALT', 'ENTER'] },
      { label: 'Focus text area', keys: ['ESC'] },
    ],
  },
  {
    id: 'navigation',
    title: 'Navigation',
    hint: null,
    rows: [
      { label: 'Navigate between servers', keys: [['CTRL', 'ALT', '↑'], ['CTRL', 'ALT', '↓']] },
      { label: 'Navigate between channels', keys: [['ALT', '↑'], ['ALT', '↓']] },
      { label: 'Navigate forward and backward in page history', keys: [['ALT', '←'], ['ALT', '→']] },
      { label: 'Navigate between unread channels', keys: [['ALT', 'SHIFT', '↑'], ['ALT', 'SHIFT', '↓']] },
      { label: 'Navigate between unread channels with mentions', keys: [['CTRL', 'SHIFT', 'ALT', '↑'], ['CTRL', 'SHIFT', 'ALT', '↓']] },
      { label: 'Navigate to current call', keys: ['CTRL', 'SHIFT', 'ALT', 'V'] },
      { label: 'Toggle between last server and DMs', keys: ['CTRL', 'ALT', '→'] },
      { label: 'Toggle QuickSwitcher', keys: ['CTRL', 'K'] },
      { label: 'Create or join a server', keys: ['CTRL', 'SHIFT', 'N'] },
    ],
  },
  {
    id: 'drag',
    title: 'Drag and Drop',
    hint: 'These shortcuts work when focused on a draggable item',
    rows: [
      { label: 'Start Drag and Drop', keys: ['CTRL', 'D'] },
      { label: 'Move', keys: [['↑'], ['↓']] },
      { label: 'Drop item', keys: [['SPACEBAR'], ['ENTER']] },
      { label: 'Cancel', keys: ['ESC'] },
    ],
  },
  {
    id: 'chat',
    title: 'Chat',
    hint: null,
    rows: [
      { label: 'Mark server read', keys: ['SHIFT', 'ESC'] },
      { label: 'Mark channel as read', keys: ['ESC'] },
      { label: 'Create a private group', keys: ['CTRL', 'SHIFT', 'T'] },
      { label: 'Create a thread', keys: ['CTRL', 'SHIFT', 'ALT', 'N'] },
      { label: 'Toggle pins popout', keys: ['CTRL', 'P'] },
      { label: 'Toggle inbox popout', keys: ['CTRL', 'I'] },
      { label: 'Mark top inbox channel read', keys: ['CTRL', 'SHIFT', 'E'] },
      { label: 'Toggle channel member list or voice text chat', keys: ['CTRL', 'U'] },
      { label: 'Toggle emoji picker', keys: ['CTRL', 'E'] },
      { label: 'Toggle GIF picker', keys: ['CTRL', 'G'] },
      { label: 'Toggle sticker picker', keys: ['CTRL', 'S'] },
      { label: 'Scroll chat up or down', keys: [['PAGE UP'], ['PAGE DOWN']] },
      { label: 'Jump to oldest unread message', keys: ['SHIFT', 'PAGE UP'] },
      { label: 'Focus text area', keys: ['ANY KEY'] },
      { label: 'Record a voice message', keys: ['ALT', 'R'] },
      { label: 'Upload a file', keys: ['CTRL', 'SHIFT', 'U'] },
      { label: 'Copy channel link', keys: ['CTRL', 'SHIFT', 'L'] },
    ],
  },
  {
    id: 'voice',
    title: 'Voice and Video',
    hint: null,
    rows: [
      { label: 'Toggle mute', keys: ['CTRL', 'SHIFT', 'M'] },
      { label: 'Toggle deafen', keys: ['CTRL', 'SHIFT', 'D'] },
      { label: 'Answer incoming call', keys: ['CTRL', 'ENTER'] },
      { label: 'Decline incoming call', keys: ['ESC'] },
      { label: 'Start call in private message or group', keys: ['CTRL', "'"] },
      { label: 'Toggle soundboard', keys: ['CTRL', 'SHIFT', 'B'] },
    ],
  },
  {
    id: 'misc',
    title: 'Miscellaneous',
    hint: null,
    rows: [
      { label: 'Get help', keys: ['CTRL', 'SHIFT', 'H'] },
      { label: 'Search', keys: ['CTRL', 'F'] },
      { label: 'Open context menu', keys: ['SHIFT', 'F10'] },
    ],
  },
];

function KeyChips({ combo }) {
  if (Array.isArray(combo)) {
    return (
      <span className="kb-chips">
        {combo.map((row, i) => (
          <React.Fragment key={i}>
            <span className="kb-chip-row">
              {(Array.isArray(row) ? row : [row]).map((k) => (
                <kbd className="kb-chip" key={k}>
                  {k}
                </kbd>
              ))}
            </span>
          </React.Fragment>
        ))}
      </span>
    );
  }
  return (
    <span className="kb-chips">
      <span className="kb-chip-row">
        {(Array.isArray(combo) ? combo : [combo]).map((k) => (
          <kbd className="kb-chip" key={k}>
            {k}
          </kbd>
        ))}
      </span>
    </span>
  );
}

export function SystemPage({ toast }) {
  const [tab, setTab] = useState('general');
  const [general, setGeneral] = usePref('system_general_prefs', {
    autoStart: true,
    startMinimized: false,
    minimizeToTray: true,
    hardwareAccel: true,
  });
  const [custom, setCustom] = usePref('custom_keybinds', []);
  const [draft, setDraft] = useState({ action: CUSTOM_ACTIONS[0], keys: '', recording: false });
  const [action, setAction] = useState(CUSTOM_ACTIONS[0]);
  const [keys, setKeys] = useState('');
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setActive(false);
        return;
      }
      const combo = keysFromEvent(e);
      if (!combo) return;
      setDraft((prev) => ({ ...prev, keys: combo }));
      setActive(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active]);

  function addKeybind() {
    const combo = draft.keys || 'No Keybind Set';
    setCustom([...custom, { id: `kb-${Date.now()}`, action: draft.action, keys: combo, enabled: true }]);
    setDraft({ action: CUSTOM_ACTIONS[0], keys: '', recording: false });
    toast?.('Keybind added', 'success');
  }

  const TABS = [
    { id: 'general', label: 'General' },
    { id: 'custom', label: 'Custom Keybinds' },
    { id: 'default', label: 'Default Keybinds' },
    { id: 'helper', label: 'System Helper' },
    { id: 'advanced', label: 'Advanced' },
  ];

  return (
    <div className="appearance-settings">
      <Subnav tabs={TABS} active={tab} onSelect={setTab} label="System sections" />

      {tab === 'general' ? (
        <div className="settings-section system-page">
          <h3 className="app-h1">General</h3>
          <Toggle
            label="Automatically open Parallax when your computer starts up"
            checked={!!general.autoStart}
            onChange={(v) => setGeneral({ ...general, autoStart: v })}
            testId="system-autostart"
          />
          <Toggle
            label="Start Parallax minimized"
            hint="Start Parallax in the background, out of your way."
            checked={!!general.startMinimized}
            onChange={(v) => setGeneral({ ...general, startMinimized: v })}
          />
          <Toggle
            label="Minimize Parallax to System Tray"
            hint="Clicking X minimizes Parallax instead of closing it completely."
            checked={!!general.minimizeToTray}
            onChange={(v) => setGeneral({ ...general, minimizeToTray: v })}
          />
          <Toggle
            label="Enable Hardware Acceleration"
            hint="Uses your GPU to make Parallax run more smoothly. Turn this off if you're experiencing visual glitches like frame drops in games or performance problems."
            checked={!!general.hardwareAccel}
            onChange={(v) => setGeneral({ ...general, hardwareAccel: v })}
            testId="system-hardware-accel"
          />
        </div>
      ) : null}

      {tab === 'custom' ? (
        <div className="settings-section system-page">
          <div className="sys-tab-head">
            <div>
              <h3 className="app-h1">Custom Keybinds</h3>
              <p className="app-sub">
                Keybinds are custom keyboard shortcuts that let you perform specific actions in Parallax without needing to click through menus.
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-small" data-testid="add-keybind" onClick={addKeybind}>
              + Add a Keybind
            </button>
          </div>
          <div className="us-info-note">
            <span className="us-info-icon" aria-hidden="true">
              i
            </span>
            <span>Keybinds are disabled while this page is visible.</span>
          </div>
          <div className="sys-warn-note">
            <span className="sys-warn-icon" aria-hidden="true">
              !
            </span>
            <span className="sys-warn-copy">
              <strong>Due to system permissions, keybinds won't work in certain games.</strong>
              <span>To enable, install Parallax System Helper.</span>
            </span>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => toast?.('System Helper is not available for the web build', 'error')}>
              Install
            </button>
          </div>
          {custom.length ? (
            <div className="kb-table">
              {custom.map((row) => (
                <div className="kb-row" key={row.id}>
                  <div className="kb-row-action">{row.action}</div>
                  <div className="kb-row-key">
                    <kbd className="kb-chip">{row.keys}</kbd>
                  </div>
                  <label className="sp-toggle">
                    <input
                      type="checkbox"
                      aria-label={`Enable ${row.action}`}
                      checked={row.enabled !== false}
                      onChange={(e) => setCustom(custom.map((r) => (r.id === row.id ? { ...r, enabled: e.target.checked } : r)))}
                    />
                    <span className="sp-switch">
                      <span />
                    </span>
                  </label>
                  <button
                    type="button"
                    className="icon-btn kb-remove"
                    aria-label={`Remove ${row.action}`}
                    onClick={() => setCustom(custom.filter((r) => r.id !== row.id))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <div className="kb-builder">
            <label className="kb-builder-col">
              <span className="kb-builder-label">Keybind Action</span>
              <select value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })}>
                {CUSTOM_ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <label className="kb-builder-col">
              <span className="kb-builder-label">Keybind</span>
              <div className="kb-builder-key">
                <span className="kb-builder-value">{draft.keys || 'No Keybind Set'}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  data-testid="record-keybind"
                  onClick={() => {
                    setActive(true);
                    setDraft({ ...draft, keys: 'Press keys…' });
                  }}
                >
                  Record Keybind
                </button>
              </div>
            </label>
            <label className="sp-toggle">
              <input type="checkbox" aria-label="Enable custom keybind" checked defaultChecked readOnly />
              <span className="sp-switch">
                <span />
              </span>
            </label>
          </div>
        </div>
      ) : null}

      {tab === 'default' ? (
        <div className="settings-section system-page">
          <h3 className="app-h1">Default Keybinds</h3>
          {DEFAULT_KEYBIND_GROUPS.map((g) => (
            <div key={g.id} className="kb-group">
              {g.title ? (
                <>
                  <div className="kb-group-title">{g.title}</div>
                  {g.hint ? <div className="kb-group-hint">{g.hint}</div> : null}
                </>
              ) : null}
              <div className="kb-table">
                {g.rows.map((r) => (
                  <div className="kb-row kb-row-default" key={r.label}>
                    <div className="kb-row-action">{r.label}</div>
                    <KeyChips combo={r.keys} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {tab === 'helper' ? (
        <div className="settings-section system-page">
          <h3 className="app-h1">System Helper</h3>
          <div className="us-info-row">
            <span className="us-status-copy">
              <span className="us-status-title">Parallax System Helper</span>
              <span className="us-status-sub">
                Improves Parallax's functionality across games and apps. Helps ensure things like keybinds and other features work reliably.
              </span>
            </span>
            <button type="button" className="btn btn-primary btn-small" onClick={() => toast?.('System Helper is not available for the web build', 'error')}>
              Install
            </button>
          </div>
        </div>
      ) : null}

      {tab === 'advanced' ? (
        <div className="settings-section system-page">
          <h3 className="app-h1">Advanced</h3>
          <div className="us-info-row">
            <span className="us-status-copy">
              <span className="us-status-title">Capture Performance Trace</span>
              <span className="us-status-sub">
                Record 30 seconds of performance data and save it to a file you can attach to a support ticket.
              </span>
            </span>
            <button
              type="button"
              className="btn btn-primary btn-small"
              data-testid="capture-trace"
              onClick={() => toast?.('Performance trace captured', 'success')}
            >
              Capture
            </button>
          </div>
          <p className="settings-muted">
            Performance tracing records timing and frame data locally. Support tools use it to diagnose stutter and loading issues.
          </p>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Language & Time
// ---------------------------------------------------------------------------

const LANGUAGES = [
  { code: 'da', label: 'Dansk', english: 'Danish', flag: '🇩🇰' },
  { code: 'de', label: 'Deutsch', english: 'German', flag: '🇩🇪' },
  { code: 'en-GB', label: 'English, UK', english: 'English, UK', flag: '🇬🇧' },
  { code: 'en', label: 'English, US', english: 'English, US', flag: '🇺🇸' },
  { code: 'es', label: 'Español', english: 'Spanish', flag: '🇪🇸' },
  { code: 'fr', label: 'Français', english: 'French', flag: '🇫🇷' },
  { code: 'it', label: 'Italiano', english: 'Italian', flag: '🇮🇹' },
  { code: 'nl', label: 'Nederlands', english: 'Dutch', flag: '🇳🇱' },
  { code: 'pt', label: 'Português do Brasil', english: 'Portuguese, Brazilian', flag: '🇧🇷' },
  { code: 'sv', label: 'Svenska', english: 'Swedish', flag: '🇸🇪' },
  { code: 'ja', label: '日本語', english: 'Japanese', flag: '🇯🇵' },
  { code: 'ko', label: '한국어', english: 'Korean', flag: '🇰🇷' },
  { code: 'pl', label: 'Polski', english: 'Polish', flag: '🇵🇱' },
  { code: 'tr', label: 'Türkçe', english: 'Turkish', flag: '🇹🇷' },
];

export function LanguageTimePage({ toast }) {
  const [lang, setLang] = useState(() => storageGet('language') || 'en');
  const [timeFormat, setTimeFormat] = useState(() => storageGet('time_format') || 'auto');
  const [open, setOpen] = useState(false);
  const current = LANGUAGES.find((l) => l.code === lang) || LANGUAGES[3];

  function choose(code) {
    setLang(code);
    try {
      storageSet('language', code);
    } catch (err) {
      /* ignore */
    }
    document.documentElement.lang = code;
    setOpen(false);
    toast?.('Language updated', 'success');
  }

  function chooseTime(value) {
    setTimeFormat(value);
    try {
      storageSet('time_format', value);
      window.localStorage.setItem('parallax_time_format', value);
    } catch (err) {
      /* ignore */
    }
    toast?.('Time format updated', 'success');
  }

  return (
    <div className="settings-section system-page">
      <div className="settings-subhead">Select a Language</div>
      <p className="settings-muted">Choose the language you want Parallax to display.</p>
      <div className="lang-select-wrap">
        <button
          type="button"
          className="lang-select"
          aria-haspopup="listbox"
          aria-expanded={open}
          data-testid="language-select"
          onClick={() => setOpen((v) => !v)}
        >
          <span className="lang-flag" aria-hidden="true">
            {current.flag}
          </span>
          <span className="lang-current">{current.code === 'en' ? 'English, US' : current.label}</span>
          <span className="lang-short">{current.english}</span>
          <span className="lang-caret" aria-hidden="true">
            {open ? '⌃' : '⌄'}
          </span>
        </button>
        {open ? (
          <div className="lang-menu" role="listbox">
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                role="option"
                aria-selected={lang === l.code}
                className={`lang-row ${lang === l.code ? 'active' : ''}`}
                onClick={() => choose(l.code)}
              >
                <span className="lang-flag" aria-hidden="true">
                  {l.flag}
                </span>
                <span className="lang-label">{l.label}</span>
                <span className="lang-english">{l.english}</span>
                {lang === l.code ? <span className="lang-check" aria-hidden="true">✓</span> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="settings-subhead">Time format</div>
      {[
        ['auto', 'Auto'],
        ['12h', '12-hour'],
        ['24h', '24-hour'],
      ].map(([id, label]) => (
        <label className="app-radio" key={id}>
          <input
            type="radio"
            name="time-format"
            data-testid={`time-format-${id}`}
            checked={timeFormat === id}
            onChange={() => chooseTime(id)}
          />
          <span className="app-radio-dot" aria-hidden="true" />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Developer
// ---------------------------------------------------------------------------

export function DeveloperPage() {
  const [devMode, setDevMode] = usePref('developer_mode', false);
  const [testMode, setTestMode] = usePref('application_test_mode', false);
  const [appId, setAppId] = useState('');

  return (
    <div className="settings-section system-page">
      <div className="settings-subhead">Developer</div>
      <Toggle
        label="Developer Mode"
        hint="Developer Mode exposes context menu items helpful for people writing apps using the Parallax API."
        checked={!!devMode}
        onChange={(v) => setDevMode(v)}
        testId="developer-mode"
      />
      <Toggle
        label="Application Test Mode"
        hint="Enter your Parallax application ID to enable test mode for that application."
        checked={!!testMode}
        onChange={(v) => setTestMode(v)}
        testId="application-test-mode"
      />
      {testMode ? (
        <div className="field">
          <label htmlFor="developer-app-id">APPLICATION ID</label>
          <input
            id="developer-app-id"
            placeholder="Application ID"
            value={appId}
            onChange={(e) => setAppId(e.target.value)}
          />
        </div>
      ) : null}
      <p className="settings-muted">Parallax web client</p>
    </div>
  );
}
