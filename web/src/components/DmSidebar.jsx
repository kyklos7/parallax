import React, { useMemo, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { MembersIcon, PinIcon, PlusIcon, SearchIcon, CloseIcon, ThreadIcon, PhoneIcon } from '../icons.jsx';
import UserPanel from './UserPanel.jsx';
import { useLongPress } from '../lib/touch.js';
import { dmAvatarUser, dmChannelName, dmUnreadCount, isGroupDm, presenceLabel } from '../lib/dms.js';
import { useIsMobile } from '../mobile/MobileChrome.jsx';

function DmRow({ channel, user, active, unread, onSelect, onContextMenu, onTogglePin, onCloseDm }) {
  const ref = useRef(null);
  const name = dmChannelName(channel, user);
  const other = channel.type === 1 ? (channel.recipients || []).find((u) => u.id !== user.id) : null;
  const status = other ? other.presence || 'offline' : null;
  const isGroup = channel.type === 3;
  const membersCount = (channel.recipients || []).length;
  const statusLine = isGroup
    ? `${membersCount} Members`
    : other && other.customStatus && (other.customStatus.emoji || other.customStatus.text)
      ? `${other.customStatus.emoji ? `${other.customStatus.emoji} ` : ''}${other.customStatus.text || ''}`.trim()
      : presenceLabel(status, other);
  const tag = other && other.serverTag ? String(other.serverTag) : null;
  const lp = useLongPress(
    ({ clientX, clientY }) =>
      onContextMenu &&
      onContextMenu(channel, {
        clientX,
        clientY,
        preventDefault() {},
        stopPropagation() {},
      }),
    () => onSelect(channel.id)
  );
  return (
    <button
      type="button"
      ref={ref}
      className={`dm-row ${active ? 'active' : ''} ${unread ? 'has-unread' : ''}`}
      title={name}
      onContextMenu={(e) => onContextMenu && onContextMenu(channel, e)}
      {...lp}
    >
      <Avatar user={dmAvatarUser(channel, user)} size={32} status={isGroup ? null : status} />
      <span className="dm-row-text">
        <span className="dm-row-name-line">
          <span className="dm-row-name">{name}</span>
          {tag ? <span className="dm-row-tag" title="Server tag">{tag.toUpperCase().slice(0, 8)}</span> : null}
        </span>
        {statusLine ? <span className="dm-row-sub">{statusLine}</span> : null}
      </span>
      {unread ? <span className="dm-unread-badge">{unread > 99 ? '99+' : unread}</span> : null}
      <span className="dm-row-hover-actions">
        <span
          role="button"
          tabIndex={-1}
          className="dm-row-action"
          aria-label={`Pin conversation with ${name}`}
          title="Pin Conversation"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onTogglePin && onTogglePin(channel.id);
          }}
        >
          <PinIcon size={16} />
        </span>
        <span
          role="button"
          tabIndex={-1}
          className="dm-row-action"
          aria-label={`Close conversation with ${name}`}
          title="Close Conversation"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onCloseDm && onCloseDm(channel.id);
          }}
        >
          <CloseIcon size={16} />
        </span>
      </span>
    </button>
  );
}

