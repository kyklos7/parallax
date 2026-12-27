import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Avatar, { colorFor } from './Avatar.jsx';
import {
  BellIcon,
  ChevronIcon,
  CloseIcon,
  CrownIcon,
  DiscordMark,
  EditIcon,
  GIFIcon,
  GearIcon,
  GiftIcon,
  HashIcon,
  HeadphonesIcon,
  LinkIcon,
  MembersIcon,
  MicIcon,
  PinIcon,
  PlusIcon,
  StickerIcon,
  TrashIcon,
  VolumeIcon,
} from './icons.jsx';
import {
  createChannel,
  createGuild,
  createInvite,
  deleteMessage,
  editMessage,
  fetchGuild,
  fetchGuilds,
  fetchMessages,
  getToken,
  joinInvite,
  sendMessage,
  wsUrl,
} from './api.js';

// ---------------------------------------------------------------------------
// formatting helpers
// ---------------------------------------------------------------------------

function formatTime(ts) {
  const d = new Date(ts);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${ampm}`;
}

function formatFull(ts) {
  return new Date(ts).toLocaleString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDay(ts) {
  return new Date(ts).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

function sameDay(a, b) {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
}

function renderContent(content) {
  const parts = String(content).split(/(@[a-zA-Z0-9._-]{2,32}|https?:\/\/[^\s<]+)/g);
  return parts.map((part, i) => {
    if (/^@[a-zA-Z0-9._-]{2,32}$/.test(part)) {
      return (
        <span key={i} className="mention">
          {part}
        </span>
      );
    }
    if (/^https?:\/\//.test(part)) {
      return (
        <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="msg-link">
          {part}
        </a>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function extractInviteCode(raw) {
  let value = String(raw || '').trim();
  if (!value) return '';
  const idx = value.lastIndexOf('/invite/');
  if (idx !== -1) value = value.slice(idx + '/invite/'.length);
  else if (value.includes('/')) value = value.split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop();
  value = value.split(/[?#]/)[0].trim();
  return value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
}

// ---------------------------------------------------------------------------
// small UI atoms
// ---------------------------------------------------------------------------

function Modal({ title, subtitle, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        {title ? <h2 className="modal-title">{title}</h2> : null}
        {subtitle ? <p className="modal-subtitle">{subtitle}</p> : null}
        {children}
      </div>
    </div>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track">
        <span className="toggle-knob" />
      </span>
      {label ? <span className="toggle-label">{label}</span> : null}
    </label>
  );
}

// ---------------------------------------------------------------------------
// server rail
// ---------------------------------------------------------------------------

function ServerRail({ guilds, activeGuildId, onSelect, onAdd }) {
  return (
    <nav className="server-rail" aria-label="Servers">
      <button
        className={`rail-home ${activeGuildId ? '' : 'active'}`}
        aria-label="Direct Messages"
        onClick={() => onSelect(null)}
      >
        <DiscordMark size={28} />
      </button>
      <div className="rail-divider" />
      {guilds.map((g) => {
        const active = g.id === activeGuildId;
        return (
          <div key={g.id} className="rail-item">
            <span className={`rail-pill ${active ? 'active' : ''}`} />
            <button
              className={`rail-guild ${active ? 'active' : ''}`}
              style={{ background: g.icon ? undefined : colorFor(g.id) }}
              title={g.name}
              aria-label={g.name}
              onClick={() => onSelect(g.id)}
            >
              {g.icon ? <img src={g.icon} alt="" /> : (g.name || '?').slice(0, 2).toUpperCase()}
            </button>
          </div>
        );
      })}
      <div className="rail-item">
        <button className="rail-add" aria-label="Add a server" title="Add a server" onClick={onAdd}>
          <PlusIcon size={24} />
        </button>
      </div>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// channel sidebar
// ---------------------------------------------------------------------------

function ChannelSidebar({
  guild,
  channels,
  activeChannelId,
  user,
  onSelectChannel,
  onCreateChannel,
  onInvite,
  onUserMenu,
  onOpenAdd,
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuOpen]);

  const textChannels = channels.filter((c) => c.type === 0);
  const voiceChannels = channels.filter((c) => c.type !== 0);

  return (
    <aside className="sidebar">
      <button
        className={`sidebar-header ${menuOpen ? 'open' : ''}`}
        aria-label="Server menu"
        aria-expanded={menuOpen}
        onClick={(e) => {
          e.stopPropagation();
          setMenuOpen((v) => !v);
        }}
      >
        <span className="sidebar-guild-name">{guild.name}</span>
        <ChevronIcon size={16} />
      </button>
      {menuOpen ? (
        <div className="guild-menu" onClick={(e) => e.stopPropagation()}>
          <button
            className="guild-menu-item"
            onClick={() => {
              setMenuOpen(false);
              onInvite();
            }}
          >
            Invite People
          </button>
          <button
            className="guild-menu-item"
            onClick={() => {
              setMenuOpen(false);
              onCreateChannel();
            }}
          >
            Create Channel
          </button>
          <button
            className="guild-menu-item"
            onClick={() => {
              setMenuOpen(false);
              onOpenAdd();
            }}
          >
            Add a Server
          </button>
        </div>
      ) : null}

      <div className="channels-scroll">
        <div className="category">
          <span className="category-name">
            <ChevronIcon size={12} /> Text Channels
          </span>
          <button className="category-add" aria-label="Create channel" title="Create Channel" onClick={onCreateChannel}>
            <PlusIcon size={16} />
          </button>
        </div>
        {textChannels.map((c) => {
          const active = c.id === activeChannelId;
          return (
            <button
              key={c.id}
              className={`channel-row ${active ? 'active' : ''}`}
              onClick={() => onSelectChannel(c.id)}
            >
              <HashIcon size={22} className="channel-icon" />
              <span className="channel-name">{c.name}</span>
            </button>
          );
        })}

        {voiceChannels.length ? (
          <>
            <div className="category category-voice">
              <span className="category-name">
                <ChevronIcon size={12} /> Voice Channels
              </span>
            </div>
            {voiceChannels.map((c) => (
              <div key={c.id} className="channel-row channel-voice" title="Voice is coming in a later milestone">
                <VolumeIcon size={22} className="channel-icon" />
                <span className="channel-name">{c.name}</span>
              </div>
            ))}
          </>
        ) : null}
        <div className="channels-spacer" />
      </div>

      <div className="user-panel">
        <button className="user-panel-main" aria-label="User menu" onClick={onUserMenu}>
          <Avatar user={user} size={32} status="online" />
          <div className="user-panel-text">
            <div className="user-panel-name">{user.displayName || user.username}</div>
            <div className="user-panel-tag">@{user.username}</div>
          </div>
        </button>
        <div className="user-panel-actions">
          <button className="icon-btn" aria-label="Mute" title="Mute (coming soon)">
            <MicIcon size={20} />
          </button>
          <button className="icon-btn" aria-label="Deafen" title="Deafen (coming soon)">
            <HeadphonesIcon size={20} />
          </button>
          <button className="icon-btn" aria-label="User settings" title="User settings" onClick={onUserMenu}>
            <GearIcon size={20} />
          </button>
        </div>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// chat
// ---------------------------------------------------------------------------

function TypingIndicator({ users }) {
  const names = users.map((u) => u.name);
  if (names.length === 0) return <div className="typing-row" />;
  let text;
  if (names.length === 1) text = `${names[0]} is typing`;
  else if (names.length === 2) text = `${names[0]} and ${names[1]} are typing`;
  else text = 'Several people are typing';
  return (
    <div className="typing-row" aria-live="polite">
      <span className="typing-dots">
        <i />
        <i />
        <i />
      </span>
      <span className="typing-text">{text}…</span>
    </div>
  );
}

function MessageRow({
  message,
  newGroup,
  showDay,
  isOwn,
  isOwner,
  editing,
  editDraft,
  onEditStart,
  onEditChange,
  onEditSave,
  onEditCancel,
  onDelete,
}) {
  const author = message.author || { id: '?', username: 'Unknown', displayName: 'Unknown' };
  const name = author.displayName || author.username;

  return (
    <div className={`msg ${newGroup ? 'msg-group-start' : ''} ${showDay ? 'msg-after-day' : ''}`} data-message-id={message.id}>
      {showDay ? (
        <div className="day-divider" role="separator">
          <span className="day-line" />
          <span className="day-label">{formatDay(message.createdAt)}</span>
          <span className="day-line" />
        </div>
      ) : null}
      <div className="msg-inner">
        {newGroup ? (
          <Avatar user={author} size={40} />
        ) : (
          <div className="msg-avatar-gap" aria-hidden="true" />
        )}
        <div className="msg-body">
          {newGroup ? (
            <div className="msg-head">
              <span className="msg-author" style={{ color: isOwner ? '#f0b232' : undefined }}>
                {name}
              </span>
              {isOwner ? (
                <span className="msg-owner-badge" title="Server owner">
                  <CrownIcon size={13} />
                </span>
              ) : null}
              <span className="msg-time" title={formatFull(message.createdAt)}>
                {formatTime(message.createdAt)}
              </span>
            </div>
          ) : null}
          {editing ? (
            <div className="msg-edit">
              <textarea
                value={editDraft}
                autoFocus
                onChange={(e) => onEditChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    onEditSave();
                  } else if (e.key === 'Escape') {
                    onEditCancel();
                  }
                }}
                rows={Math.max(1, Math.min(8, Math.ceil(editDraft.length / 80)))}
              />
              <div className="msg-edit-hint">
                escape to <button onClick={onEditCancel}>cancel</button> · enter to{' '}
                <button onClick={onEditSave}>save</button>
              </div>
            </div>
          ) : (
            <>
              <div className="msg-content">
                {renderContent(message.content)}
                {message.editedAt ? (
                  <span className="edited-tag" title={formatFull(message.editedAt)}>
                    (edited)
                  </span>
                ) : null}
              </div>
              {message.attachments && message.attachments.length ? (
                <div className="msg-attachments">
                  {message.attachments.map((a, i) => (
                    <a key={i} href={a.url} target="_blank" rel="noreferrer noopener" className="msg-link">
                      {a.filename || a.url}
                    </a>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
        {isOwn && !editing ? (
          <div className="msg-actions">
            <button aria-label="Edit message" title="Edit" onClick={() => onEditStart(message)}>
              <EditIcon size={17} />
            </button>
            <button aria-label="Delete message" title="Delete" onClick={() => onDelete(message.id)}>
              <TrashIcon size={17} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Chat({
  guild,
  channel,
  messages,
  loading,
  user,
  typingUsers,
  onSend,
  onEdit,
  onDelete,
  onTyping,
  onInvite,
  onToggleMembers,
}) {
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const scrollRef = useRef(null);
  const taRef = useRef(null);
  const atBottomRef = useRef(true);
  const lastTypingRef = useRef(0);

  useEffect(() => {
    atBottomRef.current = true;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [channel.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, typingUsers.length]);

  useEffect(() => {
    document.title = `#${channel.name} · ${guild.name} | PARALLAX`;
  }, [channel.name, guild.name]);

  useEffect(() => {
    setDraft('');
    setEditingId(null);
  }, [channel.id]);

  function autoResize() {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  }

  function onDraftChange(e) {
    setDraft(e.target.value);
    autoResize();
    const now = Date.now();
    if (e.target.value.trim() && now - lastTypingRef.current > 2500) {
      lastTypingRef.current = now;
      onTyping(channel.id);
    }
  }

  async function submit() {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    atBottomRef.current = true;
    requestAnimationFrame(() => {
      if (taRef.current) taRef.current.style.height = 'auto';
    });
    try {
      await onSend(text);
    } catch {
      setDraft(text);
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  function startEdit(m) {
    setEditingId(m.id);
    setEditDraft(m.content);
  }

  async function saveEdit() {
    const text = editDraft.trim();
    if (!text || !editingId) {
      setEditingId(null);
      return;
    }
    try {
      await onEdit(editingId, text);
      setEditingId(null);
    } catch {
      /* keep editing so the draft isn't lost */
    }
  }

  const rendered = [];
  let prev = null;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m || !m.author) continue;
    const showDay = !prev || !sameDay(prev.createdAt, m.createdAt);
    const newGroup =
      !prev ||
      showDay ||
      prev.author.id !== m.author.id ||
      m.createdAt - prev.createdAt > 7 * 60 * 1000;
    rendered.push(
      <MessageRow
        key={m.id}
        message={m}
        newGroup={newGroup}
        showDay={showDay}
        isOwn={m.author.id === user.id}
        isOwner={m.author.id === guild.ownerId}
        editing={editingId === m.id}
        editDraft={editDraft}
        onEditStart={startEdit}
        onEditChange={setEditDraft}
        onEditSave={saveEdit}
        onEditCancel={() => setEditingId(null)}
        onDelete={onDelete}
      />
    );
    prev = m;
  }

  return (
    <>
      <header className="chat-header">
        <HashIcon size={24} className="chat-header-hash" />
        <h2 className="chat-header-name">{channel.name}</h2>
        {channel.topic ? (
          <>
            <span className="chat-header-divider" />
            <span className="chat-header-topic">{channel.topic}</span>
          </>
        ) : null}
        <div className="chat-header-actions">
          <button className="icon-btn" aria-label="Invite People" title="Invite People" onClick={onInvite}>
            <LinkIcon size={22} />
          </button>
          <button className="icon-btn" aria-label="Threads" title="Threads (coming soon)">
            <GiftIcon size={22} />
          </button>
          <button className="icon-btn" aria-label="Notification settings" title="Notification settings (coming soon)">
            <BellIcon size={22} />
          </button>
          <button className="icon-btn" aria-label="Pinned messages" title="Pinned messages (coming soon)">
            <PinIcon size={22} />
          </button>
          <button className="icon-btn" aria-label="Show member list" title="Show Member List" onClick={onToggleMembers}>
            <MembersIcon size={22} />
          </button>
        </div>
      </header>

      <div
        className="messages"
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div className="messages-inner">
          {loading ? (
            <div className="messages-loading">Loading messages…</div>
          ) : messages.length === 0 ? (
            <div className="channel-welcome">
              <div className="welcome-icon">
                <HashIcon size={44} />
              </div>
              <h3>Welcome to #{channel.name}!</h3>
              <p>
                This is the start of the #{channel.name} channel.
                {channel.topic ? ` ${channel.topic}` : ''}
              </p>
            </div>
          ) : (
            rendered
          )}
        </div>
      </div>

      <div className="composer-wrap">
        <TypingIndicator users={typingUsers} />
        <div className="composer">
          <button className="composer-plus" aria-label="Add attachment" title="Attachments (coming soon)">
            <PlusIcon size={20} />
          </button>
          <textarea
            ref={taRef}
            rows={1}
            value={draft}
            onChange={onDraftChange}
            onKeyDown={onKeyDown}
            placeholder={`Message #${channel.name}`}
            aria-label={`Message #${channel.name}`}
            maxLength={2000}
          />
          <div className="composer-right">
            <button className="composer-icon" aria-label="Gift" title="Gift (coming soon)">
              <GiftIcon size={22} />
            </button>
            <button className="composer-icon" aria-label="GIF" title="GIF (coming soon)">
              <GIFIcon size={22} />
            </button>
            <button className="composer-icon" aria-label="Sticker" title="Sticker (coming soon)">
              <StickerIcon size={22} />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// member list
// ---------------------------------------------------------------------------

function MemberList({ guild, userId }) {
  const members = guild.members || [];
  const online = members.filter((m) => m.status !== 'offline');
  const offline = members.filter((m) => m.status === 'offline');

  const row = (m) => {
    const name = (m.nickname || m.user.displayName || m.user.username) || m.user.username;
    const owner = m.user.id === guild.ownerId;
    return (
      <div className={`member-row ${m.status === 'offline' ? 'offline' : ''}`} key={m.user.id}>
        <Avatar user={{ ...m.user, displayName: name }} size={32} status={m.status} />
        <span className="member-name" style={{ color: owner ? '#f0b232' : undefined }}>
          {name}
        </span>
        {owner ? <CrownIcon size={13} className="member-crown" /> : null}
        {m.user.id === userId ? <span className="member-you">you</span> : null}
      </div>
    );
  };

  return (
    <aside className="members" aria-label="Member list">
      <div className="members-scroll">
        {online.length ? (
          <>
            <div className="member-group">Online — {online.length}</div>
            {online.map(row)}
          </>
        ) : null}
        {offline.length ? (
          <>
            <div className="member-group">Offline — {offline.length}</div>
            {offline.map(row)}
          </>
        ) : null}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// modals
// ---------------------------------------------------------------------------

function AddServerModal({ onClose, goto }) {
  return (
    <Modal title="Add a server" subtitle="Your servers are a great place to hang out with friends." onClose={onClose}>
      <div className="server-options">
        <button className="server-option" onClick={() => goto('create')}>
          <span className="server-option-icon create">
            <PlusIcon size={28} />
          </span>
          <span className="server-option-body">
            <strong>Create a server</strong>
            <small>Your own place to chat with friends.</small>
          </span>
        </button>
        <button className="server-option" onClick={() => goto('join')}>
          <span className="server-option-icon join">
            <MembersIcon size={28} />
          </span>
          <span className="server-option-body">
            <strong>Join a server</strong>
            <small>Enter an invite code to join an existing server.</small>
          </span>
        </button>
      </div>
    </Modal>
  );
}

function CreateServerModal({ onClose, onSubmit, goto }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(name.trim());
    } catch (err) {
      setError(err.message || 'Could not create the server');
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Create a server"
      subtitle="Give your new server a name. You can add more channels and invite people after."
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="server-name">SERVER NAME</label>
          <input
            id="server-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="My cool server"
            maxLength={100}
            autoFocus
            required
          />
        </div>
        {error ? <div className="field-error">{error}</div> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={() => goto('add')}>
            Back
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || name.trim().length < 2}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function JoinServerModal({ onClose, onSubmit, goto }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(code);
    } catch (err) {
      setError(err.message || 'Could not join that server');
      setBusy(false);
    }
  }

  return (
    <Modal title="Join a server" subtitle="Paste an invite link or enter an invite code below." onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="invite-input">INVITE LINK OR CODE</label>
          <input
            id="invite-input"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Enter invite code"
            autoFocus
            required
          />
        </div>
        {error ? <div className="field-error">{error}</div> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={() => goto('add')}>
            Back
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !code.trim()}>
            {busy ? 'Joining…' : 'Join'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CreateChannelModal({ onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(name.trim());
    } catch (err) {
      setError(err.message || 'Could not create the channel');
      setBusy(false);
    }
  }

  return (
    <Modal title="Create Channel" subtitle="Channels are where conversations happen. Use text channels for any topic." onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="channel-name">CHANNEL NAME</label>
          <input
            id="channel-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="new-channel"
            maxLength={100}
            autoFocus
            required
          />
        </div>
        {error ? <div className="field-error">{error}</div> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Create Channel'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function InviteModal({ invite, guild, onClose }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/invite/${invite.code}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      try {
        const el = document.getElementById('invite-url');
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.execCommand('copy');
      } catch {
        /* clipboard unavailable */
      }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Modal title={`Invite friends to ${guild.name}`} subtitle="Send them this link or code. They can join from the “Add a server” menu too." onClose={onClose}>
      <div className="invite-code-box">
        <span className="invite-code" id="invite-code">
          {invite.code}
        </span>
        <button className="btn btn-primary btn-small" onClick={copy}>
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <div className="field">
        <label htmlFor="invite-url">INVITE LINK</label>
        <input id="invite-url" readOnly value={url} onFocus={(e) => e.target.select()} />
      </div>
      <p className="invite-hint">
        Share this link with anyone. Invites never expire in this build.
      </p>
    </Modal>
  );
}

function UserModal({ user, onClose, onLogout }) {
  const [copied, setCopied] = useState(false);
  async function copyId() {
    try {
      await navigator.clipboard.writeText(user.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  }
  return (
    <Modal title={user.displayName || user.username} subtitle={`@${user.username}`} onClose={onClose}>
      <div className="user-modal-profile">
        <Avatar user={user} size={64} status="online" />
        <div>
          <div className="user-modal-name">{user.displayName || user.username}</div>
          <div className="user-modal-tag">@{user.username}</div>
        </div>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={copyId}>
          {copied ? 'Copied!' : 'Copy User ID'}
        </button>
        <button
          className="btn btn-danger"
          onClick={() => {
            onClose();
            onLogout();
          }}
        >
          Log Out
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// app shell
// ---------------------------------------------------------------------------

export default function AppShell({ token, user, guildId, channelId, navigate, onLogout, pendingInvite, onInviteConsumed }) {
  const [guilds, setGuilds] = useState([]);
  const [guildDetail, setGuildDetail] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [typing, setTyping] = useState({});
  const [modal, setModal] = useState(null);
  const [invite, setInvite] = useState(null);
  const [toast, setToast] = useState(null);
  const [booted, setBooted] = useState(false);
  const [membersOpen, setMembersOpen] = useState(true);
  const [wsStatus, setWsStatus] = useState('connecting');

  const wsRef = useRef(null);
  const handlersRef = useRef(null);
  const toastTimer = useRef(null);
  const guildsRef = useRef(guilds);
  const guildDetailRef = useRef(guildDetail);
  const guildRef = useRef(guildId);
  const channelRef = useRef(channelId);

  guildsRef.current = guilds;
  guildDetailRef.current = guildDetail;
  guildRef.current = guildId;
  channelRef.current = channelId;

  const showToast = useCallback((text) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(
    () => () => {
      clearTimeout(toastTimer.current);
    },
    []
  );

  const mergeGuild = useCallback((full) => {
    const summary = {
      id: full.id,
      name: full.name,
      icon: full.icon || null,
      description: full.description || '',
      ownerId: full.ownerId,
      createdAt: full.createdAt,
      channels: full.channels || [],
    };
    setGuilds((prev) => {
      if (prev.some((g) => g.id === full.id)) return prev.map((g) => (g.id === full.id ? { ...g, ...summary } : g));
      return [...prev, summary];
    });
  }, []);

  const addChannel = useCallback((channel) => {
    setGuilds((prev) =>
      prev.map((g) =>
        g.id === channel.guildId && !g.channels.some((c) => c.id === channel.id)
          ? { ...g, channels: [...g.channels, channel] }
          : g
      )
    );
    setGuildDetail((prev) =>
      prev && prev.id === channel.guildId && !prev.channels.some((c) => c.id === channel.id)
        ? { ...prev, channels: [...prev.channels, channel] }
        : prev
    );
  }, []);

  // Initial guild list.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await fetchGuilds();
        if (!cancelled) setGuilds(list);
      } catch (err) {
        if (cancelled) return;
        if (err.status === 401) {
          onLogout();
          return;
        }
        showToast(err.message || 'Could not load your servers');
      } finally {
        if (!cancelled) setBooted(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onLogout, showToast]);

  async function joinByCode(raw) {
    const code = extractInviteCode(raw);
    if (!code) {
      showToast('Enter a valid invite code');
      throw new Error('Invalid invite code');
    }
    const full = await joinInvite(code);
    mergeGuild(full);
    setGuildDetail((prev) => (prev && prev.id === full.id ? full : prev));
    const ch = full.channels && full.channels[0];
    navigate(ch ? `/channels/${full.id}/${ch.id}` : `/channels/${full.id}`);
    return full;
  }

  // Accept an invite link that brought the user through login/register.
  useEffect(() => {
    if (!booted) return;
    let code = pendingInvite;
    if (!code) {
      try {
        code = localStorage.getItem('parallax_pending_invite');
      } catch {
        code = null;
      }
    }
    if (!code) return;
    try {
      localStorage.removeItem('parallax_pending_invite');
    } catch {
      /* ignore */
    }
    onInviteConsumed?.();
    joinByCode(code).catch((err) => showToast(err.message || 'Could not join that server'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booted]);

  // Load full guild (members/roles) for the active server.
  useEffect(() => {
    if (!guildId) {
      setGuildDetail(null);
      return;
    }
    let cancelled = false;
    if (guildDetailRef.current && guildDetailRef.current.id !== guildId) setGuildDetail(null);
    fetchGuild(guildId)
      .then((full) => {
        if (cancelled) return;
        setGuildDetail(full);
        mergeGuild(full);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 403 || err.status === 404) {
          showToast('That server is not available');
          navigate('/', { replace: true });
        } else {
          showToast(err.message || 'Could not load the server');
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  const activeGuild = guilds.find((g) => g.id === guildId) || null;
  const channels = activeGuild?.channels || [];
  const activeChannel = channels.find((c) => c.id === channelId) || null;

  // Landing on "/" while logged in with servers: open the first channel.
  useEffect(() => {
    if (!booted || guildId) return;
    const first = guilds[0];
    if (!first) return;
    const ch = first.channels && first.channels[0];
    navigate(ch ? `/channels/${first.id}/${ch.id}` : `/channels/${first.id}`, { replace: true });
  }, [booted, guildId, guilds, navigate]);

  // Keep the URL pointed at a valid channel.
  useEffect(() => {
    if (!guildId) return;
    const g = guilds.find((x) => x.id === guildId);
    if (!g) return;
    const chs = g.channels || [];
    if (chs.length === 0) return;
    if (!channelId || !chs.some((c) => c.id === channelId)) {
      navigate(`/channels/${g.id}/${chs[0].id}`, { replace: true });
    }
  }, [guildId, channelId, guilds, navigate]);

  // Load messages for the active channel.
  useEffect(() => {
    if (!channelId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setMessages([]);
    setMessagesLoading(true);
    fetchMessages(channelId, { limit: 50 })
      .then((rows) => {
        if (cancelled) return;
        setMessages([...rows].reverse());
      })
      .catch((err) => {
        if (cancelled) return;
        showToast(err.message || 'Could not load messages');
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [channelId, showToast]);

  // Prune stale typing entries.
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setTyping((prev) => {
        let changed = false;
        const next = {};
        for (const [cid, users] of Object.entries(prev)) {
          const kept = {};
          for (const [uid, u] of Object.entries(users)) {
            if (now - u.ts < 6000) kept[uid] = u;
            else changed = true;
          }
          if (Object.keys(kept).length) next[cid] = kept;
        }
        return changed ? next : prev;
      });
    }, 1500);
    return () => clearInterval(t);
  }, []);

  // Gateway event handling (always reads the latest closure).
  handlersRef.current = (msg) => {
    const { type, data } = msg || {};
    switch (type) {
      case 'READY': {
        const ids = new Set(data?.onlineUserIds || []);
        setGuildDetail((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.map((m) => ({
                  ...m,
                  status: ids.has(m.user.id)
                    ? m.user.id === user.id
                      ? 'online'
                      : ['idle', 'dnd'].includes(m.status)
                        ? m.status
                        : 'online'
                    : 'offline',
                })),
              }
            : prev
        );
        break;
      }
      case 'MESSAGE_CREATE': {
        if (!data || data.channelId !== channelRef.current) break;
        setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
        setTyping((prev) => {
          const users = prev[data.channelId];
          if (!users || !users[data.author.id]) return prev;
          const copy = { ...users };
          delete copy[data.author.id];
          return { ...prev, [data.channelId]: copy };
        });
        break;
      }
      case 'MESSAGE_UPDATE': {
        if (!data) break;
        setMessages((prev) => prev.map((m) => (m.id === data.id ? { ...m, ...data } : m)));
        break;
      }
      case 'MESSAGE_DELETE': {
        if (!data) break;
        setMessages((prev) => prev.filter((m) => m.id !== data.id));
        break;
      }
      case 'CHANNEL_CREATE': {
        if (!data) break;
        addChannel(data);
        if (guildRef.current === data.guildId && !channelRef.current) {
          navigate(`/channels/${data.guildId}/${data.id}`);
        }
        break;
      }
      case 'GUILD_CREATE': {
        if (!data) break;
        mergeGuild(data);
        if (guildRef.current === data.id) setGuildDetail(data);
        break;
      }
      case 'GUILD_MEMBER_ADD': {
        if (!data || !data.member) break;
        setGuildDetail((prev) =>
          prev && prev.id === data.guildId && !prev.members.some((m) => m.user.id === data.member.user.id)
            ? {
                ...prev,
                members: [...prev.members, data.member],
                memberCount: (prev.memberCount || prev.members.length) + 1,
              }
            : prev
        );
        break;
      }
      case 'PRESENCE_UPDATE': {
        if (!data) break;
        setGuildDetail((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.map((m) =>
                  m.user.id === data.userId ? { ...m, status: data.status } : m
                ),
              }
            : prev
        );
        break;
      }
      case 'TYPING_START': {
        if (!data || data.channelId !== channelRef.current || data.userId === user.id) break;
        setTyping((prev) => ({
          ...prev,
          [data.channelId]: {
            ...(prev[data.channelId] || {}),
            [data.userId]: { name: data.displayName || data.username || 'Someone', ts: Date.now() },
          },
        }));
        break;
      }
      case 'ERROR': {
        if (data?.message) showToast(data.message);
        break;
      }
      default:
        break;
    }
  };

  // WebSocket connection with reconnect/backoff.
  useEffect(() => {
    let ws = null;
    let retryTimer = null;
    let pingTimer = null;
    let stopped = false;
    let attempt = 0;

    function schedule() {
      if (stopped) return;
      const delay = Math.min(15000, 1000 * Math.pow(1.7, attempt++));
      retryTimer = setTimeout(connect, delay);
    }

    function connect() {
      if (stopped) return;
      setWsStatus('connecting');
      try {
        ws = new WebSocket(wsUrl(token));
      } catch {
        schedule();
        return;
      }
      wsRef.current = ws;
      ws.onopen = () => {
        attempt = 0;
        setWsStatus('connected');
      };
      ws.onmessage = (e) => {
        let msg;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        handlersRef.current?.(msg);
      };
      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        if (stopped) return;
        setWsStatus('disconnected');
        schedule();
      };
      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      };
    }

    connect();
    pingTimer = setInterval(() => {
      const sock = wsRef.current;
      if (sock && sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify({ type: 'PING' }));
    }, 30000);

    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      try {
        wsRef.current?.close();
      } catch {
        /* ignore */
      }
      wsRef.current = null;
    };
  }, [token]);

  const onTyping = useCallback((cid) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'TYPING_START', channelId: cid }));
    }
  }, []);

  const handleSend = useCallback(
    async (content) => {
      const cid = channelRef.current;
      if (!cid) return;
      const nonce = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const msg = await sendMessage(cid, content, nonce);
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    },
    []
  );

  const handleEdit = useCallback(
    async (id, content) => {
      try {
        const msg = await editMessage(id, content);
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, ...msg } : m)));
      } catch (err) {
        showToast(err.message || 'Could not edit the message');
        throw err;
      }
    },
    [showToast]
  );

  const handleDelete = useCallback(
    async (id) => {
      try {
        await deleteMessage(id);
        setMessages((prev) => prev.filter((m) => m.id !== id));
      } catch (err) {
        showToast(err.message || 'Could not delete the message');
      }
    },
    [showToast]
  );

  async function handleCreateServer(name) {
    const full = await createGuild(name);
    mergeGuild(full);
    setGuildDetail(full);
    setModal(null);
    const ch = full.channels && full.channels[0];
    navigate(ch ? `/channels/${full.id}/${ch.id}` : `/channels/${full.id}`);
  }

  async function handleJoinServer(rawCode) {
    await joinByCode(rawCode);
    setModal(null);
  }

  async function handleCreateChannel(name) {
    if (!guildId) return;
    const channel = await createChannel(guildId, name);
    addChannel(channel);
    setModal(null);
    navigate(`/channels/${guildId}/${channel.id}`);
  }

  async function openInvite() {
    if (!guildId) return;
    try {
      const inv = await createInvite(guildId, channelId || undefined);
      setInvite(inv);
      setModal('invite');
    } catch (err) {
      showToast(err.message || 'Could not create an invite');
    }
  }

  function selectGuild(id) {
    if (!id) {
      navigate('/');
      return;
    }
    const g = guildsRef.current.find((x) => x.id === id);
    const ch = g && g.channels && g.channels[0];
    navigate(ch ? `/channels/${g.id}/${ch.id}` : `/channels/${g.id}`);
  }

  function gotoModal(target) {
    setModal(target);
  }

  const typingUsers = useMemo(() => {
    if (!channelId) return [];
    return Object.values(typing[channelId] || {});
  }, [typing, channelId]);

  return (
    <div className="app">
      <ServerRail guilds={guilds} activeGuildId={activeGuild ? guildId : null} onSelect={selectGuild} onAdd={() => setModal('add')} />

      {activeGuild ? (
        <>
          <ChannelSidebar
            guild={activeGuild}
            channels={channels}
            activeChannelId={channelId}
            user={user}
            onSelectChannel={(cid) => navigate(`/channels/${activeGuild.id}/${cid}`)}
            onCreateChannel={() => setModal('channel')}
            onInvite={openInvite}
            onUserMenu={() => setModal('user')}
            onOpenAdd={() => setModal('add')}
          />
          <main className="chat">
            {activeChannel ? (
              <Chat
                guild={activeGuild}
                channel={activeChannel}
                messages={messages}
                loading={messagesLoading}
                user={user}
                typingUsers={typingUsers}
                onSend={handleSend}
                onEdit={handleEdit}
                onDelete={handleDelete}
                onTyping={onTyping}
                onInvite={openInvite}
                onToggleMembers={() => setMembersOpen((v) => !v)}
              />
            ) : (
              <div className="chat-empty">
                <h3>No text channels yet</h3>
                <p>Create a channel to start the conversation.</p>
                <button className="btn btn-primary" onClick={() => setModal('channel')}>
                  Create Channel
                </button>
              </div>
            )}
            {wsStatus !== 'connected' ? (
              <div className="ws-banner" role="status">
                {wsStatus === 'connecting' ? 'Connecting to gateway…' : 'Gateway disconnected — reconnecting…'}
              </div>
            ) : null}
          </main>
          {membersOpen ? <MemberList guild={guildDetail || activeGuild} userId={user.id} /> : null}
        </>
      ) : (
        <div className="no-guild">
          <div className="no-guild-card">
            <div className="no-guild-logo">
              <DiscordMark size={48} />
            </div>
            <h2>{booted ? 'Welcome to PARALLAX' : 'Loading your servers…'}</h2>
            <p>
              {booted
                ? 'Create a server for your crew, or join one with an invite code.'
                : 'Hang tight…'}
            </p>
            {booted ? (
              <div className="no-guild-actions">
                <button className="btn btn-primary" onClick={() => setModal('create')}>
                  Create a server
                </button>
                <button className="btn btn-ghost" onClick={() => setModal('join')}>
                  Join a server
                </button>
              </div>
            ) : null}
            <div className="no-guild-user">
              <Avatar user={user} size={28} status="online" />
              <span>{user.displayName || user.username}</span>
              <button className="link-btn" onClick={onLogout}>
                Log Out
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === 'add' ? <AddServerModal onClose={() => setModal(null)} goto={gotoModal} /> : null}
      {modal === 'create' ? <CreateServerModal onClose={() => setModal(null)} onSubmit={handleCreateServer} goto={gotoModal} /> : null}
      {modal === 'join' ? <JoinServerModal onClose={() => setModal(null)} onSubmit={handleJoinServer} goto={gotoModal} /> : null}
      {modal === 'channel' ? <CreateChannelModal onClose={() => setModal(null)} onSubmit={handleCreateChannel} /> : null}
      {modal === 'invite' && invite ? <InviteModal invite={invite} guild={activeGuild || { name: 'your server' }} onClose={() => setModal(null)} /> : null}
      {modal === 'user' ? <UserModal user={user} onClose={() => setModal(null)} onLogout={onLogout} /> : null}

      {toast ? (
        <div className="toast" role="alert">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

// Silence unused-import lint in builds where tree-shaking leaves icons referenced only in future milestones.
void [CloseIcon, Toggle, getToken];
