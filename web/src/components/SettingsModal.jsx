import React, { useEffect, useState } from 'react';
import Avatar from '../Avatar.jsx';
import {
  BellIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  EditIcon,
  GearIcon,
  GiftIcon,
  HeadphonesIcon,
  KeyboardIcon,
  LinkIcon,
  MembersIcon,
  MicIcon,
  PinIcon,
  SmileIcon,
} from '../icons.jsx';
import { SHORTCUTS } from './ShortcutsModal.jsx';
import { THEMES } from '../lib/theme.js';
import { ProfilesSection } from './ProfileSettings.jsx';
import { VoiceDeviceSettings } from '../voice/index.js';
import { mediaUrl } from '../api.js';
import {
  AppsSection,
  ConnectionsSection,
  KeybindsSection,
  LanguageSection,
  PrivacySection,
  SecuritySection,
} from './AccountSections.jsx';

const SECTIONS = [
  { id: 'account', label: 'My Account', icon: <MembersIcon size={18} /> },
  { id: 'security', label: 'Account Security', icon: <KeyboardIcon size={18} /> },
  { id: 'profiles', label: 'Profiles', icon: <EditIcon size={18} /> },
  { id: 'privacy', label: 'Privacy & Safety', icon: <PinIcon size={18} /> },
  { id: 'apps', label: 'Authorized Apps', icon: <LinkIcon size={18} /> },
  { id: 'devices', label: 'Devices', icon: <HeadphonesIcon size={18} /> },
  { id: 'connections', label: 'Connections', icon: <GiftIcon size={18} /> },
  { id: 'notifications', label: 'Notifications', icon: <BellIcon size={18} /> },
  { id: 'appearance', label: 'Appearance', icon: <SmileIcon size={18} /> },
  { id: 'accessibility', label: 'Accessibility', icon: <SmileIcon size={18} /> },
  { id: 'voice', label: 'Voice & Video', icon: <MicIcon size={18} /> },
  { id: 'keybinds', label: 'Keybinds', icon: <KeyboardIcon size={18} /> },
  { id: 'language', label: 'Language', icon: <GearIcon size={18} /> },
  { id: 'advanced', label: 'Advanced', icon: <GearIcon size={18} /> },
];

const THEME_SWATCHES = {
  light: { frame: '#FBFBFB', low: '#F3F3F4', lower: '#FBFBFB', text: '#2E2E34' },
  ash: { frame: '#36373E', low: '#2C2D32', lower: '#323339', text: '#F3F3F4' },
  dark: { frame: '#202024', low: '#121214', lower: '#1A1A1E', text: '#EFEFF1' },
  onyx: { frame: '#000000', low: '#000000', lower: '#000000', text: '#D4D5D8' },
};

function ToggleRow({ label, hint, checked, onChange, disabled = false }) {
  return (
    <label className={`settings-toggle-row ${disabled ? 'disabled' : ''}`}>
      <span className="settings-toggle-copy">
        <span className="settings-row-label">{label}</span>
        {hint ? <span className="settings-row-hint">{hint}</span> : null}
      </span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
      <span className="settings-switch">
        <span />
      </span>
    </label>
  );
}

