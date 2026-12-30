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

import { hasPerm, memberPermissions } from '../lib/constants.js';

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

function ThreadCreateForm({ channel, onCreated, onCancel, toast, guildMembers }) {
  const [name, setName] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState([]);
  const [memberQuery, setMemberQuery] = useState('');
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
      // Invite everyone picked up front; each call is a PUT /threads/:id/members/:userId.
      const invited = [];
      for (const uid of picked) {
        try {
          await joinThread(channel.id, thread.id, uid);
          invited.push(uid);
        } catch (err) {
          toast?.(err.message || 'Could not add a selected member');
        }
      }
      setName('');
      setMessage('');
      setPicked([]);
      setMemberQuery('');
      onCreated?.(thread, invited);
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
            onChange={(e) => {
              setIsPrivate(e.target.checked);
              if (!e.target.checked) {
                setPicked([]);
                setMemberQuery('');
              }
            }}
          />
          <span>Private Thread</span>
        </label>
        <div className="thread-new-private-hint">Only people you invite and moderators can see</div>
        {isPrivate ? (
          <div className="thread-new-members" data-testid="thread-new-members">
            {picked.length ? (
              <div className="thread-new-chips">
                {picked.map((uid) => {
                  const m = (guildMembers || []).find((x) => x.user && x.user.id === uid);
                  const nm = m ? m.nickname || m.user.displayName || m.user.username : uid;
                  return (
                    <span className="thread-new-chip" key={uid}>
                      {nm}
                      <button
                        type="button"
                        aria-label={`Remove ${nm}`}
                        onClick={() => setPicked((prev) => prev.filter((x) => x !== uid))}
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : null}
            <input
              aria-label="Search members to invite"
              placeholder="Add members"
              value={memberQuery}
              onChange={(e) => setMemberQuery(e.target.value)}
            />
            {memberQuery.trim() ? (
              <div className="thread-new-member-list">
                {(guildMembers || [])
                  .filter((m) => m.user && !picked.includes(m.user.id))
                  .filter((m) => {
                    const q = memberQuery.trim().toLowerCase();
                    return [m.nickname, m.user.displayName, m.user.username]
                      .filter(Boolean)
                      .some((v) => String(v).toLowerCase().includes(q));
                  })
                  .slice(0, 20)
                  .map((m) => (
                    <button
                      type="button"
                      key={m.user.id}
                      className="thread-new-member-row"
                      data-testid={`thread-pick-user-${m.user.id}`}
                      onClick={() => {
                        setPicked((prev) => (prev.includes(m.user.id) ? prev : [...prev, m.user.id]));
                        setMemberQuery('');
                      }}
                    >
                      <Avatar user={m.user} size={22} />
                      <span>{m.nickname || m.user.displayName || m.user.username}</span>
                    </button>
                  ))}
              </div>
            ) : null}
          </div>
        ) : null}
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

function ThreadList({ channel, threads, archived, onToggleArchived, onSelect, onCreated, onCreateStart, toast, loading, onContextMenu }) {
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
              <button
                type="button"
                key={t.id}
                className="thread-list-row"
                onClick={() => onSelect(t)}
                onContextMenu={(e) => onContextMenu?.(t, e)}
              >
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

function ThreadMembersModal({
  channel,
  thread,
  guildMembers,
  user,
  canManage,
  toast,
  onClose,
  onChanged,
  initialPickerOpen,
}) {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(!!initialPickerOpen);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetchThreadMembers(channel.id, thread.id);
      setMembers((d && d.members) || []);
    } catch (err) {
      toast?.(err.message || 'Could not load thread members');
    } finally {
      setLoading(false);
    }
  }, [channel.id, thread.id]);

  useEffect(() => {
    load();
  }, [load]);

  const memberIds = useMemo(() => new Set(members.map((m) => String(m.userId))), [members]);
  const available = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (guildMembers || [])
      .filter((m) => m.user && !memberIds.has(String(m.user.id)))
      .filter(
        (m) =>
          !q ||
          [m.nickname, m.user.displayName, m.user.username]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))
      );
  }, [guildMembers, memberIds, query]);

  async function add(userId) {
    setBusyId(userId);
    try {
      await joinThread(channel.id, thread.id, userId);
      await load();
      onChanged?.();
    } catch (err) {
      toast?.(err.message || 'Could not add that member');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(userId) {
    setBusyId(userId);
    try {
      await leaveThread(channel.id, thread.id, userId);
      await load();
      onChanged?.();
    } catch (err) {
      toast?.(err.message || 'Could not remove that member');
    } finally {
      setBusyId(null);
    }
  }

  const displayName = (m) => {
    const u = m.user || {};
    return u.displayName || u.username || m.userId;
  };

  return (
    <div
      className="thread-members-overlay"
      data-testid="thread-members-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="thread-members-modal" role="dialog" aria-label="Thread members" data-testid="thread-members-modal">
        <div className="thread-members-head">
          <div>
            <h3>Members</h3>
            <div className="thread-members-sub">
              {thread.type === 12 ? 'Private' : 'Public'} thread · {thread.name}
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="Close members" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>
        {canManage ? (
          <div className="thread-members-actions">
            <button
              type="button"
              className="btn btn-primary btn-small"
              data-testid="thread-add-members"
              onClick={() => setPickerOpen((v) => !v)}
            >
              {pickerOpen ? 'Close Picker' : 'Add Members'}
            </button>
          </div>
        ) : null}
        {pickerOpen && canManage ? (
          <div className="thread-members-picker" data-testid="thread-members-picker">
            <input
              aria-label="Search members to add"
              placeholder="Search members"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="thread-members-picker-list">
              {available.length === 0 ? (
                <div className="thread-members-empty">No members to add.</div>
              ) : (
                available.slice(0, 100).map((m) => (
                  <button
                    type="button"
                    key={m.user.id}
                    className="thread-members-picker-row"
                    data-testid={`thread-picker-user-${m.user.id}`}
                    disabled={busyId === m.user.id}
                    onClick={() => add(m.user.id)}
                  >
                    <Avatar user={m.user} size={24} />
                    <span className="thread-members-row-name">{m.nickname || m.user.displayName || m.user.username}</span>
                    <span className="thread-members-row-sub">@{m.user.username}</span>
                    <span className="thread-members-add">Add</span>
                  </button>
                ))
              )}
            </div>
          </div>
        ) : null}
        <div className="thread-members-list" data-testid="thread-members-list">
          {loading ? (
            <div className="thread-members-empty">Loading members…</div>
          ) : members.length === 0 ? (
            <div className="thread-members-empty">No members yet.</div>
          ) : (
            members.map((m) => {
              const isOwner = String(m.userId) === String(thread.ownerId);
              return (
                <div className="thread-members-row" key={m.userId} data-testid={`thread-member-row-${m.userId}`}>
                  <Avatar user={m.user || { username: m.userId }} size={28} />
                  <span className="thread-members-row-body">
                    <span className="thread-members-row-name">{displayName(m)}</span>
                    <span className="thread-members-row-sub">
                      @{(m.user && m.user.username) || m.userId}
                      {isOwner ? ' · Thread owner' : ''}
                    </span>
                  </span>
                  {canManage && !isOwner ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-small thread-members-remove"
                      data-testid={`thread-member-remove-${m.userId}`}
                      disabled={busyId === m.userId}
                      onClick={() => remove(m.userId)}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>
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
  openMembers,
  onMembersOpened,
}) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [joined, setJoined] = useState(false);
  const [notifLevel, setNotifLevel] = useState('all');
  const [memberCount, setMemberCount] = useState(null);
  const [memberRows, setMemberRows] = useState([]);
  const [membersOpen, setMembersOpen] = useState(false);
  const [membersStartPicker, setMembersStartPicker] = useState(false);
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
        setMemberRows(list);
        setMemberCount(list.length);
        if (list.some((m) => m.userId === user.id)) setJoined(true);
      })
      .catch(() => {});
  }, [thread.id, parentChannel.id]);

  useEffect(() => {
    if (openMembers) {
      setMembersStartPicker(true);
      setMembersOpen(true);
      onMembersOpened?.();
    }
  }, [openMembers]);

  const myPerms = useMemo(
    () => (guild ? memberPermissions(guild, (guild.members || []).find((m) => m.user && m.user.id === user.id) || { user, roles: [] }) : '0'),
    [guild, user.id]
  );
  const canManageMembers =
    String(thread.ownerId) === String(user.id) || hasPerm(myPerms, 34);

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
      fetchThreadMembers(parentChannel.id, thread.id)
        .then((res) => {
          const list = (res && res.members) || [];
          setMemberRows(list);
          setMemberCount(list.length);
          if (list.some((m) => m.userId === user.id)) setJoined(true);
          else if ((d.removed || []).includes(user.id)) setJoined(false);
        })
        .catch(() => {});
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
      {membersOpen ? (
        <ThreadMembersModal
          channel={parentChannel}
          thread={thread}
          guildMembers={members || []}
          user={user}
          canManage={canManageMembers}
          toast={toast}
          initialPickerOpen={membersStartPicker}
          onClose={() => setMembersOpen(false)}
          onChanged={() => {
            fetchThreadMembers(parentChannel.id, thread.id)
              .then((res) => {
                const list = (res && res.members) || [];
                setMemberRows(list);
                setMemberCount(list.length);
                if (list.some((m) => m.userId === user.id)) setJoined(true);
              })
              .catch(() => {});
          }}
        />
      ) : null}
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
                {memberCount != null ? (
                  <>
                    {' · '}
                    <button
                      type="button"
                      className="thread-member-count-btn"
                      data-testid="thread-member-count"
                      title="View thread members"
                      onClick={() => {
                        setMembersStartPicker(false);
                        setMembersOpen(true);
                      }}
                    >
                      {memberCount} member{memberCount === 1 ? '' : 's'}
                    </button>
                  </>
                ) : null}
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
        {canManageMembers ? (
          <button
            type="button"
            className="btn btn-ghost btn-small"
            data-testid="thread-add-members-action"
            onClick={() => {
              setMembersStartPicker(true);
              setMembersOpen(true);
            }}
          >
            Add Members
          </button>
        ) : null}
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
  openMembers,
  onMembersOpened,
  onThreadContextMenu,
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
          openMembers={!!openMembers}
          onMembersOpened={onMembersOpened}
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
            guildMembers={guild?.members || []}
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
            onContextMenu={onThreadContextMenu}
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
