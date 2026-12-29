import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { Markdown } from '../lib/markdown.jsx';
import { CloseIcon, HashIcon, PlusIcon, SearchIcon, SmileIcon, ThreadIcon, TrashIcon } from '../icons.jsx';
import {
  createThread,
  fetchChannelThreads,
  fetchMessages,
  fetchThreadMembers,
  fetchNotificationSettings,
  joinThread,
  leaveThread,
  patchThread,
  sendMessage,
  patchChannel,
  mediaUrl,
} from '../api.js';

function fmtTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function fmtWhen(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '';
  }
}

function ThreadCreateForm({ channel, onCreated, onCancel, toast }) {
  const [name, setName] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (inputRef.current) inputRef.current.focus();
  }, []);

  async function submit(e) {
    e?.preventDefault?.();
    if (busy) return;
    const clean = name.trim() || 'New Thread';
    setBusy(true);
    try {
      const thread = await createThread(channel.id, {
        name: clean,
        type: isPrivate ? 12 : 11,
        content: message.trim(),
      });
      setName('');
      setMessage('');
      onCreated?.(thread);
    } catch (err) {
      toast?.(err.message || 'Could not create the thread');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="thread-new-panel" onSubmit={submit}>
      <div className="thread-new-body">
        <div className="thread-new-art" aria-hidden="true">
          <span className="thread-new-art-icon" />
        </div>
      </div>
      <div className="thread-new-fields">
        <label className="thread-new-label" htmlFor="new-thread-name">
          Thread Name
        </label>
        <input
          id="new-thread-name"
          ref={inputRef}
          aria-label="Thread name"
          className="thread-new-name"
          placeholder="New Thread"
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
        />
        <label className="thread-new-private">
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(e) => setIsPrivate(e.target.checked)}
          />
          <span>Private Thread</span>
        </label>
        <div className="thread-new-private-hint">Only people you invite and moderators can see</div>
        <div className="thread-new-composer">
          <input
            aria-label="Starter message"
            className="thread-new-message"
            placeholder="Enter a message to start the conversation!"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-small" disabled={busy} data-testid="thread-new-create">
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
        {onCancel ? (
          <button type="button" className="btn btn-ghost btn-small" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}

function ThreadList({ channel, threads, archived, onToggleArchived, onSelect, onCreated, onCreateStart, toast, loading }) {
  const [query, setQuery] = useState('');
  const visible = threads
    .filter((t) => !!(t.threadMetadata && t.threadMetadata.archived) === archived)
    .filter((t) => !query.trim() || String(t.name || '').toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="thread-list">
      <div className="thread-list-head">
        <span className="thread-list-title">
          <ThreadIcon size={16} /> Threads
        </span>
        <div className="thread-list-search">
          <SearchIcon size={14} />
          <input
            aria-label="Search for Thread Name"
            placeholder="Search for Thread Name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="btn btn-primary btn-small thread-list-create"
          data-testid="thread-create-open"
          onClick={() => onCreateStart && onCreateStart()}
        >
          Create
        </button>
      </div>
      <div className="gs-segment">
        <button type="button" className={!archived ? 'active' : ''} onClick={() => onToggleArchived(false)}>
          Active
        </button>
        <button type="button" className={archived ? 'active' : ''} onClick={() => onToggleArchived(true)}>
          Archived
        </button>
      </div>
      {loading ? (
        <div className="gs-empty">Loading threads…</div>
      ) : visible.length === 0 ? (
        <div className="thread-empty-state">
          <div className="thread-empty-art" aria-hidden="true">
            <ThreadIcon size={56} />
          </div>
          <div className="thread-empty-title">There are no threads.</div>
          <div className="thread-empty-sub">
            Stay focused on a conversation with a thread - a temporary text channel.
          </div>
          {!archived ? (
            <button
              type="button"
              className="btn btn-primary thread-empty-create"
              onClick={() => onCreateStart && onCreateStart()}
            >
              Create Thread
            </button>
          ) : null}
        </div>
      ) : (
        <div className="thread-list-rows">
          {visible.map((t) => {
            const meta = t.threadMetadata || {};
            return (
              <button type="button" key={t.id} className="thread-list-row" onClick={() => onSelect(t)}>
                <span className="thread-list-icon">
                  {t.type === 12 ? <span title="Private thread">🔒</span> : <HashIcon size={16} />}
                </span>
                <span className="thread-list-main">
                  <span className="thread-list-name">{t.name}</span>
                  <span className="thread-list-meta">
                    {meta.messageCount || 0} message{meta.messageCount === 1 ? '' : 's'} · last activity{' '}
                    {fmtWhen(meta.lastActivityAt)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ThreadChat({
  thread,
  parentChannel,
  guild,
  user,
  members,
  onBack,
  onCloseThread,
  toast,
  lastEvent,
  onThreadUpdated,
  onOpenNotification,
  notifNonce,
  editingThread,
}) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [joined, setJoined] = useState(false);
  const [notifLevel, setNotifLevel] = useState('all');
  const [memberCount, setMemberCount] = useState(null);
  const [renaming, setRenaming] = useState(!!editingThread);
  const [nameDraft, setNameDraft] = useState(thread.name || '');
  const scrollRef = useRef(null);
  const bottomRef = useRef(true);

  const ctx = useMemo(() => {
    const usersById = {};
    (members || []).forEach((m) => {
      if (m.user) usersById[m.user.id] = m.user;
    });
    usersById[user.id] = usersById[user.id] || user;
    return { usersById, channelsById: {}, rolesById: {} };
  }, [members, user]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await fetchMessages(thread.id, { limit: 50 });
      setMessages([...(rows || [])].reverse());
    } catch (err) {
      toast?.(err.message || 'Could not load thread messages');
    } finally {
      setLoading(false);
    }
  }, [thread.id, toast]);

  useEffect(() => {
    setMessages([]);
    setNameDraft(thread.name || '');
    load();
    // Join the thread when opening it.
    joinThread(parentChannel.id, thread.id)
      .then(() => setJoined(true))
      .catch(() => {});
    fetchThreadMembers(parentChannel.id, thread.id)
      .then((d) => {
        if (!d) return;
        const list = d.members || [];
        setMemberCount(list.length);
        if (list.some((m) => m.userId === user.id)) setJoined(true);
      })
      .catch(() => {});
  }, [thread.id, parentChannel.id]);

  useEffect(() => {
    let alive = true;
    fetchNotificationSettings()
      .then((res) => {
        if (!alive || !res) return;
        const found = (res.channels || []).find((c) => String(c.id) === String(thread.id));
        setNotifLevel((found && found.level) || 'all');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [thread.id, notifNonce]);

  useEffect(() => {
    if (bottomRef.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    const ev = lastEvent;
    if (!ev || !ev.type) return;
    const d = ev.data || {};
    if (ev.type === 'MESSAGE_CREATE' && d.channelId === thread.id) {
      setMessages((prev) => (prev.some((m) => m.id === d.id) ? prev : [...prev, d]));
    } else if (ev.type === 'MESSAGE_UPDATE' && d.channelId === thread.id) {
      setMessages((prev) => prev.map((m) => (m.id === d.id ? { ...m, ...d } : m)));
    } else if (ev.type === 'MESSAGE_DELETE' && d.channelId === thread.id) {
      setMessages((prev) => prev.filter((m) => m.id !== d.id));
    } else if (ev.type === 'THREAD_UPDATE' && d.thread && d.thread.id === thread.id) {
      onThreadUpdated?.(d.thread);
    } else if (ev.type === 'THREAD_MEMBERS_UPDATE' && d.threadId === thread.id) {
      setMemberCount((n) => Math.max(0, (n ?? 0) + (d.added?.length || 0) - (d.removed?.length || 0)));
      if ((d.removed || []).includes(user.id)) setJoined(false);
    }
  }, [lastEvent, thread.id]);

  async function send(e) {
    e?.preventDefault?.();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    bottomRef.current = true;
    try {
      const msg = await sendMessage(thread.id, text);
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      setJoined(true);
    } catch (err) {
      setDraft(text);
      toast?.(err.message || 'Could not send that message');
    }
  }

  async function toggleMembership() {
    try {
      if (joined) {
        await leaveThread(parentChannel.id, thread.id, user.id);
        setJoined(false);
        setMemberCount((n) => Math.max(0, (n ?? 1) - 1));
      } else {
        await joinThread(parentChannel.id, thread.id);
        setJoined(true);
        setMemberCount((n) => (n ?? 0) + 1);
      }
    } catch (err) {
      toast?.(err.message || 'Could not update thread membership');
    }
  }

  async function updateThread(payload, okMsg) {
    try {
      const updated = await patchThread(parentChannel.id, thread.id, payload);
      onThreadUpdated?.(updated);
      if (okMsg) toast?.(okMsg, 'success');
      return updated;
    } catch (err) {
      toast?.(err.message || 'Could not update the thread');
      return null;
    }
  }

  async function rename() {
    if (!nameDraft.trim()) return;
    const ok = await updateThread({ name: nameDraft.trim() }, 'Thread renamed');
    if (ok) setRenaming(false);
  }

  const meta = thread.threadMetadata || {};
  const archived = !!meta.archived;
  const locked = !!meta.locked;
  const canManage = thread.ownerId === user.id || (thread.threadMetadata && thread.threadMetadata.ownerId === user.id);

  return (
    <div className="thread-chat">
      <div className="thread-chat-head">
        <button type="button" className="icon-btn" aria-label="Back to threads" title="All threads" onClick={onBack}>
          ←
        </button>
        <div className="thread-chat-title">
          {renaming ? (
            <div className="gs-inline">
              <input
                aria-label="Thread name"
                value={nameDraft}
                maxLength={100}
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') rename();
                  if (e.key === 'Escape') setRenaming(false);
                }}
              />
              <button type="button" className="btn btn-primary btn-small" onClick={rename}>
                Save
              </button>
            </div>
          ) : (
            <>
              <h3>
                {thread.type === 12 ? '🔒 ' : '# '}
                {thread.name}
              </h3>
              <span className="thread-chat-sub">
                {joined ? (
                  <span className="thread-joined-badge" data-testid="thread-joined-badge">
                    Joined
                  </span>
                ) : null}
                Thread in #{parentChannel.name}
                {memberCount != null ? ` · ${memberCount} member${memberCount === 1 ? '' : 's'}` : ''}
                {archived ? ' · archived' : ''}
                {locked ? ' · locked' : ''}
              </span>
            </>
          )}
        </div>
        <button type="button" className="icon-btn" aria-label="Close thread panel" onClick={onCloseThread}>
          <CloseIcon size={18} />
        </button>
      </div>
      <div className="thread-chat-actions">
        <button type="button" className="btn btn-ghost btn-small" onClick={toggleMembership}>
          {joined ? 'Leave Thread' : 'Join Thread'}
        </button>
        <button
          type="button"
          className={`thread-notif-chip ${notifLevel === 'none' ? 'muted' : notifLevel === 'mentions' ? 'mentions' : ''}`}
          data-testid="thread-notif-level"
          title="Notification settings for this thread"
          onClick={() => onOpenNotification && onOpenNotification(thread)}
        >
          <span className="thread-notif-dot" aria-hidden="true" />
          {notifLevel === 'none' ? 'Muted' : notifLevel === 'mentions' ? '@mentions only' : 'All messages'}
        </button>
        {canManage || onThreadUpdated ? (
          <>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setRenaming((v) => !v)}>
              Rename
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => updateThread({ archived: !archived }, archived ? 'Thread reopened' : 'Thread closed')}
            >
              {archived ? 'Reopen' : 'Close Thread'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => updateThread({ locked: !locked }, locked ? 'Thread unlocked' : 'Thread locked')}
            >
              {locked ? 'Unlock' : 'Lock'}
            </button>
          </>
        ) : null}
      </div>
      <div
        className="thread-messages"
        ref={scrollRef}
        tabIndex={0}
        aria-label={`Messages in thread ${thread.name}`}
        onScroll={(e) => {
          const el = e.currentTarget;
          bottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {loading ? (
          <div className="messages-loading">Loading messages…</div>
        ) : messages.length === 0 ? (
          <div className="thread-empty">This is the start of the thread. Say something!</div>
        ) : (
          messages.map((m) => {
            const a = m.author || { username: 'Unknown', displayName: 'Unknown' };
            return (
              <div className="thread-msg" key={m.id} data-message-id={m.id}>
                <Avatar user={a} size={32} />
                <div className="thread-msg-body">
                  <div className="thread-msg-head">
                    <span className="msg-author">{a.displayName || a.username}</span>
                    <span className="msg-time">{fmtTime(m.createdAt)}</span>
                  </div>
                  <div className="msg-content">
                    <Markdown content={m.content} ctx={ctx} />
                  </div>
                  {Array.isArray(m.attachments) && m.attachments.length ? (
                    <div className="thread-msg-attachments">
                      {m.attachments.map((att) =>
                        /^image\//.test(att.contentType || '') ? (
                          <img key={att.id} src={mediaUrl(att.url)} alt={att.filename} />
                        ) : (
                          <a key={att.id} href={mediaUrl(att.url)} target="_blank" rel="noreferrer">
                            {att.filename}
                          </a>
                        )
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>
      {archived ? (
        <div className="thread-archived-note">This thread is archived. Reopen it to keep talking.</div>
      ) : locked ? (
        <div className="thread-archived-note">This thread is locked. Unlock it to post.</div>
      ) : (
        <form className="thread-composer" onSubmit={send}>
          <input
            aria-label="Reply in thread"
            placeholder={`Reply in #${thread.name}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-small" disabled={!draft.trim()}>
            Send
          </button>
        </form>
      )}
    </div>
  );
}

export default function ThreadsPanel({
  guild,
  channel,
  user,
  members,
  thread,
  onSelectThread,
  onCloseThread,
  onClose,
  toast,
  lastEvent,
  onThreadsChanged,
  onOpenNotification,
  notifNonce,
  onOpenInbox,
  startCreating,
  editingThread,
}) {
  const [threads, setThreads] = useState([]);
  const [archived, setArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(!!startCreating);

  const load = useCallback(async () => {
    if (!channel) return;
    setLoading(true);
    try {
      const list = await fetchChannelThreads(channel.id, { archived: archived ? 'true' : 'false' });
      setThreads(Array.isArray(list) ? list : []);
    } catch (err) {
      setThreads([]);
    } finally {
      setLoading(false);
    }
  }, [channel?.id, archived]);

  useEffect(() => {
    if (!thread) load();
  }, [load, thread]);

  useEffect(() => {
    if (startCreating) setCreating(true);
  }, [startCreating]);

  useEffect(() => {
    if (!lastEvent || thread) return;
    if (['CHANNEL_CREATE', 'THREAD_UPDATE', 'THREAD_DELETE'].includes(lastEvent.type)) load();
  }, [lastEvent, thread, load]);

  if (!channel) return null;

  return (
    <aside className="thread-panel" aria-label="Threads">
      {thread ? (
        <ThreadChat
          key={thread.id}
          thread={thread}
          parentChannel={channel}
          guild={guild}
          user={user}
          members={members}
          toast={toast}
          lastEvent={lastEvent}
          onOpenNotification={onOpenNotification}
          notifNonce={notifNonce}
          editingThread={editingThread}
          onBack={onCloseThread}
          onCloseThread={onCloseThread}
          onThreadUpdated={(t) => {
            onThreadsChanged?.(t);
            setThreads((prev) => prev.map((x) => (x.id === t.id ? t : x)));
            load();
          }}
        />
      ) : creating ? (
        <>
          <div className="thread-chat-head">
            <div className="thread-chat-title">
              <h3 className="thread-new-title">
                <span className="thread-new-title-icon" aria-hidden="true">
                  <ThreadIcon size={16} />
                </span>
                New Thread
              </h3>
            </div>
            <button type="button" className="icon-btn" aria-label="Close thread panel" onClick={() => setCreating(false)}>
              <CloseIcon size={18} />
            </button>
          </div>
          <ThreadCreateForm
            channel={channel}
            toast={toast}
            onCancel={() => setCreating(false)}
            onCreated={(t) => {
              setCreating(false);
              load();
              onSelectThread(t);
            }}
          />
        </>
      ) : (
        <>
          <div className="thread-panel-head">
            <span>Threads in #{channel.name}</span>
            {onOpenInbox ? (
              <button
                type="button"
                className="btn btn-ghost btn-small thread-inbox-open"
                data-testid="open-threads-inbox"
                onClick={onOpenInbox}
              >
                All threads
              </button>
            ) : null}
            <button type="button" className="icon-btn" aria-label="Close threads" onClick={onClose}>
              <CloseIcon size={18} />
            </button>
          </div>
          <ThreadList
            channel={channel}
            threads={threads}
            archived={archived}
            loading={loading}
            toast={toast}
            onToggleArchived={setArchived}
            onCreateStart={() => setCreating(true)}
            onSelect={(t) => onSelectThread(t)}
            onCreated={(t) => {
              load();
              onSelectThread(t);
            }}
          />
        </>
      )}
    </aside>
  );
}
