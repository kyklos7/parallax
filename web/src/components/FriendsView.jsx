import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import {
  CloseIcon,
  MembersIcon,
  MoreIcon,
  ParallaxMark,
  PlusIcon,
  ReplyIcon,
  SearchIcon,
  CheckIcon,
} from '../icons.jsx';
import ContextMenu from './ContextMenu.jsx';
import { useLongPress } from '../lib/touch.js';
import {
  acceptFriendRequest,
  acceptMessageRequest,
  blockUser,
  declineFriendRequest,
  fetchMessageRequests,
  ignoreMessageRequest,
  removeFriend,
  sendFriendRequestWithNote,
  unblockUser,
} from '../api.js';

const TABS = [
  { id: 'online', label: 'Online' },
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'requests', label: 'Requests' },
  { id: 'blocked', label: 'Blocked' },
];

function FriendRow({ friend, onOpenDm, onRemove, onBlock }) {
  const [menu, setMenu] = useState(null);
  const rowRef = useRef(null);
  const user = friend.user;
  const name = user.displayName || user.username;
  const openMenuAt = (x, y) => {
    setMenu({
      x,
      y,
      items: [
        ...(onOpenDm
          ? [{ label: 'Message', icon: <ReplyIcon size={16} />, onClick: () => onOpenDm(user) }]
          : []),
        { label: 'Remove Friend', icon: <CloseIcon size={16} />, danger: true, onClick: () => onRemove(user) },
        { label: 'Block', icon: <CloseIcon size={16} />, danger: true, onClick: () => onBlock(user) },
      ],
    });
  };
  const lp = useLongPress(({ clientX, clientY }) => openMenuAt(clientX, clientY));
  return (
    <div
      className="friend-row"
      ref={rowRef}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenuAt(e.clientX, e.clientY);
      }}
      {...lp}
    >
      <Avatar user={user} size={40} status={friend.status || user.presence || 'offline'} />
      <div className="friend-row-text">
        <div className="friend-row-name">{name}</div>
        <div className="friend-row-handle">
          @{user.username}
          {friend.status && friend.status !== 'offline' ? ` · ${friend.status}` : ''}
        </div>
      </div>
      <div className="friend-row-actions">
        {onOpenDm ? (
          <button
            type="button"
            className="friend-action-btn"
            aria-label={`Message ${name}`}
            title="Message"
            onClick={() => onOpenDm(user)}
          >
            <ReplyIcon size={18} />
          </button>
        ) : null}
        <button
          type="button"
          className="friend-action-btn"
          aria-label={`More options for ${name}`}
          title="More"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            openMenuAt(Math.max(8, rect.right - 180), rect.bottom + 4);
          }}
        >
          <MoreIcon size={18} />
        </button>
      </div>
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items}
          header={name}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}