export default function DmSidebar({
  dms = [],
  user,
  activeDmId = null,
  friendsActive = false,
  friendsData,
  readStates,
  unreadLocal,
  onSelectDm,
  onOpenFriends,
  onAddFriend,
  onNewGroup,
  onDmContextMenu,
  voice,
  voiceSnap,
  onUserMenu,
  onUserStatusMenu,
  onUserContextMenu,
  pinnedDms = [],
  onTogglePinDm,
  onCloseDm,
  onBulkLeave,
}) {
  const pendingCount = useMemo(() => {
    if (!friendsData) return 0;
    return (friendsData.incoming || []).length + (friendsData.outgoing || []).length;
  }, [friendsData]);

  // Discord shows "In a call" in the DM sidebar header while the active DM call runs.
  const inCall = !!(voiceSnap && voiceSnap.joined && activeDmId && String(voiceSnap.channelId) === String(activeDmId));

  const isMobile = useIsMobile();
  const [mobileQuery, setMobileQuery] = useState('');
  const q = mobileQuery.trim().toLowerCase();
  const matchesQuery = (channel) => {
    if (!q) return true;
    const name = dmChannelName(channel, user).toLowerCase();
    return name.includes(q);
  };
  const pinnedRows = pinnedDms
    .map((id) => dms.find((d) => String(d.id) === String(id)))
    .filter(Boolean)
    .filter(matchesQuery);
  const pinnedSet = new Set(pinnedRows.map((d) => d.id));
  const unpinned = dms.filter((d) => !pinnedSet.has(d.id)).filter(matchesQuery);
  const hasGroups = dms.some((d) => d.type === 3);

  return (
    <aside className="sidebar dm-sidebar" aria-label="Direct messages">
      <div className={`dm-header ${inCall ? 'dm-header-in-call' : ''}`} data-in-call={inCall ? 'true' : undefined}>
        {inCall ? (
          <>
            <span className="dm-in-call" data-testid="dm-in-call" role="status">
              <PhoneIcon size={16} />
              <span>In a call</span>
            </span>
            <button
              type="button"
              className="dm-in-call-leave"
              aria-label="Disconnect call"
              title="Disconnect"
              data-testid="dm-in-call-leave"
              onClick={() => {
                try {
                  voice?.leave?.();
                } catch {
                  /* ignore */
                }
              }}
            >
              <CloseIcon size={14} />
            </button>
          </>
        ) : null}
      </div>

      {isMobile ? (
      <div className="dm-mobile-head">
        <h2 className="dm-mobile-title">Messages</h2>
        <div className="dm-mobile-row">
          <label className="dm-mobile-search">
            <SearchIcon size={18} />
            <input
              value={mobileQuery}
              onChange={(e) => setMobileQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search direct messages"
            />
          </label>
          <button type="button" className="dm-mobile-addfriends" onClick={onAddFriend || onOpenFriends}>
            <MembersIcon size={18} />
            <span>Add Friends</span>
          </button>
          <button
            type="button"
            className="dm-mobile-new"
            aria-label="New message"
            title="New Message"
            onClick={onNewGroup}
          >
            <PlusIcon size={20} />
          </button>
        </div>
      </div>
      ) : null}
      <div className="dm-tabs" role="tablist" aria-label="Direct messages tabs">
        <button type="button" role="tab" className={`dm-tab ${friendsActive ? 'active' : ''}`} onClick={onOpenFriends}>
          <MembersIcon size={20} />
          <span>Friends</span>
          {pendingCount ? (
            <span className="dm-pending-badge" aria-label="Pending requests">
              {pendingCount}
            </span>
          ) : null}
        </button>
      </div>

      {pinnedRows.length ? <div className="dm-list-head">Pinned</div> : null}
      {pinnedRows.length ? (
        <div className="dm-pinned-list" data-testid="pinned-dms">
          {pinnedRows.map((channel) => (
            <DmRow
              key={`pin-${channel.id}`}
              channel={channel}
              user={user}
              active={channel.id === activeDmId}
              unread={dmUnreadCount(channel.id, readStates, unreadLocal)}
              onSelect={onSelectDm}
              onContextMenu={onDmContextMenu}
              onTogglePin={onTogglePinDm}
              onCloseDm={onCloseDm}
            />
          ))}
        </div>
      ) : null}
      <div className="dm-list-head dm-list-head-row">
        <span>Direct Messages</span>
        <button
          type="button"
          className="category-add dm-new-group"
          aria-label="New group DM"
          title="New Group DM"
          onClick={onNewGroup}
        >
          <PlusIcon size={16} />
        </button>
      </div>
      <div className="dm-scroll">
        {dms.length === 0 ? (
          <div className="dm-empty">
            <p>No conversations yet. Start one from Friends.</p>
          </div>
        ) : unpinned.length === 0 && pinnedRows.length === 0 ? (
          <div className="dm-empty">
            <p>No conversations match that search.</p>
          </div>
        ) : (
          unpinned.map((channel) => (
            <DmRow
              key={channel.id}
              channel={channel}
              user={user}
              active={channel.id === activeDmId}
              unread={dmUnreadCount(channel.id, readStates, unreadLocal)}
              onSelect={onSelectDm}
              onContextMenu={onDmContextMenu}
              onTogglePin={onTogglePinDm}
              onCloseDm={onCloseDm}
            />
          ))
        )}
      </div>
      <UserPanel
        user={user}
        voice={voice}
        voiceSnap={voiceSnap}
        onUserMenu={onUserMenu}
        onUserStatusMenu={onUserStatusMenu}
        onUserContextMenu={onUserContextMenu}
      />
    </aside>
  );
}
