import React, { useEffect, useMemo, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import AvatarCropModal from './AvatarCropModal.jsx';
import { Markdown } from '../lib/markdown.jsx';
import {
  BellIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DoorIcon,
  EditIcon,
  GearIcon,
  GiftIcon,
  HeadphonesIcon,
  KeyboardIcon,
  LinkIcon,
  MembersIcon,
  MicIcon,
  PinIcon,
  InboxIcon,
  LockGlyph,
  SearchIcon,
  SmileIcon,
  VideoIcon,
} from '../icons.jsx';
import { SHORTCUTS } from './ShortcutsModal.jsx';
import { THEMES } from '../lib/theme.js';
import { ProfilesSection } from './ProfileSettings.jsx';
import NotificationsSettingsSection from './NotificationsSettings.jsx';
import BadgesSection from './BadgesSection.jsx';
import ReportsSection from './ReportsSection.jsx';
import AppearanceSection from './AppearanceSettings.jsx';
import { AccountPage, AccountStatusBlock, FamilyCenterBlock, DataPrivacyPage, MessagingPermissionsPage } from './UserSettingsPages.jsx';
import { SystemPage, LanguageTimePage, DeveloperPage } from './SystemSettingsPages.jsx';
import AdvancedSettings from './AdvancedSettings.jsx';
import ChangelogPanel from './Changelog.jsx';
import { applyAppearancePrefs, loadAppearancePrefs, saveAppearancePrefs } from '../lib/prefs.js';
import VoiceVideoSettings, { VOICE_TABS } from './VoiceVideoSettings.jsx';
import { mediaUrl } from '../api.js';
import { nameCosmeticClass } from '../lib/cosmetics.js';
import {
  AppsSection,
  ConnectionsSection,
  KeybindsSection,
  LanguageSection,
  PrivacySection,
  SecuritySection,
} from './AccountSections.jsx';

const SECTIONS = [
  // My Account
  { id: 'account', label: 'My Account', group: 'My Account', icon: <MembersIcon size={18} /> },
  { id: 'profiles', label: 'Profiles', group: 'My Account', icon: <EditIcon size={18} /> },
  { id: 'privacy', label: 'Privacy & Safety', group: 'My Account', icon: <PinIcon size={18} /> },
  { id: 'data-privacy', label: 'Data & Privacy', group: 'My Account', icon: <LockGlyph size={16} /> },
  { id: 'messaging-permissions', label: 'Messaging Permissions', group: 'My Account', icon: <InboxIcon size={18} /> },
  { id: 'apps', label: 'Authorized Apps', group: 'My Account', icon: <LinkIcon size={18} /> },
  { id: 'devices', label: 'Devices', group: 'My Account', icon: <HeadphonesIcon size={18} /> },
  { id: 'connections', label: 'Connections', group: 'My Account', icon: <GiftIcon size={18} /> },
  { id: 'notifications', label: 'Notifications', group: 'My Account', icon: <BellIcon size={18} /> },
  // App Settings
  { id: 'appearance', label: 'Appearance', group: 'App Settings', icon: <SmileIcon size={18} /> },
  { id: 'accessibility', label: 'Accessibility', group: 'App Settings', icon: <SmileIcon size={18} /> },
  { id: 'voice', label: 'Voice & Video', group: 'App Settings', icon: <MicIcon size={18} /> },
  { id: 'system', label: 'System', group: 'App Settings', icon: <KeyboardIcon size={18} /> },
  { id: 'language', label: 'Language & Time', group: 'App Settings', icon: <GearIcon size={18} /> },
  { id: 'advanced', label: 'Advanced', group: 'App Settings', icon: <GearIcon size={18} /> },
  // App Settings
  { id: 'streamer', label: 'Streamer Mode', group: 'App Settings', icon: <VideoIcon size={18} /> },
  { id: 'developer', label: 'Developer', group: 'App Settings', icon: <GearIcon size={18} /> },
];
const SECTION_GROUPS = ['My Account', 'App Settings'];

function LocalPrefToggle({ storageKey, label, hint, fallback = false }) {
  const [checked, setChecked] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw == null ? fallback : raw === '1';
    } catch {
      return fallback;
    }
  });
  return (
    <ToggleRow
      label={label}
      hint={hint}
      checked={checked}
      onChange={(v) => {
        setChecked(v);
        try {
          localStorage.setItem(storageKey, v ? '1' : '0');
        } catch {
          /* ignore */
        }
      }}
    />
  );
}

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