function RequestRow({ request, direction, onAccept, onDecline }) {
  const user = direction === 'incoming' ? request.from : request.to;
  const name = user.displayName || user.username;
  return (
    <div className="friend-row">
      <Avatar user={user} size={40} status={user.presence || 'offline'} />
      <div className="friend-row-text">
        <div className="friend-row-name">{name}</div>
        <div className="friend-row-handle">
          @{user.username} · {direction === 'incoming' ? 'wants to be friends' : 'request sent'}
        </div>
        {request.note ? (
          <div className="friend-request-note" data-testid="friend-request-note">
            “{request.note}”
          </div>
        ) : null}
      </div>
      <div className="friend-row-actions">
        {direction === 'incoming' ? (
          <>
            <button
              type="button"
              className="btn btn-primary btn-small"
              onClick={() => onAccept(request)}
            >
              <CheckIcon size={14} /> Accept
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => onDecline(request)}
            >
              Decline
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => onDecline(request)}
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

function BlockedRow({ entry, onUnblock }) {
  const user = entry.user;
  const name = user.displayName || user.username;
  return (
    <div className="friend-row">
      <Avatar user={user} size={40} status="offline" />
      <div className="friend-row-text">
        <div className="friend-row-name">{name}</div>
        <div className="friend-row-handle">@{user.username} · blocked</div>
      </div>
      <div className="friend-row-actions">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => onUnblock(user)}>
          Unblock
        </button>
      </div>
    </div>
  );
}

export default function FriendsView({
  data = { friends: [], incoming: [], outgoing: [] },
  blocks = [],
  loading = false,
  onRefresh,
  onOpenDm,
  onOpenUser,
  initialTab = 'online',
  onToast,
}) {
  const [tab, setTab] = useState(initialTab);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('name');
  const [messageRequests, setMessageRequests] = useState([]);
  const [requestsLoaded, setRequestsLoaded] = useState(false);
  const [addName, setAddName] = useState('');
  const [addNote, setAddNote] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addMessage, setAddMessage] = useState(null);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  const loadMessageRequests = useCallback(async () => {
    try {
      const res = await fetchMessageRequests();
      const list = Array.isArray(res) ? res : (res && res.requests) || [];
      setMessageRequests(list);
    } catch {
      setMessageRequests([]);
    } finally {
      setRequestsLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (tab !== 'requests') return;
    loadMessageRequests();
  }, [tab, loadMessageRequests]);

  const friends = data.friends || [];
  const incoming = data.incoming || [];
  const outgoing = data.outgoing || [];
  const activeNow = useMemo(
    () => friends.filter((f) => f && f.user && f.user.activity && f.user.activity.name),
    [friends]
  );

  const counts = useMemo(
    () => ({
      online: friends.filter((f) => (f.status || f.user?.presence || 'offline') !== 'offline').length,
      all: friends.length,
      pending: incoming.length + outgoing.length,
      requests: messageRequests.length,
      blocked: blocks.length,
    }),
    [friends, incoming, outgoing, blocks, messageRequests]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = tab === 'online' ? friends.filter((f) => (f.status || f.user?.presence || 'offline') !== 'offline') : friends;
    if (q) {
      list = list.filter((f) => {
        const u = f.user || {};
        return (
          String(u.username || '').toLowerCase().includes(q) ||
          String(u.displayName || '').toLowerCase().includes(q)
        );
      });
    }
    const rank = (f) => {
      const st = f.status || f.user?.presence || 'offline';
      return st === 'online' ? 0 : st === 'idle' ? 1 : st === 'dnd' ? 2 : 3;
    };
    list = [...list];
    if (sort === 'name') {
      list.sort((a, b) =>
        String(a.user?.displayName || a.user?.username || '').localeCompare(
          String(b.user?.displayName || b.user?.username || '')
        )
      );
    } else if (sort === 'status') {
      list.sort((a, b) => rank(a) - rank(b));
    } else if (sort === 'recent') {
      // Most recently active/friended first.
      list.sort(
        (a, b) =>
          Number(b.friendedAt || b.createdAt || b.user?.lastSeen || 0) -
          Number(a.friendedAt || a.createdAt || a.user?.lastSeen || 0)
      );
    }
    return list;
  }, [friends, tab, query, sort]);

  async function refresh() {
    try {
      await onRefresh?.();
    } catch {
      /* parent surfaces errors */
    }
  }

  async function addFriend(e) {
    e.preventDefault();
    const username = addName.trim();
    if (!username || addBusy) return;
    setAddBusy(true);
    setAddMessage(null);
    try {
      const res = await sendFriendRequestWithNote(username, addNote.trim() || undefined);
      setAddName('');
      setAddNote('');
      if (res && res.status === 'accepted') {
        setAddMessage({ kind: 'success', text: `You're now friends with ${res.to?.displayName || res.to?.username || username}.` });
      } else {
        setAddMessage({ kind: 'success', text: `Friend request sent to ${username}.` });
      }
      await refresh();
    } catch (err) {
      setAddMessage({ kind: 'error', text: err.message || 'Could not send that friend request.' });
    } finally {
      setAddBusy(false);
    }
  }

  async function run(action, successText) {
    try {
      await action();
      await refresh();
      if (successText) onToast?.(successText, 'success');
    } catch (err) {
      onToast?.(err.message || 'Something went wrong');
    }
  }

  const emptyState = () => {
    if (loading) return <div className="friends-empty">Loading friends…</div>;
    if (tab === 'pending') {
      if (!incoming.length && !outgoing.length) {
        return (
          <div className="friends-empty">
            <ParallaxMark size={48} />
            <h3>No pending requests</h3>
            <p>Friend requests you send or receive will show up here.</p>
          </div>
        );
      }
      return null;
    }
    if (tab === 'requests') {
      if (loading || !requestsLoaded) return <div className="friends-empty">Loading message requests…</div>;
      if (!messageRequests.length) {
        return (
          <div className="friends-empty">
            <ParallaxMark size={48} />
            <h3>No message requests</h3>
            <p>DMs from people you don't share a server with land here for you to accept or ignore.</p>
          </div>
        );
      }
      return null;
    }
    if (tab === 'blocked') {
      return blocks.length ? null : (
        <div className="friends-empty">
          <ParallaxMark size={48} />
          <h3>No blocked users</h3>
          <p>Blocked people can't message you or send friend requests.</p>
        </div>
      );
    }
    if (!filtered.length) {
      return (
        <div className="friends-empty">
          <ParallaxMark size={48} />
          <h3>{query ? 'No friends match that search' : tab === 'online' ? 'No one is online right now' : 'No friends yet'}</h3>
          <p>
            {query
              ? 'Try another name.'
              : 'Add someone by username above — you can also browse servers to meet people.'}
          </p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="friends-pane" data-testid="friends-page">
      <div className="friends-header">
        <div className="friends-title-row">
          <h2>Friends</h2>
          <span className="friends-count">
            {counts.online} online · {counts.all} total
          </span>
        </div>
        <div className="friends-tools">
          <div className="friends-tabs" role="tablist" aria-label="Friends filters">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`friends-tab ${tab === t.id ? 'active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
                {counts[t.id] ? <span className="friends-tab-count">{counts[t.id]}</span> : null}
              </button>
            ))}
          </div>
          <div className="friends-search">
            <SearchIcon size={16} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search friends"
              aria-label="Search friends"
            />
          </div>
          <select
            className="friends-sort"
            aria-label="Sort friends"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="name">Sort: Name</option>
            <option value="status">Sort: Status</option>
            <option value="recent">Sort: Recent</option>
          </select>
        </div>
        <form className="friends-add" onSubmit={addFriend}>
          <div className="friends-add-field">
            <label htmlFor="add-friend-input">ADD FRIEND</label>
            <input
              id="add-friend-input"
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              placeholder="Enter a username"
              maxLength={32}
              autoComplete="off"
            />
          </div>
          <div className="friends-add-field friends-add-note-field">
            <label htmlFor="add-friend-note">NOTE (OPTIONAL)</label>
            <input
              id="add-friend-note"
              value={addNote}
              onChange={(e) => setAddNote(e.target.value)}
              placeholder="Say who you are (optional)"
              maxLength={140}
              autoComplete="off"
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={addBusy || !addName.trim()}>
            <PlusIcon size={16} /> {addBusy ? 'Sending…' : 'Send Friend Request'}
          </button>
        </form>
        {addMessage ? (
          <div className={`friends-add-msg ${addMessage.kind}`} role="status">
            {addMessage.text}
          </div>
        ) : null}
      </div>

      <div className="friends-list" role="tabpanel">
        {tab === 'online' && activeNow.length ? (
          <div className="active-now" data-testid="active-now">
            <div className="active-now-head">
              Active Now <span className="active-now-count">{activeNow.length}</span>
            </div>
            <div className="active-now-cards">
              {activeNow.slice(0, 8).map((f) => {
                const u = f.user;
                const act = u.activity || {};
                const verbs = { 0: 'Playing', 1: 'Streaming', 2: 'Listening to', 3: 'Watching', 5: 'Competing in' };
                const verb = verbs[Number(act.type) || 0] || 'Playing';
                return (
                  <button
                    type="button"
                    key={u.id}
                    className="active-card"
                    data-testid="active-now-card"
                    onClick={() => onOpenDm && onOpenDm(u)}
                  >
                    <Avatar user={u} size={48} status={f.status || u.presence || 'online'} />
                    <span className="active-card-body">
                      <span className="active-card-name">{u.displayName || u.username}</span>
                      <span className="active-card-activity">
                        {verb} <strong>{act.name}</strong>
                      </span>
                      {act.details || act.state ? (
                        <span className="active-card-detail">{act.details || act.state}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        {tab === 'requests' ? (
          messageRequests.map((req) => {
            const other = req.user || req.from || req.sender || req.recipient || { username: 'unknown' };
            const name = other.displayName || other.username || 'Unknown';
            return (
              <div className="friend-row" key={req.id || req.channelId} data-testid="message-request-row">
                <Avatar user={other} size={40} status={other.presence || 'offline'} />
                <div className="friend-row-text">
                  <div className="friend-row-name">{name}</div>
                  <div className="friend-row-handle">@{other.username} · wants to message you</div>
                  {req.preview || req.lastMessage ? (
                    <div className="friend-request-note">“{String(req.preview || req.lastMessage).slice(0, 120)}”</div>
                  ) : null}
                </div>
                <div className="friend-row-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-small"
                    onClick={() =>
                      run(async () => {
                        await acceptMessageRequest(req.id);
                        setMessageRequests((prev) => prev.filter((r) => r.id !== req.id));
                      }, `Accepted message request from ${name}`)
                    }
                  >
                    <CheckIcon size={14} /> Accept
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() =>
                      run(async () => {
                        await ignoreMessageRequest(req.id);
                        setMessageRequests((prev) => prev.filter((r) => r.id !== req.id));
                      })
                    }
                  >
                    Ignore
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() =>
                      run(async () => {
                        await blockUser(other.id);
                        await ignoreMessageRequest(req.id).catch(() => {});
                        setMessageRequests((prev) => prev.filter((r) => r.id !== req.id));
                      }, `Blocked ${name}`)
                    }
                  >
                    Block
                  </button>
                </div>
              </div>
            );
          })
        ) : tab === 'pending' ? (
          <>
            {incoming.length ? (
              <>
                <div className="friends-group-title">Incoming — {incoming.length}</div>
                {incoming.map((r) => (
                  <RequestRow
                    key={r.id}
                    request={r}
                    direction="incoming"
                    onAccept={(req) => run(() => acceptFriendRequest(req.id), 'Friend request accepted')}
                    onDecline={(req) => run(() => declineFriendRequest(req.id))}
                  />
                ))}
              </>
            ) : null}
            {outgoing.length ? (
              <>
                <div className="friends-group-title">Outgoing — {outgoing.length}</div>
                {outgoing.map((r) => (
                  <RequestRow
                    key={r.id}
                    request={r}
                    direction="outgoing"
                    onDecline={(req) => run(() => declineFriendRequest(req.id), 'Request cancelled')}
                  />
                ))}
              </>
            ) : null}
          </>
        ) : tab === 'blocked' ? (
          blocks.map((b) => (
            <BlockedRow
              key={b.user.id}
              entry={b}
              onUnblock={(u) => run(() => unblockUser(u.id), `Unblocked ${u.displayName || u.username}`)}
            />
          ))
        ) : (
          filtered.map((f) => (
            <FriendRow
              key={f.user.id}
              friend={f}
              onOpenDm={onOpenDm}
              onRemove={(u) => run(() => removeFriend(u.id), `Removed ${u.displayName || u.username}`)}
              onBlock={(u) => run(() => blockUser(u.id), `Blocked ${u.displayName || u.username}`)}
            />
          ))
        )}
        {emptyState()}
      </div>
      <div className="friends-footnote">
        <MembersIcon size={14} /> {counts.all} friend{counts.all === 1 ? '' : 's'} · {counts.pending} pending ·{' '}
        {counts.blocked} blocked
      </div>
    </div>
  );
}