function AccountSection({
  user,
  onUpdateProfile,
  onCopyId,
  onAvatarUpload,
  onAvatarRemove,
  onBannerUpload,
  onBannerRemove,
}) {
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [pronouns, setPronouns] = useState(user.pronouns || '');
  const [bio, setBio] = useState(user.bio || '');
  const [statusText, setStatusText] = useState(user.customStatus?.text || '');
  const [statusEmoji, setStatusEmoji] = useState(user.customStatus?.emoji || '');
  const [statusExpiry, setStatusExpiry] = useState(0);
  const [accent, setAccent] = useState(user.accentColor || '#5865F2');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDisplayName(user.displayName || '');
    setPronouns(user.pronouns || '');
    setBio(user.bio || '');
    setStatusText(user.customStatus?.text || '');
    setStatusEmoji(user.customStatus?.emoji || '');
    setStatusExpiry(0);
    setAccent(user.accentColor || '#5865F2');
  }, [user.id]);

  async function runUpload(fn, file) {
    if (!file || uploadBusy) return;
    setUploadBusy(true);
    setError('');
    try {
      await fn(file);
    } catch (err) {
      setError(err.message || 'Could not upload that image');
    } finally {
      setUploadBusy(false);
    }
  }

  async function runRemove(fn) {
    if (!fn || uploadBusy) return;
    setUploadBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err.message || 'Could not remove that image');
    } finally {
      setUploadBusy(false);
    }
  }

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setSaved(false);
    const custom =
      statusText.trim() || statusEmoji.trim()
        ? {
            text: statusText.trim(),
            emoji: statusEmoji.trim() || undefined,
            ...(Number(statusExpiry) > 0 ? { expiresAt: Date.now() + Number(statusExpiry) } : {}),
          }
        : null;
    try {
      await onUpdateProfile({
        displayName: displayName.trim(),
        pronouns: pronouns.trim(),
        bio,
        accentColor: accent,
        customStatus: custom,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2200);
    } catch (err) {
      setError(err.message || 'Could not save your profile');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="settings-form" onSubmit={save}>
      <div className="settings-profile-hero">
        <Avatar user={user} size={80} status="online" />
        <div className="settings-profile-hero-copy">
          <div className="settings-profile-name">{user.displayName || user.username}</div>
          <div className="settings-profile-username">@{user.username}</div>
          <button
            type="button"
            className="btn btn-ghost btn-small settings-copy-id"
            onClick={() => onCopyId?.(user.id)}
          >
            <CopyIcon size={14} /> Copy User ID
          </button>
        </div>
      </div>

      <div className="settings-upload-grid">
        <div className="settings-upload-card">
          <div className="settings-upload-label">AVATAR</div>
          <div className="settings-upload-actions">
            <label className={`btn btn-ghost btn-small ${uploadBusy ? 'disabled' : ''}`}>
              Upload
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                aria-label="Upload avatar"
                hidden
                disabled={uploadBusy}
                onChange={(e) => {
                  const f = e.target.files && e.target.files[0];
                  e.target.value = '';
                  runUpload(onAvatarUpload, f);
                }}
              />
            </label>
            {user.avatar ? (
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={uploadBusy}
                onClick={() => runRemove(onAvatarRemove)}
              >
                Remove
              </button>
            ) : null}
          </div>
        </div>
        <div className="settings-upload-card">
          <div className="settings-upload-label">BANNER</div>
          <div
            className="settings-banner-preview"
            style={
              user.banner
                ? { backgroundImage: `url(${mediaUrl(user.banner)})` }
                : undefined
            }
          />
          <div className="settings-upload-actions">
            <label className={`btn btn-ghost btn-small ${uploadBusy ? 'disabled' : ''}`}>
              Upload
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                aria-label="Upload banner"
                hidden
                disabled={uploadBusy}
                onChange={(e) => {
                  const f = e.target.files && e.target.files[0];
                  e.target.value = '';
                  runUpload(onBannerUpload, f);
                }}
              />
            </label>
            {user.banner ? (
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={uploadBusy}
                onClick={() => runRemove(onBannerRemove)}
              >
                Remove
              </button>
            ) : null}
          </div>
        </div>
        <div className="settings-upload-card">
          <label className="settings-upload-label" htmlFor="settings-accent">
            ACCENT COLOR
          </label>
          <div className="settings-color-row">
            <input
              id="settings-accent"
              type="color"
              value={accent}
              onChange={(e) => setAccent(e.target.value)}
            />
            <span>{accent}</span>
          </div>
        </div>
      </div>

      {error ? <div className="auth-error">{error}</div> : null}
      <div className="settings-grid-2">
        <div className="field">
          <label htmlFor="settings-display-name">DISPLAY NAME</label>
          <input
            id="settings-display-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={32}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="settings-pronouns">PRONOUNS</label>
          <input
            id="settings-pronouns"
            value={pronouns}
            onChange={(e) => setPronouns(e.target.value)}
            maxLength={40}
            placeholder="e.g. they/them"
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor="settings-bio">ABOUT ME</label>
        <textarea
          id="settings-bio"
          rows={3}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          maxLength={190}
          placeholder="Tell people a little about yourself"
        />
      </div>
      <div className="settings-subhead">Custom status</div>
      <div className="settings-grid-2">
        <div className="field">
          <label htmlFor="settings-status-emoji">EMOJI</label>
          <input
            id="settings-status-emoji"
            value={statusEmoji}
            onChange={(e) => setStatusEmoji(e.target.value)}
            maxLength={16}
            placeholder="🚀"
          />
        </div>
        <div className="field">
          <label htmlFor="settings-status-text">STATUS</label>
          <input
            id="settings-status-text"
            value={statusText}
            onChange={(e) => setStatusText(e.target.value)}
            maxLength={80}
            placeholder="What are you up to?"
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor="settings-status-expiry">CLEAR STATUS AFTER</label>
        <select id="settings-status-expiry" value={statusExpiry} onChange={(e) => setStatusExpiry(Number(e.target.value))}>
          <option value={0}>Don't clear</option>
          <option value={1800000}>30 minutes</option>
          <option value={3600000}>1 hour</option>
          <option value={14400000}>4 hours</option>
          <option value={28800000}>8 hours</option>
          <option value={86400000}>24 hours</option>
          <option value={604800000}>7 days</option>
        </select>
        {user.customStatus && user.customStatus.expiresAt ? (
          <div className="settings-row-hint">
            Current status clears {new Date(user.customStatus.expiresAt).toLocaleString()}. Picking a duration starts a new countdown from now.
          </div>
        ) : null}
      </div>
      <div className="settings-save-row">
        <button type="submit" className="btn btn-primary" disabled={busy || !displayName.trim()}>
          {busy ? 'Saving…' : saved ? (
            <>
              <CheckIcon size={16} /> Saved
            </>
          ) : (
            'Save Changes'
          )}
        </button>
      </div>
    </form>
  );
}

