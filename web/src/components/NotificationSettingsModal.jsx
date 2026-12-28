import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronIcon, CloseIcon } from '../icons.jsx';
import { fetchNotificationSettings, patchNotificationSettings } from '../api.js';

const LEVELS = [
  { id: 'all', label: 'All Messages', hint: 'Notify for every new message.' },
  { id: 'mentions', label: 'Only @mentions', hint: 'Only pings, replies and highlight words.' },
  { id: 'none', label: 'Nothing', hint: 'Mute everything in this place.' },
];

// Discord's flyout ends with a submenu affordance that resets the per-channel
// override. Parallax has no stored category-level default, so choosing it
// resets the channel setting to the "all messages" default (clears a mute).
const CATEGORY_DEFAULT = { id: 'category', label: 'Use Category Defaults', hint: 'Reset to the category default.' };

export default function NotificationSettingsModal({ scope, target, anchor, onClose, onSaved, onToast }) {
  const [level, setLevel] = useState('all');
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
        ...payload,
      });
      if (payload.level !== undefined) setLevel(payload.level);
      if (payload.mutedUntil === null) setMutedUntil(null);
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
              <div className="notif-flyout-label">Notify me about</div>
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
              <button
                type="button"
                className="notif-level notif-category-default"
                data-testid="notif-category-default"
                aria-haspopup="menu"
                disabled={busy}
                onClick={() =>
                  apply({ level: 'all', mutedUntil: null }, `${label} now uses the category default`)
                }
              >
                <span className="notif-level-text">
                  <span className="notif-level-label">{CATEGORY_DEFAULT.label}</span>
                  <span className="notif-level-hint">{CATEGORY_DEFAULT.hint}</span>
                </span>
                <span className="notif-submenu-chev" aria-hidden="true">
                  <ChevronIcon size={14} />
                </span>
              </button>
            </div>

            {mutedNow ? (
              <p className="notif-muted-note">Muted until {new Date(mutedUntil).toLocaleString()}.</p>
            ) : null}

            {error ? <div className="field-error">{error}</div> : null}
          </>
        )}
      </div>
    </div>
  );
}
