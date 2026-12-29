import React, { useEffect, useState } from 'react';
import { updateProfile, disableAccount, deleteAccount } from '../api.js';
import { storageGet, storageSet } from '../lib/storage.js';

function Toggle({ label, hint, hintExtra, checked, onChange, testId }) {
  return (
    <label className="settings-toggle-row app-toggle-row" data-testid={testId}>
      <span className="settings-toggle-copy">
        <span className="settings-row-label">{label}</span>
        {hint ? (
          <span className="settings-row-hint">
            {hint}
            {hintExtra ? <> {hintExtra}</> : null}
          </span>
        ) : null}
      </span>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="settings-switch">
        <span />
      </span>
    </label>
  );
}

function Radio({ name, label, hint, checked, onChange, testId }) {
  return (
    <label className="app-radio app-radio-block" data-testid={testId}>
      <input type="radio" name={name} checked={!!checked} onChange={() => onChange(true)} />
      <span className="app-radio-dot" aria-hidden="true" />
      <span className="app-radio-copy">
        <span className="app-radio-label">{label}</span>
        {hint ? <span className="app-radio-hint">{hint}</span> : null}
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
          data-testid={`subnav-${t.id}`}
          onClick={() => onSelect(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

const INFO_NOTE = (
  <div className="us-info-note" role="note">
    <span className="us-info-icon" aria-hidden="true">
      i
    </span>
    <span>
      Age groups determine if you can access content and settings meant for adults. Otherwise, Parallax works the same.
    </span>
  </div>
);

function useLocalPref(key, fallback) {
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
    } catch {
      /* ignore */
    }
  };
  return [value, set];
}

// ---------------------------------------------------------------------------
// Account page (Account Info / Password & Security / Account Status / Family Center)
// ---------------------------------------------------------------------------

export function AccountInfoRows({ user, onChangeField, toast }) {
  return (
    <div className="us-account-info">
      <h3 className="app-h1">Account Info</h3>
      <div className="us-info-row">
        <span className="us-info-label">Username</span>
        <span className="us-info-value">{user.username}</span>
        <button type="button" className="btn btn-secondary btn-small">
          Edit
        </button>
      </div>
      <div className="us-info-row">
        <span className="us-info-label">Email</span>
        <span className="us-info-value">
          {user.email ? `••••••••${String(user.email).slice(-10)}` : 'No email set'}
          {user.email ? <button type="button" className="link-btn us-reveal" onClick={() => toast?.(user.email, 'success')}>Reveal</button> : null}
          {user.email ? (
            <span className="us-email-state">{user.emailVerified ? 'Verified' : 'Not verified'}</span>
          ) : null}
        </span>
      </div>
    </div>
  );
}

export function AccountStatusBlock() {
  return (
    <div className="us-status-block">
      <div className="us-status-head">
        <span className="us-status-icon us-ok" aria-hidden="true">
          ✓
        </span>
        <span className="us-status-copy">
          <span className="us-status-title">Account Standing</span>
          <span className="us-status-sub">
            Thank you for upholding Parallax's Terms of Service and Community Guidelines. If you have a violation, it will appear here.
          </span>
        </span>
        <span className="us-status-pill">All good</span>
      </div>
      <div className="us-status-head">
        <span className="us-status-icon" aria-hidden="true">
          ◎
        </span>
        <span className="us-status-copy">
          <span className="us-status-title">Age Group</span>
          <span className="us-status-sub">You are in the adult age group, so all content and settings are available.</span>
        </span>
        <span className="us-status-pill">Adult</span>
      </div>
    </div>
  );
}

export function FamilyCenterBlock({ user, toast, onDisableAccount, onDeleteAccount, onLogout }) {
  async function disable() {
    if (onDisableAccount) return onDisableAccount();
    const pw = window.prompt('Enter your password to temporarily disable your account');
    if (!pw) return;
    try {
      await disableAccount(pw);
      toast?.('Account disabled', 'success');
      onLogout?.();
    } catch (err) {
      toast?.(err.message || 'Could not disable your account', 'error');
    }
  }
  async function remove() {
    if (onDeleteAccount) return onDeleteAccount();
    if (!window.confirm('Permanently close your account? This cannot be undone.')) return;
    const pw = window.prompt('Enter your password to permanently close your account');
    if (!pw) return;
    try {
      await deleteAccount(pw);
      toast?.('Account closed', 'success');
      onLogout?.();
    } catch (err) {
      toast?.(err.message || 'Could not close your account', 'error');
    }
  }
  return (
    <div className="us-family">
      <h3 className="app-h1">Family Center</h3>
      <div className="us-info-row">
        <span className="us-status-copy">
          <span className="us-status-title">Set up Family Center</span>
          <span className="us-status-sub">
            Connect with a parent or guardian so they can stay in the loop. Your messages stay private and you'll always see exactly what they see.
          </span>
        </span>
        <button type="button" className="btn btn-secondary btn-small">
          Set Up
        </button>
      </div>
      <div className="us-danger-row">
        <span className="us-status-copy">
          <span className="us-status-title">Disable your account</span>
          <span className="us-status-sub">Temporarily disable your account.</span>
        </span>
        <button type="button" className="btn btn-secondary us-danger-btn" onClick={disable}>
          Disable Account
        </button>
      </div>
      <div className="us-danger-row">
        <span className="us-status-copy">
          <span className="us-status-title">Close your account</span>
          <span className="us-status-sub">Permanently close your account.</span>
        </span>
        <button type="button" className="btn btn-danger" onClick={remove}>
          Delete Account
        </button>
      </div>
    </div>
  );
}

export function AccountPage({ user, toast, children, statusBlock, familyBlock }) {
  const [tab, setTab] = useState('account-info');
  const TABS = [
    { id: 'account-info', label: 'Account Info' },
    { id: 'security', label: 'Password & Security' },
    { id: 'status', label: 'Account Status' },
    { id: 'family', label: 'Family Center' },
  ];
  return (
    <div className="appearance-settings">
      <Subnav tabs={TABS} active={tab} onSelect={setTab} label="Account sections" />
      {tab === 'account-info' ? (
        <div className="settings-section">
          {INFO_NOTE}
          <AccountInfoRows user={user} toast={toast} />
          <div className="settings-subhead">Password &amp; Security</div>
          {children}
          <div className="settings-subhead">Account Status</div>
          {statusBlock}
        </div>
      ) : null}
      {tab === 'security' ? (
        <div className="settings-section">
          <h3 className="app-h1">Password &amp; Security</h3>
          {children}
        </div>
      ) : null}
      {tab === 'status' ? (
        <div className="settings-section">
          <h3 className="app-h1">Account Status</h3>
          {INFO_NOTE}
          {statusBlock}
        </div>
      ) : null}
      {tab === 'family' ? <div className="settings-section">{familyBlock}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Data & Privacy page
// ---------------------------------------------------------------------------

export function DataPrivacyPage({ user, toast }) {
  const [tab, setTab] = useState('how-data');
  const [prefs, setPrefs] = useLocalPref('data_privacy_prefs', {});
  const [sponsored, setSponsored] = useLocalPref('sponsored_content_prefs', {});
  const [profilePrivacy, setProfilePrivacy] = useState(() => {
    if (user.profileVisibility === 'friends') return 'friends_only';
    if (user.profileVisibility === 'small_servers') return 'friends_small';
    return 'friends_all';
  });
  const [shareProfile, setShareProfile] = useLocalPref('share_profile_updates', true);
  const [exportBusy, setExportBusy] = useState(false);

  const TABS = [
    { id: 'how-data', label: 'How Parallax Uses My Data' },
    { id: 'sponsored', label: 'Sponsored Content' },
    { id: 'profile', label: 'Profile Privacy' },
    { id: 'voice-e2e', label: 'Voice End-to-end Encryption' },
  ];

  async function saveProfilePrivacy(value) {
    setProfilePrivacy(value);
    const visibility = value === 'friends_only' ? 'friends' : value === 'friends_small' ? 'small_servers' : 'everyone';
    try {
      await updateProfile({ profileVisibility: visibility });
      toast?.('Profile privacy updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update profile privacy', 'error');
    }
  }

  return (
    <div className="appearance-settings">
      <Subnav tabs={TABS} active={tab} onSelect={setTab} label="Data & Privacy sections" />

      {tab === 'how-data' ? (
        <div className="settings-section">
          <h3 className="app-h1">How Parallax Uses My Data</h3>
          <div className="us-data-note">
            <span className="us-status-title">Use data to make Parallax work</span>
            <span className="us-status-sub">
              Parallax needs to store and process some data in order to provide you the basic Parallax service, such as your messages, what servers you're in and your Direct Messages. By using Parallax, you allow Parallax to provide this basic service. You can stop this by Disabling or Deleting your account.
            </span>
          </div>
          <Toggle
            label="Use data to improve Parallax"
            hint="Allow Parallax to use and process my information to understand and improve Parallax's services."
            hintExtra={
              <a className="us-inline-link" href="https://support.parallax.kyklos.dev" target="_blank" rel="noreferrer">
                Learn more
              </a>
            }
            checked={prefs.improve !== false}
            onChange={(v) => setPrefs({ ...prefs, improve: v })}
            testId="data-privacy-improve"
          />
          <Toggle
            label="Use data to personalize my Parallax experience"
            hint="Allows Parallax to use information, such as who you talk to and what you play, to personalize Parallax for you."
            hintExtra={
              <a className="us-inline-link" href="https://support.parallax.kyklos.dev" target="_blank" rel="noreferrer">
                Learn more
              </a>
            }
            checked={prefs.personalize !== false}
            onChange={(v) => setPrefs({ ...prefs, personalize: v })}
            testId="data-privacy-personalize"
          />
          <Toggle
            label="Show my message content from Discoverable channels on web pages"
            hint="Allow message content that you send in Discoverable channels to appear on web pages. Admins of Discoverable servers control which channels are Discoverable. These messages will appear as you wrote them, but won't show your username."
            checked={prefs.discoverWeb === true}
            onChange={(v) => setPrefs({ ...prefs, discoverWeb: v })}
            testId="data-privacy-discoverWeb"
          />
          <div className="us-info-note us-adult-note" data-testid="data-privacy-adult-note">
            <span className="us-info-icon" aria-hidden="true">
              i
            </span>
            <span>
              Showing message content can only be turned on if you're in the adult age group.{' '}
              <a className="us-inline-link" href="https://support.parallax.kyklos.dev" target="_blank" rel="noreferrer">
                Learn more
              </a>
            </span>
          </div>
          <Toggle
            label="Use my voice in others' Clips"
            hint="Other people's Clips can include your voice. Your voice can also be used on their device to help auto-clip the best moments to save."
            checked={prefs.voiceClips !== false}
            onChange={(v) => setPrefs({ ...prefs, voiceClips: v })}
          />
          <div className="us-info-row">
            <span className="us-status-copy">
              <span className="us-status-title">Request my data</span>
              <span className="us-status-sub">
                If you need a copy of your personal data from your account's entire history, you can get it here.
              </span>
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-small"
              disabled={exportBusy}
              onClick={async () => {
                setExportBusy(true);
                try {
                  const { exportAccount } = await import('../api.js');
                  const data = await exportAccount();
                  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'parallax-data-export.json';
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  setTimeout(() => URL.revokeObjectURL(url), 4000);
                  toast?.('Your data export was downloaded', 'success');
                } catch (err) {
                  toast?.(err.message || 'Could not export your data', 'error');
                } finally {
                  setExportBusy(false);
                }
              }}
            >
              {exportBusy ? 'Preparing…' : 'Request Data'}
            </button>
          </div>
        </div>
      ) : null}

      {tab === 'sponsored' ? (
        <div className="settings-section">
          <h3 className="app-h1">Sponsored Content</h3>
          <Toggle
            label="Use my Parallax activity to personalize Sponsored Content"
            hint="Allows us to personalize Sponsored Content using your Parallax activity, such as the games you play. If you opt out you may still see Sponsored Content, but they won't be personalized."
            checked={sponsored.activity !== false}
            onChange={(v) => setSponsored({ ...sponsored, activity: v })}
          />
          <Toggle
            label="Use third-party data to personalize Sponsored Content"
            hint="Allows us to personalize Sponsored Content using data we receive from advertisers and third-party data providers. If you opt out, you may still see Sponsored Content, but they won't be personalized using data from third parties."
            checked={sponsored.thirdParty !== false}
            onChange={(v) => setSponsored({ ...sponsored, thirdParty: v })}
          />
          <div className="us-info-row">
            <span className="us-status-copy">
              <span className="us-status-title">Manage Sponsored Content</span>
              <span className="us-status-sub">Parallax allows you to control seeing Sponsored Content associated with certain topics. If you hide a topic below, then you will see no Sponsored Content from the topic.</span>
            </span>
            <input className="us-search-input" placeholder="Search..." aria-label="Search sponsored topics" />
          </div>
        </div>
      ) : null}

      {tab === 'profile' ? (
        <div className="settings-section">
          <h3 className="app-h1">Profile Privacy</h3>
          <p className="app-sub">Control who can see your profile info — like your bio and connected accounts. Learn more</p>
          <div className="settings-subhead">Share my full profile with</div>
          <Radio
            name="profile-privacy"
            label="Friends & All Servers"
            hint="Your full profile is visible to friends and any server you join."
            checked={profilePrivacy === 'friends_all'}
            onChange={() => saveProfilePrivacy('friends_all')}
            testId="profile-privacy-friends_all"
          />
          <Radio
            name="profile-privacy"
            label="Friends & Small Servers Only"
            hint="Your full profile is visible to friends and any server you join with 200 or fewer members. Everyone else sees a limited version."
            checked={profilePrivacy === 'friends_small'}
            onChange={() => saveProfilePrivacy('friends_small')}
            testId="profile-privacy-friends_small"
          />
          <Radio
            name="profile-privacy"
            label="Friends Only"
            hint="Your full profile is visible to friends. Everyone else sees a limited version."
            checked={profilePrivacy === 'friends_only'}
            onChange={() => saveProfilePrivacy('friends_only')}
            testId="profile-privacy-friends_only"
          />
          <Toggle
            label="Share when I update my profile"
            hint="Allow friends to receive a push notification when you update your profile."
            checked={shareProfile !== false}
            onChange={(v) => setShareProfile(v)}
            testId="share-profile-updates"
          />
        </div>
      ) : null}

      {tab === 'voice-e2e' ? (
        <div className="settings-section">
          <h3 className="app-h1">Voice End-to-end Encryption</h3>
          <Toggle
            label="Enable persistent verification codes"
            hint="Gives your current device persistent verification codes. If this setting is on, your friends only have to verify your device once, instead of every time you enter a voice call."
            checked={prefs.persistentE2e === true}
            onChange={(v) => setPrefs({ ...prefs, persistentE2e: v })}
            testId="voice-e2e-persistent"
          />
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Messaging Permissions page
// ---------------------------------------------------------------------------

const CONTENT_FILTER_ROWS = [
  {
    id: 'sexual',
    label: 'Mature Sexual Media',
    options: ['Direct messages from friends', 'Direct messages from others', 'Messages in server channels'],
    defaultOpts: ['blur', 'block', 'blur'],
  },
  {
    id: 'graphic',
    label: 'Graphic Media',
    options: ['Direct messages from friends', 'Direct messages from others', 'Messages in server channels'],
    defaultOpts: ['blur', 'blur', 'blur'],
  },
];

export function MessagingPermissionsPage({ user, toast }) {
  const [tab, setTab] = useState('content-filters');
  const [contentPrefs, setContentPrefs] = useLocalPref('content_filter_prefs', {});
  const [spamPrefs, setSpamPrefs] = useLocalPref('spam_filter_prefs', { filter: 'all' });
  const [allowDms, setAllowDms] = useState(user.allowDms || 'everyone');
  const [allowRequests, setAllowRequests] = useLocalPref('dm_requests_enabled', true);
  const [friendRule, setFriendRule] = useState(user.friendRequestRule || 'everyone');
  const [friendPrefs, setFriendPrefs] = useLocalPref('friend_request_prefs', { everyone: true, friendsOfFriends: true, serverMembers: true, personalized: false });

  async function saveAllowDms(value) {
    setAllowDms(value);
    try {
      await updateProfile({ allowDms: value });
      toast?.('Direct message permissions updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update direct message permissions', 'error');
    }
  }

  async function saveFriendRule(value) {
    setFriendRule(value);
    try {
      await updateProfile({ friendRequestRule: value });
      toast?.('Friend request permissions updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update friend request permissions', 'error');
    }
  }

  const TABS = [
    { id: 'content-filters', label: 'Content Filters' },
    { id: 'spam-filters', label: 'Spam Filters' },
    { id: 'direct-messages', label: 'Direct Messages' },
    { id: 'friend-requests', label: 'Friend Requests' },
    { id: 'connected-games', label: 'Connected Games' },
  ];

  return (
    <div className="appearance-settings">
      <Subnav tabs={TABS} active={tab} onSelect={setTab} label="Messaging Permissions sections" />

      {tab === 'content-filters' ? (
        <div className="settings-section">
          <h3 className="app-h1">Content Filters</h3>
          <div className="settings-subhead">Sensitive content filters</div>
          <p className="settings-muted">
            Choose how you want to see image-based media detected by Parallax's sensitive content filters.
          </p>
          {CONTENT_FILTER_ROWS.map((row) => (
            <div className="cf-row" key={row.id}>
              <div className="cf-label">{row.label}</div>
              {row.options.map((opt, i) => (
                <div className="cf-opt" key={opt}>
                  <span className="cf-opt-name">{opt}</span>
                  <span className="cf-opt-icon" aria-hidden="true">
                    {row.id === 'graphic' ? '⊘' : '▦'}
                  </span>
                  <span className="cf-opt-value">
                    {((contentPrefs[row.id] || row.defaultOpts)[i] || 'blur') === 'block' ? 'Block' : 'Blur'}
                  </span>
                  <span className="cf-caret" aria-hidden="true">
                    ▾
                  </span>
                </div>
              ))}
            </div>
          ))}
          <Toggle
            label="Allow access to age-restricted commands from apps in DMs"
            hint="Allows people 18+ to access commands marked as age-restricted in DMs. Applies to all apps."
            checked={contentPrefs.ageRestrictedApps === true}
            onChange={(v) => setContentPrefs({ ...contentPrefs, ageRestrictedApps: v })}
          />
          <Toggle
            label="Allow access to age-restricted servers"
            hint="Allows people 18+ to join and access age-restricted servers."
            checked={contentPrefs.ageRestrictedServers === true}
            onChange={(v) => setContentPrefs({ ...contentPrefs, ageRestrictedServers: v })}
          />
        </div>
      ) : null}

      {tab === 'spam-filters' ? (
        <div className="settings-section">
          <h3 className="app-h1">Spam Filters</h3>
          <div className="settings-subhead">Automatically filter suspected spam messages</div>
          <p className="settings-muted">
            Parallax can filter out some messages that contain spam. These messages go to your Spam inbox.
          </p>
          <Radio
            name="spam-filter"
            label="Filter all spam"
            checked={(spamPrefs.filter || 'all') === 'all'}
            onChange={() => {
              setSpamPrefs({ ...spamPrefs, filter: 'all' });
              toast?.('Spam filter updated', 'success');
            }}
            testId="spam-filter-all"
          />
          <Radio
            name="spam-filter"
            label="Filter messages from non-friends (Recommended)"
            checked={spamPrefs.filter === 'non-friends'}
            onChange={() => {
              setSpamPrefs({ ...spamPrefs, filter: 'non-friends' });
              toast?.('Spam filter updated', 'success');
            }}
            testId="spam-filter-non-friends"
          />
          <Radio
            name="spam-filter"
            label="Don't filter spam"
            checked={spamPrefs.filter === 'off'}
            onChange={() => {
              setSpamPrefs({ ...spamPrefs, filter: 'off' });
              toast?.('Spam filter updated', 'success');
            }}
            testId="spam-filter-off"
          />
        </div>
      ) : null}

      {tab === 'direct-messages' ? (
        <div className="settings-section">
          <h3 className="app-h1">Direct Message (DM) Permissions</h3>
          <div className="settings-subhead">Server scope</div>
          <select className="us-wide-select" aria-label="DM permission server scope" defaultValue="all">
            <option value="all">All servers</option>
          </select>
          <div className="settings-subhead">Direct Messages</div>
          <div className="app-select-row">
            <span className="settings-row-label">Allow DMs from other server members</span>
            <select aria-label="Direct message rule" value={allowDms} onChange={(e) => saveAllowDms(e.target.value)}>
              <option value="everyone">Everyone</option>
              <option value="server_members">Server members</option>
              <option value="friends">Friends only</option>
            </select>
          </div>
          <Toggle
            label="Message requests"
            hint="Filter messages from server members you may not know."
            checked={allowRequests !== false}
            onChange={(v) => setAllowRequests(v)}
            testId="dm-message-requests"
          />
        </div>
      ) : null}

      {tab === 'friend-requests' ? (
        <div className="settings-section">
          <h3 className="app-h1">Friend Request Permissions</h3>
          <p className="app-sub">Control who can send you friend requests and how they appear.</p>
          <div className="settings-subhead">Allow Friend Requests from...</div>
          <Toggle
            label="Everyone"
            checked={friendPrefs.everyone !== false}
            onChange={(v) => {
              setFriendPrefs({ ...friendPrefs, everyone: v });
              saveFriendRule(v ? 'everyone' : 'server_members');
            }}
          />
          <Toggle
            label="Friend of friends"
            checked={friendPrefs.friendsOfFriends !== false}
            onChange={(v) => {
              setFriendPrefs({ ...friendPrefs, friendsOfFriends: v });
              if (v && !friendPrefs.everyone) saveFriendRule('friends_of_friends');
            }}
          />
          <Toggle
            label="Server members"
            hint="Server members can only send you friend requests from servers where you also allow Direct Messages."
            checked={friendPrefs.serverMembers !== false}
            onChange={(v) => {
              setFriendPrefs({ ...friendPrefs, serverMembers: v });
              if (!v && !friendPrefs.everyone && !friendPrefs.friendsOfFriends) saveFriendRule('server_members');
            }}
          />
          <Toggle
            label="Show personalized messages"
            hint="Show personalized messages on incoming friend requests. If you accept, the message will still appear in your DMs."
            checked={!!friendPrefs.personalized}
            onChange={(v) => setFriendPrefs({ ...friendPrefs, personalized: v })}
          />
        </div>
      ) : null}

      {tab === 'connected-games' ? (
        <div className="settings-section">
          <h3 className="app-h1">Messaging in Connected Games</h3>
          <p className="app-sub">These are settings for games that use Parallax to power their social experiences.</p>
          <div className="us-empty-card">
            <div className="us-empty-title">No games Connected</div>
            <div className="us-empty-sub">Want to connect a game to your account?</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
