import React, { useEffect, useState } from 'react';
import { CloseIcon } from '../icons.jsx';
import { fetchNotificationSettings, patchNotificationSettings } from '../api.js';

const LEVELS = [
  { id: 'all', label: 'All Messages', hint: 'Notify for every new message.' },
  { id: 'mentions', label: 'Only @mentions', hint: 'Only pings, replies and highlight words.' },
  { id: 'none', label: 'None', hint: 'Mute everything in this place.' },
];

const MUTES = [
  { id: 900, label: '15 minutes' },
  { id: 3600, label: '1 hour' },
  { id: 28800, label: '8 hours' },
  { id: 86400, label: '24 hours' },
  { id: 'forever', label: 'Until I turn it back on' },
];

export default function NotificationSettingsModal({ scope, target, onClose, onSaved, onToast }) {
  const [level, setLevel] = useState('all');
  const [suppressEveryone, setSuppressEveryone] = useState(false);
  const [suppressRoles, setSuppressRoles] = useState(false);
  const [mutedUntil, setMutedUntil] = useState(null);
  const [muteChoice, setMuteChoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const label = scope === 'guild' ? target.name : `#${target.name}`;

  useEffect(() => {
    let cancelled = false;
    fetchNotificationSettings()
      .then((res) => {
        if (cancelled || !res) return;
        const list = scope === 'guild' ? res.guilds : res.channels;
        const found = (list || []).find((s) => String(s.id) === String(target.id));
        if (found) {
          setLevel(found.level || 'all');
          setSuppressEveryone(!!found.suppressEveryone);
          setSuppressRoles(!!found.suppressRoles);
          setMutedUntil(found.mutedUntil || null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scope, target.id]);

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const payload = {
      scope,
      id: target.id,
      level,
      suppressEveryone,
      suppressRoles,
    };
    if (muteChoice === 'clear') payload.mutedUntil = null;
    else if (muteChoice === 'forever') payload.muteSeconds = 10 * 365 * 24 * 3600;
    else if (typeof muteChoice === 'number') payload.muteSeconds = muteChoice;
    try {
      const setting = await patchNotificationSettings(payload);
      onSaved?.(setting);
      onToast?.('Notification settings saved', 'success');
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not save notification settings.');
    } finally {
      setBusy(false);
    }
  }

  const mutedNow = mutedUntil && mutedUntil > Date.now();

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal notif-modal" role="dialog" aria-modal="true" aria-label="Notification settings">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Notification Settings</h2>
        <p className="modal-subtitle">
          {scope === 'guild' ? 'Server' : 'Channel'} · {label}
        </p>
        {loading ? (
          <p className="settings-muted">Loading…</p>
        ) : (
          <form onSubmit={save}>
            <div className="notif-levels" role="radiogroup" aria-label="Notification level">
              {LEVELS.map((l) => (
                <label key={l.id} className={`notif-level ${level === l.id ? 'active' : ''}`}>
                  <input
                    type="radio"
                    name="notif-level"
                    value={l.id}
                    checked={level === l.id}
                    onChange={() => setLevel(l.id)}
                  />
                  <span>
                    <span className="notif-level-label">{l.label}</span>
                    <span className="notif-level-hint">{l.hint}</span>
                  </span>
                </label>
              ))}
            </div>

            <div className="settings-subhead">Mute</div>
            {mutedNow ? (
              <p className="notif-muted-note">
                Muted until {new Date(mutedUntil).toLocaleString()}.
              </p>
            ) : null}
            <div className="notif-mutes">
              {MUTES.map((m) => (
                <button
                  type="button"
                  key={String(m.id)}
                  className={`btn btn-ghost btn-small ${muteChoice === m.id ? 'active' : ''}`}
                  onClick={() => setMuteChoice(m.id)}
                >
                  {m.label}
                </button>
              ))}
              {mutedNow ? (
                <button
                  type="button"
                  className={`btn btn-ghost btn-small ${muteChoice === 'clear' ? 'active' : ''}`}
                  onClick={() => setMuteChoice('clear')}
                >
                  Unmute
                </button>
              ) : null}
            </div>
            {muteChoice ? (
              <p className="notif-muted-note">
                {muteChoice === 'clear'
                  ? 'Will be unmuted when you save.'
                  : muteChoice === 'forever'
                    ? 'Will be muted until you turn it back on.'
                    : `Will be muted for ${MUTES.find((m) => m.id === muteChoice)?.label || ''}.`}
              </p>
            ) : null}

            <div className="settings-subhead">Suppress</div>
            <label className="notif-check">
              <input
                type="checkbox"
                checked={suppressEveryone}
                onChange={(e) => setSuppressEveryone(e.target.checked)}
              />
              <span>Suppress @everyone and @here</span>
            </label>
            <label className="notif-check">
              <input
                type="checkbox"
                checked={suppressRoles}
                onChange={(e) => setSuppressRoles(e.target.checked)}
              />
              <span>Suppress @role mentions</span>
            </label>

            {error ? <div className="field-error">{error}</div> : null}
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