function AppearanceSection({ theme, onThemeChange, messageDisplay, onMessageDisplayChange }) {
  return (
    <div className="settings-section">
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
    </div>
  );
}

export default function SettingsModal({
  user,
  theme,
  onThemeChange,
  messageDisplay,
  onMessageDisplayChange,
  voice,
  onClose,
  onLogout,
  onLogoutAll,
  onUpdateProfile,
  onCopyId,
  onAvatarUpload,
  onAvatarRemove,
  onBannerUpload,
  onBannerRemove,
  onRefreshDms,
  onRefreshUser,
  guilds,
  onToast,
}) {
  const onLogoutLegacyToast = onToast;
  const [section, setSection] = useState('account');
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const current = SECTIONS.find((s) => s.id === section) || SECTIONS[0];

  let content;
  if (section === 'account') {
    content = (
      <AccountSection
        user={user}
        onUpdateProfile={onUpdateProfile}
        onCopyId={onCopyId}
        onAvatarUpload={onAvatarUpload}
        onAvatarRemove={onAvatarRemove}
        onBannerUpload={onBannerUpload}
        onBannerRemove={onBannerRemove}
      />
    );
  } else if (section === 'security') {
    content = (
      <SecuritySection
        user={user}
        onLogout={onLogout}
        onRefreshUser={onRefreshUser}
        toast={onLogoutLegacyToast}
      />
    );
  } else if (section === 'privacy') {
    content = <PrivacySection user={user} toast={onLogoutLegacyToast} onRefreshDms={onRefreshDms} />;
  } else if (section === 'apps') {
    content = <AppsSection toast={onLogoutLegacyToast} />;
  } else if (section === 'connections') {
    content = <ConnectionsSection toast={onLogoutLegacyToast} />;
  } else if (section === 'language') {
    content = <LanguageSection toast={onLogoutLegacyToast} />;
  } else if (section === 'appearance') {
    content = (
      <AppearanceSection
        theme={theme}
        onThemeChange={onThemeChange}
        messageDisplay={messageDisplay}
        onMessageDisplayChange={onMessageDisplayChange}
      />
    );
  } else if (section === 'voice') {
    content = (
      <div className="settings-section">
        {voice ? (
          <div className="voice-settings-host">
            <VoiceDeviceSettings client={voice} />
          </div>
        ) : (
          <p className="settings-muted">Voice settings are available when you are signed in.</p>
        )}
      </div>
    );
  } else if (section === 'keybinds') {
    content = (
      <div className="settings-section">
        <KeybindsSection />
        <div className="settings-subhead">Shortcut reference</div>
        <div className="shortcut-list">
          {SHORTCUTS.map((s) => (
            <div className="shortcut-row" key={s.label}>
              <span className="shortcut-keys">
                {s.keys.map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
              <span className="shortcut-label">{s.label}</span>
            </div>
          ))}
        </div>
      </div>
    );
  } else if (section === 'accessibility') {
    content = (
      <div className="settings-section">
        <ToggleRow
          label="Reduce motion"
          hint="Turn off drifting artwork and non-essential animations."
          checked={reducedMotion}
          onChange={(v) => {
            setReducedMotion(v);
            document.documentElement.dataset.reduceMotion = v ? 'true' : 'false';
          }}
        />
        <p className="settings-muted">
          Font and contrast follow the theme you picked in Appearance. Keyboard and screen-reader labels are enabled across the app.
        </p>
      </div>
    );
  } else if (section === 'profiles') {
    content = (
      <ProfilesSection
        user={user}
        guilds={guilds || []}
        toast={onLogoutLegacyToast}
        onRefreshUser={onRefreshUser}
      />
    );
  } else if (section === 'notifications') {
    content = (
      <div className="settings-section">
        <ToggleRow label="Desktop notifications" hint="In-app alerts are on; OS notifications are coming soon." checked={false} disabled />
        <ToggleRow label="Message sounds" hint="Notification sounds are coming soon." checked={false} disabled />
        <p className="settings-muted">Per-channel notification modes and the inbox land with the notifications milestone.</p>
      </div>
    );
  } else {
    const placeholders = {
      devices: ['Devices', 'Sessions and devices are listed under Account Security, where you can revoke them.'],
      advanced: ['Advanced', 'Developer tools and diagnostics for this build.'],
    };
    const [title, body] = placeholders[section] || ['', ''];
    content = (
      <div className="settings-section">
        <div className="settings-placeholder">
          <div className="settings-placeholder-title">{title}</div>
          <p className="settings-muted">{body}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="settings-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="settings-card" role="dialog" aria-modal="true" aria-label="User settings">
        <nav className="settings-nav" aria-label="Settings sections">
          <div className="settings-nav-scroll">
            <div className="settings-nav-group">User Settings</div>
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                className={`settings-nav-item ${section === s.id ? 'active' : ''}`}
                onClick={() => setSection(s.id)}
              >
                <span className="settings-nav-icon">{s.icon}</span>
                <span>{s.label}</span>
              </button>
            ))}
          </div>
          <div className="settings-nav-foot">
            <button className="btn btn-primary" onClick={onClose}>
              Done
            </button>
            <button className="btn btn-ghost" onClick={() => onLogout?.()}>
              Log Out
            </button>
            <button className="btn btn-ghost btn-small settings-logout-all" onClick={() => (onLogoutAll || onLogout)?.()}>
              Log Out All Devices
            </button>
          </div>
        </nav>
        <div className="settings-content">
          <h2 className="settings-title">{current.label}</h2>
          {content}
        </div>
        <button className="settings-close" aria-label="Close settings" onClick={onClose}>
          <CloseIcon size={22} />
        </button>
      </div>
    </div>
  );
}
