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
  { id: 'friends', label: 'Friends' },
  { id: 'online', label: 'Online' },
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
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
  const handle = `@${user.username}`;
  const [hover, setHover] = useState(false);
  return (
    <div
      className="friend-row friend-row-request"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <Avatar user={user} size={32} status={user.presence || 'offline'} />
      <div className="friend-row-text">
        <div className="friend-row-name">
          {name}
          {direction === 'incoming' && hover ? (
            <span className="friend-row-inline-actions">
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
            </span>
          ) : null}
        </div>
        <div className="friend-row-handle">
          {direction === 'incoming' ? handle : `Outgoing Friend Req`}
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
            className="icon-btn friend-cancel-btn"
            aria-label={`Cancel friend request to ${name}`}
            title="Cancel"
            onMouseEnter={() => setHover(true)}
            onClick={() => onDecline(request)}
          >
            <CloseIcon size={18} />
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
  initialTab = 'friends',
  onToast,
  navigateDiscover,
}) {
  const [tab, setTab] = useState(initialTab || 'friends');
  const [addOpen, setAddOpen] = useState(false);
  const [menu, setMenu] = useState(null);
  const [friendsMenu, setFriendsMenu] = useState(null);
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
  const isActive = (f) => (f.status || f.user?.presence || 'offline') !== 'offline';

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
    let list = tab === 'online' ? friends.filter(isActive) : friends;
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
              : 'Use Add Friend above to send a request — you can also browse servers to meet people.'}
          </p>
        </div>
      );
    }
    return null;
  };

  const onlineFriends = friends.filter(isActive);

  return (
    <div className="friends-pane" data-testid="friends-page">
      <div className="friends-topbar">
        <div className="friends-topbar-left">
          <MembersIcon size={22} />
          <span className="friends-topbar-title">Friends</span>
        </div>
        <div className="friends-tabs" role="tablist" aria-label="Friends filters">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`friends-tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => {
                setTab(t.id);
                setAddOpen(false);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="friends-topbar-actions">
          <button
            type="button"
            className={`btn btn-primary btn-small ${addOpen ? 'active' : ''}`}
            data-testid="add-friend-toggle"
            onClick={() => setAddOpen((v) => !v)}
          >
            Add Friend
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Friends menu"
            title="More"
            data-testid="friends-menu-btn"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setMenu({
                x: Math.max(8, rect.right - 200),
                y: rect.bottom + 4,
                items: [
                  {
                    label: 'Blocked',
                    icon: <CloseIcon size={16} />,
                    onClick: () => setTab('blocked'),
                  },
                  {
                    label: 'Message Requests',
                    icon: <ReplyIcon size={16} />,
                    onClick: () => setTab('requests'),
                  },
                ],
              });
            }}
          >
            <MoreIcon size={18} />
          </button>
          <button
            type="button"
            className="icon-btn friends-chat-btn"
            aria-label="New message"
            title="New Message"
            onClick={() => setFriendsMenu(true)}
          >
            <ReplyIcon size={18} />
          </button>
        </div>
      </div>
      <div className="friends-search-row">
        <div className="friends-search friends-search-full">
          <SearchIcon size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search friends"
          />
        </div>
        {addMessage ? (
          <div className={`friends-add-msg ${addMessage.kind}`} role="status">
            {addMessage.text}
          </div>
        ) : null}
      </div>
      {menu ? (
        <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />
      ) : null}
      {friendsMenu ? (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setFriendsMenu(false)}>
          <div className="modal new-dm-modal" role="dialog" aria-modal="true" aria-label="New message">
            <h2 className="modal-title">New Message</h2>
            <p className="modal-subtitle">Pick a friend to start a conversation.</p>
            <div className="new-dm-list">
              {friends.length ? (
                friends.map((f) => {
                  const u = f.user || {};
                  return (
                    <button
                      type="button"
                      key={u.id}
                      className="new-dm-row"
                      onClick={() => {
                        setFriendsMenu(false);
                        onOpenDm && onOpenDm(u);
                      }}
                    >
                      <Avatar user={u} size={32} status={f.status || u.presence || 'offline'} />
                      <span className="new-dm-name">{u.displayName || u.username}</span>
                    </button>
                  );
                })
              ) : (
                <div className="friends-empty">No friends yet. Add someone to start a conversation.</div>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setFriendsMenu(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="friends-main">
        <div className="friends-col">
          {addOpen ? (
            <div className="friends-add-page">
              <h3 className="friends-add-title">Add Friend</h3>
              <p className="friends-add-sub">You can add friends with their Parallax username.</p>
              <form className="friends-add-box" onSubmit={addFriend}>
                <div className="friends-add-inline">
                  <input
                    id="add-friend-input"
                    value={addName}
                    onChange={(e) => setAddName(e.target.value)}
                    placeholder="Enter a username"
                    maxLength={32}
                    autoComplete="off"
                    aria-label="Enter a username"
                  />
                  <button type="submit" className="btn btn-primary" disabled={addBusy || !addName.trim()}>
                    {addBusy ? 'Sending…' : 'Send Friend Request'}
                  </button>
                </div>
                <div className="friends-add-personalize">
                  <input
                    id="add-friend-note"
                    value={addNote}
                    onChange={(e) => setAddNote(e.target.value)}
                    placeholder="Personalize your request (Optional)"
                    maxLength={140}
                    autoComplete="off"
                    aria-label="Personalize your request (Optional)"
                  />
                  <span className="friends-add-counter">{140 - addNote.length}</span>
                </div>
              </form>
              <p className="friends-add-foot">
                What you write here will also show up in your DM if you become friends.
              </p>
              <div className="friends-other-places">
                <h3>Other Places to Make Friends</h3>
                <p>Find friends through other accounts or explore new communities.</p>
                <button type="button" className="friends-explore-btn" onClick={() => navigateDiscover && navigateDiscover()}>
                  <span className="friends-explore-icon">
                    <SearchIcon size={18} />
                  </span>
                  Explore Discoverable Servers
                  <span aria-hidden="true">›</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="friends-list" role="tabpanel">
                {tab === 'online' ? (
                  <div className="friends-group-title" data-testid="friends-online-header">
                    Online — {onlineFriends.length}
                  </div>
                ) : null}
                {tab === 'friends' && onlineFriends.length ? (
                  <div className="friends-group-title" data-testid="friends-online-header">
                    Online — {onlineFriends.length}
                  </div>
                ) : null}
                {tab === 'friends' && onlineFriends.length < friends.length ? (
                  <div className="friends-group-title">All Friends — {friends.length}</div>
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
                    {outgoing.length ? (
                      <>
                        <div className="friends-group-title">Sent — {outgoing.length}</div>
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
            </>
          )}
        </div>
        <aside className="friends-active-now" aria-label="Active Now">
          <div className="friends-active-head">
            <h3>Active Now</h3>
            <button type="button" className="icon-btn" aria-label="Active Now help" title="Active Now">
              <MoreIcon size={18} />
            </button>
          </div>
          {onlineFriends.length ? (
            <div className="friends-active-list">
              {onlineFriends.map((f) => {
                const u = f.user || {};
                return (
                  <button
                    type="button"
                    key={u.id}
                    className="friends-active-card"
                    onClick={() => onOpenDm && onOpenDm(u)}
                  >
                    <Avatar user={u} size={32} status={f.status || u.presence || 'online'} />
                    <span className="friends-active-info">
                      <span className="friends-active-name">{u.displayName || u.username}</span>
                      <span className="friends-active-sub">
                        {u.customStatus && (u.customStatus.emoji || u.customStatus.text)
                          ? `${u.customStatus.emoji ? `${u.customStatus.emoji} ` : ''}${u.customStatus.text || ''}`.trim()
                          : 'Online'}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="friends-active-empty">
              <p>It&rsquo;s quiet for now...</p>
              <p className="friends-active-empty-sub">
                When your friends come online or are active, they&rsquo;ll show up here.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
