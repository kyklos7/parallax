import React, { useCallback, useEffect, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { BellIcon, CheckIcon, GiftIcon, ParallaxMark, PinIcon } from '../icons.jsx';
import {
  cancelScheduledMessage,
  completeReminder,
  deleteReminder,
  fetchBookmarks,
  fetchInbox,
  fetchReminders,
  fetchScheduledMessages,
  markInboxRead,
  unbookmarkMessage,
} from '../api.js';

function relativeTime(ts) {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function fmtDate(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

const TABS = [
  ['unread', 'Unreads'],
  ['mentions', 'Mentions'],
  ['bookmarks', 'Bookmarks'],
  ['reminders', 'Reminders'],
  ['scheduled', 'Scheduled'],
];

export default function NotificationsView({ onOpenChannel, onOpenEvent, onUnreadChange, refreshKey = 0, onJump }) {
  const [inbox, setInbox] = useState({ mentions: [], unread: [], notifications: [], totalMentions: 0 });
  const [bookmarks, setBookmarks] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [scheduled, setScheduled] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('unread');

  const load = useCallback(async () => {
    try {
      const [data, b, r, s] = await Promise.all([
        fetchInbox(),
        fetchBookmarks().catch(() => []),
        fetchReminders().catch(() => []),
        fetchScheduledMessages('PENDING').catch(() => []),
      ]);
      setInbox({
        mentions: Array.isArray(data.mentions) ? data.mentions : [],
        unread: Array.isArray(data.unread) ? data.unread : [],
        notifications: Array.isArray(data.notifications) ? data.notifications : [],
        totalMentions: data.totalMentions || 0,
      });
      setBookmarks(Array.isArray(b) ? b : []);
      setReminders(Array.isArray(r) ? r : []);
      setScheduled(Array.isArray(s) ? s : []);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load your inbox.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    onUnreadChange?.(inbox.totalMentions || 0);
  }, [inbox.totalMentions, onUnreadChange]);

  async function markAll() {
    try {
      await markInboxRead();
      await load();
    } catch (err) {
      setError(err.message || 'Could not mark notifications read.');
    }
  }

  async function openMention(m) {
    try {
      await markInboxRead(m.channelId);
    } catch {
      /* best-effort ack */
    }
    onOpenChannel?.(m.guildId || null, m.channelId, m.messageId);
  }

  async function openUnread(u) {
    try {
      await markInboxRead(u.channelId);
    } catch {
      /* ignore */
    }
    onOpenChannel?.(null, u.channelId, u.lastMessageId);
  }

  async function openEventNotification(n) {
    const d = n.data || {};
    const ev = d.event || {};
    try {
      await markInboxRead();
    } catch {
      /* ignore */
    }
    const cid = ev.channelId || d.channelId || null;
    if (d.guildId && cid) onOpenChannel?.(d.guildId, cid, null);
    else if (d.guildId) onOpenEvent?.(d.guildId);
    load();
  }

  async function removeBookmark(entry) {
    const mid = entry.messageId || entry.message?.id;
    try {
      await unbookmarkMessage(mid);
      setBookmarks((prev) => prev.filter((x) => (x.messageId || x.message?.id) !== mid));
    } catch (err) {
      setError(err.message || 'Could not remove bookmark');
    }
  }

  async function handleReminder(r, remove) {
    try {
      if (remove) await deleteReminder(r.messageId);
      else await completeReminder(r.messageId);
      setReminders((prev) => prev.filter((x) => String(x.messageId) !== String(r.messageId)));
    } catch (err) {
      setError(err.message || 'Could not update reminder');
    }
  }

  async function handleCancelScheduled(id) {
    try {
      await cancelScheduledMessage(id);
      setScheduled((prev) => prev.filter((x) => String(x.id) !== String(id)));
    } catch (err) {
      setError(err.message || 'Could not cancel that message');
    }
  }

  const jump = (messageId, channelId, guildId) => {
    if (onJump) {
      onJump({ messageId, channelId, guildId });
      return;
    }
    if (guildId) onOpenChannel?.(guildId, channelId, messageId);
    else onOpenChannel?.(null, channelId, messageId);
  };

  const unreadEventCount = inbox.notifications.filter((n) => !n.read).length;
  const counts = {
    unread: inbox.unread.length + unreadEventCount,
    mentions: inbox.totalMentions || inbox.mentions.length,
    bookmarks: bookmarks.length,
    reminders: reminders.length,
    scheduled: scheduled.length,
  };

  return (
    <div className="inbox-pane" data-testid="notifications-page">
      <div className="inbox-toolbar">
        <div className="inbox-tabs" role="tablist" aria-label="Notification filters">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`inbox-tab ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
              {counts[id] ? <span className="inbox-tab-count">{counts[id]}</span> : null}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-small inbox-mark-all"
          onClick={markAll}
          disabled={!inbox.totalMentions && !inbox.unread.length && !unreadEventCount}
        >
          <CheckIcon size={14} /> Mark all read
        </button>
      </div>

      {error ? <div className="auth-error">{error}</div> : null}

      <div className="inbox-list">
        {loading ? (
          <div className="friends-empty">Loading your inbox…</div>
        ) : tab === 'unread' ? (
          inbox.unread.length === 0 && inbox.notifications.length === 0 ? (
            <div className="friends-empty">
              <ParallaxMark size={48} />
              <h3>You&apos;re all caught up</h3>
              <p>Unread channels and server updates will show up here.</p>
            </div>
          ) : (
            <>
              {inbox.unread.map((u) => (
                <button
                  key={u.channelId}
                  type="button"
                  className="inbox-card inbox-card-unread"
                  onClick={() => openUnread(u)}
                >
                  <span className="inbox-card-icon">
                    <BellIcon size={18} />
                  </span>
                  <span className="inbox-card-body">
                    <span className="inbox-card-head">
                      <strong>{u.channelName ? `# ${u.channelName}` : 'Unread messages'}</strong>
                      <span className="inbox-card-time">{relativeTime(u.lastReadAt || u.lastMessageAt || Date.now())}</span>
                    </span>
                    <span className="inbox-card-text">
                      {u.mentionCount ? `${u.mentionCount} mention${u.mentionCount === 1 ? '' : 's'}` : 'New messages'}
                      {u.lastMessagePreview ? ` · ${u.lastMessagePreview}` : ''}
                    </span>
                  </span>
                </button>
              ))}
              {inbox.notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className={`inbox-card ${n.read ? '' : 'unread-event'}`}
                  data-notification-type={n.type}
                  onClick={() => openEventNotification(n)}
                >
                  <span className="inbox-card-icon">
                    <GiftIcon size={18} />
                  </span>
                  <span className="inbox-card-body">
                    <span className="inbox-card-head">
                      <strong>{n.title || 'Event'}</strong>
                      <span className="inbox-card-time">{relativeTime(n.createdAt || Date.now())}</span>
                    </span>
                    <span className="inbox-card-text">{n.body || ''}</span>
                  </span>
                </button>
              ))}
            </>
          )
        ) : tab === 'mentions' ? (
          inbox.mentions.length === 0 ? (
            <div className="friends-empty">
              <ParallaxMark size={48} />
              <h3>You&apos;re all caught up</h3>
              <p>Mentions, replies and highlight words will land here.</p>
            </div>
          ) : (
            inbox.mentions.map((m) => (
              <button key={m.id} type="button" className="inbox-card" onClick={() => openMention(m)}>
                <Avatar user={m.author} size={36} />
                <span className="inbox-card-body">
                  <span className="inbox-card-head">
                    <strong>{m.author?.displayName || m.author?.username || 'Unknown'}</strong>
                    <span className="inbox-card-where">
                      {m.guildId ? '# ' : '@ '}
                      {m.channelName || 'channel'}
                    </span>
                    <span className="inbox-card-time">{relativeTime(m.createdAt)}</span>
                  </span>
                  <span className="inbox-card-text">
                    {m.type === 'everyone' ? '@everyone · ' : m.type === 'role' ? '@role · ' : ''}
                    {String(m.content || '').slice(0, 180)}
                  </span>
                </span>
              </button>
            ))
          )
        ) : tab === 'bookmarks' ? (
          bookmarks.length === 0 ? (
            <div className="friends-empty">
              <ParallaxMark size={48} />
              <h3>No bookmarks yet</h3>
              <p>Right-click a message to save it for later.</p>
            </div>
          ) : (
            bookmarks.map((b) => {
              const m = b.message || {};
              const mid = m.id || b.messageId;
              return (
                <div className="inbox-card inbox-card-saved" key={mid}>
                  <button
                    type="button"
                    className="inbox-card-main"
                    onClick={() => jump(mid, b.channelId || m.channelId, m.guildId || b.guildId)}
                  >
                    <span className="inbox-card-icon">
                      <PinIcon size={18} />
                    </span>
                    <span className="inbox-card-body">
                      <span className="inbox-card-head">
                        <strong>{m.author?.displayName || m.author?.username || 'Bookmarked message'}</strong>
                        <span className="inbox-card-time">{fmtDate(b.bookmarkedAt || m.createdAt)}</span>
                      </span>
                      <span className="inbox-card-text">
                        {String(m.content || (m.attachments?.length ? 'Attachment' : '') || '').slice(0, 180)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => removeBookmark({ messageId: mid })}
                  >
                    Remove
                  </button>
                </div>
              );
            })
          )
        ) : tab === 'reminders' ? (
          reminders.length === 0 ? (
            <div className="friends-empty">
              <ParallaxMark size={48} />
              <h3>No reminders</h3>
              <p>Bookmark a message with a reminder time and it will show up here.</p>
            </div>
          ) : (
            reminders.map((r) => {
              const m = r.message || {};
              return (
                <div className="inbox-card inbox-card-saved" key={r.messageId}>
                  <button
                    type="button"
                    className="inbox-card-main"
                    onClick={() => jump(r.messageId, r.channelId, r.guildId)}
                  >
                    <span className="inbox-card-icon">
                      <BellIcon size={18} />
                    </span>
                    <span className="inbox-card-body">
                      <span className="inbox-card-head">
                        <strong>{r.fired ? 'Reminder fired' : 'Reminder'} · {fmtDate(r.reminderAt)}</strong>
                      </span>
                      <span className="inbox-card-text">{String(m.content || 'Message').slice(0, 180)}</span>
                    </span>
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => handleReminder(r, false)}>
                    Done
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => handleReminder(r, true)}>
                    Delete
                  </button>
                </div>
              );
            })
          )
        ) : tab === 'scheduled' ? (
          scheduled.length === 0 ? (
            <div className="friends-empty">
              <ParallaxMark size={48} />
              <h3>No scheduled messages</h3>
              <p>Use the + menu in the composer to send a message later.</p>
            </div>
          ) : (
            scheduled.map((s) => (
              <div className="inbox-card inbox-card-saved" key={s.id}>
                <div className="inbox-card-main inbox-card-static">
                  <span className="inbox-card-icon">
                    <GiftIcon size={18} />
                  </span>
                  <span className="inbox-card-body">
                    <span className="inbox-card-head">
                      <strong>Scheduled · {fmtDate(s.scheduledAt)}</strong>
                      <span className="inbox-card-time">{s.status}</span>
                    </span>
                    <span className="inbox-card-text">
                      {String(s.content || '').slice(0, 180)}
                      {s.attachments?.length ? ` · ${s.attachments.length} attachment${s.attachments.length === 1 ? '' : 's'}` : ''}
                    </span>
                  </span>
                </div>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => handleCancelScheduled(s.id)}>
                  Cancel
                </button>
              </div>
            ))
          )
        ) : null}
      </div>
    </div>
  );
}
