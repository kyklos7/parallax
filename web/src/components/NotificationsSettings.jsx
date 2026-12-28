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

export default function NotificationsSettingsSection({ user, toast }) {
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

  const pushReady = !push.loading && push.config && push.config.enabled;
  const pushSubscribed = !!(push.subscription && push.subscription.endpoint);

  return (
    <div className="settings-section notifications-settings">
      <div className="settings-subhead">Desktop Notifications</div>
      <div className="sec-block">
        <ToggleRow
          label="Enable desktop notifications"
          hint={
            !desktopSupported()
              ? "This browser doesn't support desktop notifications."
              : permission === 'denied'
                ? 'Blocked in your browser — allow notifications for this site in site settings, then try again.'
                : permission === 'granted'
                  ? 'Pings and DMs will pop up as system notifications while Parallax is open.'
                  : 'We will ask your browser for permission the first time you enable this.'
          }
          checked={desktopPref && permission === 'granted'}
          disabled={!desktopSupported()}
          onChange={toggleDesktop}
        />
        <div className="sec-row">
          <span className="sec-row-main">
            <strong>Test notification</strong>
            <span className="settings-muted">See how a ping looks on this device.</span>
          </span>
          <button type="button" className="btn btn-ghost btn-small" onClick={testDesktop}>
            Send Test
          </button>
        </div>
      </div>

      <div className="settings-subhead">Friend Online Notifications</div>
      <div className="sec-block">
        <ToggleRow
          label="Notify me when a friend comes online"
          hint="Plays a soft chime and shows a desktop notification when a friend appears online."
          checked={!!friendNotify.enabled}
          onChange={(v) => saveFriendNotify({ enabled: v })}
        />
        <div className="field">
          <label htmlFor="friend-notify-freq">WHO TO NOTIFY ABOUT</label>
          <select
            id="friend-notify-freq"
            value={friendNotify.frequency || 'all'}
            disabled={!friendNotify.enabled}
            onChange={(e) => saveFriendNotify({ frequency: e.target.value })}
          >
            <option value="all">All friends</option>
            <option value="friends_only">Friends only</option>
            <option value="off">Off</option>
          </select>
        </div>
        <ToggleRow
          label="Include friends from servers"
          hint="Notify when a friend I've added from a server comes online."
          checked={!!friendNotify.fromFriends}
          disabled={!friendNotify.enabled}
          onChange={(v) => saveFriendNotify({ fromFriends: v })}
        />
      </div>

      <div className="settings-subhead">Sounds</div>
      <div className="sec-block">
        <ToggleRow
          label="Play notification sounds"
          hint="Subtle chimes for messages, mentions and joins. Sounds are generated in your browser."
          checked={!!sound.enabled}
          onChange={(v) => updateSound({ enabled: v })}
        />
        <div className="field">
          <label htmlFor="sound-volume">MASTER VOLUME — {Math.round(Number(sound.volume) * 100)}%</label>
          <input
            id="sound-volume"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={sound.volume}
            onChange={(e) => updateSound({ volume: Number(e.target.value) })}
          />
        </div>
        <ToggleRow
          label="Message sounds"
          hint="Soft chime when a message arrives in another channel."
          checked={!!sound.messages}
          onChange={(v) => updateSound({ messages: v })}
        />
        <ToggleRow
          label="Mention sounds"
          hint="A brighter chime when someone pings you."
          checked={!!sound.mentions}
          onChange={(v) => updateSound({ mentions: v })}
        />
        <ToggleRow
          label="Joins, leaves & calls"
          hint="Sounds for members joining/leaving and incoming rings."
          checked={!!sound.events}
          onChange={(v) => updateSound({ events: v })}
        />
        <ToggleRow
          label="UI sounds"
          hint="Tiny ticks for interface actions."
          checked={!!sound.ui}
          onChange={(v) => updateSound({ ui: v })}
        />
        <div className="sec-row">
          <span className="sec-row-main">
            <strong>Preview</strong>
            <span className="settings-muted">Play the mention chime at the current volume.</span>
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => {
              const ok = playSound('mention');
              if (!ok) toast?.('Turn sounds on and raise the volume to preview.', 'error');
            }}
          >
            Play Sound
          </button>
        </div>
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

      <div className="settings-subhead">Unread Badges</div>
      <div className="sec-block">
        <p className="settings-muted">
          Unread pings show as a number on the browser tab and favicon, and a red badge on server icons. Pick
          "Mark as Read" from a server's menu to clear them.
        </p>
      </div>
    </div>
  );
}
