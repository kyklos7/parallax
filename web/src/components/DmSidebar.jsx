import React, { useMemo, useRef } from 'react';
import Avatar from '../Avatar.jsx';
import { MembersIcon, PinIcon, PlusIcon } from '../icons.jsx';
import UserPanel from './UserPanel.jsx';
import { useLongPress } from '../lib/touch.js';
import { dmAvatarUser, dmChannelName, dmUnreadCount, isGroupDm, presenceLabel } from '../lib/dms.js';

function DmRow({ channel, user, active, unread, onSelect, onContextMenu }) {
  const ref = useRef(null);
  const name = dmChannelName(channel, user);
  const other = channel.type === 1 ? (channel.recipients || []).find((u) => u.id !== user.id) : null;
  const status = other ? other.presence || 'offline' : null;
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
      <Avatar user={dmAvatarUser(channel, user)} size={32} status={status} />
      <span className="dm-row-text">
        <span className="dm-row-name">{name}</span>
        {channel.type === 3 ? (
          <span className="dm-row-sub">{channel.recipients ? `${channel.recipients.length} members` : 'Group DM'}</span>
        ) : (
          <span className="dm-row-sub">{presenceLabel(status, other)}</span>
        )}
      </span>
      {unread ? <span className="dm-unread-badge">{unread > 99 ? '99+' : unread}</span> : null}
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
  onNewGroup,
  onDmContextMenu,
  voice,
  voiceSnap,
  onUserMenu,
  onUserStatusMenu,
  pinnedDms = [],
  onOpenSaved,
  onBulkLeave,
}) {
  const pendingCount = useMemo(() => {
    if (!friendsData) return 0;
    return (friendsData.incoming || []).length + (friendsData.outgoing || []).length;
  }, [friendsData]);

  const pinnedRows = pinnedDms.map((id) => dms.find((d) => String(d.id) === String(id))).filter(Boolean);
  const pinnedSet = new Set(pinnedRows.map((d) => d.id));
  const unpinned = dms.filter((d) => !pinnedSet.has(d.id));
  const hasGroups = dms.some((d) => d.type === 3);

  return (
    <aside className="sidebar dm-sidebar" aria-label="Direct messages">
      <div className="sidebar-header dm-sidebar-head">
        <span className="sidebar-guild-name">Direct Messages</span>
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

      <button
        type="button"
        className={`dm-nav-row ${friendsActive ? 'active' : ''}`}
        onClick={onOpenFriends}
      >
        <MembersIcon size={20} />
        <span>Friends</span>
        {pendingCount ? <span className="dm-pending-badge">{pendingCount}</span> : null}
      </button>

      {onOpenSaved ? (
        <button type="button" className="dm-nav-row" onClick={onOpenSaved} data-testid="dm-saved-link">
          <PinIcon size={18} />
          <span>Saved Messages</span>
        </button>
      ) : null}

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
            />
          ))}
        </div>
      ) : null}
      <div className="dm-list-head">Direct Messages</div>
      <div className="dm-scroll">
        {dms.length === 0 ? (
          <div className="dm-empty">
            <p>No conversations yet. Start one from Friends.</p>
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
            />
          ))
        )}
      </div>
      {hasGroups && onBulkLeave ? (
        <button type="button" className="dm-cleanup-btn" onClick={onBulkLeave}>
          Clean up group DMs
        </button>
      ) : null}

      <UserPanel
        user={user}
        voice={voice}
        voiceSnap={voiceSnap}
        onUserMenu={onUserMenu}
        onUserStatusMenu={onUserStatusMenu}
      />
    </aside>
  );
}