function ProfilePreviewCard({ user, draft }) {
  const d = draft || {};
  const displayName = d.displayName ?? user.displayName ?? user.username ?? 'Your Name';
  const pronouns = d.pronouns ?? user.pronouns ?? '';
  const bio = d.bio ?? user.bio ?? '';
  const accent = d.accent || user.accentColor || '#5865F2';
  const statusText = d.statusText ?? user.customStatus?.text ?? '';
  const statusEmoji = d.statusEmoji ?? user.customStatus?.emoji ?? '';
  return (
    <aside className="edit-profile-preview-card" data-testid="edit-profile-preview-card" aria-label="Profile preview">
      <div
        className="epp-banner"
        style={
          user.banner
            ? { backgroundImage: `url(${mediaUrl(user.banner)})` }
            : { background: `linear-gradient(135deg, ${accent}, #5865f2)` }
        }
      />
      <div className="epp-body">
        <div className="epp-avatar-row">
          <Avatar user={{ ...user, displayName }} size={80} status="online" />
        </div>
        <div className={`epp-name ${nameCosmeticClass(user)}`}>{displayName}</div>
        <div className="epp-username">
          @{user.username}
          {pronouns ? <span className="epp-pronouns"> · {pronouns}</span> : null}
        </div>
        {statusText || statusEmoji ? (
          <div className="epp-status">
            {statusEmoji ? <span>{statusEmoji}</span> : null}
            {statusText ? <span>{statusText}</span> : null}
          </div>
        ) : null}
        <div className="epp-section">
          <div className="epp-section-title">About Me</div>
          <div className="epp-bio">
            {bio.trim() ? (
              <Markdown content={bio} ctx={{ usersById: {}, channelsById: {}, rolesById: {}, customEmoji: {} }} />
            ) : (
              <span className="settings-muted">Tell people a little about yourself.</span>
            )}
          </div>
        </div>
        <div className="epp-section">
          <div className="epp-section-title">Member Since</div>
          <div className="epp-meta">
            {user.createdAt ? new Date(user.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
          </div>
        </div>
      </div>
    </aside>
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
  onDraft,
}) {
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [pronouns, setPronouns] = useState(user.pronouns || '');
  const [bio, setBio] = useState(user.bio || '');
  const [profileVisibility, setProfileVisibility] = useState(user.profileVisibility || 'everyone');
  const [statusText, setStatusText] = useState(user.customStatus?.text || '');
  const [statusEmoji, setStatusEmoji] = useState(user.customStatus?.emoji || '');
  const [statusExpiry, setStatusExpiry] = useState(0);
  const [accent, setAccent] = useState(user.accentColor || '#5865F2');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [cropFile, setCropFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDisplayName(user.displayName || '');
    setPronouns(user.pronouns || '');
    setBio(user.bio || '');
    setProfileVisibility(user.profileVisibility || 'everyone');
    setStatusText(user.customStatus?.text || '');
    setStatusEmoji(user.customStatus?.emoji || '');
    setStatusExpiry(0);
    setAccent(user.accentColor || '#5865F2');
  }, [user.id]);

  useEffect(() => {
    onDraft?.({
      displayName,
      pronouns,
      bio,
      profileVisibility,
      statusText,
      statusEmoji,
      accent,
    });
  }, [displayName, pronouns, bio, profileVisibility, statusText, statusEmoji, accent]);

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
        profileVisibility,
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
                  if (f) setCropFile(f);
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
          maxLength={300}
          placeholder="Tell people a little about yourself"
        />
        <div className="settings-row-hint">{bio.length}/300</div>
        <div className="bio-preview" data-testid="bio-preview">
          <div className="bio-preview-label">PREVIEW</div>
          {bio.trim() ? (
            <Markdown content={bio} ctx={{ usersById: {}, channelsById: {}, rolesById: {}, customEmoji: {} }} />
          ) : (
            <span className="settings-muted">Your bio preview appears here.</span>
          )}
        </div>
      </div>
      <div className="field">
        <label htmlFor="settings-profile-visibility">PROFILE VISIBILITY</label>
        <select
          id="settings-profile-visibility"
          value={profileVisibility}
          onChange={(e) => setProfileVisibility(e.target.value)}
        >
          <option value="everyone">Everyone</option>
          <option value="small_servers">People who share a server with me</option>
          <option value="friends">Friends only</option>
        </select>
        <div className="settings-row-hint">Controls who can see your bio and connections.</div>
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
      {cropFile ? (
        <AvatarCropModal
          file={cropFile}
          onCancel={() => setCropFile(null)}
          onDone={(cropped) => {
            setCropFile(null);
            runUpload(onAvatarUpload, cropped);
          }}
        />
      ) : null}
    </form>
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
  initialSection = 'account',
}) {
  const onLogoutLegacyToast = onToast;
  const [section, setSection] = useState(initialSection);
  const [voiceTab, setVoiceTab] = useState('voice');
  const [profileDraft, setProfileDraft] = useState(null);
  const [sectionSearch, setSectionSearch] = useState('');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [appearanceDraft, setAppearanceDraft] = useState(() => loadAppearancePrefs());
  const savedAppearanceRef = useRef(loadAppearancePrefs());
  const appearanceDirty = JSON.stringify(appearanceDraft) !== JSON.stringify(savedAppearanceRef.current);

  function updateAppearance(next) {
    setAppearanceDraft(next);
    applyAppearancePrefs(next, theme);
  }

  function saveAppearance() {
    saveAppearancePrefs(appearanceDraft);
    savedAppearanceRef.current = appearanceDraft;
    setAppearanceDraft({ ...appearanceDraft });
    onLogoutLegacyToast?.('Appearance saved', 'success');
  }

  function resetAppearance() {
    const saved = savedAppearanceRef.current;
    setAppearanceDraft(saved);
    applyAppearancePrefs(saved, theme);
  }

  function requestClose() {
    if (appearanceDirty) {
      if (!window.confirm('Discard your unsaved appearance changes?')) return;
      applyAppearancePrefs(savedAppearanceRef.current, theme);
    }
    onClose?.();
  }

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (appearanceDirty) {
        if (!window.confirm('Discard your unsaved appearance changes?')) return;
        applyAppearancePrefs(savedAppearanceRef.current, theme);
      }
      onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, appearanceDirty, theme]);

  const visibleSections = useMemo(() => {
    const q = sectionSearch.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter((s) => s.label.toLowerCase().includes(q));
  }, [sectionSearch]);

  const current = SECTIONS.find((s) => s.id === section) || SECTIONS[0];

  let content;
  if (section === 'account') {
    content = (
      <AccountPage
        user={user}
        toast={onLogoutLegacyToast}
        statusBlock={<AccountStatusBlock />}
        familyBlock={
          <FamilyCenterBlock
            user={user}
            toast={onLogoutLegacyToast}
            onLogout={onLogout}
          />
        }
      >
        <SecuritySection
          user={user}
          onLogout={onLogout}
          onRefreshUser={onRefreshUser}
          toast={onLogoutLegacyToast}
        />
        <div className="settings-logout-row">
          <button type="button" className="btn btn-danger settings-logout-btn" onClick={() => onLogout?.()}>
            Log Out
          </button>
        </div>
      </AccountPage>
    );
  } else if (section === 'data-privacy') {
    content = <DataPrivacyPage user={user} toast={onLogoutLegacyToast} />;
  } else if (section === 'messaging-permissions') {
    content = <MessagingPermissionsPage user={user} toast={onLogoutLegacyToast} />;
  } else if (section === 'privacy') {
    content = (
      <>
        <PrivacySection user={user} toast={onLogoutLegacyToast} onRefreshDms={onRefreshDms} />
        <div className="settings-subhead">My Reports</div>
        <ReportsSection />
      </>
    );
  } else if (section === 'apps') {
    content = <AppsSection toast={onLogoutLegacyToast} />;
  } else if (section === 'connections') {
    content = <ConnectionsSection toast={onLogoutLegacyToast} />;
  } else if (section === 'language') {
    content = <LanguageTimePage toast={onLogoutLegacyToast} />;
  } else if (section === 'system') {
    content = <SystemPage toast={onLogoutLegacyToast} />;
  } else if (section === 'appearance') {
    content = (
      <AppearanceSection
        draft={appearanceDraft}
        onChange={updateAppearance}
        theme={theme}
        onThemeChange={onThemeChange}
        messageDisplay={messageDisplay}
        onMessageDisplayChange={onMessageDisplayChange}
        toast={onLogoutLegacyToast}
        onOpenAccessibility={() => setSection('accessibility')}
      />
    );
  } else if (section === 'advanced') {
    content = (
      <AdvancedSettings
        draft={appearanceDraft}
        onChange={updateAppearance}
        user={user}
        toast={onLogoutLegacyToast}
      />
    );
  } else if (section === 'voice') {
    content = (
      <VoiceVideoSettings
        client={voice}
        tab={voiceTab}
        onTab={setVoiceTab}
        guilds={guilds}
        onOpenNotifications={() => setSection('notifications')}
        toast={onLogoutLegacyToast}
      />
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
    const applyNow = (patch) => {
      const next = { ...appearanceDraft, ...patch };
      updateAppearance(next);
      saveAppearancePrefs(next);
      savedAppearanceRef.current = next;
    };
    const densityOptions = [
      { id: 'compact', label: 'Compact' },
      { id: 'default', label: 'Default' },
      { id: 'spacious', label: 'Spacious' },
    ];
    const chatSize = Number(appearanceDraft.chatFontSize) || 16;
    content = (
      <div className="settings-section">
        <div className="a11y-preview" aria-hidden="true" data-testid="a11y-preview">
          <div className="a11y-preview-row">
            <span className="a11y-preview-avatar" />
            <div className="a11y-preview-body">
              <div className="a11y-preview-name">
                Your Name <span className="a11y-preview-time">Today at 12:42 AM</span>
              </div>
              <div className="a11y-preview-msg">
                What happened to all the beans? <span className="a11y-preview-reactions">🎉 3 ❤️ 1</span>
              </div>
            </div>
          </div>
          <div className="a11y-preview-row">
            <span className="a11y-preview-avatar" />
            <div className="a11y-preview-body">
              <div className="a11y-preview-name">
                Your Name <span className="a11y-preview-time">Today at 12:42 AM</span>
              </div>
              <div className="a11y-preview-msg">
                here&apos;s a link <a href="#" onClick={(e) => e.preventDefault()}>https://parallax.kyklos.dev/accessibility</a>
                <span className="a11y-preview-button">Example Button</span>
              </div>
            </div>
          </div>
        </div>

        <div className="settings-subhead">Text Readability</div>
        <div className="field">
          <label htmlFor="a11y-chat-size">
            TEXT SIZE IN CHAT — {chatSize}px
          </label>
          <input
            id="a11y-chat-size"
            type="range"
            min="12"
            max="24"
            step="1"
            value={chatSize}
            onChange={(e) => applyNow({ chatFontSize: Number(e.target.value) })}
          />
          <div className="a11y-ticks" aria-hidden="true">
            <span>12px</span>
            <span>14px</span>
            <span>16px</span>
            <span>20px</span>
            <span>24px</span>
          </div>
          <div className="settings-row-hint">Adjust the size of the chat font.</div>
        </div>
        <ToggleRow
          label="Always underline links"
          hint="Make links stand out more."
          checked={!!appearanceDraft.underlineLinks}
          onChange={(v) => applyNow({ underlineLinks: v })}
        />
        <ToggleRow
          label="Display Name Styles"
          hint="Enable display name styles — including font, effect, and color — across Parallax."
          checked={appearanceDraft.displayNameStyles !== false}
          onChange={(v) => applyNow({ displayNameStyles: v })}
        />

        <div className="settings-subhead">Visual Density</div>
        <div className="field">
          <label>UI DENSITY</label>
          <div className="a11y-density" role="radiogroup" aria-label="UI Density">
            {densityOptions.map((d) => (
              <label key={d.id} className="a11y-radio">
                <input
                  type="radio"
                  name="a11y-density"
                  value={d.id}
                  checked={(appearanceDraft.density || 'default') === d.id}
                  onChange={() => applyNow({ density: d.id })}
                />
                <span>{d.label}</span>
              </label>
            ))}
          </div>
          <div className="settings-row-hint">Adjust the space between server, channel, and member lists.</div>
        </div>
        <div className="field">
          <label>CHAT MESSAGE DISPLAY</label>
          <div className="a11y-density" role="radiogroup" aria-label="Chat Message Display">
            {[
              { id: 'cozy', label: 'Cozy' },
              { id: 'compact', label: 'Compact' },
            ].map((d) => (
              <label key={d.id} className="a11y-radio">
                <input
                  type="radio"
                  name="a11y-message-display"
                  value={d.id}
                  checked={(messageDisplay || 'cozy') === d.id}
                  onChange={() => onMessageDisplayChange?.(d.id)}
                />
                <span>{d.label}</span>
              </label>
            ))}
          </div>
          <div className="settings-row-hint">Change the appearance of chat messages.</div>
        </div>

        <div className="settings-subhead">Contrast &amp; Motion</div>
        <ToggleRow
          label="High contrast mode"
          hint="Stronger borders, brighter text and high-visibility focus rings."
          checked={!!appearanceDraft.highContrast}
          onChange={(v) => {
            applyNow({ highContrast: v });
            onLogoutLegacyToast?.(v ? 'High contrast enabled' : 'High contrast disabled', 'success');
          }}
        />
        <ToggleRow
          label="Reduce motion"
          hint="Turn off drifting artwork and non-essential animations."
          checked={!!appearanceDraft.reduceMotion}
          onChange={(v) => applyNow({ reduceMotion: v })}
        />
        <p className="settings-muted">
          Font and contrast follow the theme you picked in Appearance. Keyboard and screen-reader labels are enabled across the app.
        </p>
      </div>
    );
  } else if (section === 'profiles') {
    content = (
      <div className="edit-profile-modal" data-testid="edit-profile-modal">
        <div className="edit-profile-columns">
          <div className="edit-profile-col edit-profile-col-fields" data-testid="edit-profile-fields">
            <AccountSection
              user={user}
              onUpdateProfile={onUpdateProfile}
              onCopyId={onCopyId}
              onAvatarUpload={onAvatarUpload}
              onAvatarRemove={onAvatarRemove}
              onBannerUpload={onBannerUpload}
              onBannerRemove={onBannerRemove}
              onDraft={setProfileDraft}
            />
          </div>
          <div className="edit-profile-col edit-profile-col-preview" data-testid="edit-profile-preview">
            <ProfilePreviewCard user={user} draft={profileDraft} />
          </div>
          <div className="edit-profile-col edit-profile-col-widgets" data-testid="edit-profile-widgets">
            <ProfilesSection
              user={user}
              guilds={guilds || []}
              toast={onLogoutLegacyToast}
              onRefreshUser={onRefreshUser}
            />
            <div className="settings-subhead">Badges</div>
            <BadgesSection toast={onLogoutLegacyToast} />
          </div>
        </div>
      </div>
    );
  } else if (section === 'notifications') {
    content = <NotificationsSettingsSection user={user} toast={onLogoutLegacyToast} />;
  } else if (section === 'devices') {
    content = (
      <div className="settings-section">
        <div className="settings-subhead">Current Device</div>
        <div className="settings-device-card">
          <div className="settings-device-name">
            {/Android|iPhone|iPad/i.test(navigator.userAgent || '')
              ? 'Mobile Browser'
              : /Mac/i.test(navigator.userAgent || '')
                ? 'Desktop — macOS'
                : /Windows/i.test(navigator.userAgent || '')
                  ? 'Desktop — Windows'
                  : 'Desktop — Linux'}
          </div>
          <div className="settings-muted settings-device-ua">{navigator.userAgent}</div>
        </div>
        <p className="settings-muted">
          Manage active sessions, passkeys and two-factor authentication under My Account.
        </p>
        {onLogoutAll ? (
          <button type="button" className="btn btn-ghost" onClick={() => onLogoutAll?.()}>
            Log Out All Known Devices
          </button>
        ) : null}
      </div>
    );
  } else if (section === 'streamer') {
    content = (
      <div className="settings-section">
        <LocalPrefToggle
          storageKey="parallax_streamer_mode"
          label="Enable Streamer Mode"
          hint="Hide personal information when you are streaming."
        />
        <LocalPrefToggle
          storageKey="parallax_streamer_auto"
          label="Automatically enable and disable Streamer Mode"
          hint="Turn it on when streaming software is detected."
        />
        <LocalPrefToggle
          storageKey="parallax_streamer_notify"
          label="Disable notifications"
          hint="Suppress desktop notifications while Streamer Mode is on."
        />
      </div>
    );
  } else if (section === 'developer') {
    content = <DeveloperPage />;
  } else {
    content = (
      <div className="settings-section">
        <p className="settings-muted">These settings are available when you are signed in.</p>
      </div>
    );
  }

  return (
    <div className="settings-overlay" onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <div className="settings-card" role="dialog" aria-modal="true" aria-label="User settings">
        <nav className="settings-nav" aria-label="Settings sections">
          <div className="settings-nav-search">
            <SearchIcon size={14} />
            <input
              aria-label="Search settings"
              placeholder="Search"
              value={sectionSearch}
              onChange={(e) => setSectionSearch(e.target.value)}
            />
          </div>
          <div className="settings-nav-scroll">
            {SECTION_GROUPS.map((groupName) => {
              const items = visibleSections.filter((s) => s.group === groupName);
              if (!items.length) return null;
              return (
                <div key={groupName} className="settings-nav-section">
                  <div className="settings-nav-group">{groupName}</div>
                  {items.map((s) => (
                    <React.Fragment key={s.id}>
                    <button
                      className={`settings-nav-item ${section === s.id ? 'active' : ''}`}
                      onClick={() => setSection(s.id)}
                    >
                      <span className="settings-nav-icon">{s.icon}</span>
                      <span>{s.label}</span>
                    </button>
                    {s.id === 'voice' && section === 'voice' ? (
                      <div className="settings-subnav" role="tablist" aria-label="Voice & Video sections">
                        {VOICE_TABS.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            role="tab"
                            aria-selected={voiceTab === t.id}
                            className={`settings-subnav-item ${voiceTab === t.id ? 'active' : ''}`}
                            onClick={() => setVoiceTab(t.id)}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    </React.Fragment>
                  ))}
                </div>
              );
            })}
            {visibleSections.length === 0 ? (
              <div className="settings-nav-empty">No sections match “{sectionSearch}”.</div>
            ) : null}
          </div>
          <div className="settings-nav-foot">
            <button type="button" className="settings-nav-logout" onClick={() => onLogout?.()}>
              <DoorIcon size={16} /> Log Out
            </button>
            <div className="settings-nav-build">
              Parallax web · v0.2.0
            </div>
            <div className="settings-nav-legal">
              <a href="#privacy">Privacy Policy</a> · <a href="#terms">Terms of Service</a>
            </div>
          </div>
        </nav>
        <div className="settings-content" tabIndex={0}>
          <h2 className="settings-title">{current.label}</h2>
          {content}
          {appearanceDirty ? (
            <div className="settings-unsaved" role="status">
              <span>Careful — you have unsaved changes!</span>
              <div className="settings-unsaved-actions">
                <button type="button" className="btn btn-ghost btn-small" onClick={resetAppearance}>
                  Reset
                </button>
                <button type="button" className="btn btn-primary btn-small" onClick={saveAppearance}>
                  Save Changes
                </button>
              </div>
            </div>
          ) : null}
        </div>
        <button className="settings-close" aria-label="Close settings" title="Close (ESC)" onClick={requestClose}>
          <CloseIcon size={20} />
          <span className="settings-close-esc">ESC</span>
        </button>
      </div>
    </div>
  );
}
