import React, { useCallback, useEffect, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { BellIcon, CheckIcon, GiftIcon, ParallaxMark } from '../icons.jsx';
import { fetchInbox, markInboxRead } from '../api.js';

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

export default function NotificationsView({ onOpenChannel, onOpenEvent, onUnreadChange, refreshKey = 0 }) {
  const [inbox, setInbox] = useState({ mentions: [], unread: [], notifications: [], totalMentions: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('mentions');

  const load = useCallback(async () => {
    try {
      const data = await fetchInbox();
      setInbox({
        mentions: Array.isArray(data.mentions) ? data.mentions : [],
        unread: Array.isArray(data.unread) ? data.unread : [],
        notifications: Array.isArray(data.notifications) ? data.notifications : [],
        totalMentions: data.totalMentions || 0,
      });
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

  const unreadEventCount = inbox.notifications.filter((n) => !n.read).length;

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

  const list = tab === 'mentions' ? inbox.mentions : tab === 'unread' ? inbox.unread : inbox.notifications;

  return (
    <div className="inbox-pane" data-testid="notifications-page">
      <div className="inbox-toolbar">
        <div className="friends-tabs" role="tablist" aria-label="Notification filters">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'mentions'}
            className={`friends-tab ${tab === 'mentions' ? 'active' : ''}`}
            onClick={() => setTab('mentions')}
          >
            Mentions
            {inbox.totalMentions ? <span className="friends-tab-count">{inbox.totalMentions}</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'unread'}
            className={`friends-tab ${tab === 'unread' ? 'active' : ''}`}
            onClick={() => setTab('unread')}
          >
            Unread
            {inbox.unread.length ? <span className="friends-tab-count">{inbox.unread.length}</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'events'}
            className={`friends-tab ${tab === 'events' ? 'active' : ''}`}
            onClick={() => setTab('events')}
          >
            Events
            {unreadEventCount ? <span className="friends-tab-count">{unreadEventCount}</span> : null}
          </button>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-small"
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
        ) : list.length === 0 ? (
          <div className="friends-empty">
            <ParallaxMark size={48} />
            <h3>
              {tab === 'mentions' ? 'You are all caught up' : tab === 'unread' ? 'Nothing unread' : 'No event updates'}
            </h3>
            <p>
              {tab === 'mentions'
                ? 'Mentions, replies and highlight words will land here.'
                : tab === 'unread'
                  ? 'Channels with unread messages will show up here.'
                  : 'Reminders for events you RSVP to will land here.'}
            </p>
          </div>
        ) : tab === 'mentions' ? (
          inbox.mentions.map((m) => (
            <button
              key={m.id}
              type="button"
              className="inbox-row"
              onClick={() => openMention(m)}
            >
              <Avatar user={m.author} size={36} />
              <span className="inbox-row-body">
                <span className="inbox-row-head">
                  <strong>{m.author?.displayName || m.author?.username || 'Unknown'}</strong>
                  <span className="inbox-row-where">
                    {m.guildId ? '# ' : '@ '}
                    {m.channelName || 'channel'}
                  </span>
                  <span className="inbox-row-time">{relativeTime(m.createdAt)}</span>
                </span>
                <span className="inbox-row-text">
                  {m.type === 'everyone' ? '@everyone · ' : m.type === 'role' ? '@role · ' : ''}
                  {String(m.content || '').slice(0, 180)}
                </span>
              </span>
            </button>
          ))
        ) : tab === 'unread' ? (
          inbox.unread.map((u) => (
            <button
              key={u.channelId}
              type="button"
              className="inbox-row"
              onClick={() => openUnread(u)}
            >
              <span className="inbox-unread-icon">
                <BellIcon size={18} />
              </span>
              <span className="inbox-row-body">
                <span className="inbox-row-head">
                  <strong>Unread messages</strong>
                  <span className="inbox-row-where">{u.mentionCount ? `${u.mentionCount} mention${u.mentionCount === 1 ? '' : 's'}` : ''}</span>
                </span>
                <span className="inbox-row-text">Channel {u.channelId} · {relativeTime(u.lastReadAt || Date.now())}</span>
              </span>
            </button>
          ))
        ) : (
          inbox.notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              className={`inbox-row ${n.read ? '' : 'unread-event'}`}
              data-notification-type={n.type}
              onClick={() => openEventNotification(n)}
            >
              <span className="inbox-unread-icon">
                <GiftIcon size={18} />
              </span>
              <span className="inbox-row-body">
                <span className="inbox-row-head">
                  <strong>{n.title || 'Event'}</strong>
                  <span className="inbox-row-time">{relativeTime(n.createdAt || Date.now())}</span>
                </span>
                <span className="inbox-row-text">{n.body || ''}</span>
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
