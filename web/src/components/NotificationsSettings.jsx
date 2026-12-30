import React, { useState } from 'react';
import { updateProfile } from '../api.js';
import {
  desktopEnabledPref,
  desktopPermission,
  desktopSupported,
  requestDesktopPermission,
  setDesktopEnabledPref,
  showDesktopNotification,
} from '../lib/notifications.js';
import { storageGet, storageSet } from '../lib/storage.js';

function ToggleRow({ label, hint, checked, onChange, disabled = false, testId }) {
  return (
    <label className={`settings-toggle-row ${disabled ? 'disabled' : ''}`} data-testid={testId}>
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
    } catch {
      /* ignore */
    }
  };
  return [value, set];
}

export default function NotificationsSettingsSection({ user, toast }) {
  const [desktopPref, setDesktopPref] = useState(() => desktopEnabledPref());
  const [permission, setPermission] = useState(() => desktopPermission());
  const [friendNotify, setFriendNotify] = useState(() => ({
    enabled: true,
    frequency: 'all',
    fromFriends: true,
    ...(user && user.friendOnlineNotify ? user.friendOnlineNotify : {}),
  }));
  const [overview, setOverview] = usePref('notif_overview_prefs', {
    streamStart: true,
    friendsOnline: true,
    reactions: 'all',
  });
  const [emailPrefs, setEmailPrefs] = useState(() => ({
    communication: true,
    social: true,
    announcements: true,
    ...(user && user.emailPrefs ? user.emailPrefs : {}),
  }));

  async function saveEmailPrefs(next) {
    const merged = { ...emailPrefs, ...next };
    setEmailPrefs(merged);
    try {
      await updateProfile({
        emailPrefs: {
          communication: merged.communication !== false,
          social: merged.social !== false,
          announcements: merged.announcements !== false,
        },
      });
      toast?.('Email preferences updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update email preferences', 'error');
    }
  }
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [advanced, setAdvanced] = usePref('notif_advanced_prefs', {
    mobileDelay: '1m',
    ttsEnabled: true,
    ttsMode: 'never',
  });

  async function saveFriendNotify(patch) {
    const next = { ...friendNotify, ...patch };
    setFriendNotify(next);
    try {
      await updateProfile({ friendOnlineNotify: next });
      toast?.('Friend online notifications updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update friend online notifications', 'error');
    }
  }

  async function toggleDesktop(on) {
    if (on && desktopSupported()) {
      const perm = await requestDesktopPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        toast?.(
          perm === 'denied'
            ? 'Notifications are blocked in your browser settings for this site.'
            : 'Notification permission was not granted.',
          'error'
        );
        setDesktopPref(false);
        setDesktopEnabledPref(false);
        return;
      }
    }
    setDesktopPref(on);
    setDesktopEnabledPref(on);
  }

  async function testDesktop() {
    if (permission !== 'granted') {
      const perm = await requestDesktopPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        toast?.('Allow notifications first to send a test.', 'error');
        return;
      }
    }
    const ok = await showDesktopNotification({
      title: 'Parallax test notification',
      body: 'Notifications are working. This is what a ping will look like.',
      tag: 'parallax-test',
    });
    toast?.(ok ? 'Test notification sent' : 'Could not show a notification', ok ? 'success' : 'error');
  }

  return (
    <div className="settings-section notifications-settings">
      <h3 className="app-h1">Notifications</h3>
      <ToggleRow
        label="Enable Desktop Notifications"
        hint={
          !desktopSupported()
            ? "This browser doesn't support desktop notifications."
            : permission === 'denied'
              ? 'Blocked in your browser — allow notifications for this site in site settings, then try again.'
              : 'If you are looking for per-channel or per-server notifications, right-click the desired server icon and select Notification Settings.'
        }
        checked={desktopPref && permission === 'granted'}
        disabled={!desktopSupported()}
        onChange={toggleDesktop}
        testId="notif-enable-desktop"
      />
      <div className="sec-row">
        <span className="sec-row-main">
          <span className="settings-muted">See how a ping looks on this device.</span>
        </span>
        <button type="button" className="btn btn-ghost btn-small" onClick={testDesktop}>
          Send Test
        </button>
      </div>

      <div className="settings-subhead">Notify me when...</div>
      <ToggleRow
        label="Friends come online"
        hint="Plays a soft chime and shows a desktop notification when a friend appears online."
        checked={overview.friendsOnline !== false && friendNotify.enabled !== false}
        onChange={(v) => {
          setOverview({ ...overview, friendsOnline: v });
          saveFriendNotify({ enabled: v });
        }}
        testId="notif-friends-online"
      />
      <div className="app-select-row">
        <span className="settings-row-label">Someone reacts to my messages</span>
        <select
          aria-label="Reaction notifications"
          value={overview.reactions || 'all'}
          onChange={(e) => setOverview({ ...overview, reactions: e.target.value })}
        >
          <option value="all">All Messages</option>
          <option value="dm">Direct Messages</option>
          <option value="mentions">Only @mentions</option>
          <option value="none">Nothing</option>
        </select>
      </div>

      <div className="settings-subhead">Email</div>
      <p className="app-sub">Choose which transactional emails Parallax sends to your verified address. Opting out of a category stops those emails for this account.</p>
      <ToggleRow
        label="Communication Emails"
        hint="Receive emails for missed calls, messages, and message digests."
        checked={emailPrefs.communication !== false}
        onChange={(v) => saveEmailPrefs({ communication: v })}
        testId="notif-email-communication"
      />
      <ToggleRow
        label="Social Emails"
        hint="Receive emails for friend requests, new friend suggestions, and events in your server."
        checked={emailPrefs.social !== false}
        onChange={(v) => saveEmailPrefs({ social: v })}
      />
      <ToggleRow
        label="Announcements and Update Emails"
        hint="Receive emails about product updates, our newest features, improvements and bug fixes."
        checked={emailPrefs.announcements !== false}
        onChange={(v) => saveEmailPrefs({ announcements: v })}
      />
      <div className="app-select-row">
        <span className="settings-row-label">Unsubscribe from all marketing emails</span>
        <button
          type="button"
          className="btn btn-secondary btn-small ns-unsubscribe"
          onClick={() => {
            saveEmailPrefs({ social: false, announcements: false });
          }}
        >
          Unsubscribe
        </button>
      </div>

      <div className="settings-subhead">Advanced</div>
      <div className="ns-advanced-head">
        <div>
          <div className="settings-row-label">
            {advancedOpen ? 'Hide Advanced Notification Settings' : 'Show Advanced Notification Settings'}
          </div>
          <div className="settings-row-hint">Mobile notification delay, allow playback and usage of /tts command, and more</div>
        </div>
        <button
          type="button"
          className="ns-advanced-toggle"
          aria-label={advancedOpen ? 'Hide Advanced Notification Settings' : 'Show Advanced Notification Settings'}
          aria-expanded={advancedOpen}
          data-testid="notif-advanced-toggle"
          onClick={() => setAdvancedOpen((v) => !v)}
        >
          {advancedOpen ? '⌃' : '⌄'}
        </button>
      </div>
      {advancedOpen ? (
        <>
          <div className="app-select-row">
            <span className="settings-row-label">Mobile Notification Delay</span>
            <select
              aria-label="Mobile Notification Delay"
              value={advanced.mobileDelay || '1m'}
              onChange={(e) => setAdvanced({ ...advanced, mobileDelay: e.target.value })}
            >
              <option value="0m">Immediately</option>
              <option value="1m">1 minute</option>
              <option value="5m">5 minutes</option>
              <option value="15m">15 minutes</option>
            </select>
          </div>
          <p className="settings-muted">
            Parallax won't send push notifications to your mobile device while you're active on your computer. Use this setting to choose how long you need to be inactive on desktop before mobile notifications start again.
          </p>
          <ToggleRow
            label="Allow playback and usage of /tts command"
            hint="Using the /tts command speaks your message out loud. Turn this off if you prefer to see /tts messages as text only."
            checked={advanced.ttsEnabled !== false}
            onChange={(v) => setAdvanced({ ...advanced, ttsEnabled: v })}
          />
          <div className="settings-subhead">Speak all messages out loud</div>
          <p className="settings-muted">Speaks messages out loud, even if they weren't using the /tts command.</p>
          {[
            ['all', 'For all channels'],
            ['selected', 'Only for currently selected channel'],
            ['never', 'Never'],
          ].map(([id, label]) => (
            <label className="app-radio" key={id}>
              <input
                type="radio"
                name="tts-mode"
                checked={(advanced.ttsMode || 'never') === id}
                onChange={() => setAdvanced({ ...advanced, ttsMode: id })}
              />
              <span className="app-radio-dot" aria-hidden="true" />
              <span>{label}</span>
            </label>
          ))}
        </>
      ) : null}
    </div>
  );
}
