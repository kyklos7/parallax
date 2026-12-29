import React, { useEffect, useState } from 'react';
import { fetchHighlights, pushTest, saveHighlights, updateProfile } from '../api.js';
import { loadSoundSettings, playSound, saveSoundSettings } from '../lib/sounds.js';
import {
  desktopEnabledPref,
  desktopPermission,
  desktopSupported,
  disablePush,
  enablePush,
  getPushState,
  pushSupported,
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

function Subnav({ tabs, active, onSelect }) {
  return (
    <div className="app-subnav" role="tablist" aria-label="Notification sections">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          className={`app-subnav-item ${active === t.id ? 'active' : ''}`}
          data-testid={`notif-tab-${t.id}`}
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
    } catch {
      /* ignore */
    }
  };
  return [value, set];
}

const SOUND_EFFECTS = ['new_message', 'mention', 'events', 'ui'];

export default function NotificationsSettingsSection({ user, toast }) {
  const [tab, setTab] = useState('overview');
  const [desktopPref, setDesktopPref] = useState(() => desktopEnabledPref());
  const [permission, setPermission] = useState(() => desktopPermission());
  const [sound, setSound] = useState(() => loadSoundSettings());
  const [push, setPush] = useState({ loading: true });
  const [pushBusy, setPushBusy] = useState(false);
  const [words, setWords] = useState([]);
  const [wordInput, setWordInput] = useState('');
  const [wordsBusy, setWordsBusy] = useState(false);
  const [friendNotify, setFriendNotify] = useState(() => ({
    enabled: true,
    frequency: 'all',
    fromFriends: true,
    ...(user && user.friendOnlineNotify ? user.friendOnlineNotify : {}),
  }));
  const [overview, setOverview] = usePref('notif_overview_prefs', {
    taskbarFlash: true,
    streamStart: true,
    anniversary: true,
    friendsOnline: true,
    friendsProfile: true,
    reactions: 'all',
  });
  const [soundsPref, setSoundsPref] = usePref('notif_sound_prefs', {
    winterPack: true,
    newMessage: true,
    readingChannel: false,
    incomingRing: true,
    disableAll: false,
  });
  const [emailPrefs, setEmailPrefs] = usePref('notif_email_prefs', {
    communication: true,
    social: true,
    announcements: true,
    tips: true,
    recommendations: true,
  });
  const [badgePref, setBadgePref] = usePref('notif_badge_prefs', { unreadBadge: true });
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

  useEffect(() => {
    let alive = true;
    getPushState()
      .then((s) => alive && setPush({ ...s, loading: false }))
      .catch(() => alive && setPush({ loading: false, config: { enabled: false }, supported: pushSupported() }));
    fetchHighlights()
      .then((d) => alive && setWords(Array.isArray(d && d.words) ? d.words : []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  function updateSound(patch) {
    setSound((prev) => {
      const next = { ...prev, ...patch };
      saveSoundSettings(next);
      return next;
    });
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

  async function enablePushNow() {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      await enablePush();
      const s = await getPushState();
      setPush({ ...s, loading: false, permission: desktopPermission() });
      toast?.('Push notifications enabled on this browser', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not enable push notifications', 'error');
      const s = await getPushState();
      setPush({ ...s, loading: false, permission: desktopPermission() });
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePushNow() {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      await disablePush();
      const s = await getPushState();
      setPush({ ...s, loading: false, permission: desktopPermission() });
      toast?.('Push notifications disabled', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not disable push notifications', 'error');
    } finally {
      setPushBusy(false);
    }
  }

  async function testPush() {
    setPushBusy(true);
    try {
      await pushTest();
      toast?.('Test push sent — it should arrive in a moment.', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not send a test push', 'error');
    } finally {
      setPushBusy(false);
    }
  }

  async function persistWords(next) {
    setWordsBusy(true);
    try {
      const res = await saveHighlights(next);
      const list = Array.isArray(res && res.words) ? res.words : next;
      setWords(list);
      toast?.('Highlight words updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not save highlight words', 'error');
    } finally {
      setWordsBusy(false);
    }
  }

  function addWord(e) {
    e.preventDefault();
    const w = wordInput.trim();
    if (!w) return;
    if (words.some((x) => x.toLowerCase() === w.toLowerCase())) {
      setWordInput('');
      return;
    }
    if (words.length >= 50) {
      toast?.('You can highlight up to 50 words.', 'error');
      return;
    }
    persistWords([...words, w]);
    setWordInput('');
  }

  function playPreview(kind) {
    const ok = playSound(kind || 'mention');
    if (!ok) toast?.('Turn sounds on and raise the volume to preview.', 'error');
  }

  const pushReady = !push.loading && push.config && push.config.enabled;
  const pushSubscribed = !!(push.subscription && push.subscription.endpoint);

  const TABS = [
    { id: 'overview', label: 'Overview' },
    { id: 'sounds', label: 'Sounds' },
    { id: 'badges', label: 'Badges' },
    { id: 'email', label: 'Email' },
    { id: 'advanced', label: 'Advanced' },
  ];

  // Keep browser sound settings + the winter pack flag in sync.
  const soundsOn = !!sound.enabled && !soundsPref.disableAll;

  return (
    <div className="settings-section notifications-settings">
      <Subnav tabs={TABS} active={tab} onSelect={setTab} />

      {tab === 'overview' ? (
        <>
          <h3 className="app-h1">Overview</h3>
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
          <ToggleRow
            label="Enable Taskbar Flashing"
            hint="Flashes the app in your taskbar when you have new notifications."
            checked={overview.taskbarFlash !== false}
            onChange={(v) => setOverview({ ...overview, taskbarFlash: v })}
            testId="notif-taskbar-flash"
          />

          <div className="settings-subhead">Notify me when...</div>
          <ToggleRow
            label="People I know start streaming in small servers"
            checked={overview.streamStart !== false}
            onChange={(v) => setOverview({ ...overview, streamStart: v })}
          />
          <ToggleRow
            label="A friend and I reach a friendship anniversary"
            checked={overview.anniversary !== false}
            onChange={(v) => setOverview({ ...overview, anniversary: v })}
          />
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
          <ToggleRow
            label="Friends update their profile"
            checked={overview.friendsProfile !== false}
            onChange={(v) => setOverview({ ...overview, friendsProfile: v })}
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

          <div className="settings-subhead">Highlight Words</div>
          <div className="sec-block">
            <p className="settings-muted">
              Messages that contain any of these words (whole-word) show up in your Mentions inbox. Up to 50 words.
            </p>
            {words.length ? (
              <div className="highlight-words">
                {words.map((w) => (
                  <span key={w} className="highlight-word">
                    {w}
                    <button
                      type="button"
                      aria-label={`Remove ${w}`}
                      disabled={wordsBusy}
                      onClick={() => persistWords(words.filter((x) => x !== w))}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="settings-muted">No highlight words yet.</p>
            )}
            <form className="sec-row highlight-form" onSubmit={addWord}>
              <input
                aria-label="Add a highlight word"
                placeholder="Add a word…"
                value={wordInput}
                maxLength={40}
                onChange={(e) => setWordInput(e.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-small" disabled={wordsBusy || !wordInput.trim()}>
                Add Word
              </button>
            </form>
          </div>

          <div className="settings-subhead">Push Notifications</div>
          <div className="sec-block">
            {push.loading ? (
              <p className="settings-muted">Checking push support…</p>
            ) : !push.supported ? (
              <p className="settings-muted">This browser doesn't support web push notifications.</p>
            ) : !pushReady ? (
              <p className="settings-muted">
                Push isn't enabled on this server yet. Desktop notifications above still work while Parallax is open.
              </p>
            ) : (
              <>
                <div className="sec-row">
                  <span className="sec-row-main">
                    <strong>{pushSubscribed ? 'Push is on for this browser' : 'Push is off for this browser'}</strong>
                    <span className="settings-muted">
                      Get notified about DMs and mentions even when Parallax is closed.
                    </span>
                  </span>
                  {pushSubscribed ? (
                    <button type="button" className="btn btn-ghost btn-small" disabled={pushBusy} onClick={disablePushNow}>
                      Disable
                    </button>
                  ) : (
                    <button type="button" className="btn btn-primary btn-small" disabled={pushBusy} onClick={enablePushNow}>
                      Enable Push
                    </button>
                  )}
                </div>
                {pushSubscribed ? (
                  <>
                    <div className="sec-row">
                      <span className="sec-row-main">
                        <strong>Test push</strong>
                        <span className="settings-muted">Send yourself a push to confirm it arrives.</span>
                      </span>
                      <button type="button" className="btn btn-ghost btn-small" disabled={pushBusy} onClick={testPush}>
                        Send Test Push
                      </button>
                    </div>
                    <p className="settings-muted sec-push-endpoint">
                      Device: {String(push.subscription.endpoint).slice(0, 48)}…
                    </p>
                  </>
                ) : null}
              </>
            )}
          </div>
        </>
      ) : null}

      {tab === 'sounds' ? (
        <>
          <h3 className="app-h1">Sounds</h3>
          <ToggleRow
            label="Enable Winter Sound Pack"
            checked={soundsPref.winterPack !== false}
            onChange={(v) => setSoundsPref({ ...soundsPref, winterPack: v })}
            testId="notif-winter-pack"
          />
          <div className="ns-sound-row">
            <div className="ns-sound-copy">
              <span className="settings-row-label">New Message</span>
              <button type="button" className="link-btn ns-preview" onClick={() => playPreview('messages')}>
                Preview Sound
              </button>
            </div>
            <label className="settings-toggle-row ns-sound-toggle">
              <input
                type="checkbox"
                aria-label="New Message sound"
                checked={soundsPref.newMessage !== false}
                onChange={(e) => {
                  setSoundsPref({ ...soundsPref, newMessage: e.target.checked });
                  updateSound({ messages: e.target.checked });
                }}
              />
              <span className="settings-switch">
                <span />
              </span>
            </label>
          </div>
          <div className="ns-sound-row">
            <div className="ns-sound-copy">
              <span className="settings-row-label">New Message in the channel I'm currently reading</span>
              <button type="button" className="link-btn ns-preview" onClick={() => playPreview('messages')}>
                Preview Sound
              </button>
            </div>
            <label className="settings-toggle-row ns-sound-toggle">
              <input
                type="checkbox"
                aria-label="New Message in the channel I'm currently reading sound"
                checked={!!soundsPref.readingChannel}
                onChange={(e) => setSoundsPref({ ...soundsPref, readingChannel: e.target.checked })}
              />
              <span className="settings-switch">
                <span />
              </span>
            </label>
          </div>
          <div className="ns-sound-row">
            <div className="ns-sound-copy">
              <span className="settings-row-label">Incoming Ring</span>
              <button type="button" className="link-btn ns-preview" onClick={() => playPreview('events')}>
                Preview Sound
              </button>
            </div>
            <label className="settings-toggle-row ns-sound-toggle">
              <input
                type="checkbox"
                aria-label="Incoming Ring sound"
                checked={soundsPref.incomingRing !== false}
                onChange={(e) => {
                  setSoundsPref({ ...soundsPref, incomingRing: e.target.checked });
                  updateSound({ events: e.target.checked });
                }}
              />
              <span className="settings-switch">
                <span />
              </span>
            </label>
          </div>
          <ToggleRow
            label="Disable All Notification Sounds"
            hint="Disables all notification sounds, including voice & video sound effects. Your individual sound preferences will be saved and restored if you turn this on."
            checked={!!soundsPref.disableAll}
            onChange={(v) => {
              setSoundsPref({ ...soundsPref, disableAll: v });
              updateSound({ enabled: !v });
            }}
            testId="notif-disable-all-sounds"
          />
          <div className="app-select-row">
            <span className="settings-row-label">Master volume</span>
            <input
              type="range"
              aria-label="Notification sound volume"
              min="0"
              max="1"
              step="0.05"
              value={sound.volume}
              onChange={(e) => updateSound({ volume: Number(e.target.value) })}
            />
          </div>
          <div className="settings-subhead">Related Settings</div>
          <div className="app-related-card">
            <span className="app-related-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Zm7 9a7 7 0 0 1-6 6.93V21h3v2H8v-2h3v-2.07A7 7 0 0 1 5 12h2a5 5 0 0 0 10 0h2Z" />
              </svg>
            </span>
            <span className="app-related-copy">
              <span className="app-related-title2">Voice &amp; Video</span>
              <span className="app-related-sub">
                Enable/disable sounds that play when you're in a call, like Mute, Unmute, Deafen, and more.
              </span>
            </span>
          </div>
          {!soundsOn ? <p className="settings-muted">All notification sounds are currently muted.</p> : null}
        </>
      ) : null}

      {tab === 'badges' ? (
        <>
          <h3 className="app-h1">Badges</h3>
          <ToggleRow
            label="Enable Unread Message Badge"
            hint="Shows a red badge on the app icon when you have unread messages."
            checked={badgePref.unreadBadge !== false}
            onChange={(v) => setBadgePref({ ...badgePref, unreadBadge: v })}
            testId="notif-unread-badge"
          />
          <p className="settings-muted">
            Unread pings also show as a number on the browser tab and favicon, and a red badge on server icons. Pick
            "Mark as Read" from a server's menu to clear them.
          </p>
        </>
      ) : null}

      {tab === 'email' ? (
        <>
          <h3 className="app-h1">Email</h3>
          <p className="app-sub">We track email opens and clicks to see what's useful and improve the emails we send.</p>
          <ToggleRow
            label="Communication Emails"
            hint="Receive emails for missed calls, messages, and message digests."
            checked={emailPrefs.communication !== false}
            onChange={(v) => setEmailPrefs({ ...emailPrefs, communication: v })}
            testId="notif-email-communication"
          />
          <ToggleRow
            label="Social Emails"
            hint="Receive emails for friend requests, new friend suggestions, and events in your server."
            checked={emailPrefs.social !== false}
            onChange={(v) => setEmailPrefs({ ...emailPrefs, social: v })}
          />
          <ToggleRow
            label="Announcements and Update Emails"
            hint="Receive emails about product updates, our newest features, improvements and bug fixes."
            checked={emailPrefs.announcements !== false}
            onChange={(v) => setEmailPrefs({ ...emailPrefs, announcements: v })}
          />
          <ToggleRow
            label="Tip Emails"
            hint="Receive emails with helpful advice on how to use Parallax and information on lesser known features."
            checked={emailPrefs.tips !== false}
            onChange={(v) => setEmailPrefs({ ...emailPrefs, tips: v })}
          />
          <ToggleRow
            label="Recommendations Emails"
            hint="Receive emails with recommended servers and suggested events."
            checked={emailPrefs.recommendations !== false}
            onChange={(v) => setEmailPrefs({ ...emailPrefs, recommendations: v })}
          />
          <div className="app-select-row">
            <span className="settings-row-label">Unsubscribe from all marketing emails</span>
            <button
              type="button"
              className="btn btn-secondary btn-small ns-unsubscribe"
              onClick={() => {
                setEmailPrefs({ communication: emailPrefs.communication, social: false, announcements: false, tips: false, recommendations: false });
                toast?.('Unsubscribed from marketing emails', 'success');
              }}
            >
              Unsubscribe
            </button>
          </div>
        </>
      ) : null}

      {tab === 'advanced' ? (
        <>
          <h3 className="app-h1">Advanced</h3>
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
        </>
      ) : null}
    </div>
  );
}
