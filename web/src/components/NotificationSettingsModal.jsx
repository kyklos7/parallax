import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CloseIcon } from '../icons.jsx';
import { fetchNotificationSettings, patchNotificationSettings } from '../api.js';

const LEVELS = [
  { id: 'all', label: 'All Messages', hint: 'Notify for every new message.' },
  { id: 'mentions', label: 'Only @mentions', hint: 'Only pings, replies and highlight words.' },
  { id: 'none', label: 'Nothing', hint: 'Mute everything in this place.' },
];

const MUTES = [
  { id: 900, label: '15 minutes' },
  { id: 3600, label: '1 hour' },
  { id: 28800, label: '8 hours' },
  { id: 86400, label: '24 hours' },
  { id: 'forever', label: 'Until I turn it back on' },
];

export default function NotificationSettingsModal({ scope, target, anchor, onClose, onSaved, onToast }) {
  const [level, setLevel] = useState('all');
  const [suppressEveryone, setSuppressEveryone] = useState(false);
  const [suppressRoles, setSuppressRoles] = useState(false);
  const [mutedUntil, setMutedUntil] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const ref = useRef(null);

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

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const pad = 8;
    const rect = el.getBoundingClientRect();
    let left = anchor ? anchor.x : window.innerWidth - rect.width - 16;
    let top = anchor ? anchor.y : 72;
    if (left + rect.width > window.innerWidth - pad) left = window.innerWidth - rect.width - pad;
    if (left < pad) left = pad;
    if (top + rect.height > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - rect.height - pad);
    setPos({ left, top });
  }, [anchor]);

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  async function apply(payload, successMessage) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const setting = await patchNotificationSettings({
        scope,
        id: target.id,
        level,
        suppressEveryone,
        suppressRoles,
        ...payload,
      });
      onSaved?.(setting);
      if (successMessage) onToast?.(successMessage, 'success');
    } catch (err) {
      setError(err.message || 'Could not save notification settings.');
      // Re-sync from server so the radios reflect what actually persisted.
      fetchNotificationSettings()
        .then((res) => {
          const list = scope === 'guild' ? res.guilds : res.channels;
          const found = (list || []).find((s) => String(s.id) === String(target.id));
          if (found) {
            setLevel(found.level || 'all');
            setSuppressEveryone(!!found.suppressEveryone);
            setSuppressRoles(!!found.suppressRoles);
            setMutedUntil(found.mutedUntil || null);
          }
        })
        .catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  function chooseLevel(next) {
    if (next === level) return;
    setLevel(next);
    apply({ level: next }, next === 'none' ? `Muted ${label}` : `Notifications set to ${LEVELS.find((l) => l.id === next)?.label}`);
  }

  function toggleSuppress(key, value) {
    if (key === 'everyone') {
      setSuppressEveryone(value);
      apply({ suppressEveryone: value });
    } else {
      setSuppressRoles(value);
      apply({ suppressRoles: value });
    }
  }

  function muteFor(choice) {
    const payload =
      choice === 'clear'
        ? { mutedUntil: null }
        : choice === 'forever'
          ? { muteSeconds: 10 * 365 * 24 * 3600 }
          : { muteSeconds: choice };
    apply(payload, choice === 'clear' ? 'Unmuted' : `Muted ${label}`);
  }

  const mutedNow = mutedUntil && mutedUntil > Date.now() && level !== 'none';

  return (
    <div
      className="notif-flyout-anchor"
      style={{ position: 'fixed', left: 0, top: 0, zIndex: 2000 }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        ref={ref}
        className="notif-flyout notif-modal"
        role="dialog"
        aria-label="Notification settings"
        style={{ position: 'fixed', left: pos.left, top: pos.top }}
      >
        <div className="notif-flyout-head">
          <div>
            <div className="notif-flyout-title">Notification Settings</div>
            <div className="notif-flyout-sub">
              {scope === 'guild' ? 'Server' : 'Channel'} · {label}
            </div>
          </div>
          <button className="modal-close" aria-label="Close" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        {loading ? (
          <div className="notif-flyout-loading">Loading…</div>
        ) : (
          <>
            <div className="notif-levels notif-flyout-levels" role="radiogroup" aria-label="Notification level">
              <label className="notif-flyout-label">Notify me about</label>
              {LEVELS.map((l) => (
                <label key={l.id} className={`notif-level ${level === l.id ? 'active' : ''}`}>
                  <input
                    type="radio"
                    name="notif-level"
                    value={l.id}
                    checked={level === l.id}
                    onChange={() => chooseLevel(l.id)}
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
              <p className="notif-muted-note">Muted until {new Date(mutedUntil).toLocaleString()}.</p>
            ) : null}
            <div className="notif-mute-grid">
              {MUTES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="notif-mute-btn"
                  disabled={busy}
                  onClick={() => muteFor(m.id)}
                >
                  {m.label}
                </button>
              ))}
              {mutedUntil ? (
                <button type="button" className="notif-mute-btn" disabled={busy} onClick={() => muteFor('clear')}>
                  Unmute
                </button>
              ) : null}
            </div>

            <div className="settings-subhead">Suppress</div>
            <div className="notif-suppress">
              <label className="notif-check">
                <input
                  type="checkbox"
                  checked={suppressEveryone}
                  disabled={busy}
                  onChange={(e) => toggleSuppress('everyone', e.target.checked)}
                />
                <span>Suppress @everyone and @here</span>
              </label>
              <label className="notif-check">
                <input
                  type="checkbox"
                  checked={suppressRoles}
                  disabled={busy}
                  onChange={(e) => toggleSuppress('roles', e.target.checked)}
                />
                <span>Suppress all role @mentions</span>
              </label>
            </div>

            {error ? <div className="field-error">{error}</div> : null}
          </>
        )}
      </div>
    </div>
  );
}
