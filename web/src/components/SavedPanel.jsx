import React, { useCallback, useEffect, useState } from 'react';
import { CloseIcon, PinIcon } from '../icons.jsx';
import {
  cancelScheduledMessage,
  completeReminder,
  deleteReminder,
  fetchBookmarks,
  fetchReminders,
  fetchScheduledMessages,
  mediaUrl,
  unbookmarkMessage,
} from '../api.js';

function fmt(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

function channelRef(channelId, guildId, guilds, dms) {
  if (guildId) {
    const g = (guilds || []).find((x) => String(x.id) === String(guildId));
    const c = g && (g.channels || []).find((x) => String(x.id) === String(channelId));
    return { guildId, channelId, label: c ? `#${c.name}` : `#${channelId}`, guildName: g?.name || '' };
  }
  const dm = (dms || []).find((d) => String(d.id) === String(channelId));
  return { guildId: null, channelId, label: dm?.name || 'Direct Message', guildName: '' };
}

function jumpUrl(item, guildId, guilds, dms) {
  const gid = item.guildId || guildId;
  if (gid) return `/channels/${gid}/${item.channelId}/${item.messageId || item.id || ''}`;
  return `/channels/@me/${item.channelId}/${item.messageId || item.id || ''}`;
}

export default function SavedPanel({ initialTab = 'bookmarks', guilds = [], dms = [], onClose, onJump, onToast, refreshKey = 0 }) {
  const [tab, setTab] = useState(initialTab);
  const [bookmarks, setBookmarks] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [scheduled, setScheduled] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [b, r, s] = await Promise.all([
        fetchBookmarks().catch(() => []),
        fetchReminders().catch(() => []),
        fetchScheduledMessages('PENDING').catch(() => []),
      ]);
      setBookmarks(Array.isArray(b) ? b : []);
      setReminders(Array.isArray(r) ? r : []);
      setScheduled(Array.isArray(s) ? s : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  async function removeBookmark(entry) {
    try {
      await unbookmarkMessage(entry.messageId || entry.message?.id);
      setBookmarks((prev) => prev.filter((x) => (x.messageId || x.message?.id) !== (entry.messageId || entry.message?.id)));
    } catch (err) {
      onToast?.(err.message || 'Could not remove bookmark');
    }
  }

  async function doneReminder(r, remove) {
    try {
      if (remove) await deleteReminder(r.messageId);
      else await completeReminder(r.messageId);
      setReminders((prev) => prev.filter((x) => String(x.messageId) !== String(r.messageId)));
    } catch (err) {
      onToast?.(err.message || 'Could not update reminder');
    }
  }

  async function cancelScheduled(id) {
    try {
      await cancelScheduledMessage(id);
      setScheduled((prev) => prev.filter((x) => String(x.id) !== String(id)));
      onToast?.('Scheduled message cancelled', 'success');
    } catch (err) {
      onToast?.(err.message || 'Could not cancel that message');
    }
  }

  return (
    <div className="modal saved-modal" role="dialog" aria-modal="true" aria-label="Saved messages" data-testid="saved-panel">
      <button className="modal-close" aria-label="Close" onClick={onClose}>
        <CloseIcon size={18} />
      </button>
      <h2 className="modal-title">
        <PinIcon size={18} /> Saved
      </h2>
      <div className="saved-tabs" role="tablist" aria-label="Saved sections">
        {[
          ['bookmarks', 'Bookmarks', bookmarks.length],
          ['reminders', 'Reminders', reminders.length],
          ['scheduled', 'Scheduled', scheduled.length],
        ].map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`saved-tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
            {count ? <span className="saved-tab-count">{count}</span> : null}
          </button>
        ))}
      </div>

      <div className="saved-list">
        {loading ? <div className="gs-empty">Loading…</div> : null}
        {!loading && tab === 'bookmarks' ? (
          bookmarks.length === 0 ? (
            <div className="gs-empty">No bookmarks yet. Right-click a message to save it.</div>
          ) : (
            bookmarks.map((b) => {
              const m = b.message || {};
              const ref = channelRef(b.channelId || m.channelId, m.guildId || b.guildId, guilds, dms);
              return (
                <div className="saved-row" key={m.id || b.messageId}>
                  <button
                    type="button"
                    className="saved-row-main"
                    onClick={() =>
                      onJump?.(jumpUrl({ messageId: m.id || b.messageId, channelId: b.channelId || m.channelId, guildId: m.guildId || b.guildId }, null, guilds, dms))
                    }
                  >
                    <span className="saved-row-meta">
                      <strong>{m.author?.displayName || m.author?.username || 'Unknown'}</strong>
                      <span>{ref.label}</span>
                      <span>{fmt(b.bookmarkedAt)}</span>
                    </span>
                    <span className="saved-row-text">{String(m.content || (m.attachments?.length ? 'Attachment' : '') || '').slice(0, 200)}</span>
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => removeBookmark({ messageId: m.id || b.messageId })}>
                    Remove
                  </button>
                </div>
              );
            })
          )
        ) : null}

        {!loading && tab === 'reminders' ? (
          reminders.length === 0 ? (
            <div className="gs-empty">No reminders. Bookmark a message with a reminder time.</div>
          ) : (
            reminders.map((r) => {
              const m = r.message || {};
              const ref = channelRef(r.channelId, r.guildId, guilds, dms);
              return (
                <div className="saved-row" key={r.messageId}>
                  <button
                    type="button"
                    className="saved-row-main"
                    onClick={() => onJump?.(jumpUrl({ messageId: r.messageId, channelId: r.channelId, guildId: r.guildId }, null, guilds, dms))}
                  >
                    <span className="saved-row-meta">
                      <strong>{r.fired ? 'Fired' : 'Reminder'} · {fmt(r.reminderAt)}</strong>
                      <span>{ref.label}</span>
                    </span>
                    <span className="saved-row-text">{String(m.content || 'Message').slice(0, 200)}</span>
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => doneReminder(r, false)}>
                    Done
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => doneReminder(r, true)}>
                    Delete
                  </button>
                </div>
              );
            })
          )
        ) : null}

        {!loading && tab === 'scheduled' ? (
          scheduled.length === 0 ? (
            <div className="gs-empty">No scheduled messages. Use the + menu in the composer to send later.</div>
          ) : (
            scheduled.map((s) => {
              const ref = channelRef(s.channelId, s.guildId, guilds, dms);
              const firstAtt = (s.attachmentIds || [])[0];
              return (
                <div className="saved-row" key={s.id}>
                  <div className="saved-row-main saved-row-static">
                    <span className="saved-row-meta">
                      <strong>{fmt(s.scheduledAt)}</strong>
                      <span>{ref.label}</span>
                      <span>{s.status}</span>
                    </span>
                    <span className="saved-row-text">
                      {String(s.content || '').slice(0, 200)}
                      {s.attachments?.length ? ` · ${s.attachments.length} attachment${s.attachments.length === 1 ? '' : 's'}` : ''}
                      {!s.content && firstAtt ? 'Attachment' : ''}
                    </span>
                  </div>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => cancelScheduled(s.id)}>
                    Cancel
                  </button>
                </div>
              );
            })
          )
        ) : null}
      </div>
    </div>
  );
}

export function ReminderModal({ message, onClose, onSave, onToast }) {
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [busy, setBusy] = useState(false);

  function preset(ms) {
    const d = new Date(Date.now() + ms);
    const pad = (n) => String(n).padStart(2, '0');
    setWhen(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
  }

  async function submit(e) {
    e.preventDefault();
    const ts = new Date(when).getTime();
    if (!Number.isFinite(ts) || ts <= Date.now()) {
      onToast?.('Pick a time in the future.');
      return;
    }
    setBusy(true);
    try {
      await onSave?.(ts);
      onClose?.();
    } catch (err) {
      onToast?.(err.message || 'Could not set that reminder');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal reminder-modal" role="dialog" aria-modal="true" aria-label="Remind me" data-testid="reminder-modal">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Remind me about this</h2>
        <p className="modal-subtitle">
          {String(message?.content || 'Message').slice(0, 120) || 'Message'}
        </p>
        <div className="reminder-presets">
          {[
            ['15 minutes', 15 * 60 * 1000],
            ['1 hour', 60 * 60 * 1000],
            ['3 hours', 3 * 60 * 60 * 1000],
            ['Tomorrow', 24 * 60 * 60 * 1000],
            ['Next week', 7 * 24 * 60 * 60 * 1000],
          ].map(([label, ms]) => (
            <button key={label} type="button" className="btn btn-ghost btn-small" onClick={() => preset(ms)}>
              {label}
            </button>
          ))}
        </div>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="reminder-when">REMIND AT</label>
            <input
              id="reminder-when"
              type="datetime-local"
              value={when}
              min={new Date(Date.now() + 60000).toISOString().slice(0, 16)}
              onChange={(e) => setWhen(e.target.value)}
              required
            />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Set Reminder'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ScheduleModal({ content, onClose, onSave, onToast }) {
  const pad = (n) => String(n).padStart(2, '0');
  const toLocal = (d) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const [when, setWhen] = useState(() => toLocal(new Date(Date.now() + 10 * 60 * 1000)));
  const [busy, setBusy] = useState(false);

  function preset(ms) {
    setWhen(toLocal(new Date(Date.now() + ms)));
  }

  async function submit(e) {
    e.preventDefault();
    const ts = new Date(when).getTime();
    if (!Number.isFinite(ts) || ts < Date.now() + 1000) {
      onToast?.('Pick a time at least a minute from now.');
      return;
    }
    setBusy(true);
    try {
      await onSave?.(ts);
      onClose?.();
    } catch (err) {
      onToast?.(err.message || 'Could not schedule that message');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal reminder-modal" role="dialog" aria-modal="true" aria-label="Send later" data-testid="schedule-modal">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Send later</h2>
        <p className="modal-subtitle">{String(content || '').slice(0, 160)}</p>
        <div className="reminder-presets">
          {[
            ['10 minutes', 10 * 60 * 1000],
            ['1 hour', 60 * 60 * 1000],
            ['3 hours', 3 * 60 * 60 * 1000],
            ['Tomorrow', 24 * 60 * 60 * 1000],
          ].map(([label, ms]) => (
            <button key={label} type="button" className="btn btn-ghost btn-small" onClick={() => preset(ms)}>
              {label}
            </button>
          ))}
        </div>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="schedule-when">SEND AT</label>
            <input
              id="schedule-when"
              type="datetime-local"
              value={when}
              min={toLocal(new Date(Date.now() + 60000))}
              onChange={(e) => setWhen(e.target.value)}
              required
            />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Scheduling…' : 'Schedule Message'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
