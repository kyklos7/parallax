import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Avatar, { colorFor, textColorFor } from './Avatar.jsx';
import RoleIcon from './RoleIcon.jsx';
import {
  BellIcon,
  CheckIcon,
  ChevronIcon,
  ClipIcon,
  CloseIcon,
  CrownIcon,
  DoorIcon,
  ParallaxMark,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  GIFIcon,
  GearIcon,
  EventsIcon,
  MegaphoneIcon,
  HashIcon,
  HeadphonesIcon,
  LinkIcon,
  MoreIcon,
  CopyIcon,
  MembersIcon,
  MicIcon,
  ReplyIcon,
  SearchIcon,
  SmileIcon,
  SparkleIcon,
  StarIcon,
  PinIcon,
  PlusIcon,
  PhoneIcon,
  PhoneOffIcon,
  StickerIcon,
  TrashIcon,
  UserPlusIcon,
  VideoIcon,
  VolumeIcon,
  ThreadIcon,
  PollIcon,
} from './icons.jsx';
import EmojiPicker from './components/EmojiPicker.jsx';
import MessageComponents from './components/MessageComponents.jsx';
import Lightbox from './components/Lightbox.jsx';
import { VoiceRecorder, VoiceMessageBubble } from './components/VoiceMessage.jsx';
import LinkPreviewCard from './components/LinkPreviewCard.jsx';
import ContextMenu from './components/ContextMenu.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import EditProfileModal from './components/EditProfileModal.jsx';
import ProfilePopout from './components/ProfilePopout.jsx';
import BadgesModal from './components/BadgesModal.jsx';
import UserPanel from './components/UserPanel.jsx';
import FriendsView from './components/FriendsView.jsx';
import NotificationSettingsModal from './components/NotificationSettingsModal.jsx';
import {
  MobileTabBar,
  MobileTopBar,
  MobileYouPanel,
  useIsMobile,
  useVisualViewport,
} from './mobile/MobileChrome.jsx';
import {
  createVoiceClient,
  useVoice,
  VoiceCallView,
  VoiceConnectedPanel,
  VoiceStrip,
  VoiceStatusLine,
  StageView,
  VoiceTextPanel,
  IncomingCallModal,
  voiceMemberMenuItems,
  useCallSounds,
} from './voice/index.js';
import { ShieldIcon } from './voice/voice-ui.jsx';
import { Markdown } from './lib/markdown.jsx';
import { autocompleteEmojis } from './lib/emoji.js';
import { loadMessageDisplay, saveMessageDisplay } from './lib/theme.js';
import { storageGet, storageRemove, storageSet } from './lib/storage.js';
import { useLongPress } from './lib/touch.js';
import { dmChannelName, dmOthers, dmUnreadCount, isDmChannel, presenceLabel } from './lib/dms.js';
import DmSidebar from './components/DmSidebar.jsx';
import GroupDmModal from './components/GroupDmModal.jsx';
import DmSettingsModal from './components/DmSettingsModal.jsx';
import DmProfilePanel from './components/DmProfilePanel.jsx';
import GuildSettingsModal from './components/GuildSettingsModal.jsx';
import ChannelSettingsModal from './components/ChannelSettingsModal.jsx';
import MemberAdminModal from './components/MemberAdminModal.jsx';
import ThreadsPanel from './components/ThreadsPanel.jsx';
import ThreadsInbox from './components/ThreadsInbox.jsx';
import SearchPanel from './components/SearchPanel.jsx';
import EventsModal from './components/EventsModal.jsx';
import ForwardModal from './components/ForwardModal.jsx';
import PollModal from './components/PollModal.jsx';
import PollCard from './components/PollCard.jsx';
import SoundboardModal from './components/SoundboardModal.jsx';
import ForumView from './components/ForumView.jsx';
import BrowseChannelsModal from './components/BrowseChannelsModal.jsx';
import RulesGate from './components/RulesGate.jsx';
import ReportModal from './components/ReportModal.jsx';
import AttachmentMetaModal from './components/AttachmentMetaModal.jsx';
import ChannelInfoModal from './components/ChannelInfoModal.jsx';
import ServerInfoModal from './components/ServerInfoModal.jsx';
import AnnouncementPanel from './components/AnnouncementPanel.jsx';
import ComposerAttachments, { MAX_ATTACHMENT_BYTES } from './components/ComposerAttachments.jsx';
import ServerRail from './components/ServerRail.jsx';
import { CHANNEL_TYPES, hasPerm, memberPermissions } from './lib/constants.js';
import { uploadFileWithProgress } from './lib/upload.js';
import { nameCosmeticClass } from './lib/cosmetics.js';
import { roleTextStyle, roleColorHex, topRoleForMember, topRoleForMemberIcon } from './lib/roleStyle.js';
import { playSound, playAudioUrl, unlockAudio } from './lib/sounds.js';
import { showDesktopNotification } from './lib/notifications.js';
import { setFaviconBadge } from './lib/favicon.js';
import {
  addGuildToFolder,
  flatGuildOrder,
  folderOfGuild,
  loadRailPrefs,
  normalizeRailPrefs,
  railPrefsFromServer,
  removeFromFolder,
  createFolder,
  moveGuildInOrder,
  placeGuildAtEnd,
  placeGuildAtStart,
  saveRailPrefs,
} from './lib/rail.js';
import {
  API_BASE,
  ackChannel,
  fetchMe,
  addReaction,
  addGroupDmMember,
  blockUser,
  removeFriend,
  sendFriendRequestWithNote,
  unblockUser,
  createChannel,
  createDm,
  createGroupDm,
  createGuild,
  createGuildChannel,
  deleteGuild,
  createInvite,
  createPoll,
  createThread,
  patchThread,
  leaveThread,
  closePoll,
  fetchCommands,
  deleteMyAvatar,
  deleteMyBanner,
  deleteChannel,
  deleteMessage,
  editMessage,
  fetchBlocks,
  fetchDms,
  fetchFriends,
  fetchGuild,
  adoptServerTag,
  unadoptServerTag,
  fetchGuildEmojis,
  fetchBuiltinStickers,
  fetchGuildStickers,
  fetchGuilds,
  fetchGuildTheme,
  fetchOverwrites,
  fetchInvite,
  fetchMessages,
  fetchPins,
  fetchReadStates,
  fetchMutual,
  fetchGuildThreads,
  fetchRules,
  patchAttachmentMeta,
  putOverwrite,
  patchGuild,
  invokeInteraction,
  fetchGuildApps,
  fetchRolePreview,
  getToken,
  joinInvite,
  leaveGuild,
  mediaUrl,
  patchMember,
  patchNotificationSettings,
  fetchNotificationSettings,
  pinMessage,
  patchVoiceState,
  disconnectVoiceUser,
  requestStageSpeak,
  cancelStageSpeak,
  approveStageRequest,
  promoteStageSpeaker,
  demoteStageSpeaker,
  crosspostMessage,
  followAnnouncement,
  unfollowAnnouncement,
  fetchFollowers,
  reorderChannels,
  sendMessageFull,
  retractPollVote,
  votePoll,
  removeReaction,
  removeGroupDmMember,
  sendMessage,
  unpinMessage,
  updateChannel,
  updateProfile,
  uploadFile,
  uploadMyAvatar,
  uploadMyBanner,
  wsUrl,
} from './api.js';
import { embedSources, singleMediaEmbed } from './lib/mediaEmbeds.js';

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

function Modal({ title, subtitle, onClose, children, wide = false, className = '', hideClose = false }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${wide ? 'modal-wide' : ''} ${className}`} role="dialog" aria-modal="true">
        {hideClose ? null : (
          <button className="modal-close" aria-label="Close" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        )}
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

// ---------------------------------------------------------------------------
// channel sidebar
// ---------------------------------------------------------------------------

function SidebarChannelButton({ channel, className, onSelect, onContextMenu, children, title, dragProps, actions, accent = null }) {
  const lp = useLongPress(
    ({ clientX, clientY }) =>
      onContextMenu &&
      onContextMenu(channel, {
        clientX,
        clientY,
        preventDefault() {},
        stopPropagation() {},
      }),
    (e) => onSelect && onSelect(e)
  );
  return (
    <div className="channel-row-wrap">
      <button
        className={`${className} ${accent ? 'has-accent' : ''}`}
        title={title}
        style={accent ? { '--ch-accent': accent } : undefined}
        data-accent={accent || undefined}
        onContextMenu={(e) => onContextMenu && onContextMenu(channel, e)}
        {...lp}
        {...(dragProps || {})}
      >
        {children}
      </button>
      {actions ? <div className="channel-hover-actions">{actions}</div> : null}
    </div>
  );
}

function ChannelUnreadBadge({ channelId, readStates, unreadLocal }) {
  const n = dmUnreadCount(channelId, readStates, unreadLocal);
  if (!n) return null;
  return <span className="channel-unread-badge">{n > 99 ? '99+' : n}</span>;
}

/**
 * Discord-style guild dropdown menu. Renders nested items with a right-hand
 * flyout on hover (or click for touch/keyboard) and supports side hints
 * (e.g. Notification Settings → "All Messages") plus a right-side checkbox.
 *
 * items: [{
 *   label, icon?, hint?, danger?, disabled?, checked?, checkbox?, onClick?,
 *   children?: [items]
 * } | { divider: true }]
 */
function GuildMenuList({ items, onClose, depth = 0, parentClose = null }) {
  const [openSub, setOpenSub] = useState(null);
  const [flip, setFlip] = useState({ left: false, up: false });
  const subWrapRefs = useRef({});
  const subRefs = useRef({});

  useLayoutEffect(() => {
    if (openSub == null) {
      setFlip({ left: false, up: false });
      return;
    }
    const el = subRefs.current[openSub];
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 8;
    const left = r.right > window.innerWidth - pad;
    const up = r.bottom > window.innerHeight - pad;
    setFlip({ left, up });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSub]);

  function openAndFocus(idx) {
    setOpenSub(idx);
    requestAnimationFrame(() => {
      const el = subRefs.current[idx];
      if (!el) return;
      const first = el.querySelector('.guild-menu-item:not(:disabled)');
      if (first) {
        try {
          first.focus({ preventScroll: true });
        } catch {
          first.focus();
        }
      }
    });
  }

  return (
    <div className={depth ? 'guild-menu-submenu' : 'guild-menu-list'} role={depth ? 'menu' : undefined}>
      {items.filter(Boolean).map((item, i) => {
        if (item.divider) return <div className="guild-menu-divider" key={`d${i}`} />;
        if (Array.isArray(item.children)) {
          const open = openSub === i;
          return (
            <div
              className="guild-menu-sub-wrap"
              key={item.label || i}
              ref={(el) => {
                subWrapRefs.current[i] = el;
              }}
              onMouseEnter={() => setOpenSub(i)}
              onMouseLeave={() => setOpenSub((v) => (v === i ? null : v))}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                if (open) {
                  e.stopPropagation();
                  setOpenSub(null);
                  e.currentTarget.querySelector(':scope > .guild-menu-item')?.focus();
                } else if (depth > 0) {
                  e.stopPropagation();
                  parentClose?.();
                }
              }}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={open}
                className={`guild-menu-item guild-menu-has-sub ${item.disabled ? 'disabled' : ''}`}
                disabled={item.disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  if (open) setOpenSub(null);
                  else openAndFocus(i);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight' || e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    openAndFocus(i);
                  } else if (e.key === 'ArrowLeft' && depth > 0) {
                    e.preventDefault();
                    e.stopPropagation();
                    parentClose?.();
                  }
                }}
              >
                {item.icon ? <span className="guild-menu-icon">{item.icon}</span> : null}
                <span className="guild-menu-label">
                  <span className="guild-menu-text">{item.label}</span>
                  {item.hint ? <span className="guild-menu-subtext">{item.hint}</span> : null}
                </span>
                {item.checked ? <span className="guild-menu-tick" aria-hidden="true">✓</span> : null}
                <span className="guild-menu-chev" aria-hidden="true">
                  <ChevronIcon size={14} />
                </span>
              </button>
              {open && item.children.length ? (
                <div
                  className={`guild-menu-submenu-panel${flip.left ? ' flip-left' : ''}${flip.up ? ' flip-up' : ''}`}
                  ref={(el) => {
                    subRefs.current[i] = el;
                  }}
                >
                  <GuildMenuList
                    items={item.children}
                    onClose={onClose}
                    depth={depth + 1}
                    parentClose={() => {
                      setOpenSub(null);
                      requestAnimationFrame(() => {
                        const wrap = subWrapRefs.current[i];
                        wrap?.querySelector(':scope > .guild-menu-item')?.focus();
                      });
                    }}
                  />
                </div>
              ) : null}
            </div>
          );
        }
        const isCheck = item.checkbox || item.checked;
        return (
          <button
            type="button"
            key={item.label || i}
            role={item.checkbox ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={item.checkbox ? !!item.checked : undefined}
            className={`guild-menu-item ${item.danger ? 'danger' : ''} ${item.checked ? 'is-selected' : ''} ${
              item.disabled ? 'disabled' : ''
            }`}
            disabled={item.disabled}
            onClick={(e) => {
              e.stopPropagation();
              if (item.disabled) return;
              if (item.keepOpen) {
                item.onClick?.();
                return;
              }
              if (onClose && depth === 0) onClose();
              item.onClick?.();
            }}
          >
            {item.icon ? (
              <span className="guild-menu-icon">{item.icon}</span>
            ) : (
              <span className="guild-menu-icon guild-menu-icon-spacer" aria-hidden="true" />
            )}
            <span className="guild-menu-label">
              <span className="guild-menu-text">
                {item.label}
                {item.external ? <span className="guild-menu-ext" aria-hidden="true"> ↗</span> : null}
              </span>
              {item.hint ? <span className="guild-menu-subtext">{item.hint}</span> : null}
            </span>
            {item.checked && !item.checkbox ? (
              <span className="guild-menu-tick" aria-hidden="true">
                ✓
              </span>
            ) : null}
            {isCheck ? (
              <span className="guild-menu-check-box" aria-hidden="true">
                {item.checked ? '✓' : ''}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function ChannelSidebar({
  guild,
  channels,
  activeChannelId,
  user,
  voice,
  voiceSnap,
  usersById,
  voiceChannel,
  onSelectChannel,
  onCreateChannel,
  onCreateVoiceChannel,
  onVoiceChannelClick,
  onChannelContextMenu,
  onInvite,
  onOpenSettings,
  onOpenAppDirectory,
  onEditChannel,
  onUserMenu,
  onUserStatusMenu,
  onVoiceUserContextMenu,
  hideVoiceNames = false,
  onOpenAdd,
  onReorderChannels,
  canManageChannels,
  readStates,
  unreadLocal,
  pinnedChannels = [],
  onBrowseChannels,
  onOpenThread,
  onThreadContextMenu,
  upcomingEvents = [],
  onOpenEvents,
  onCreateEvent,
  onCreateCategory,
  onOpenNotifications,
  notifNonce = 0,
  onOpenPrivacy,
  onCopyServerInfo,
  hideMutedChannels = false,
  onToggleHideMuted,
  onMarkRead,
  onOpenSettingsSection,
  folders = [],
  guildFolderId = null,
  canMoveFirst = false,
  canMoveLast = false,
  onMoveToFolder,
  onRemoveFromFolder,
  onMoveFirst,
  onMoveLast,
  onReportServer,
  onLeaveServer,
  onCopyServerId,
  onCopyServerIcon,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [addMenu, setAddMenu] = useState(null);
  const [guildNotif, setGuildNotif] = useState({ level: null, mutedUntil: null });
  useEffect(() => {
    if (!addMenu) return undefined;
    const onDown = (e) => {
      if (e.target && e.target.closest && e.target.closest('.add-channel-menu')) return;
      if (e.target && e.target.closest && e.target.closest('.category-add')) return;
      setAddMenu(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setAddMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [addMenu]);

  useEffect(() => {
    if (!menuOpen) return;
    let cancelled = false;
    fetchNotificationSettings()
      .then((res) => {
        if (cancelled || !res) return;
        const found = (res.guilds || []).find((x) => String(x.guildId ?? x.id) === String(guild.id));
        setGuildNotif({
          level: found ? found.level || 'all' : null,
          mutedUntil: found ? found.mutedUntil || null : null,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [menuOpen, guild.id, notifNonce]);

  const guildNotifLabel =
    guildNotif.level === 'none'
      ? 'Nothing'
      : guildNotif.level === 'mentions'
      ? 'Only @mentions'
      : 'All Messages';
  const guildMuted = !!(guildNotif.mutedUntil && guildNotif.mutedUntil > Date.now());
  const isOwner = guild.ownerId && user && guild.ownerId === user.id;

  async function setGuildLevel(level) {
    setGuildNotif((prev) => ({ ...prev, level }));
    try {
      await patchNotificationSettings({ scope: 'guild', id: guild.id, level });
    } catch {
      /* menu state re-syncs next open */
    }
  }

  function muteGuild(seconds) {
    if (seconds === 'until') {
      setGuildNotif((prev) => ({ ...prev, level: 'none', mutedUntil: null }));
      patchNotificationSettings({ scope: 'guild', id: guild.id, level: 'none', mutedUntil: null }).catch(() => {});
      return;
    }
    const until = Date.now() + seconds * 1000;
    setGuildNotif((prev) => ({ ...prev, mutedUntil: until }));
    patchNotificationSettings({ scope: 'guild', id: guild.id, muteSeconds: seconds }).catch(() => {});
  }
  const MUTE_OPTIONS = [
    { label: 'For 15 Minutes', seconds: 900 },
    { label: 'For 1 Hour', seconds: 3600 },
    { label: 'For 3 Hours', seconds: 10800 },
    { label: 'For 8 Hours', seconds: 28800 },
    { label: 'For 24 Hours', seconds: 86400 },
  ];

  // Discord's server-name dropdown, top to bottom: Invite to Server · Server
  // Settings · Create Channel · Create Category · Create Event · App Directory
  // · Notification Settings · Privacy Settings · Hide Muted Channels · Copy
  // Server Info.
  const guildMenuItems = [
    onInvite ? { label: 'Invite to Server', icon: <UserPlusIcon size={15} />, onClick: () => onInvite() } : null,
    onOpenSettings ? { label: 'Server Settings', icon: <GearIcon size={15} />, onClick: () => onOpenSettings() } : null,
    onCreateChannel ? { label: 'Create Channel', icon: <PlusIcon size={15} />, onClick: () => onCreateChannel(null) } : null,
    onCreateCategory ? { label: 'Create Category', icon: <PlusIcon size={15} />, onClick: () => onCreateCategory() } : null,
    onCreateEvent ? { label: 'Create Event', icon: <EventsIcon size={15} />, onClick: () => onCreateEvent() } : null,
    onOpenAppDirectory
      ? { label: 'App Directory', icon: <SparkleIcon size={15} />, onClick: () => onOpenAppDirectory() }
      : null,
    { divider: true },
    onOpenNotifications
      ? {
          label: 'Notification Settings',
          icon: <BellIcon size={15} />,
          hint: guildNotifLabel,
          onClick: () => onOpenNotifications(),
        }
      : null,
    onOpenPrivacy ? { label: 'Privacy Settings', icon: <ShieldIcon size={15} />, onClick: () => onOpenPrivacy() } : null,
    { divider: true },
    onToggleHideMuted
      ? {
          label: 'Hide Muted Channels',
          icon: <EyeOffIcon size={15} />,
          checkbox: true,
          checked: !!hideMutedChannels,
          keepOpen: true,
          onClick: () => onToggleHideMuted(),
        }
      : null,
    { divider: true },
    onCopyServerId || onCopyServerIcon
      ? {
          label: 'Copy Server Info',
          icon: <CopyIcon size={15} />,
          children: [
            onCopyServerId ? { label: 'Copy Server ID', icon: <CopyIcon size={15} />, onClick: () => onCopyServerId() } : null,
            onCopyServerIcon
              ? { label: 'Copy Server Icon Image Link', icon: <LinkIcon size={15} />, onClick: () => onCopyServerIcon() }
              : null,
          ].filter(Boolean),
        }
      : null,
    { divider: true },
    onMoveFirst || onMoveLast || onMoveToFolder
      ? {
          label: 'Move to...',
          icon: <MoreIcon size={15} />,
          children: [
            {
              label: 'Folder',
              icon: <ChevronIcon size={15} />,
              children: [
                onRemoveFromFolder
                  ? {
                      label: 'No Folder',
                      checked: !guildFolderId,
                      disabled: !guildFolderId,
                      onClick: () => onRemoveFromFolder(),
                    }
                  : null,
                ...(folders || []).map((f) => ({
                  label: f.name,
                  checked: guildFolderId === f.id,
                  disabled: guildFolderId === f.id,
                  onClick: () => onMoveToFolder && onMoveToFolder(f.id),
                })),
              ].filter(Boolean),
            },
            { divider: true },
            { label: 'First in List', disabled: !canMoveFirst, onClick: () => onMoveFirst && onMoveFirst() },
            { label: 'Last in List', disabled: !canMoveLast, onClick: () => onMoveLast && onMoveLast() },
          ],
        }
      : null,
    { divider: true },
    onReportServer
      ? { label: 'Report Server', icon: <CloseIcon size={15} />, onClick: () => onReportServer() }
      : null,
    onLeaveServer
      ? {
          label: isOwner ? 'Delete Server' : 'Leave Server',
          icon: <DoorIcon size={15} />,
          danger: true,
          onClick: () => onLeaveServer(),
        }
      : null,
  ].filter(Boolean);
  const [threads, setThreads] = useState([]);
  const [mutedIds, setMutedIds] = useState(() => new Set());
  useEffect(() => {
    if (!hideMutedChannels) return;
    let cancelled = false;
    fetchNotificationSettings()
      .then((res) => {
        if (cancelled || !res) return;
        const ids = new Set((res.channels || []).filter((x) => x.level === 'none').map((x) => String(x.id)));
        setMutedIds(ids);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hideMutedChannels]);

  const [sidebarW, setSidebarW] = useState(() => {
    const v = Number(storageGet('sidebarWidth'));
    return v >= 180 && v <= 380 ? v : 268;
  });
  useEffect(() => {
    storageSet('sidebarWidth', String(sidebarW));
  }, [sidebarW]);
  function startSidebarResize(e) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarW;
    const move = (ev) => {
      const w = Math.max(180, Math.min(380, startW + (ev.clientX - startX)));
      setSidebarW(w);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }
  const [drag, setDrag] = useState(null);
  const [dragOverState, setDragOverState] = useState(null);
  const dragRef = useRef(null);
  const scrollRef = useRef(null);
  const autoScrollRef = useRef({ raf: 0, dir: 0 });
  function stopAutoScroll() {
    const a = autoScrollRef.current;
    if (a.raf) cancelAnimationFrame(a.raf);
    a.raf = 0;
    a.dir = 0;
  }
  function autoScrollTick() {
    const el = scrollRef.current;
    const a = autoScrollRef.current;
    if (!el || !a.dir) {
      a.raf = 0;
      return;
    }
    el.scrollTop += a.dir * 12;
    a.raf = requestAnimationFrame(autoScrollTick);
  }
  function onDragOverScroll(e) {
    if (!dragRef.current && !drag) return;
    const el = scrollRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 36;
    const a = autoScrollRef.current;
    if (e.clientY < r.top + pad) a.dir = -1;
    else if (e.clientY > r.bottom - pad) a.dir = 1;
    else a.dir = 0;
    if (!a.dir) {
      if (a.raf) cancelAnimationFrame(a.raf);
      a.raf = 0;
    } else if (!a.raf) {
      a.raf = requestAnimationFrame(autoScrollTick);
    }
  }
  useEffect(() => {
    const end = () => {
      clearDragState();
      stopAutoScroll();
    };
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
      stopAutoScroll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      const raw = storageGet(`sidebar-collapsed:${guild.id}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuOpen]);

  useEffect(() => {
    const reload = () => {
      try {
        const raw = storageGet(`sidebar-collapsed:${guild.id}`);
        setCollapsed(raw ? JSON.parse(raw) : {});
      } catch {
        setCollapsed({});
      }
    };
    window.addEventListener('parallax-collapsed-changed', reload);
    return () => window.removeEventListener('parallax-collapsed-changed', reload);
  }, [guild.id]);

  useEffect(() => {
    let alive = true;
    const loadThreads = () => {
      fetchGuildThreads(guild.id, { filter: 'active' })
        .then((list) => alive && setThreads(Array.isArray(list) ? list : []))
        .catch(() => {});
    };
    loadThreads();
    const timer = setInterval(loadThreads, 20000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [guild.id, channels.length]);

  const byPos = (a, b) => (a.position || 0) - (b.position || 0) || String(a.id).localeCompare(String(b.id));
  const allChannels = channels.filter((c) => c.type !== 11 && c.type !== 12);
  const categories = allChannels.filter((c) => c.type === 4).sort(byPos);
  const nonCats = allChannels.filter((c) => c.type !== 4);
  const catIds = new Set(categories.map((c) => c.id));
  const uncategorized = nonCats.filter((c) => !c.parentId || !catIds.has(c.parentId)).sort(byPos);

  function toggleCollapsed(catId) {
    setCollapsed((prev) => {
      const next = { ...prev, [catId]: !prev[catId] };
      try {
        storageSet(`sidebar-collapsed:${guild.id}`, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  function buildOrder() {
    const out = [];
    for (const cat of categories) {
      out.push({ ...cat, parentId: null });
      nonCats.filter((c) => c.parentId === cat.id).sort(byPos).forEach((c) => out.push({ ...c }));
    }
    uncategorized.forEach((c) => out.push({ ...c }));
    return out;
  }

  function submitOrder(order) {
    if (!onReorderChannels) return;
    const payload = order.map((c, i) => ({
      id: c.id,
      position: i + 1,
      ...(c.type === 4 ? {} : { parentId: c.parentId || null }),
    }));
    onReorderChannels(payload);
  }

  // Where a drop lands: 'before' or 'after' the target row, derived from the
  // pointer's position inside the target (top half = before).
  function dropPlacement(e, el) {
    try {
      const r = el.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2 ? 'before' : 'after';
    } catch {
      return 'after';
    }
  }

  function setDragOver(targetKey, placement) {
    setDragOverState((prev) =>
      prev && prev.key === targetKey && prev.placement === placement
        ? prev
        : { key: targetKey, placement: placement || 'after' }
    );
  }

  function clearDragState() {
    setDrag(null);
    setDragOverState(null);
    dragRef.current = null;
  }

  // Move `moved` into `target.parentId` (or no category) at an index relative
  // to the target row (before/after).
  function dropChannelOnChannel(d, target, placement) {
    const order = buildOrder();
    const idx = order.findIndex((c) => c.id === d.id);
    if (idx < 0) return;
    const [moved] = order.splice(idx, 1);
    if (target.type === 4) {
      // Dropping onto a collapsed/empty category header puts it at the top.
      moved.parentId = target.id;
      const tIdx = order.findIndex((c) => c.id === target.id);
      order.splice(tIdx + 1, 0, moved);
    } else {
      moved.parentId = target.parentId || null;
      const tIdx = order.findIndex((c) => c.id === target.id);
      if (tIdx < 0) return;
      order.splice(placement === 'before' ? tIdx : tIdx + 1, 0, moved);
    }
    submitOrder(order);
  }

  function dropChannelInCategory(d, cat, placement) {
    const order = buildOrder();
    const idx = order.findIndex((c) => c.id === d.id);
    if (idx < 0) return;
    const [moved] = order.splice(idx, 1);
    moved.parentId = cat.id;
    const tIdx = order.findIndex((c) => c.id === cat.id);
    if (tIdx < 0) return;
    // 'before' the category header = top of its children; 'after' the header
    // = top of its children as well unless the category is expanded: then it
    // goes to the end of the children list.
    const kids = order.filter((c) => c.type !== 4 && c.parentId === cat.id);
    const insertAt = placement === 'before' ? tIdx + 1 : tIdx + 1 + kids.length;
    order.splice(insertAt, 0, moved);
    submitOrder(order);
  }

  function onDropChannel(e, target, placement) {
    e.preventDefault();
    e.stopPropagation();
    const d = dragRef.current || drag;
    clearDragState();
    if (!d || !canManageChannels || d.kind !== 'channel' || d.id === target.id) return;
    if (target.type === 4) dropChannelInCategory(d, target, placement || 'after');
    else dropChannelOnChannel(d, target, placement || 'after');
  }

  function onDropCategory(e, target, after) {
    e.preventDefault();
    e.stopPropagation();
    const d = dragRef.current || drag;
    const placement = dropPlacement(e, e.currentTarget);
    if (!d || !canManageChannels) {
      clearDragState();
      return;
    }
    if (d.kind === 'channel') {
      const order = buildOrder();
      const idx = order.findIndex((c) => c.id === d.id);
      if (idx < 0) { clearDragState(); return; }
      const [moved] = order.splice(idx, 1);
      moved.parentId = target.id;
      const kids = order.filter((c) => c.type !== 4 && c.parentId === target.id);
      const tIdx = order.findIndex((c) => c.id === target.id);
      if (tIdx < 0) { clearDragState(); return; }
      // before header → top of the category; after header → top when the
      // category is collapsed, bottom when expanded (Discord puts dropped
      // items at the end of an open category).
      order.splice(tIdx + 1 + (after ? 0 : kids.length), 0, moved);
      clearDragState();
      submitOrder(order);
      return;
    }
    clearDragState();
    if (d.id === target.id) return;
    const cats = categories.map((c) => ({ ...c }));
    const dIdx = cats.findIndex((c) => c.id === d.id);
    if (dIdx < 0) return;
    const [moved] = cats.splice(dIdx, 1);
    let insertAt = cats.findIndex((c) => c.id === target.id);
    if (insertAt < 0) return;
    if (after) insertAt += 1;
    cats.splice(insertAt, 0, moved);
    const out = [];
    for (const cat of cats) {
      out.push({ ...cat, parentId: null });
      nonCats.filter((c) => c.parentId === cat.id).sort(byPos).forEach((c) => out.push({ ...c }));
    }
    uncategorized.forEach((c) => out.push({ ...c }));
    submitOrder(out);
  }

  function renderChannel(c) {
    return renderChannelRow(c);
  }

  // Channels pinned to the top of the sidebar keep their pin glyph plus the
  // add-member and gear hover actions (Discord's Pinned Channels section).
  const pinnedList = (pinnedChannels || [])
    .map((id) => (channels || []).find((c) => String(c.id) === String(id)))
    .filter((c) => c && c.type !== 4);

  function renderPinnedChannel(c) {
    const active = c.id === activeChannelId;
    const isVoice = c.type === 2 || c.type === 13;
    return (
      <SidebarChannelButton
        key={`pinned-${c.id}`}
        channel={c}
        className={`channel-row pinned-row ${active ? 'active' : ''}`}
        accent={c.accent || null}
        onSelect={() => (isVoice ? onVoiceChannelClick && onVoiceChannelClick(c) : onSelectChannel(c.id))}
        onContextMenu={onChannelContextMenu}
        title={isVoice ? `Join ${c.name}` : `${c.name}`}
        actions={
          <>
            <button
              type="button"
              aria-label={`Create invite for ${c.name}`}
              title="Create invite"
              onClick={(e) => {
                e.stopPropagation();
                onInvite && onInvite();
              }}
            >
              <UserPlusIcon size={15} />
            </button>
            <button
              type="button"
              aria-label={`Edit ${c.name}`}
              title="Edit channel"
              onClick={(e) => {
                e.stopPropagation();
                onEditChannel && onEditChannel(c);
              }}
            >
              <GearIcon size={15} />
            </button>
          </>
        }
      >
        <span className="pinned-glyph" aria-hidden="true">
          {isVoice ? (
            <VolumeIcon size={20} className="channel-icon" />
          ) : (
            <HashIcon size={20} className="channel-icon" />
          )}
          <PinIcon size={10} className="pinned-glyph-pin" />
        </span>
        <span className="channel-name">{c.name}</span>
      </SidebarChannelButton>
    );
  }

  function renderChannelRow(c) {
    const active = c.id === activeChannelId;
    const isVoice = c.type === 2 || c.type === 13;
    if (hideMutedChannels && !active && mutedIds.has(String(c.id))) return null;
    const draggingThis = !!(drag && drag.kind === 'channel' && String(drag.id) === String(c.id));
    const over = dragOverState && dragOverState.key === `ch:${c.id}` ? dragOverState.placement : null;
    const dragProps = canManageChannels
      ? {
          draggable: true,
          onDragStart: (e) => {
            e.stopPropagation();
            dragRef.current = { kind: 'channel', id: c.id };
            setDrag({ kind: 'channel', id: c.id });
            try {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', c.id);
              e.dataTransfer.setDragImage(e.currentTarget, 12, 12);
            } catch {
              /* ignore */
            }
          },
          onDragOver: (e) => {
            const d = dragRef.current || drag;
            if (!d || d.kind !== 'channel' || String(d.id) === String(c.id)) return;
            e.preventDefault();
            try {
              e.dataTransfer.dropEffect = 'move';
            } catch {
              /* ignore */
            }
            setDragOver(`ch:${c.id}`, dropPlacement(e, e.currentTarget));
            onDragOverScroll(e);
          },
          onDragLeave: (e) => {
            const to = e.relatedTarget;
            if (to && e.currentTarget && e.currentTarget.contains(to)) return;
            setDragOverState((prev) => (prev && prev.key === `ch:${c.id}` ? null : prev));
          },
          onDrop: (e) => onDropChannel(e, c, dropPlacement(e, e.currentTarget)),
        }
      : {};
    const rowClass = `${draggingThis ? 'is-dragging' : ''} ${over ? `drop-${over}` : ''}`;
    if (isVoice) {
      const states = voiceSnap && voiceSnap.states ? voiceSnap.states : {};
      const occupants = Object.values(states).filter((st) => st && st.channelId === c.id);
      const connectedHere = voiceSnap && voiceSnap.joined && voiceSnap.channelId === c.id;
      return (
        <React.Fragment key={c.id}>
          <SidebarChannelButton
            channel={c}
            className={`channel-row channel-voice ${active ? 'active' : ''} ${
              connectedHere ? 'voice-connected-row' : ''
            } ${rowClass}`}
            accent={c.accent || null}
            onSelect={() => onVoiceChannelClick && onVoiceChannelClick(c)}
            onContextMenu={onChannelContextMenu}
            title={connectedHere ? 'Voice connected' : `Join ${c.name}`}
            dragProps={dragProps}
            actions={
              <>
                <button
                  type="button"
                  aria-label={`Edit ${c.name}`}
                  title="Edit channel"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditChannel && onEditChannel(c);
                  }}
                >
                  <GearIcon size={15} />
                </button>
              </>
            }
          >
            <VolumeIcon size={22} className="channel-icon" />
            <span className="channel-name">{c.name}</span>
          </SidebarChannelButton>
          {occupants.length ? (
            <div className="voice-occupants">
              {occupants.map((st) => {
                const u =
                  (usersById && usersById[st.userId]) || {
                    id: st.userId,
                    username: 'User',
                    displayName: 'User',
                  };
                const speaking = !!(voiceSnap && voiceSnap.speaking && voiceSnap.speaking[st.userId]);
                return (
                  <div
                    className="voice-occupant"
                    key={st.userId}
                    title={hideVoiceNames ? 'Name hidden' : u.displayName || u.username}
                    onContextMenu={(e) => {
                      if (!onVoiceUserContextMenu) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onVoiceUserContextMenu(st, e);
                    }}
                  >
                    <Avatar user={u} size={24} className={speaking ? 'speaking' : ''} />
                    <span className="voice-occupant-name">
                      {hideVoiceNames ? (String(st.userId) === String(user.id) ? 'You' : 'Hidden') : u.displayName || u.username}
                    </span>
                    {st.prioritySpeaker ? (
                      <span className="voice-occupant-flag voice-occupant-priority" title="Priority Speaker">
                        <CrownIcon size={13} />
                      </span>
                    ) : null}
                    {st.selfMute ? (
                      <span className="voice-occupant-flag" title="Muted">
                        <MicIcon size={14} muted />
                      </span>
                    ) : null}
                    {st.selfDeaf ? (
                      <span className="voice-occupant-flag" title="Deafened">
                        <HeadphonesIcon size={14} />
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </React.Fragment>
      );
    }
    const nested = threads.filter((t) => t && t.parentId === c.id);
    const threadRows = nested.map((t) => (
      <div className="sidebar-thread-branch" key={t.id}>
        <SidebarChannelButton
          channel={t}
          className="channel-row sidebar-thread-row"
          onSelect={() => onOpenThread && onOpenThread(t)}
          onContextMenu={onThreadContextMenu}
        >
          <ThreadIcon size={16} className="channel-icon" />
          <span className="channel-name">{t.name}</span>
          {t.threadMetadata && t.threadMetadata.pinned ? <PinIcon size={12} /> : null}
        </SidebarChannelButton>
      </div>
    ));
    return (
      <React.Fragment key={c.id}>
      <SidebarChannelButton
        key={c.id}
        channel={c}
        className={`channel-row ${active ? 'active' : ''} ${
          dmUnreadCount(c.id, readStates, unreadLocal) ? 'has-unread' : ''
        } ${rowClass}`}
        accent={c.accent || null}
        onSelect={() => onSelectChannel(c.id)}
        onContextMenu={onChannelContextMenu}
        dragProps={dragProps}
        title={`Text${/spoiler/i.test(String(c.name || '')) ? ' (Spoiler)' : ''}`}
        actions={
          <>
            <button
              type="button"
              aria-label={`Create invite for ${c.name}`}
              title="Create invite"
              onClick={(e) => {
                e.stopPropagation();
                onInvite && onInvite();
              }}
            >
              <UserPlusIcon size={15} />
            </button>
            <button
              type="button"
              aria-label={`Edit ${c.name}`}
              title="Edit channel"
              onClick={(e) => {
                e.stopPropagation();
                onEditChannel && onEditChannel(c);
              }}
            >
              <GearIcon size={15} />
            </button>
          </>
        }
      >
        <HashIcon size={22} className="channel-icon" />
        <span className="channel-name">{c.name}</span>
        <ChannelUnreadBadge channelId={c.id} readStates={readStates} unreadLocal={unreadLocal} />
      </SidebarChannelButton>
      {nested.length ? <div className="sidebar-thread-group">{threadRows}</div> : null}
      </React.Fragment>
    );
  }

  return (
    <aside className="sidebar" style={{ width: sidebarW, flexBasis: sidebarW }}>
      <div className="sidebar-header-row">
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
          <ChevronIcon size={16} className={menuOpen ? 'sidebar-chevron-open' : ''} />
        </button>
        {onInvite ? (
          <button
            type="button"
            className="sidebar-invite"
            aria-label="Invite to Server"
            title="Invite to Server"
            onClick={(e) => {
              e.stopPropagation();
              onInvite();
            }}
          >
            <UserPlusIcon size={18} />
          </button>
        ) : null}
      </div>
      {menuOpen ? (
        <div className="guild-menu" role="menu" onClick={(e) => e.stopPropagation()}>
          <GuildMenuList items={guildMenuItems} onClose={() => setMenuOpen(false)} />
        </div>
      ) : null}
      {addMenu ? (
        <div
          className="guild-menu add-channel-menu"
          role="menu"
          style={{ position: 'fixed', left: addMenu.x, top: addMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <GuildMenuList
            onClose={() => setAddMenu(null)}
            items={[
              onToggleHideMuted
                ? {
                    label: 'Hide Muted Channels',
                    icon: <EyeOffIcon size={15} />,
                    checkbox: true,
                    checked: !!hideMutedChannels,
                    keepOpen: true,
                    onClick: () => onToggleHideMuted(),
                  }
                : null,
              { divider: true },
              {
                label: 'Create Channel',
                icon: <PlusIcon size={15} />,
                onClick: () => {
                  if (addMenu.voice) onCreateVoiceChannel && onCreateVoiceChannel(addMenu.parentId);
                  else onCreateChannel(addMenu.parentId);
                  setAddMenu(null);
                },
              },
              onCreateCategory
                ? {
                    label: 'Create Category',
                    icon: <PlusIcon size={15} />,
                    onClick: () => {
                      onCreateCategory();
                      setAddMenu(null);
                    },
                  }
                : null,
              onInvite
                ? {
                    label: 'Invite to Server',
                    icon: <UserPlusIcon size={15} />,
                    onClick: () => {
                      onInvite();
                      setAddMenu(null);
                    },
                  }
                : null,
            ].filter(Boolean)}
          />
        </div>
      ) : null}

      <div className="sidebar-chrome">
        <button type="button" className="sidebar-chrome-row" onClick={() => onOpenEvents && onOpenEvents()}>
          <EventsIcon size={16} />
          <span>Events</span>
        </button>
      </div>

      {upcomingEvents.length ? (
        <div className="sidebar-events" data-testid="sidebar-upcoming-events">
          <button type="button" className="sidebar-events-head" onClick={() => onOpenEvents && onOpenEvents()}>
            <EventsIcon size={13} /> Upcoming Events
          </button>
          {upcomingEvents.slice(0, 3).map((ev) => (
            <button
              type="button"
              key={ev.id}
              className="sidebar-event"
              data-event-id={ev.id}
              onClick={() => onOpenEvents && onOpenEvents()}
            >
              <span className="sidebar-event-name">{ev.name}</span>
              <span className="sidebar-event-time">
                {ev.status === 'ACTIVE'
                  ? 'Live now'
                  : new Date(ev.scheduledStartTime).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <div
        className="channels-scroll"
        tabIndex={0}
        ref={scrollRef}
        onDragOver={(e) => {
          if (dragRef.current || drag) onDragOverScroll(e);
        }}
      >
        {pinnedList.length ? (
          <div className="pinned-section">
            <div className="pinned-heading">Pinned Channels</div>
            {pinnedList.map((c) => renderPinnedChannel(c))}
          </div>
        ) : null}
        {categories.map((cat) => {
          const isCollapsed = !!collapsed[cat.id];
          const children = nonCats.filter((c) => c.parentId === cat.id).sort(byPos);
          return (
            <React.Fragment key={cat.id}>
              <div
                className={`category category-group ${
                  drag && drag.kind === 'category' && String(drag.id) === String(cat.id) ? 'drag-active' : ''
                } ${
                  dragOverState && dragOverState.key === `cat:${cat.id}`
                    ? `drop-${dragOverState.placement}`
                    : ''
                }`}
                onContextMenu={(e) => onChannelContextMenu && onChannelContextMenu(cat, e)}
                draggable={canManageChannels}
                onDragStart={(e) => {
                  dragRef.current = { kind: 'category', id: cat.id };
                  setDrag({ kind: 'category', id: cat.id });
                  try {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', cat.id);
                    e.dataTransfer.setDragImage(e.currentTarget, 12, 12);
                  } catch {
                    /* ignore */
                  }
                }}
                onDragOver={(e) => {
                  const d = dragRef.current || drag;
                  if (!d) return;
                  if (d.kind === 'category' && String(d.id) === String(cat.id)) return;
                  e.preventDefault();
                  try {
                    e.dataTransfer.dropEffect = 'move';
                  } catch {
                    /* ignore */
                  }
                  setDragOver(`cat:${cat.id}`, dropPlacement(e, e.currentTarget));
                  onDragOverScroll(e);
                }}
                onDragLeave={(e) => {
                  const to = e.relatedTarget;
                  if (to && e.currentTarget && e.currentTarget.contains(to)) return;
                  setDragOverState((prev) => (prev && prev.key === `cat:${cat.id}` ? null : prev));
                }}
                onDrop={(e) => {
                  const placement = dropPlacement(e, e.currentTarget);
                  const after = placement === 'after' && (collapsed[cat.id] ? false : true);
                  onDropCategory(e, cat, after);
                }}
              >
                <button
                  className="category-name"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleCollapsed(cat.id)}
                >
                  <ChevronIcon size={12} className={isCollapsed ? 'collapsed' : ''} /> {cat.name}
                </button>
                <button
                  className="category-add"
                  aria-label={`Create channel in ${cat.name}`}
                  title="Create Channel"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCreateChannel && onCreateChannel(cat.id);
                  }}
                >
                  <PlusIcon size={16} />
                </button>
              </div>
              {!isCollapsed ? children.map((c) => renderChannel(c)) : null}
            </React.Fragment>
          );
        })}

        {!categories.length ? (
          <div className="category">
            <span className="category-name">
              <ChevronIcon size={12} /> Text Channels
            </span>
            <button
              className="category-add"
              aria-label="Create channel"
              title="Create Channel"
              onClick={(e) => {
                e.stopPropagation();
                onCreateChannel && onCreateChannel(null);
              }}
            >
              <PlusIcon size={16} />
            </button>
          </div>
        ) : null}
        {uncategorized.filter((c) => c.type !== 2 && c.type !== 13).map((c) => renderChannel(c))}
        {uncategorized.filter((c) => c.type === 2 || c.type === 13).length ? (
          <>
            <div className="category category-voice">
              <span className="category-name">
                <ChevronIcon size={12} /> Voice Channels
              </span>
              <button
                className="category-add"
                aria-label="Create voice channel"
                title="Create Voice Channel"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onCreateVoiceChannel) onCreateVoiceChannel(null);
                  else if (onCreateChannel) onCreateChannel(null);
                }}
              >
                <PlusIcon size={16} />
              </button>
            </div>
            {uncategorized.filter((c) => c.type === 2 || c.type === 13).map((c) => renderChannel(c))}
          </>
        ) : null}
        <div
          className={`channels-drop-end ${drag && drag.kind === 'channel' ? 'active' : ''}`}
          onDragOver={(e) => {
            const d = dragRef.current || drag;
            if (!d || d.kind !== 'channel') return;
            e.preventDefault();
            setDragOver('end', 'after');
            onDragOverScroll(e);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const d = dragRef.current || drag;
            clearDragState();
            if (!d || d.kind !== 'channel') return;
            const order = buildOrder();
            const idx = order.findIndex((c) => c.id === d.id);
            if (idx < 0) return;
            const [moved] = order.splice(idx, 1);
            moved.parentId = null;
            order.push(moved);
            submitOrder(order);
          }}
        />
        <div className="channels-spacer" />
      </div>

      {voiceSnap && (voiceSnap.joined || voiceSnap.connectionStatus === 'reconnecting') ? (
        <VoiceConnectedPanel client={voice} channel={voiceChannel} className="sidebar-voice-panel" />
      ) : null}

      <UserPanel
        user={user}
        voice={voice}
        voiceSnap={voiceSnap}
        onUserMenu={onUserMenu}
        onUserStatusMenu={onUserStatusMenu}
        onUserContextMenu={onVoiceUserContextMenu ? (e) => onVoiceUserContextMenu({ userId: user.id, self: true }, e) : undefined}
      />
      <div
        className="sidebar-resizer"
        data-testid="sidebar-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize channel sidebar"
        onMouseDown={startSidebarResize}
      />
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

function formatBytes(n) {
  const size = Number(n) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function detectEmbeds(content, hasAttachments) {
  const text = String(content || '');
  const embeds = [];
  if (!hasAttachments) {
    const imgRe = /https?:\/\/[^\s<>"']+?\.(?:png|jpe?g|gif|webp|avif)(?:\?[^\s<>"']*)?/gi;
    let m;
    while ((m = imgRe.exec(text))) embeds.push({ type: 'image', url: m[0] });
  }
  const ytRe = /https?:\/\/(?:www\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,20})/i;
  const yt = ytRe.exec(text);
  if (yt) embeds.push({ type: 'youtube', id: yt[1], url: yt[0] });
  return embeds;
}

function FileAttachmentCard({ url, name, size, contentType }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(null);
  const [error, setError] = useState('');
  const isText = /\.(md|markdown|txt)$/i.test(name) || /^text\//i.test(contentType || '');
  async function toggle() {
    if (!open && text == null) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('preview failed');
        setText(await res.text());
      } catch {
        setError('Could not preview this file.');
      }
    }
    setOpen((v) => !v);
  }
  return (
    <div className="msg-file-wrap">
      <div className="msg-file">
        <a className="msg-file-link" href={url} target="_blank" rel="noreferrer noopener">
          <span className="msg-file-icon" aria-hidden="true">📎</span>
          <span className="msg-file-meta">
            <span className="msg-file-name">{name}</span>
            {size ? <span className="msg-file-size">{formatBytes(size)}</span> : null}
          </span>
        </a>
        {isText ? (
          <button type="button" className="msg-file-preview-btn" onClick={toggle}>
            {open ? 'Hide preview' : 'Preview'}
          </button>
        ) : null}
      </div>
      {open ? (
        error ? (
          <div className="msg-file-preview error">{error}</div>
        ) : (
          <pre className="msg-file-preview">{String(text || '').slice(0, 4000)}</pre>
        )
      ) : null}
    </div>
  );
}

function EmbedImage({ sources, alt, onFail }) {
  const [idx, setIdx] = useState(0);
  const [dead, setDead] = useState(false);
  const key = (sources || []).join('|');
  useEffect(() => {
    setIdx(0);
    setDead(false);
  }, [key]);
  if (dead || !sources || !sources.length) return null;
  const src = sources[Math.min(idx, sources.length - 1)];
  return (
    <img
      src={src}
      alt={alt || ''}
      loading="lazy"
      draggable="false"
      onError={() => {
        if (idx + 1 < sources.length) setIdx(idx + 1);
        else {
          setDead(true);
          onFail && onFail();
        }
      }}
    />
  );
}

function EmbedVideo({ sources, onFail }) {
  const [idx, setIdx] = useState(0);
  const [dead, setDead] = useState(false);
  const key = (sources || []).join('|');
  useEffect(() => {
    setIdx(0);
    setDead(false);
  }, [key]);
  if (dead || !sources || !sources.length) return null;
  const src = sources[Math.min(idx, sources.length - 1)];
  return (
    <video
      className="msg-video"
      src={src}
      controls
      preload="metadata"
      onError={() => {
        if (idx + 1 < sources.length) setIdx(idx + 1);
        else {
          setDead(true);
          onFail && onFail();
        }
      }}
    />
  );
}

function MessageAttachments({
  message,
  onOpenImage,
  singleEmbed = null,
  singleEmbedFailed = false,
  onSingleEmbedFail,
}) {
  const [revealed, setRevealed] = useState({});
  const spoilerFlags = (message.attachments || []).map((a) => (a && a.spoiler ? '1' : '0')).join(',');
  const prevSpoilerFlags = useRef(spoilerFlags);
  useEffect(() => {
    const prev = prevSpoilerFlags.current.split(',');
    prevSpoilerFlags.current = spoilerFlags;
    const next = spoilerFlags.split(',');
    setRevealed((prevRevealed) => {
      let changed = false;
      const copy = { ...prevRevealed };
      next.forEach((flag, i) => {
        if (flag === '1' && prev[i] === '0' && copy[i]) {
          delete copy[i];
          changed = true;
        }
      });
      return changed ? copy : prevRevealed;
    });
  }, [spoilerFlags]);
  const voice = message.voiceMessage || message.voice_message || null;
  const allAttachments = (message.attachments || []).map((a) =>
    typeof a === 'string' ? { url: a, filename: String(a).split('/').pop(), contentType: '' } : a
  );
  // Voice messages render their audio attachment as the waveform bubble instead
  // of a second generic audio player.
  let voiceAttachment = null;
  let attachments = allAttachments;
  if (voice) {
    voiceAttachment =
      allAttachments.find((a) => String(a.contentType || a.content_type || '').startsWith('audio/')) ||
      allAttachments[0] ||
      null;
    if (voiceAttachment) attachments = allAttachments.filter((a) => a !== voiceAttachment);
  }
  const voiceSrc = voiceAttachment ? mediaUrl(voiceAttachment.url) : voice && voice.localUrl ? voice.localUrl : null;
  let embeds;
  if (singleEmbedFailed) {
    // The single-URL embed failed: MessageRow falls back to the normal link.
    embeds = [];
  } else if (singleEmbed) {
    const sources = embedSources(singleEmbed.url, {
      kind: singleEmbed.kind,
      proxy: singleEmbed.proxy,
    });
    embeds = [
      {
        type: singleEmbed.kind,
        url: singleEmbed.url,
        displayUrl: sources[0],
        sources,
        single: true,
      },
    ];
  } else {
    embeds = detectEmbeds(message.content, attachments.length > 0);
  }
  if (!attachments.length && !embeds.length && !voice) return null;
  const imageAttachments = attachments.filter((a) => {
    const ct = a.contentType || a.content_type || '';
    const url = mediaUrl(a.url);
    return ct.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(url);
  });
  const galleryClass = imageAttachments.length >= 2 ? ` msg-gallery gallery-${Math.min(4, imageAttachments.length)}` : '';
  return (
    <div className="msg-extras">
      {voice ? (
        <VoiceMessageBubble
          voiceMessage={{ ...voice, ...(voice.localUrl && !voiceAttachment ? {} : {}) }}
          src={voiceSrc || voice.localUrl || ''}
          authorName={(message.author && (message.author.displayName || message.author.username)) || ''}
        />
      ) : null}
      {attachments.length ? (
        <div className={`msg-attachments${galleryClass}`}>
          {attachments.map((a, i) => {
            const url = mediaUrl(a.url);
            const ct = a.contentType || a.content_type || '';
            const name = a.filename || 'attachment';
            if (ct.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(url)) {
              const spoiler = !!a.spoiler && !revealed[i];
              return (
                <button
                  type="button"
                  key={i}
                  className={`msg-image-btn ${spoiler ? 'spoiler' : ''}`}
                  data-testid="attachment-image"
                  data-spoiler={a.spoiler ? '1' : '0'}
                  title={a.altText || (spoiler ? 'Spoiler image — click to reveal' : name)}
                  onClick={() => {
                    if (spoiler) {
                      setRevealed((prev) => ({ ...prev, [i]: true }));
                      return;
                    }
                    onOpenImage(url, a.altText || name, !!a.spoiler);
                  }}
                >
                  <img src={url} alt={a.altText || (spoiler ? 'Spoiler image' : name)} loading="lazy" draggable="false" />
                  {spoiler ? <span className="attachment-spoiler-cover">SPOILER</span> : null}
                </button>
              );
            }
            const coverSpoiler = !!a.spoiler && !revealed[i];
            const reveal = () => setRevealed((prev) => ({ ...prev, [i]: true }));
            if (ct.startsWith('video/')) {
              if (coverSpoiler) {
                return (
                  <button
                    type="button"
                    key={i}
                    className="spoiler-cover-btn msg-video-spoiler"
                    data-testid="attachment-spoiler-cover"
                    data-kind="video"
                    title="Spoiler video — click to reveal"
                    aria-label={`Spoiler video ${name} — click to reveal`}
                    onClick={reveal}
                  >
                    <span className="attachment-spoiler-cover">SPOILER</span>
                  </button>
                );
              }
              return <video key={i} className="msg-video" src={url} controls preload="metadata" />;
            }
            if (ct.startsWith('audio/')) {
              if (coverSpoiler) {
                return (
                  <button
                    type="button"
                    key={i}
                    className="spoiler-cover-btn msg-audio-spoiler"
                    data-testid="attachment-spoiler-cover"
                    data-kind="audio"
                    title="Spoiler audio — click to reveal"
                    aria-label={`Spoiler audio ${name} — click to reveal`}
                    onClick={reveal}
                  >
                    <VolumeIcon size={18} />
                    <span className="spoiler-cover-name">{name}</span>
                    <span className="attachment-spoiler-cover">SPOILER</span>
                  </button>
                );
              }
              return <audio key={i} className="msg-audio" src={url} controls preload="metadata" />;
            }
            if (coverSpoiler) {
              return (
                <button
                  type="button"
                  key={i}
                  className="spoiler-cover-btn msg-file-spoiler"
                  data-testid="attachment-spoiler-cover"
                  data-kind="file"
                  title="Spoiler file — click to reveal"
                  aria-label={`Spoiler file ${name} — click to reveal`}
                  onClick={reveal}
                >
                  <FileIcon size={22} />
                  <span className="spoiler-cover-name">{name}</span>
                  <span className="attachment-spoiler-cover">SPOILER</span>
                </button>
              );
            }
            return (
              <FileAttachmentCard key={i} url={url} name={name} size={a.size} contentType={ct} />
            );
          })}
        </div>
      ) : null}
      {embeds.length ? (
        <div className="msg-embeds">
          {embeds.map((emb, i) =>
            emb.type === 'image' ? (
              <button
                type="button"
                key={i}
                className="msg-image-btn embed"
                aria-label="Open image"
                title="Open image"
                onClick={() => onOpenImage(emb.displayUrl || emb.url, 'embed')}
              >
                <EmbedImage
                  sources={emb.sources || [emb.url]}
                  alt=""
                  onFail={emb.single ? onSingleEmbedFail : undefined}
                />
              </button>
            ) : emb.type === 'video' ? (
              <EmbedVideo
                key={i}
                sources={emb.sources || [emb.url]}
                onFail={emb.single ? onSingleEmbedFail : undefined}
              />
            ) : (
              <a key={i} className="msg-embed-card" href={emb.url} target="_blank" rel="noreferrer noopener">
                <img
                  className="msg-embed-thumb"
                  src={`https://img.youtube.com/vi/${emb.id}/hqdefault.jpg`}
                  alt=""
                  loading="lazy"
                />
                <span className="msg-embed-body">
                  <span className="msg-embed-provider">YouTube</span>
                  <span className="msg-embed-title">Watch on YouTube</span>
                  <span className="msg-embed-url">{emb.url}</span>
                </span>
              </a>
            )
          )}
        </div>
      ) : null}
    </div>
  );
}

function MessageEmbeds({ embeds }) {
  if (!Array.isArray(embeds) || !embeds.length) return null;
  return (
    <div className="msg-bot-embeds">
      {embeds.slice(0, 10).map((e, i) => {
        if (!e || typeof e !== 'object') return null;
        const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : null);
        const color = typeof e.color === 'number' ? `#${(e.color & 0xffffff).toString(16).padStart(6, '0')}` : null;
        return (
          <div className="bot-embed" key={i} style={color ? { borderLeftColor: color } : undefined}>
            {e.author?.name ? <div className="bot-embed-author">{e.author.name}</div> : null}
            {e.title ? (
              safeUrl(e.url) ? (
                <a className="bot-embed-title" href={safeUrl(e.url)} target="_blank" rel="noreferrer noopener">
                  {e.title}
                </a>
              ) : (
                <div className="bot-embed-title">{e.title}</div>
              )
            ) : null}
            {e.description ? <div className="bot-embed-desc">{e.description}</div> : null}
            {Array.isArray(e.fields) && e.fields.length ? (
              <div className="bot-embed-fields">
                {e.fields.map((f, j) => (
                  <div className="bot-embed-field" key={j}>
                    <strong>{f.name}</strong>
                    <span>{f.value}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {safeUrl(e.image?.url) ? <img className="bot-embed-image" src={safeUrl(e.image.url)} alt="" loading="lazy" /> : null}
            {e.footer?.text ? <div className="bot-embed-footer">{e.footer.text}</div> : null}
          </div>
        );
      })}
    </div>
  );
}

function LinkPreviewCards({ content, ctx }) {
  const text = String(content || '');
  const codes = [...new Set([...text.matchAll(/\/invite\/([A-Za-z0-9_-]{2,})/g)].map((m) => m[1]))].slice(0, 2);
  const channelLinks = [];
  const seen = new Set();
  for (const m of text.matchAll(/\/channels\/(\d+)\/(\d+)/g)) {
    const key = `${m[1]}/${m[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    channelLinks.push({ guildId: m[1], channelId: m[2], key });
  }
  const [invites, setInvites] = useState({});
  const codesKey = codes.join(',');
  useEffect(() => {
    if (!codes.length) return undefined;
    let alive = true;
    for (const code of codes) {
      fetchInvite(code)
        .then((inv) => {
          if (alive && inv) setInvites((prev) => (prev[code] ? prev : { ...prev, [code]: inv }));
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codesKey]);
  const vcLinks = channelLinks
    .map((l) => ({ ...l, channel: ctx && ctx.channelsById ? ctx.channelsById[l.channelId] : null }))
    .filter((l) => l.channel && (l.channel.type === 2 || l.channel.type === 13))
    .slice(0, 2);
  if (!codes.length && !vcLinks.length) return null;
  return (
    <div className="link-previews">
      {codes.map((code) => {
        const inv = invites[code];
        return (
          <a
            key={code}
            className="link-preview-card invite-card"
            href={`/invite/${code}`}
            data-testid="invite-preview-card"
          >
            <span className="link-preview-icon">
              <ParallaxMark size={28} />
            </span>
            <span className="link-preview-body">
              <span className="link-preview-kicker">Server invite</span>
              <span className="link-preview-title">{inv?.guild?.name || `Invite ${code}`}</span>
              <span className="link-preview-sub">
                {inv ? `${inv.channel ? `#${inv.channel.name} · ` : ''}Click to view and join` : 'Loading invite…'}
              </span>
            </span>
          </a>
        );
      })}
      {vcLinks.map((l) => (
        <a
          key={l.key}
          className="link-preview-card vc-card"
          href={`/channels/${l.guildId}/${l.channelId}`}
          data-testid="vc-preview-card"
        >
          <span className="link-preview-icon">
            <VolumeIcon size={24} />
          </span>
          <span className="link-preview-body">
            <span className="link-preview-kicker">
              {l.channel.type === 13 ? 'Stage channel' : 'Voice channel'}
            </span>
            <span className="link-preview-title">{l.channel.name}</span>
            <span className="link-preview-sub">
              {(() => {
                const vs = (ctx && ctx.voiceStates) || {};
                const n = Object.values(vs).filter((s) => s && s.channelId && String(s.channelId) === String(l.channelId)).length;
                return n ? `${n} in voice · ` : '';
              })()}
              Open channel to join — no auto-join
            </span>
          </span>
        </a>
      ))}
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
  ctx,
  compact,
  highlighted,
  mentioned,
  blocked,
  revealed,
  reactionPop,
  onReveal,
  onEditStart,
  onEditChange,
  onEditSave,
  onEditCancel,
  onDelete,
  onOpenImage,
  onOpenMenu,
  onQuickReact,
  onReply,
  onToggleReaction,
  onTogglePin,
  onJump,
  pollUserId,
  onPollVote,
  onPollRetract,
  onPollClose,
  onRetry,
  onRemoveLocal,
  threads,
  onOpenThread,
}) {
  const author = message.author || { id: '?', username: 'Unknown', displayName: 'Unknown' };
  const name = author.displayName || author.username;
  const authorRoleIds = ctx && ctx.memberRolesByUser ? ctx.memberRolesByUser[author.id] : null;
  const authorGuildRoles = ctx && ctx.guildRoles ? ctx.guildRoles : [];
  const authorRole = authorRoleIds ? topRoleForMember(authorRoleIds, authorGuildRoles, ctx && ctx.guildId) : null;
  const authorRoleStyle = roleTextStyle(authorRole);
  const authorRoleIcon = authorRoleIds
    ? topRoleForMemberIcon(authorRoleIds, authorGuildRoles, ctx && ctx.guildId)
    : null;
  const hasContent = message.content != null && message.content !== '';
  const singleEmbed = useMemo(() => singleMediaEmbed(message.content), [message.content]);
  const [singleEmbedFailed, setSingleEmbedFailed] = useState(false);
  useEffect(() => {
    setSingleEmbedFailed(false);
  }, [message.content]);
  const attachmentCount = Array.isArray(message.attachments) ? message.attachments.length : 0;
  const hasVoice = !!(message.voiceMessage || message.voice_message);
  const showSingleEmbed =
    !!singleEmbed && !singleEmbedFailed && attachmentCount === 0 && !hasVoice;
  const hideRawLink = showSingleEmbed;
  const rowRef = useRef(null);
  const lastTapRef = useRef(0);
  const lp = useLongPress(({ clientX, clientY }) => {
    onOpenMenu &&
      onOpenMenu(message, {
        clientX,
        clientY,
        currentTarget: rowRef.current,
        preventDefault() {},
        stopPropagation() {},
      });
  });

  if (message.type === 1 || message.system) {
    const sys = message.system || {};
    const kind = String(sys.kind || '');
    let icon = <MembersIcon size={14} />;
    if (kind === 'pin' || kind === 'unpin') icon = <PinIcon size={14} />;
    else if (kind === 'thread_created' || kind === 'thread_reply') icon = <ThreadIcon size={14} />;
    else if (kind === 'channel_create' || kind === 'channel_update' || kind === 'channel_delete') icon = <HashIcon size={14} />;
    else if (kind === 'call_started') icon = <PhoneIcon size={14} />;
    else if (kind === 'ownership_transfer') icon = <CrownIcon size={14} />;
    else if (kind === 'group_update') icon = <GearIcon size={14} />;
    else if (kind === 'member_ban') icon = <DoorIcon size={14} />;
    if (kind === 'thread_created') {
      const target = (threads || []).find((t) => t && t.id === sys.threadId);
      const threadName = sys.name || (target && target.name) || 'thread';
      const meta = (target && target.threadMetadata) || {};
      const msgCount = meta.messageCount != null ? meta.messageCount : sys.messageCount || 0;
      const stamp = meta.lastActivityAt || message.createdAt;
      const ago = (() => {
        const diff = Math.max(0, Date.now() - Number(stamp));
        if (diff < 60000) return 'just now';
        const mins = Math.floor(diff / 60000);
        if (mins < 60) return `${mins}m ago`;
        const hours = Math.floor(mins / 60);
        if (hours < 24) return `${hours}h ago`;
        return `${Math.floor(hours / 24)}d ago`;
      })();
      return (
        <div
          className={`msg-system msg-thread-started ${showDay ? 'msg-after-day' : ''}`}
          data-message-id={message.id}
          data-system-kind="thread_created"
        >
          {showDay ? (
            <div className="day-divider" role="separator">
              <span className="day-line" />
              <span className="day-label">{formatDay(message.createdAt)}</span>
              <span className="day-line" />
            </div>
          ) : null}
          <div className="thread-started-row">
            <span className="msg-system-icon thread-started-icon" aria-hidden="true">
              <ThreadIcon size={16} />
            </span>
            <div className="thread-started-body">
              <div className="thread-started-line">
                <strong>{author.displayName || author.username}</strong> started a thread:{' '}
                <button
                  type="button"
                  className="thread-started-link"
                  onClick={() => target && onOpenThread && onOpenThread(target)}
                >
                  {threadName}
                </button>
                .{' '}
                <button type="button" className="thread-started-all" onClick={() => onOpenThread && onOpenThread(null)}>
                  See all threads
                </button>
                .{' '}
                <span className="msg-system-time">{formatTime(message.createdAt)}</span>
              </div>
              <button
                type="button"
                className="thread-started-card"
                onClick={() => target && onOpenThread && onOpenThread(target)}
              >
                <span className="thread-started-card-head">
                  <span className="thread-started-card-name">{threadName}</span>
                  <span className="thread-started-card-count">
                    {msgCount} Message{msgCount === 1 ? '' : 's'} ›
                  </span>
                </span>
                <span className="thread-started-card-preview">
                  <Avatar user={author} size={20} />
                  <span className="thread-started-card-author">
                    {author.displayName || author.username}
                  </span>
                  <span className="thread-started-card-snippet">{message.content || ''}</span>
                  <span className="thread-started-card-ago">{ago}</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    const label =
      message.content ||
      (kind ? kind.replace(/_/g, ' ') : 'System message');
    return (
      <div
        className={`msg-system ${showDay ? 'msg-after-day' : ''}`}
        data-message-id={message.id}
        data-system-kind={kind || 'unknown'}
      >
        {showDay ? (
          <div className="day-divider" role="separator">
            <span className="day-line" />
            <span className="day-label">{formatDay(message.createdAt)}</span>
            <span className="day-line" />
          </div>
        ) : null}
        <div className="msg-system-inner">
          <span className="msg-system-icon" aria-hidden="true">
            {icon}
          </span>
          <span className="msg-system-text">{label}</span>
          <span className="msg-system-time" title={formatFull(message.createdAt)}>
            {formatTime(message.createdAt)}
          </span>
          {kind === 'pin' && sys.messageId ? (
            <button type="button" className="msg-system-jump" onClick={() => onJump && onJump(sys.messageId)}>
              Jump
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (blocked && !revealed) {
    return (
      <div
        className={`msg msg-blocked ${newGroup ? 'msg-group-start' : ''} ${showDay ? 'msg-after-day' : ''} ${
          compact ? 'msg-compact' : ''
        }`}
        data-message-id={message.id}
        data-blocked="1"
      >
        {showDay ? (
          <div className="day-divider" role="separator">
            <span className="day-line" />
            <span className="day-label">{formatDay(message.createdAt)}</span>
            <span className="day-line" />
          </div>
        ) : null}
        <div className="msg-inner">
          <div className="msg-avatar-gap" aria-hidden="true" />
          <div className="msg-body">
            <button type="button" className="blocked-msg-btn" onClick={() => onReveal && onReveal(message.id)}>
              Blocked message — click to reveal
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={rowRef}
      className={`msg ${newGroup ? 'msg-group-start' : ''} ${showDay ? 'msg-after-day' : ''} ${
        compact ? 'msg-compact' : ''
      } ${highlighted ? 'msg-highlighted' : ''} ${mentioned ? 'msg-mentioned' : ''} ${
        message.pending ? 'msg-pending' : ''
      } ${message.failed ? 'msg-failed' : ''}`}
      data-message-id={message.id}
      data-pending={message.pending ? '1' : '0'}
      data-failed={message.failed ? '1' : '0'}
      data-pinned={message.pinned ? '1' : '0'}
      {...lp}
      onContextMenu={(e) => {
        if (!onOpenMenu) return;
        e.preventDefault();
        e.stopPropagation();
        onOpenMenu(message, e);
      }}
      onTouchEnd={(e) => {
        if (e.touches && e.touches.length) return;
        const now = Date.now();
        if (now - lastTapRef.current < 320) {
          lastTapRef.current = 0;
          if (onToggleReaction && !editing) onToggleReaction(message, '👍');
        } else {
          lastTapRef.current = now;
        }
      }}
    >
      {showDay ? (
        <div className="day-divider" role="separator">
          <span className="day-line" />
          <span className="day-label">{formatDay(message.createdAt)}</span>
          <span className="day-line" />
        </div>
      ) : null}
      <div className="msg-inner">
        {compact ? (
          <span className="compact-time" aria-hidden="true">
            {newGroup ? formatTime(message.createdAt) : ''}
          </span>
        ) : newGroup ? (
          <Avatar user={author} size={40} />
        ) : (
          <div className="msg-avatar-gap" aria-hidden="true" />
        )}
        <div className="msg-body">
          {newGroup && !compact ? (
            <div className="msg-head">
              <span
                className={`msg-author ${nameCosmeticClass(author)} ${authorRoleStyle.className}`}
                style={authorRoleStyle.style || undefined}
              >
                {authorRoleIcon ? <RoleIcon role={authorRoleIcon} size={14} /> : null}
                {name}
              </span>
              <span className="msg-time" title={formatFull(message.createdAt)}>
                {formatTime(message.createdAt)}
              </span>
            </div>
          ) : null}
          {message.replyTo && message.replyTo.author ? (
            <button type="button" className="msg-reply" onClick={() => onJump && onJump(message.replyTo.id)}>
              <span className="msg-reply-bar" />
              <ReplyIcon size={14} />
              <span className="msg-reply-name">
                @{message.replyTo.author.displayName || message.replyTo.author.username}
              </span>
              <span className="msg-reply-snippet">
                {String(message.replyTo.content || '').replace(/\s+/g, ' ').slice(0, 90)}
              </span>
            </button>
          ) : null}
          {message.forwardedFrom && !editing ? (
            <div className={`msg-forwarded ${message.forwardedFrom.crossposted ? 'crossposted' : ''}`}>
              {message.forwardedFrom.crossposted ? (
                <span className="crossposted-badge">Crossposted</span>
              ) : (
                <>
                  Forwarded from{' '}
                  {message.forwardedFrom.author
                    ? message.forwardedFrom.author.displayName || message.forwardedFrom.author.username
                    : 'another channel'}
                </>
              )}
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
                {compact && newGroup ? (
                  <span className="compact-prefix">
                    <span
                      className={`msg-author ${nameCosmeticClass(author)} ${authorRoleStyle.className}`}
                      style={authorRoleStyle.style || undefined}
                    >
                      {authorRoleIcon ? <RoleIcon role={authorRoleIcon} size={12} /> : null}
                      {name}
                    </span>
                    <span className="msg-time" title={formatFull(message.createdAt)}>
                      {formatTime(message.createdAt)}
                    </span>
                  </span>
                ) : null}
                {hasContent && !hideRawLink ? <Markdown content={message.content} ctx={ctx} /> : null}
                {message.editedAt ? (
                  <span className="edited-tag" title={formatFull(message.editedAt)}>
                    (edited)
                  </span>
                ) : null}
                {message.pinned ? (
                  <span className="pinned-tag" title="Pinned message">
                    <PinIcon size={12} />
                  </span>
                ) : null}
                {message.readReceipt && message.readReceipt !== 'sent' ? (
                  <span
                    className={`msg-receipt ${message.readReceipt === 'read' ? 'read' : 'partial'}`}
                    title={message.readReceipt === 'read' ? 'Read' : 'Delivered'}
                    aria-label={message.readReceipt === 'read' ? 'Read' : 'Delivered'}
                    data-testid="msg-read-receipt"
                  >
                    <svg width="16" height="11" viewBox="0 0 16 11" fill="none" aria-hidden="true">
                      <path d="M1 6l3.2 3.2L10 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M6 9.2L10.8 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                  </span>
                ) : null}
              </div>
              <MessageAttachments
                message={message}
                onOpenImage={onOpenImage}
                singleEmbed={showSingleEmbed ? singleEmbed : null}
                singleEmbedFailed={singleEmbedFailed}
                onSingleEmbedFail={() => setSingleEmbedFailed(true)}
              />
              <MessageEmbeds embeds={message.embeds} />
              <MessageComponents message={message} components={message.components} ctx={ctx} />
              <LinkPreviewCards content={message.content} ctx={ctx} />
              {showSingleEmbed ? null : (
                <LinkPreviewCard content={message.content} messageId={message.id} />
              )}
              {message.pending || message.failed || message.queued ? (
                <div
                  className={`msg-send-state ${message.failed ? 'failed' : message.queued ? 'queued' : 'pending'}`}
                  data-testid="msg-send-state"
                  data-queued={message.queued ? '1' : '0'}
                >
                  {message.queued ? (
                    <>
                      <span className="msg-pending-text">Queued — sends when you reconnect</span>
                      <button
                        type="button"
                        className="msg-delete-local-btn"
                        data-testid="msg-delete-local"
                        onClick={() => onRemoveLocal && onRemoveLocal(message.id)}
                      >
                        Delete
                      </button>
                    </>
                  ) : message.failed ? (
                    <>
                      <span className="msg-failed-text">Failed to send{message.error ? ` — ${message.error}` : ''}</span>
                      <button
                        type="button"
                        className="msg-retry-btn"
                        data-testid="msg-retry"
                        onClick={() => onRetry && onRetry(message)}
                      >
                        Retry
                      </button>
                      <button
                        type="button"
                        className="msg-delete-local-btn"
                        data-testid="msg-delete-local"
                        onClick={() => onRemoveLocal && onRemoveLocal(message.id)}
                      >
                        Delete
                      </button>
                    </>
                  ) : (
                    <span className="msg-pending-text">Sending…</span>
                  )}
                </div>
              ) : null}
              {message.tts ? (
                <button
                  type="button"
                  className="msg-tts-btn"
                  data-testid="tts-play"
                  title="Play message aloud"
                  onClick={() => {
                    try {
                      if (typeof window === 'undefined' || !window.speechSynthesis) return;
                      window.speechSynthesis.cancel();
                      const utter = new SpeechSynthesisUtterance(
                        String(message.content || '').replace(/<[^>]+>/g, ' ')
                      );
                      utter.rate = 1;
                      window.speechSynthesis.speak(utter);
                    } catch {
                      /* speech synthesis unavailable */
                    }
                  }}
                >
                  <VolumeIcon size={14} /> Play TTS
                </button>
              ) : null}
              {message.sticker ? (
                <div className="msg-sticker-wrap">
                  <img
                    className="msg-sticker"
                    src={mediaUrl(message.sticker.url)}
                    alt={message.sticker.name || 'Sticker'}
                    title={message.sticker.name || 'Sticker'}
                    draggable="false"
                    loading="lazy"
                  />
                </div>
              ) : null}
              {message.poll ? (
                <PollCard
                  poll={message.poll}
                  userId={pollUserId}
                  onVote={(ids) => onPollVote && onPollVote(message, ids)}
                  onRetract={() => onPollRetract && onPollRetract(message)}
                  onClosePoll={(p) => onPollClose && onPollClose(message, p)}
                />
              ) : null}
            </>
          )}
          {!editing && message.reactions && message.reactions.length ? (
            <div className="msg-reactions">
              {message.reactions.map((r) => {
                const key = String(r.emoji || '');
                const names = (r.users || [])
                  .map((id) => {
                    const u = ctx && ctx.usersById && ctx.usersById[id];
                    return u ? u.displayName || u.username : null;
                  })
                  .filter(Boolean);
                let emojiEl = r.emoji;
                if (key.startsWith(':') && key.endsWith(':')) {
                  const ce = ctx && ctx.customEmoji && ctx.customEmoji[key.slice(1, -1)];
                  emojiEl =
                    ce && ce.url ? (
                      <img className="emoji-custom-img reaction-custom-img" src={mediaUrl(ce.url)} alt={key} draggable="false" />
                    ) : (
                      <span className="reaction-missing-emoji" title="That emoji is no longer available">
                        ?
                      </span>
                    );
                }
                const popping = !!(reactionPop && reactionPop.emoji === r.emoji);
                const titleNames = names.length ? names.join(', ') : `${r.count} reaction${r.count === 1 ? '' : 's'}`;
                return (
                  <button
                    key={r.emoji}
                    type="button"
                    className={`reaction ${r.me ? 'me' : ''} ${popping ? 'pop' : ''}`}
                    title={titleNames}
                    onClick={() => onToggleReaction && onToggleReaction(message, r.emoji)}
                  >
                    <span className="reaction-emoji">{emojiEl}</span>
                    <span className="reaction-count">{r.count}</span>
                    {names.length ? <span className="reaction-tooltip">{names.join(', ')}</span> : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
        {!editing ? (
          <div className="msg-actions">
            <button
              aria-label="Add Reaction"
              title="Add Reaction"
              onClick={(e) => {
                e.stopPropagation();
                if (onQuickReact) onQuickReact(message, rowRef.current);
              }}
            >
              <SmileIcon size={18} />
            </button>
            <button
              aria-label="Reply"
              title="Reply"
              onClick={(e) => {
                e.stopPropagation();
                if (onReply) onReply(message);
              }}
            >
              <ReplyIcon size={18} />
            </button>
            {onTogglePin ? (
              <button
                aria-label={message.pinned ? 'Unpin Message' : 'Pin Message'}
                title={message.pinned ? 'Unpin Message' : 'Pin Message'}
                data-testid="msg-hover-pin"
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePin(message);
                }}
              >
                <PinIcon size={18} />
              </button>
            ) : null}
            <button aria-label="More" title="More" onClick={(e) => onOpenMenu(message, e)}>
              <MoreIcon size={18} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// Splits the composer draft into plain and mention tokens so the mirror layer
// can highlight @mentions as they are typed.
function buildDraftHighlightParts(draft, members, roles, guild) {
  if (!draft) return [];
  const tokens = new Set(['@everyone', '@here']);
  for (const m of members || []) {
    if (m && m.user && m.user.username) tokens.add(`@${m.user.username}`);
  }
  for (const r of roles || []) {
    if (r && r.name && !(guild && r.id === guild.id)) tokens.add(`@${r.name}`);
  }
  const list = [...tokens]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!list.length) return [{ text: draft, hit: false }];
  let re;
  try {
    re = new RegExp(`(^|\\s)(${list.join('|')})(?=\\s|$|[.,!?])`, 'gi');
  } catch {
    return [{ text: draft, hit: false }];
  }
  const parts = [];
  let last = 0;
  let m;
  while ((m = re.exec(draft))) {
    const tokenStart = m.index + m[1].length;
    if (tokenStart > last) parts.push({ text: draft.slice(last, tokenStart), hit: false });
    const token = m[2];
    parts.push({ text: token, hit: true, kind: /^@(everyone|here)$/i.test(token) ? 'everyone' : 'user' });
    last = tokenStart + token.length;
    if (re.lastIndex === m.index) re.lastIndex += 1;
  }
  if (last < draft.length) parts.push({ text: draft.slice(last), hit: false });
  return parts;
}

function ServerPrivacyModal({ guild, onClose }) {
  const storageKey = `parallax_server_privacy_${guild.id}`;
  const [prefs, setPrefs] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {};
      // Activity-era keys (activity/joining) are retired; drop them from old prefs.
      delete saved.activity;
      delete saved.joining;
      return { dms: true, requests: true, ...saved };
    } catch (err) {
      return { dms: true, requests: true };
    }
  });
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose && onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const set = (patch) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch (err) {
      /* ignore */
    }
  };
  const rows = [
    ['dms', 'Direct Messages', 'Allow DMs from other members in this server'],
    ['requests', 'Message requests', 'Filter messages from server members you may not know. Learn more'],
  ];
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose && onClose()}>
      <div className="modal server-privacy-modal" role="dialog" aria-modal="true" aria-label={`Privacy Settings — ${guild.name}`} data-testid="server-privacy-modal">
        <div className="sp-head">
          <h2>Privacy Settings—{guild.name}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>
        <div className="sp-body">
          {rows.map(([key, label, hint]) => (
            <div className={`sp-row ${key === 'requests' ? 'sp-disabled' : ''}`} key={key}>
              <div className="sp-copy">
                <div className="sp-label">{label}</div>
                <div className="sp-hint">{hint}</div>
              </div>
              <label className="sp-toggle">
                <input
                  type="checkbox"
                  aria-label={label}
                  data-testid={`server-privacy-${key}`}
                  checked={!!prefs[key]}
                  disabled={key === 'requests'}
                  onChange={(e) => set(key, e.target.checked)}
                />
                <span className="sp-switch">
                  <span />
                </span>
              </label>
            </div>
          ))}
          <p className="sp-note">
            Learn about enhanced safety measures in <a href="#community">Community Servers</a> here.
          </p>
          <button type="button" className="sp-done" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

function Chat({
  guild,
  channel,
  channels,
  members,
  roles,
  messages,
  loading,
  user,
  blockedIds,
  customEmojis,
  stickers,
  builtinStickers,
  typingUsers,
  display,
  newDividerId,
  jumpMessageId,
  onSend,
  onEdit,
  onDelete,
  onTyping,
  onInvite,
  onToggleMembers,
  onToggleReaction,
  onTogglePin,
  onOpenPins,
  onStartCall,
  onDmSettings,
  onAddDmMember,
  onOpenSearch,
  onOpenServerTag,
  onOpenThreads,
  voiceStates,
  onOpenEvents,
  onCreateThread,
  threads,
  onOpenThread,
  onForward,
  onPollVote,
  onPollRetract,
  onPollClose,
  onPollCreated,
  onToast,
  onRunCommand,
  onOpenAnnouncement,
  onCrosspost,
  canCrosspost,
  canBypassSlowmode,
  postingDisabled = false,
  onAcceptRules,
  onReportMessage,
  onEditAttachmentMeta,
  onSetAttachmentSpoilers,
  onRetryMessage,
  onRemoveLocal,
  wsStatus,
  mentionRequest,
  onMentionHandled,
  inDmCall = false,
  onLeaveDmCall,
}) {
  const [draft, setDraft] = useState('');
  const mirrorRef = useRef(null);
  const [commands, setCommands] = useState({ builtins: [], application: [] });
  const [installedApps, setInstalledApps] = useState([]);
  const [cmdIndex, setCmdIndex] = useState(0);
  const [replyTarget, setReplyTarget] = useState(null);
  const [reactionPicker, setReactionPicker] = useState(null);
  const [reactionFor, setReactionFor] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [reactionPops, setReactionPops] = useState({});
  // Suppress the hover toolbar while the user is selecting message text.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return undefined;
    const onSel = () => {
      const sel = window.getSelection();
      const text = sel && !sel.isCollapsed && sel.rangeCount ? String(sel) : '';
      root.classList.toggle('has-selection', !!text && root.contains(sel.anchorNode));
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, []);
  const [emojiQuery, setEmojiQuery] = useState(null);
  const [emojiResults, setEmojiResults] = useState([]);
  const [emojiIndex, setEmojiIndex] = useState(0);
  const [lightbox, setLightbox] = useState(null);
  const [menu, setMenu] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [reactionsModal, setReactionsModal] = useState(null);
  const [highlightId, setHighlightId] = useState(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [composerMenu, setComposerMenu] = useState(false);
  const [useAppsOpen, setUseAppsOpen] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [scrollMarks, setScrollMarks] = useState([]);
  const [timeSuggest, setTimeSuggest] = useState(false);
  const [slowUntil, setSlowUntil] = useState(0);
  const [slowLeft, setSlowLeft] = useState(0);
  const [spoilerRevealed, setSpoilerRevealed] = useState(() => storageGet(`spoiler:${channel.id}`) === '1');
  const [revealed, setRevealed] = useState(() => new Set());
  const [attachments, setAttachments] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [everyoneConfirm, setEveryoneConfirm] = useState(null);
  const attachInputRef = useRef(null);
  const attachSeq = useRef(0);
  const dragDepth = useRef(0);
  const attachmentsRef = useRef([]);
  attachmentsRef.current = attachments;
  const queueRef = useRef([]);
  const flushingRef = useRef(false);
  const flushQueueRef = useRef(null);
  const scrollRef = useRef(null);
  const taRef = useRef(null);
  const atBottomRef = useRef(true);
  const lastTypingRef = useRef(0);
  const isDm = channel.type === 1 || channel.type === 3;
  const dmOther = isDm ? dmOthers(channel, user)[0] : null;
  const dmName = isDm ? dmChannelName(channel, user) : channel.name;
  const dmStatus = dmOther ? dmOther.presence || 'offline' : null;
  const composerPlaceholder =
    channel.type === 16
      ? `Upload media to #${channel.name}`
      : isDm
        ? `Message @${dmName}`
        : `Message #${channel.name}`;
  const slashMatch = /^\/([a-z0-9_-]*)$/i.exec(draft);
  const cmdToken = slashMatch ? slashMatch[1].toLowerCase() : null;
  const cmdList = slashMatch
    ? [
        ...(commands.builtins || []).filter((c) => c.name.startsWith(cmdToken)).map((c) => ({ ...c, builtin: true })),
        ...(commands.application || [])
          .filter((c) => c.name.startsWith(cmdToken))
          .map((c) => ({ ...c, builtin: false, usage: `/${c.name}` })),
      ].slice(0, 10)
    : [];

  useEffect(() => {
    let cancelled = false;
    fetchCommands()
      .then((d) => {
        if (!cancelled && d) setCommands({ builtins: d.builtins || [], application: d.application || [] });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Installed apps/commands for the message context menu ("Apps" submenu).
  useEffect(() => {
    if (!guild || !guild.id) {
      setInstalledApps([]);
      return undefined;
    }
    let alive = true;
    fetchGuildApps(guild.id)
      .then((list) => {
        if (alive) setInstalledApps(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (alive) setInstalledApps([]);
      });
    return () => {
      alive = false;
    };
  }, [guild && guild.id]);

  const ctx = useMemo(() => {
    const usersById = {};
    (members || []).forEach((m) => {
      if (m.user) usersById[m.user.id] = m.user;
    });
    usersById[user.id] = usersById[user.id] || user;
    const channelsById = {};
    (channels || []).forEach((c) => {
      channelsById[c.id] = c;
    });
    const rolesById = {};
    (roles || []).forEach((r) => {
      rolesById[r.id] = r;
    });
    const customEmoji = {};
    const emojiById = {};
    (customEmojis || []).forEach((e) => {
      if (e && e.name) customEmoji[e.name] = e;
      if (e && e.id) emojiById[e.id] = e;
    });
    const memberRolesByUser = {};
    (members || []).forEach((m) => {
      if (m.user && Array.isArray(m.roles)) memberRolesByUser[m.user.id] = m.roles;
    });
    return {
      usersById,
      channelsById,
      rolesById,
      memberRolesByUser,
      guildRoles: roles && roles.length ? roles : (guild && guild.roles) || [],
      memberRolesLoaded: (members || []).length > 0,
      customEmoji,
      emojiById,
      guildId: guild && guild.id,
      guildName: guild && guild.name,
      channelId: channel && channel.id,
      guildTag: (guild && Array.isArray(guild.tags) && guild.tags[0]) || null,
      onOpenServerTag,
      voiceStates: voiceStates || {},
      toast: onToast,
    };
  }, [members, channels, roles, user, customEmojis, guild, channel, onToast, onOpenServerTag, voiceStates]);

  const canMentionEveryone = useMemo(() => {
    if (!guild || !guild.id) return true;
    if (guild.ownerId && guild.ownerId === user.id) return true;
    const me = (members || []).find((m) => m.user && m.user.id === user.id);
    const guildRoles = roles && roles.length ? roles : guild.roles || [];
    try {
      const perms = memberPermissions({ ...guild, roles: guildRoles }, me || { user, roles: [] });
      return hasPerm(perms, 17) || hasPerm(perms, 3);
    } catch {
      return false;
    }
  }, [guild, roles, members, user]);

  const mentionItems = useMemo(() => {
    if (!mentionQuery) return [];
    const q = mentionQuery.query.toLowerCase();
    const items = [];
    const seen = new Set();
    for (const m of members || []) {
      if (!m || !m.user || seen.has(m.user.id)) continue;
      const name = m.user.displayName || m.user.username || '';
      const username = String(m.user.username || '');
      if (q && !name.toLowerCase().includes(q) && !username.toLowerCase().includes(q)) continue;
      seen.add(m.user.id);
      items.push({ kind: 'user', id: m.user.id, label: name, sub: `@${username}`, user: m.user });
      if (items.filter((i) => i.kind === 'user').length >= 6) break;
    }
    let roleCount = 0;
    for (const r of roles || []) {
      if (!r || (guild && r.id === guild.id) || r.name === '@everyone' || r.id === (guild && guild.id)) continue;
      if (q && !String(r.name || '').toLowerCase().includes(q)) continue;
      items.push({ kind: 'role', id: r.id, label: `@${r.name}`, sub: 'Role', role: r });
      roleCount += 1;
      if (roleCount >= 4) break;
    }
    const everyoneAllowed = canMentionEveryone;
    if (!q || 'everyone'.startsWith(q)) {
      items.push({ kind: 'everyone', label: '@everyone', sub: everyoneAllowed ? 'Notify everyone in this channel' : 'No permission', disabled: !everyoneAllowed });
    }
    if (!q || 'here'.startsWith(q)) {
      items.push({ kind: 'here', label: '@here', sub: everyoneAllowed ? 'Notify online members' : 'No permission', disabled: !everyoneAllowed });
    }
    return items;
  }, [mentionQuery, members, roles, guild, canMentionEveryone]);

  const draftMentions = useMemo(() => {
    if (!draft || draft.length < 2) return [];
    const out = [];
    const re = /(?:^|\s)(@everyone|@here)\b/g;
    let m;
    while ((m = re.exec(draft))) out.push({ key: `${m.index}-${m[1]}`, label: m[1], kind: m[1] === '@here' ? 'here' : 'everyone' });
    for (const mm of members || []) {
      if (!mm || !mm.user) continue;
      const uname = String(mm.user.username || '');
      if (!uname) continue;
      const rx = new RegExp(`(?:^|\\s)@${uname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$|[.,!?])`, 'i');
      if (rx.test(draft)) {
        out.push({ key: `u-${mm.user.id}`, label: `@${mm.user.displayName || uname}`, kind: 'user' });
      }
    }
    for (const r of roles || []) {
      if (!r || !r.name || (guild && r.id === guild.id)) continue;
      const rx = new RegExp(`(?:^|\\s)@${String(r.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$|[.,!?])`, 'i');
      if (rx.test(draft)) out.push({ key: `r-${r.id}`, label: `@${r.name}`, kind: 'role', role: r });
    }
    return out.slice(0, 8);
  }, [draft, members, roles, guild]);

  const draftHighlight = useMemo(
    () => buildDraftHighlightParts(draft, members, roles, guild),
    [draft, members, roles, guild]
  );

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
    setDraft('');
    setEditingId(null);
    setEmojiOpen(false);
    setEmojiQuery(null);
    setLightbox(null);
    setMenu(null);
    setReplyTarget(null);
    setReactionPicker(null);
    setReactionFor(null);
    setComposerMenu(false);
    setPollOpen(false);
    setRevealed(new Set());
    setShowJump(false);
    setSlowUntil(0);
    setSlowLeft(0);
    setSpoilerRevealed(storageGet(`spoiler:${channel.id}`) === '1');
    setTimeSuggest(false);
    setVoiceOpen(false);
    setMentionQuery(null);
    setEveryoneConfirm(null);
    lastTypingRef.current = 0;
  }, [channel.id]);

  useEffect(() => {
    if (!slowUntil) {
      setSlowLeft(0);
      return undefined;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((slowUntil - Date.now()) / 1000));
      setSlowLeft(left);
      if (!left) setSlowUntil(0);
    };
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [slowUntil]);

  // Attachment helpers ------------------------------------------------------
  const revokePreview = (it) => {
    if (it && it.preview) {
      try {
        URL.revokeObjectURL(it.preview);
      } catch {
        /* ignore */
      }
    }
  };

  function uploadItem(key, file) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    setAttachments((prev) =>
      prev.map((it) =>
        it.key === key ? { ...it, status: 'uploading', progress: 0, error: null, controller } : it
      )
    );
    uploadFileWithProgress(file, {
      channelId: channel.id,
      signal: controller ? controller.signal : undefined,
      onProgress: (p) =>
        setAttachments((prev) => prev.map((it) => (it.key === key ? { ...it, progress: p } : it))),
    })
      .then((res) =>
        setAttachments((prev) =>
          prev.map((it) =>
            it.key === key
              ? { ...it, status: 'done', progress: 100, id: res && res.id, url: res && res.url, controller: null }
              : it
          )
        )
      )
      .catch((err) => {
        if (err && err.cancelled) return;
        setAttachments((prev) =>
          prev.map((it) =>
            it.key === key
              ? { ...it, status: 'error', error: (err && err.message) || 'Upload failed', controller: null }
              : it
          )
        );
      });
  }

  function addFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    const accepted = [];
    let tooBig = 0;
    for (const file of files) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        tooBig += 1;
        continue;
      }
      accepted.push(file);
    }
    if (tooBig) onToast && onToast(`${tooBig} file${tooBig === 1 ? ' is' : 's are'} over 100 MB — that's the upload limit.`);
    if (!accepted.length) return;
    const newItems = accepted.map((file) => ({
      key: `att-${++attachSeq.current}`,
      file,
      name: file.name || 'image.png',
      size: file.size,
      preview: /^image\//.test(file.type || '') ? URL.createObjectURL(file) : null,
      status: 'uploading',
      progress: 0,
      id: null,
      error: null,
      controller: null,
      spoiler: /^SPOILER_/i.test(file.name || ''),
    }));
    attachmentsRef.current = [...attachmentsRef.current, ...newItems];
    setAttachments((prev) => [...prev, ...newItems]);
    newItems.forEach((it) => uploadItem(it.key, it.file));
    requestAnimationFrame(() => {
      if (taRef.current) taRef.current.focus();
    });
  }

  function removeAttachment(key) {
    const target = attachmentsRef.current.find((it) => it.key === key);
    if (target) {
      try {
        target.controller && target.controller.abort();
      } catch {
        /* ignore */
      }
      revokePreview(target);
    }
    setAttachments((prev) => prev.filter((it) => it.key !== key));
  }

  function retryAttachment(key) {
    const target = attachmentsRef.current.find((it) => it.key === key);
    if (target && target.file) uploadItem(key, target.file);
  }

  function toggleAttachmentSpoiler(key) {
    setAttachments((prev) => prev.map((it) => (it.key === key ? { ...it, spoiler: !it.spoiler } : it)));
  }

  function clearAttachments() {
    attachmentsRef.current.forEach((it) => {
      try {
        it.controller && it.controller.abort();
      } catch {
        /* ignore */
      }
      revokePreview(it);
    });
    attachmentsRef.current = [];
    setAttachments([]);
  }

  useEffect(
    () => () => {
      attachmentsRef.current.forEach((it) => {
        try {
          it.controller && it.controller.abort();
        } catch {
          /* ignore */
        }
        revokePreview(it);
      });
    },
    []
  );

  function hasDraggedFiles(e) {
    const dt = e.dataTransfer;
    if (!dt) return false;
    const types = Array.from(dt.types || []);
    return types.includes('Files');
  }

  const dropProps = {
    onDragEnter: (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDragOver(true);
    },
    onDragOver: (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: (e) => {
      if (!hasDraggedFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDragOver(false);
    },
    onDrop: (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragOver(false);
      addFiles(e.dataTransfer.files);
    },
  };

  // Dismiss the quick reaction bar on the next outside click.
  useEffect(() => {
    if (!reactionPicker) return undefined;
    const close = () => {
      setReactionPicker(null);
    };
    const timer = setTimeout(() => window.addEventListener('click', close), 0);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('click', close);
    };
  }, [reactionPicker]);

  // Jump-to-message highlight.
  useEffect(() => {
    if (!jumpMessageId) return undefined;
    const root = scrollRef.current;
    const el = root && root.querySelector(`[data-message-id="${jumpMessageId}"]`);
    if (!el) return undefined;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setHighlightId(jumpMessageId);
    const timer = setTimeout(() => setHighlightId(null), 2600);
    return () => clearTimeout(timer);
  }, [jumpMessageId, messages.length, channel.id]);

  function autoResize() {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  }

  function detectEmojiQuery(value, caret) {
    const before = value.slice(0, caret);
    const m = /(?:^|[\s(]):([A-Za-z0-9_+\-]{1,30})$/.exec(before);
    if (!m) {
      setEmojiQuery(null);
      setEmojiResults([]);
      return;
    }
    const q = m[1].toLowerCase();
    const unicode = autocompleteEmojis(q, 8);
    const custom = (customEmojis || [])
      .filter((e) => e && e.name && e.name.toLowerCase().includes(q))
      .slice(0, 4)
      .map((e) => ({ e: `:${e.name}:`, n: e.name, custom: e }));
    const results = [...custom, ...unicode];
    setEmojiQuery(m[1]);
    setEmojiResults(results);
    setEmojiIndex(0);
  }

  function onDraftChange(e) {
    const value = e.target.value;
    setDraft(value);
    autoResize();
    const caret = e.target.selectionStart ?? value.length;
    detectEmojiQuery(value, caret);
    const mm = /(?:^|\s)@([A-Za-z0-9_.\-]{0,32})$/.exec(value.slice(0, caret));
    if (mm) {
      setMentionQuery({ query: mm[1], start: caret - mm[1].length - 1, end: caret });
      setMentionIndex(0);
    } else {
      setMentionQuery(null);
    }
    setTimeSuggest(/(?:^|\s)@time\s*$/i.test(value));
    const now = Date.now();
    if (value.trim() && now - lastTypingRef.current > 2500) {
      lastTypingRef.current = now;
      onTyping(channel.id);
    }
  }

  function insertMention(insert, start, end) {
    const s = typeof start === 'number' ? start : draft.length;
    const en = typeof end === 'number' ? end : s;
    const next = draft.slice(0, s) + insert + draft.slice(en);
    setDraft(next);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      if (!taRef.current) return;
      taRef.current.focus();
      const pos = s + insert.length;
      taRef.current.setSelectionRange(pos, pos);
      autoResize();
    });
  }

  useEffect(() => {
    if (!mentionRequest) return;
    insertMention(`<@${mentionRequest.userId}> `);
    onMentionHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mentionRequest]);

  function chooseMention(item) {
    if (!item || !mentionQuery) return;
    if (item.disabled) {
      onToast && onToast(`You don't have permission to mention ${item.label}.`);
      return;
    }
    const { start, end } = mentionQuery;
    if (item.kind === 'everyone' || item.kind === 'here') {
      setEveryoneConfirm({ kind: item.kind, insert: `@${item.kind} `, start, end });
      return;
    }
    const insert = item.kind === 'user' ? `<@${item.id}> ` : `<@&${item.id}> `;
    insertMention(insert, start, end);
  }

  function insertAtCursor(text, replaceLen = 0) {
    const el = taRef.current;
    const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : draft.length;
    const end = el && typeof el.selectionEnd === 'number' ? el.selectionEnd : start;
    let before = draft.slice(0, start);
    if (replaceLen) before = before.slice(0, Math.max(0, before.length - replaceLen));
    const next = before + text + draft.slice(end);
    setDraft(next);
    setEmojiQuery(null);
    setEmojiResults([]);
    requestAnimationFrame(() => {
      if (!taRef.current) return;
      taRef.current.focus();
      const pos = before.length + text.length;
      taRef.current.setSelectionRange(pos, pos);
      autoResize();
    });
  }

  function pickAutocomplete(item) {
    const tokenLen = (emojiQuery ? emojiQuery.length : 0) + 1;
    insertAtCursor(`:${item.n}: `, tokenLen);
  }

  function reactWithPop(message, emoji) {
    const ts = Date.now();
    setReactionPops((prev) => ({ ...prev, [message.id]: { emoji, ts } }));
    setTimeout(() => {
      setReactionPops((prev) => {
        const cur = prev[message.id];
        if (!cur || cur.ts !== ts) return prev;
        const next = { ...prev };
        delete next[message.id];
        return next;
      });
    }, 750);
    if (onToggleReaction) onToggleReaction(message, emoji);
  }

  function openPickerWithTab(nextTab, nextQuery = '') {
    setPickerTab(nextTab);
    setPickerQuery(nextQuery || '');
    setEmojiOpen(true);
    setComposerMenu(false);
  }

  async function submit() {
    let text = draft.trim();
    const readyAttachments = attachmentsRef.current.filter((a) => a.status === 'done' && a.id);
    const uploadingCount = attachmentsRef.current.filter((a) => a.status === 'uploading').length;
    if (uploadingCount) {
      onToast && onToast('Hold on — your uploads are still finishing.');
      return;
    }
    if (slowLeft > 0 && !canBypassSlowmode) {
      onToast && onToast(`Slowmode: wait ${slowLeft}s`);
      return;
    }
    if (!text && !readyAttachments.length) return;
    if (channel.type === 16 && !readyAttachments.length) {
      onToast && onToast('Media channels require at least one attachment.');
      return;
    }
    const opts = {};
    if (readyAttachments.length) opts.attachmentIds = readyAttachments.map((a) => a.id);
    const spoilerIds = readyAttachments.filter((a) => a.spoiler).map((a) => a.id);
    if (spoilerIds.length) opts.spoilers = spoilerIds;
    let runExternal = null;
    if (cmdList.length && cmdToken !== null) {
      chooseCommand(cmdList[0]);
      return;
    }
    if (text.startsWith('/')) {
      const m = /^\/([a-z0-9_-]+)(?:\s+([\s\S]*))?$/i.exec(text);
      if (m) {
        const name = m[1].toLowerCase();
        const args = (m[2] || '').trim();
        if (name === 'tts') {
          if (!args) {
            onToast && onToast('Usage: /tts <message>');
            return;
          }
          text = args;
          opts.tts = true;
        } else if (name === 'me') {
          text = `*${args || 'waves'}*`;
        } else if (name === 'spoiler') {
          text = `||${args || 'spoiler'}||`;
        } else if (name === 'shrug') {
          text = `${args} ¯\\_(ツ)_/¯`.trim();
        } else if (name === 'tableflip') {
          text = `${args} (╯°□°）╯︵ ┻━┻`.trim();
        } else if (name === 'unflip') {
          text = `${args} ┬─┬ノ( º _ ºノ)`.trim();
        } else if (name === 'gif') {
          setDraft('');
          setEmojiQuery(null);
          setEmojiResults([]);
          setCmdIndex(0);
          openPickerWithTab('gif', args);
          return;
        } else {
          runExternal = { name, args };
        }
      }
    }
    setDraft('');
    setEmojiQuery(null);
    setEmojiResults([]);
    setCmdIndex(0);
    // Sending ends the current typing burst: the next keystroke should emit
    // TYPING_START again immediately instead of waiting out the throttle.
    lastTypingRef.current = 0;
    atBottomRef.current = true;
    requestAnimationFrame(() => {
      if (taRef.current) taRef.current.style.height = 'auto';
    });
    if (runExternal) {
      if (onRunCommand) {
        const handled = await onRunCommand(runExternal.name, runExternal.args, channel);
        if (!handled) setDraft(`/${runExternal.name} ${runExternal.args}`.trim());
      } else {
        onToast && onToast(`Unknown command /${runExternal.name}`);
      }
      return;
    }
    const replyTo = replyTarget ? replyTarget.id : null;
    setReplyTarget(null);
    try {
      await onSend(text, replyTo, opts);
      clearAttachments();
      if (!isDm && Number(channel.slowmode) > 0 && !canBypassSlowmode) {
        setSlowUntil(Date.now() + Number(channel.slowmode) * 1000);
      }
    } catch (err) {
      setDraft(text);
      if (replyTo) setReplyTarget(replyTarget);
      const m = /Slowmode:\s*wait\s*(\d+)/i.exec((err && err.message) || '');
      if (m) {
        const wait = Number(m[1]) || 1;
        setSlowUntil(Date.now() + wait * 1000);
        onToast && onToast(`Slowmode: wait ${wait}s`);
      } else if (err && err.code === 'RULES_NOT_ACCEPTED') {
        onToast && onToast('Accept the server rules to send messages.');
      } else if (err && err.message) {
        onToast && onToast(err.message);
      }
    }
  }

  function chooseCommand(cmd) {
    if (!cmd) return;
    setDraft(`/${cmd.name} `);
    setCmdIndex(0);
    requestAnimationFrame(() => {
      if (taRef.current) taRef.current.focus();
    });
  }

  function wrapSelection(marker) {
    const el = taRef.current;
    const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : draft.length;
    const end = el && typeof el.selectionEnd === 'number' ? el.selectionEnd : start;
    const selected = draft.slice(start, end) || 'text';
    const next = draft.slice(0, start) + marker + selected + marker + draft.slice(end);
    setDraft(next);
    requestAnimationFrame(() => {
      if (!taRef.current) return;
      taRef.current.focus();
      const pos = start + marker.length;
      taRef.current.setSelectionRange(pos, pos + selected.length);
      autoResize();
    });
  }

  function applySpoilerFromMenu() {
    const el = taRef.current;
    const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : draft.length;
    const end = el && typeof el.selectionEnd === 'number' ? el.selectionEnd : start;
    if (end > start) {
      wrapSelection('||');
    } else if (draft.length) {
      const next = draft.slice(0, start) + '||spoiler||' + draft.slice(end);
      setDraft(next);
      requestAnimationFrame(() => {
        if (!taRef.current) return;
        taRef.current.focus();
        taRef.current.setSelectionRange(start + 2, start + 9);
        autoResize();
      });
    } else {
      insertAtCursor('||spoiler||');
    }
    if (attachments.length) {
      setAttachments((prev) => prev.map((it) => ({ ...it, spoiler: true })));
    }
  }

  function onKeyDown(e) {
    if (postingDisabled) {
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mentionQuery && mentionItems.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % mentionItems.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + mentionItems.length) % mentionItems.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        chooseMention(mentionItems[mentionIndex] || mentionItems[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }
    if (cmdList.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCmdIndex((i) => (i + 1) % cmdList.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCmdIndex((i) => (i - 1 + cmdList.length) % cmdList.length);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        chooseCommand(cmdList[cmdIndex] || cmdList[0]);
        return;
      }
    }
    if (mod && !e.shiftKey && !e.altKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      wrapSelection({ b: '**', i: '*', u: '__' }[e.key.toLowerCase()]);
      return;
    }
    if (emojiQuery && emojiResults.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setEmojiIndex((i) => (i + 1) % emojiResults.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setEmojiIndex((i) => (i - 1 + emojiResults.length) % emojiResults.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        pickAutocomplete(emojiResults[emojiIndex] || emojiResults[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setEmojiQuery(null);
        return;
      }
    }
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

  function copyText(text) {
    try {
      navigator.clipboard.writeText(text);
    } catch {
      /* clipboard unavailable */
    }
  }

  function jumpTo(id) {
    const root = scrollRef.current;
    const el = root && root.querySelector(`[data-message-id="${id}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setHighlightId(id);
    setTimeout(() => setHighlightId(null), 2000);
  }

  function openMessageMenu(m, e) {
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const own = !!(m.author && m.author.id === user.id);
    const hasReactions = !!(m.reactions && m.reactions.length);
    const items = [
      {
        kind: 'quickreact',
        emojis: ['👍', '❤️', '😂', '🎉', '😮', '😢', '🔥'],
        onPick: (em) => reactWithPop(m, em),
      },
      {
        label: 'Add Reaction',
        icon: <SmileIcon size={16} />,
        onClick: () => {
          setReactionPicker({ messageId: m.id, x: Math.max(8, rect.left), y: Math.min(window.innerHeight - 510, rect.bottom + 6) });
        },
      },
      ...(own ? [{ label: 'Edit Message', icon: <EditIcon size={16} />, onClick: () => startEdit(m) }] : []),
      { label: 'Reply', icon: <ReplyIcon size={16} />, onClick: () => setReplyTarget(m) },
      ...(onForward ? [{ label: 'Forward', icon: <LinkIcon size={16} />, onClick: () => onForward(m) }] : []),
      ...(!isDm && onCreateThread
        ? [{ label: 'Create Thread', icon: <ThreadIcon size={16} />, onClick: () => onCreateThread(m) }]
        : []),
      { divider: true },
      { label: 'Copy Text', icon: <CopyIcon size={16} />, onClick: () => copyText(m.content) },
      {
        label: m.pinned ? 'Unpin Message' : 'Pin Message',
        icon: <PinIcon size={16} />,
        onClick: () => onTogglePin && onTogglePin(m),
      },
      ...(hasReactions
        ? [
            {
              label: 'View Reactions',
              icon: <SmileIcon size={16} />,
              onClick: () => setReactionsModal({ message: m }),
            },
            {
              label: 'Remove Reactions',
              icon: <TrashIcon size={16} />,
              disabled: !(m.reactions || []).some((r) => r.me),
              onClick: () => {
                const mine = (m.reactions || []).filter((r) => r.me);
                mine.forEach((r) => onToggleReaction && onToggleReaction(m, r.emoji));
              },
            },
          ]
        : []),
      ...(channel.type === 5 && canCrosspost && m.type !== 1 && !m.forwardedFrom
        ? [{ label: 'Publish', icon: <MegaphoneIcon size={16} />, onClick: () => onCrosspost && onCrosspost(m) }]
        : []),
      ...(own && onSetAttachmentSpoilers
        ? (() => {
            const imgs = (m.attachments || []).filter(
              (a) =>
                /^image\//.test(a.contentType || a.content_type || '') ||
                /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(a.url || '')
            );
            if (!imgs.length) return [];
            const allSpoilered = imgs.every((a) => a.spoiler);
            return [
              {
                label: allSpoilered ? 'Remove spoiler' : 'Add spoiler',
                icon: <EyeOffIcon size={16} />,
                onClick: () => onSetAttachmentSpoilers(m, !allSpoilered),
              },
            ];
          })()
        : []),
      ...(own && (m.attachments || []).length && onEditAttachmentMeta
        ? [{ label: 'Edit Attachment Details…', icon: <EditIcon size={16} />, onClick: () => onEditAttachmentMeta(m) }]
        : []),
      { divider: true },
      {
        label: 'Mark Unread',
        icon: <CheckIcon size={16} />,
        onClick: () => {
          if (!m.channelId) return;
          setUnreadLocal((prev) => ({ ...prev, [m.channelId]: Math.max(1, prev[m.channelId] || 0) }));
          setNewDividerId(m.id);
          setReadStates((prev) => {
            if (!prev[m.channelId]) return prev;
            const next = { ...prev };
            next[m.channelId] = { ...next[m.channelId], lastMessageId: null };
            return next;
          });
        },
      },
      {
        label: 'Copy Link',
        icon: <LinkIcon size={16} />,
        onClick: () =>
          copyText(
            isDm
              ? `${window.location.origin}/channels/@me/${channel.id}/${m.id}`
              : `${window.location.origin}/channels/${guild.id}/${channel.id}/${m.id}`
          ),
      },
      {
        label: 'Speak Message',
        icon: <VolumeIcon size={16} />,
        onClick: () => {
          try {
            if (typeof window === 'undefined' || !window.speechSynthesis) {
              onToast && onToast('Speech is not available in this browser');
              return;
            }
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(String(m.content || '').replace(/<[^>]+>/g, ' '));
            utter.rate = 1;
            window.speechSynthesis.speak(utter);
          } catch {
            /* speech synthesis unavailable */
          }
        },
      },
    ];
    if (guild && guild.id && installedApps.length) {
      const appChildren = [];
      for (const inst of installedApps) {
        const app = (inst && inst.app) || inst || {};
        const appId = inst.applicationId || app.applicationId || app.id;
        const appName = app.name || 'App';
        for (const c of (inst && inst.commands) || []) {
          if (!c || !c.name) continue;
          appChildren.push({
            label: `/${c.name}`,
            hint: appName,
            icon: <SparkleIcon size={14} />,
            onClick: async () => {
              try {
                await invokeInteraction({
                  applicationId: appId,
                  commandName: c.name,
                  guildId: guild.id,
                  channelId: channel.id,
                });
                onToast && onToast(`/${c.name} sent to ${appName}`, 'success');
              } catch (err) {
                onToast && onToast(err.message || 'Could not run that app command');
              }
            },
          });
        }
      }
      if (appChildren.length) {
        items.push({ divider: true }, { label: 'Apps', icon: <SparkleIcon size={16} />, children: appChildren });
      }
    }
    if (own) {
      items.push(
        { divider: true },
        {
          label: 'Delete Message',
          icon: <TrashIcon size={16} />,
          danger: true,
          onClick: () => setDeleteConfirm(m),
        }
      );
    }
    items.push({ divider: true }, { label: 'Copy ID', icon: <CopyIcon size={16} />, onClick: () => copyText(m.id) });
    setMenu({ x: rect.left, y: rect.bottom + 4, items });
  }

  async function confirmDelete() {
    const target = deleteConfirm;
    setDeleteConfirm(null);
    if (target) await onDelete(target.id);
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    let raf = 0;
    const compute = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const root = scrollRef.current;
        if (!root) return;
        const rect = root.getBoundingClientRect();
        const total = root.scrollHeight || 1;
        const newIdx = newDividerId ? messages.findIndex((m) => m.id === newDividerId) : -1;
        const marks = [];
        for (let i = 0; i < messages.length; i++) {
          const m = messages[i];
          if (!m || !m.author) continue;
          const isMention = Array.isArray(m.mentions) && m.mentions.some((u) => u && u.id === user.id);
          const isUnread = newIdx >= 0 && i >= newIdx;
          if (!isMention && !isUnread) continue;
          let node = null;
          try {
            node = root.querySelector(`[data-message-id="${m.id}"]`);
          } catch {
            node = null;
          }
          if (!node) continue;
          const r = node.getBoundingClientRect();
          const top = Math.max(0, Math.min(1, (r.top - rect.top + root.scrollTop) / total));
          marks.push({ id: m.id, top, kind: isMention ? 'mention' : 'unread' });
        }
        setScrollMarks(marks);
      });
    };
    compute();
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(compute);
      const inner = el.querySelector('.messages-inner');
      if (inner) ro.observe(inner);
    }
    window.addEventListener('resize', compute);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', compute);
      if (ro) ro.disconnect();
    };
  }, [messages, newDividerId, user.id]);

  const rendered = [];
  let prev = null;
  // `prevGroup` is the last *groupable* (non-system) message. Discord always
  // starts a fresh header after a system line, even when the next message has
  // the same author id as the system event (e.g. the joining member).
  let prevGroup = null;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m || !m.author) continue;
    if (newDividerId && m.id === newDividerId) {
      rendered.push(
        <div className="new-divider" key="new-divider" role="separator">
          <span>New</span>
        </div>
      );
    }
    const showDay = !prev || !sameDay(prev.createdAt, m.createdAt);
    const newGroup =
      !prevGroup ||
      showDay ||
      prevGroup.author.id !== m.author.id ||
      m.createdAt - prevGroup.createdAt > 7 * 60 * 1000;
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
        ctx={ctx}
        compact={display === 'compact'}
        highlighted={highlightId === m.id}
        mentioned={Array.isArray(m.mentions) && m.mentions.some((u) => u && u.id === user.id)}
        blocked={!!(blockedIds && blockedIds.has(m.author.id)) && m.type !== 1 && !m.system}
        revealed={revealed.has(m.id) || revealed.has('all')}
        reactionPop={reactionPops[m.id] || null}
        onReveal={(id) => setRevealed((prev) => new Set(prev).add(id))}
        onEditStart={startEdit}
        onEditChange={setEditDraft}
        onEditSave={saveEdit}
        onEditCancel={() => setEditingId(null)}
        onDelete={onDelete}
        onOpenImage={(src, alt, spoiler) => setLightbox({ src, alt, spoiler: !!spoiler })}
        onOpenMenu={openMessageMenu}
        onQuickReact={(m, rowEl) => {
          if (!rowEl) return;
          const rect = rowEl.getBoundingClientRect();
          setReactionPicker({
            messageId: m.id,
            x: Math.max(8, Math.min(window.innerWidth - 330, rect.left + 24)),
            y: Math.max(8, Math.min(window.innerHeight - 500, rect.top - 6)),
          });
        }}
        onReply={(m) => {
          setReplyTarget(m);
          requestAnimationFrame(() => {
            if (taRef.current) taRef.current.focus();
          });
        }}
        onToggleReaction={reactWithPop}
        onTogglePin={onTogglePin}
        onJump={jumpTo}
        pollUserId={user.id}
        onPollVote={onPollVote}
        onPollRetract={onPollRetract}
        onPollClose={onPollClose}
        onRetry={onRetryMessage}
        onRemoveLocal={onRemoveLocal}
        threads={threads}
        onOpenThread={onOpenThread}
      />
    );
    prev = m;
    prevGroup = m.type === 1 || m.system ? null : m;
  }

  return (
    <>
      <header
        className={`chat-header ${isDm ? 'dm-chat-header' : ''} ${!isDm && channel.accent ? 'has-accent' : ''}`}
        style={!isDm && channel.accent ? { '--ch-accent': channel.accent } : undefined}
        data-accent={!isDm ? channel.accent || undefined : undefined}
      >
        {isDm ? (
          <>
            <Avatar
              user={
                channel.type === 3
                  ? { id: channel.id, displayName: dmName, avatar: channel.icon || null }
                  : { ...(dmOther || {}), displayName: dmName }
              }
              size={28}
              status={channel.type === 1 ? dmStatus : null}
            />
            <h2 className="chat-header-name">{dmName}</h2>
            {inDmCall ? (
              <span className="dm-header-status dm-header-in-call" data-testid="dm-header-in-call" role="status">
                <PhoneIcon size={15} />
                <span>In a call</span>
              </span>
            ) : (
              <span className="dm-header-status">
                {channel.type === 3
                  ? `${(channel.recipients || []).length} members`
                  : presenceLabel(dmStatus, dmOther)}
              </span>
            )}
          </>
        ) : (
          <>
            <HashIcon size={24} className="chat-header-hash" />
            <h2 className="chat-header-name">{channel.name}</h2>
            {channel.topic ? (
              <>
                <span className="chat-header-divider" />
                <span className="chat-topic-wrap" tabIndex={0} data-testid="channel-topic" aria-label={`Channel topic: ${channel.topic}`}>
                  <span className="chat-header-topic">{channel.topic}</span>
                  <span className="chat-topic-popover" role="tooltip">
                    <span className="chat-topic-popover-title"># {channel.name}</span>
                    <span className="chat-topic-popover-body">{channel.topic}</span>
                  </span>
                </span>
              </>
            ) : null}
          </>
        )}
        <div className="chat-header-actions">
          {isDm ? (
            <>
              <button
                className="icon-btn"
                aria-label="Search"
                title="Search"
                onClick={() => onOpenSearch && onOpenSearch()}
              >
                <SearchIcon size={21} />
              </button>
              <button
                className="icon-btn"
                aria-label="Start Voice Call"
                title="Start Voice Call"
                onClick={() => onStartCall && onStartCall(channel, { video: false })}
              >
                <PhoneIcon size={21} />
              </button>
              <button
                className="icon-btn"
                aria-label="Start Video Call"
                title="Start Video Call"
                onClick={() => onStartCall && onStartCall(channel, { video: true })}
              >
                <VideoIcon size={21} />
              </button>
              {inDmCall && onLeaveDmCall ? (
                <button
                  className="icon-btn dm-call-leave-btn"
                  aria-label="Disconnect call"
                  title="Disconnect"
                  data-testid="dm-header-leave-call"
                  onClick={onLeaveDmCall}
                >
                  <PhoneOffIcon size={21} />
                </button>
              ) : null}
              {channel.type === 3 ? (
                <>
                  {channel.ownerId === user.id ? (
                    <button
                      className="icon-btn"
                      aria-label="Add member to group"
                      title="Add Member"
                      onClick={() => onAddDmMember && onAddDmMember(channel)}
                    >
                      <UserPlusIcon size={21} />
                    </button>
                  ) : null}
                  <button
                    className="icon-btn"
                    aria-label="Group DM settings"
                    title="Group DM Settings"
                    onClick={() => onDmSettings && onDmSettings(channel)}
                  >
                    <GearIcon size={21} />
                  </button>
                </>
              ) : null}
            </>
          ) : (
            <>
              {channel.type === 5 ? (
                <button
                  className="icon-btn"
                  aria-label="Announcement followers"
                  title="Announcements"
                  data-testid="announcement-open"
                  onClick={() => onOpenAnnouncement && onOpenAnnouncement()}
                >
                  <MegaphoneIcon size={21} />
                </button>
              ) : null}
              <button className="icon-btn" aria-label="Search" title="Search" onClick={() => onOpenSearch && onOpenSearch()}>
                <SearchIcon size={21} />
              </button>
              <button className="icon-btn" aria-label="Threads" title="Threads" onClick={() => onOpenThreads && onOpenThreads()}>
                <ThreadIcon size={22} />
              </button>
              <button className="icon-btn" aria-label="Pinned messages" title="Pinned Messages" onClick={onOpenPins}>
                <PinIcon size={22} />
              </button>
              <button className="icon-btn" aria-label="Show member list" title="Show Member List" onClick={onToggleMembers}>
                <MembersIcon size={22} />
              </button>
            </>
          )}
        </div>
      </header>
      {/spoiler/i.test(String(channel.name || '')) && !spoilerRevealed ? (
        <div className="spoiler-gate" data-testid="spoiler-gate">
          <div className="spoiler-gate-card">
            <h3>Spoiler channel</h3>
            <p>Messages in this channel are hidden until you choose to reveal them.</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                storageSet(`spoiler:${channel.id}`, '1');
                setSpoilerRevealed(true);
              }}
            >
              Reveal Channel
            </button>
          </div>
        </div>
      ) : null}

      <div className="messages-wrap">
      <div
        className={`messages ${display === 'compact' ? 'compact' : ''}`}
        ref={scrollRef}
        tabIndex={0}
        aria-label={`Messages in ${isDm ? dmName : `#${channel.name}`}`}
        {...dropProps}
        onScroll={(e) => {
          const el = e.currentTarget;
          const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          atBottomRef.current = bottom;
          setShowJump(!bottom);
        }}
      >
        <div className="messages-inner">
          {loading ? (
            <div className="messages-loading">Loading messages…</div>
          ) : messages.length === 0 ? (
            isDm ? (
              <div className="channel-welcome dm-welcome">
                <div className="welcome-icon">
                  {channel.type === 3 ? (
                    <Avatar user={{ id: channel.id, displayName: dmName, avatar: channel.icon || null }} size={80} />
                  ) : (
                    <Avatar
                      user={{ ...(dmOther || {}), displayName: dmName }}
                      size={80}
                      status={dmStatus}
                    />
                  )}
                </div>
                <h3>{dmName}</h3>
                <p>
                  {channel.type === 3
                    ? `This is the start of ${dmName}. Say hi to everyone!`
                    : `This is the beginning of your direct message history with ${dmName}.`}
                </p>
              </div>
            ) : (
              <div className="channel-welcome">
                <div className="welcome-icon">
                  <ParallaxMark size={64} />
                </div>
                <h3>Welcome to #{channel.name}!</h3>
                <p>
                  No messages yet — say something.
                  {channel.topic ? ` ${channel.topic}` : ''}
                </p>
              </div>
            )
          ) : (
            rendered
          )}
        </div>
      </div>
      {scrollMarks.length ? (
        <div className="ping-markers" aria-hidden="true">
          {scrollMarks.map((mk) => (
            <button
              key={mk.id}
              type="button"
              tabIndex={-1}
              className={`ping-marker ${mk.kind}`}
              style={{ top: `${mk.top * 100}%` }}
              onClick={() => jumpTo(mk.id)}
            />
          ))}
        </div>
      ) : null}
      </div>
      {showJump ? (
        <button
          type="button"
          className="jump-present"
          onClick={() => {
            const el = scrollRef.current;
            atBottomRef.current = true;
            setShowJump(false);
            if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
          }}
        >
          Jump to Present <ChevronIcon size={14} />
        </button>
      ) : null}

      <div className={`composer-wrap ${dragOver ? 'is-dragging' : ''}`} {...dropProps}>
        <TypingIndicator users={typingUsers} />
        {postingDisabled ? (
          <div className="slowmode-note rules-post-note" data-testid="rules-post-note" role="status">
            Accept the server rules to send messages.{' '}
            {onAcceptRules ? (
              <button type="button" className="link-btn" onClick={onAcceptRules}>
                Read rules
              </button>
            ) : null}
          </div>
        ) : null}
        {slowLeft > 0 && !canBypassSlowmode ? (
          <div className="slowmode-note" data-testid="slowmode-note" role="status">
            Slowmode: wait {slowLeft}s
          </div>
        ) : null}
        {mentionQuery && mentionItems.length ? (
          <div className="command-menu mention-menu" role="listbox" aria-label="Mention suggestions" data-testid="mention-menu">
            {mentionItems.map((it, i) => (
              <button
                key={`${it.kind}-${it.id || it.label}`}
                type="button"
                role="option"
                aria-selected={i === mentionIndex}
                className={`command-item mention-item ${i === mentionIndex ? 'active' : ''} ${it.disabled ? 'disabled' : ''}`}
                onMouseEnter={() => setMentionIndex(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => chooseMention(it)}
              >
                {it.kind === 'user' ? (
                  <Avatar user={it.user} size={22} />
                ) : it.kind === 'role' && it.role && it.role.icon ? (
                  <RoleIcon role={it.role} size={16} />
                ) : (
                  <span className="mention-hash" aria-hidden="true">
                    @
                  </span>
                )}
                <span className="command-name">{it.label}</span>
                <span className="command-desc">{it.sub}</span>
              </button>
            ))}
          </div>
        ) : null}
        {emojiOpen ? (
          <div className="composer-pop">
            <EmojiPicker
              customEmojis={customEmojis}
              stickers={stickers}
              builtinStickers={builtinStickers}
              initialTab={pickerTab}
              initialQuery={pickerQuery}
              currentUser={user}
              onPick={(char) => {
                if (reactionFor) {
                  const target = messages.find((m) => m.id === reactionFor);
                  if (target) reactWithPop(target, char);
                  setReactionFor(null);
                } else {
                  insertAtCursor(char, 0);
                }
                setEmojiOpen(false);
                setPickerTab(null);
                setPickerQuery('');
              }}
              onPickSticker={(sticker) => {
                setEmojiOpen(false);
                setPickerTab(null);
                setPickerQuery('');
                if (isDm && !sticker.builtin) {
                  onToast && onToast('Stickers can only be sent in server channels.');
                  return;
                }
                onSend('', replyTarget ? replyTarget.id : null, { stickerId: sticker.id }).catch(() => {});
                setReplyTarget(null);
              }}
              onPickGif={(url, { insertOnly } = {}) => {
                setEmojiOpen(false);
                setPickerTab(null);
                setPickerQuery('');
                if (insertOnly) {
                  insertAtCursor(url);
                  requestAnimationFrame(() => {
                    if (taRef.current) taRef.current.focus();
                  });
                  return;
                }
                if (postingDisabled) {
                  onToast && onToast('You cannot send messages in this channel right now.');
                  return;
                }
                const replyId = replyTarget ? replyTarget.id : null;
                setReplyTarget(null);
                onSend(url, replyId, {}).catch((err) => {
                  onToast && onToast((err && err.message) || 'Could not send GIF');
                });
              }}
              onClose={() => {
                setEmojiOpen(false);
                setPickerTab(null);
                setPickerQuery('');
                setReactionFor(null);
              }}
            />
          </div>
        ) : null}
        {useAppsOpen ? (
          <div className="composer-apps-pop" role="dialog" aria-label="Use Apps" data-testid="composer-use-apps-pop">
            <div className="composer-apps-head">
              <span>Use Apps</span>
              <button type="button" className="composer-apps-close" aria-label="Close apps" onClick={() => setUseAppsOpen(false)}>×</button>
            </div>
            {installedApps.length ? (
              <div className="composer-apps-list">
                {installedApps.map((inst) => {
                  const app = (inst && inst.app) || inst || {};
                  const appId = inst.applicationId || app.applicationId || app.id;
                  const cmds = (inst && inst.commands) || [];
                  return (
                    <div key={appId || app.name} className="composer-apps-group">
                      <div className="composer-apps-app">
                        <span className="composer-apps-icon"><SparkleIcon size={14} /></span>
                        <span>{app.name || 'App'}</span>
                      </div>
                      {cmds.length ? (
                        cmds.map((c) => (
                          <button
                            key={c.name}
                            type="button"
                            className="composer-apps-cmd"
                            onClick={() => {
                              setUseAppsOpen(false);
                              insertAtCursor(`/${c.name} `);
                            }}
                          >
                            /{c.name}
                            {c.description ? <span>{c.description}</span> : null}
                          </button>
                        ))
                      ) : (
                        <div className="composer-apps-empty">No commands</div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="composer-apps-empty">No apps are installed in this server yet.</div>
            )}
          </div>
        ) : null}
        {timeSuggest ? (
          <div className="command-menu time-menu" role="listbox" aria-label="Insert timestamp" data-testid="time-helper">
            {[
              ['Now', 't', 0],
              ['In 1 hour', 't', 3600],
              ['Today (long)', 'f', 0],
              ['Relative now', 'R', 0],
              ['In 1 day', 'f', 86400],
            ].map(([label, style, offset]) => {
              const sec = Math.floor(Date.now() / 1000) + offset;
              return (
                <button
                  key={label}
                  type="button"
                  role="option"
                  className="command-item"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const m = /(@time)(\s*)$/i.exec(draft);
                    const tokenLen = m ? m[0].length : 0;
                    insertAtCursor(`<t:${sec}:${style}> `, tokenLen);
                    setTimeSuggest(false);
                  }}
                >
                  <span className="command-name">{label}</span>
                  <span className="command-desc">{`<t:${sec}:${style}>`}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        {cmdList.length ? (
          <div className="command-menu" role="listbox" aria-label="Slash commands">
            {cmdList.map((c, i) => (
              <button
                key={`${c.builtin ? 'b' : 'a'}-${c.id || c.name}`}
                type="button"
                role="option"
                aria-selected={i === cmdIndex}
                className={`command-item ${i === cmdIndex ? 'active' : ''}`}
                onMouseEnter={() => setCmdIndex(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => chooseCommand(c)}
              >
                <span className="command-name">/{c.name}</span>
                <span className="command-desc">{c.description}</span>
                <span className="command-usage">{c.usage}</span>
              </button>
            ))}
          </div>
        ) : null}
        {emojiQuery && emojiResults.length ? (
          <div className="emoji-autocomplete" role="listbox" aria-label="Emoji suggestions">
            {emojiResults.map((item, i) => (
              <button
                key={item.e}
                type="button"
                role="option"
                aria-selected={i === emojiIndex}
                className={`emoji-suggestion ${i === emojiIndex ? 'active' : ''}`}
                onMouseEnter={() => setEmojiIndex(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pickAutocomplete(item)}
              >
                <span className="emoji-suggestion-char">
                  {item.custom && item.custom.url ? (
                    <img className="emoji-custom-img" src={mediaUrl(item.custom.url)} alt="" draggable="false" />
                  ) : (
                    item.e
                  )}
                </span>
                <span className="emoji-suggestion-name">:{item.n}:</span>
              </button>
            ))}
          </div>
        ) : null}
        {replyTarget ? (
          <div className="reply-bar">
            <ReplyIcon size={15} />
            <span className="reply-bar-text">
              Replying to <strong>@{replyTarget.author?.displayName || replyTarget.author?.username}</strong>
              <span className="reply-bar-snippet">{String(replyTarget.content || '').slice(0, 90)}</span>
            </span>
            <button aria-label="Cancel reply" onClick={() => setReplyTarget(null)}>
              <CloseIcon size={16} />
            </button>
          </div>
        ) : null}
        {reactionPicker ? (
          <div
            className="reaction-quickbar reaction-popout-anchor"
            style={{
              left: Math.max(8, Math.min(window.innerWidth - 440, reactionPicker.x)),
              top: Math.max(8, Math.min(window.innerHeight - 48, reactionPicker.y)),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="reaction-popout" aria-label="Add reaction">
              <EmojiPicker
                reactionMode
                customEmojis={customEmojis}
                currentUser={user}
                onPick={(char) => {
                  const target = messages.find((m) => m.id === reactionPicker.messageId);
                  if (target) reactWithPop(target, char);
                  setReactionPicker(null);
                }}
                onClose={() => setReactionPicker(null)}
              />
            </div>
          </div>
        ) : null}
        <ComposerAttachments
          items={attachments}
          onRemove={removeAttachment}
          onRetry={retryAttachment}
          onToggleSpoiler={toggleAttachmentSpoiler}
        />
        {voiceOpen ? (
          <VoiceRecorder
            onCancel={() => setVoiceOpen(false)}
            onToast={onToast}
            onSend={async (res) => {
              const mime = res.blob.type || 'audio/wav';
              const ext = /wav/i.test(mime) ? 'wav' : /ogg/i.test(mime) ? 'ogg' : /mp4/i.test(mime) ? 'm4a' : 'webm';
              const file = new File([res.blob], `voice-message.${ext}`, { type: mime });
              const up = await uploadFileWithProgress(file, { channelId: channel.id });
              if (!up || !up.id) throw new Error('Could not upload the voice message');
              let localUrl = '';
              try {
                localUrl = URL.createObjectURL(res.blob);
              } catch {
                localUrl = '';
              }
              const replyId = replyTarget ? replyTarget.id : null;
              await onSend('', replyId, {
                attachmentIds: [up.id],
                voiceDurationMs: res.durationMs,
                waveform: res.waveform,
                voiceLocalUrl: localUrl,
                voiceLocalMime: mime,
                voiceLocalName: `voice-message.${ext}`,
              });
              setVoiceOpen(false);
              setReplyTarget(null);
              return true;
            }}
          />
        ) : null}
        <div className="composer">
          {dragOver ? (
            <div className="attach-drop" aria-hidden="true">
              <ClipIcon size={28} />
              <span>Drop files to upload</span>
            </div>
          ) : null}
          <input
            ref={attachInputRef}
            type="file"
            multiple
            hidden
            aria-label="Upload files"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          {composerMenu ? (
            <div className="composer-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setComposerMenu(false);
                  if (attachInputRef.current) attachInputRef.current.click();
                }}
              >
                <ClipIcon size={18} />
                <span>Upload a File</span>
              </button>
              {!isDm && onCreateThread ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setComposerMenu(false);
                    onCreateThread(null);
                  }}
                >
                  <ThreadIcon size={18} />
                  <span>Create Thread</span>
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setComposerMenu(false);
                  setPollOpen(true);
                }}
              >
                <PollIcon size={18} />
                <span>Create Poll</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setComposerMenu(false);
                  applySpoilerFromMenu();
                }}
              >
                <EyeOffIcon size={18} />
                <span>Spoiler</span>
              </button>
              {!isDm ? (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="composer-use-apps"
                  onClick={() => {
                    setComposerMenu(false);
                    setUseAppsOpen(true);
                  }}
                >
                  <SparkleIcon size={18} />
                  <span>Use Apps</span>
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                data-testid="voice-mic-btn"
                onClick={() => {
                  setComposerMenu(false);
                  if (postingDisabled) return;
                  setVoiceOpen(true);
                  setEmojiOpen(false);
                }}
              >
                <MicIcon size={18} />
                <span>Record Voice Message</span>
              </button>
            </div>
          ) : null}
          <button
            type="button"
            className="composer-plus"
            aria-label="More options"
            title="More options"
            onClick={() => setComposerMenu((v) => !v)}
          >
            <PlusIcon size={20} />
          </button>
          <div className={`composer-field ${draftMentions.length ? 'has-mentions' : ''}`}>
            <div className="composer-mirror" aria-hidden="true" ref={mirrorRef} data-testid="composer-mirror">
              {draftHighlight.map((part, i) =>
                part.hit ? (
                  <mark key={i} className={`draft-mention ${part.kind}`}>
                    {part.text}
                  </mark>
                ) : (
                  <React.Fragment key={i}>{part.text}</React.Fragment>
                )
              )}
              {'\u200b'}
            </div>
            <textarea
              ref={taRef}
              rows={1}
              value={draft}
              onChange={onDraftChange}
              onKeyDown={onKeyDown}
              onScroll={(e) => {
                if (mirrorRef.current) mirrorRef.current.scrollTop = e.target.scrollTop;
              }}
              onPaste={(e) => {
                const cd = e.clipboardData;
                if (!cd) return;
                let files = Array.from(cd.files || []);
                if (!files.length && cd.items) {
                  files = Array.from(cd.items)
                    .filter((it) => it.kind === 'file')
                    .map((it) => it.getAsFile())
                    .filter(Boolean);
                }
                if (files.length) {
                  e.preventDefault();
                  addFiles(files);
                }
              }}
              placeholder={postingDisabled ? 'Accept the server rules to chat' : composerPlaceholder}
              aria-label={composerPlaceholder}
              disabled={postingDisabled}
              maxLength={4000}
            />
          </div>
          {draft.length > 0 ? (
            <span
              className={`composer-char-count ${draft.length >= 4000 ? 'limit' : draft.length > 3500 ? 'warn' : ''}`}
              data-testid="char-counter"
              aria-live="polite"
            >
              {draft.length >= 3500 || draft.length === 0 ? `${draft.length}/4000` : ''}
            </span>
          ) : null}
          <div className="composer-right">
            <button
              className="composer-icon composer-gif"
              aria-label="GIF"
              title="GIFs"
              onClick={() => openPickerWithTab('gif')}
            >
              <GIFIcon size={22} />
            </button>
            <button
              className="composer-icon composer-sticker"
              aria-label="Sticker"
              title="Stickers"
              onClick={() => openPickerWithTab('stickers')}
            >
              <StickerIcon size={22} />
            </button>
            <button
              className="composer-icon"
              aria-label="Emoji"
              title="Emoji"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => {
                if (emojiOpen && pickerTab === null) {
                  setEmojiOpen(false);
                } else {
                  openPickerWithTab(null);
                }
              }}
            >
              <SmileIcon size={22} />
            </button>
          </div>
        </div>
      </div>

      {everyoneConfirm ? (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setEveryoneConfirm(null)}>
          <div className="modal confirm-modal" role="alertdialog" aria-modal="true" data-testid="everyone-confirm">
            <h2 className="modal-title">Mention @{everyoneConfirm.kind}?</h2>
            <p className="modal-subtitle">
              {everyoneConfirm.kind === 'here'
                ? 'This will notify everyone currently online in this channel.'
                : 'This will notify everyone in this channel.'}
            </p>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setEveryoneConfirm(null)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                data-testid="everyone-confirm-yes"
                onClick={() => {
                  const c = everyoneConfirm;
                  setEveryoneConfirm(null);
                  insertMention(c.insert, c.start, c.end);
                }}
              >
                Mention
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {lightbox ? (
        <Lightbox src={lightbox.src} alt={lightbox.alt} spoiler={!!lightbox.spoiler} onClose={() => setLightbox(null)} />
      ) : null}
      {menu ? <ContextMenu x={menu.x} y={menu.y} items={menu.items} header={menu.header} onClose={() => setMenu(null)} /> : null}
      {reactionsModal ? (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setReactionsModal(null)}>
          <div className="modal reactions-modal" role="dialog" aria-modal="true" aria-label="Reactions">
            <h2 className="modal-title">Reactions</h2>
            <div className="reactions-modal-list">
              {(reactionsModal.message.reactions || []).map((r) => {
                const names = (r.users || [])
                  .map((id) => {
                    const u = ctx.usersById[id];
                    return u ? u.displayName || u.username : null;
                  })
                  .filter(Boolean);
                return (
                  <div className="reactions-modal-row" key={r.emoji}>
                    <span className="reactions-modal-emoji">{r.emoji}</span>
                    <span className="reactions-modal-users">{names.length ? names.join(', ') : `${r.count}`}</span>
                    <span className="reactions-modal-count">{r.count}</span>
                  </div>
                );
              })}
            </div>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setReactionsModal(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {deleteConfirm ? (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setDeleteConfirm(null)}>
          <div className="modal confirm-modal" role="alertdialog" aria-modal="true">
            <h2 className="modal-title">Delete message</h2>
            <p className="modal-subtitle">Are you sure you want to delete this message? This can't be undone.</p>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setDeleteConfirm(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={confirmDelete}>
                Delete
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {pollOpen ? (
        <PollModal
          channel={channel}
          onClose={() => setPollOpen(false)}
          onCreated={(res) => {
            setPollOpen(false);
            onPollCreated && onPollCreated(res);
          }}
          toast={(t) => onToast && onToast(t)}
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// member list
// ---------------------------------------------------------------------------

function memberActivityText(member) {
  const cs = member.user && member.user.customStatus;
  if (cs && (cs.text || cs.emoji)) {
    if (cs.expiresAt && cs.expiresAt < Date.now()) return '';
    return `${cs.emoji ? `${cs.emoji} ` : ''}${cs.text || ''}`.trim();
  }
  return '';
}

function MemberRow({ member, guild, meId, onMemberClick, onMemberContextMenu, prioritySpeaker = false, serverTag, onOpenServerTag, onAdoptTag }) {
  const name = (member.nickname || member.user.displayName || member.user.username) || member.user.username;
  const owner = member.user.id === guild.ownerId;
  const topRole = topRoleForMember(member.roles, guild.roles, guild.id);
  const roleStyle = roleTextStyle(topRole);
  const color = roleStyle.style ? roleStyle.style.color : null;
  const iconRole = topRoleForMemberIcon(member.roles, guild.roles, guild.id);
  const line = memberActivityText(member);
  const lp = useLongPress(
    ({ clientX, clientY }) =>
      onMemberContextMenu &&
      onMemberContextMenu(member, {
        clientX,
        clientY,
        preventDefault() {},
        stopPropagation() {},
      }),
    (e) => onMemberClick && onMemberClick(member, e)
  );
  return (
    <div
      className={`member-row clickable ${member.status === 'offline' ? 'offline' : ''}`}
      onContextMenu={(e) => onMemberContextMenu && onMemberContextMenu(member, e)}
      {...lp}
    >
      <Avatar user={{ ...member.user, displayName: name }} size={32} status={member.status} />
      <span className="member-row-text">
        <span className="member-name-line">
          <span
            className={`member-name ${nameCosmeticClass(member.user)} ${roleStyle.className}`}
            style={roleStyle.style || undefined}
          >
            {iconRole ? <RoleIcon role={iconRole} size={14} /> : null}
            {name}
          </span>
          {owner ? <CrownIcon size={13} className="member-crown" /> : null}
          {serverTag ? (
            <button
              type="button"
              className="server-tag"
              data-testid="server-tag"
              title="Server tag"

              onClick={(e) => {
                e.stopPropagation();
                onOpenServerTag &&
                  onOpenServerTag({ code: serverTag, guildId: guild.id, name: guild.name });
              }}
            >
              {String(serverTag).toUpperCase().slice(0, 8)}
            </button>
          ) : null}
          {prioritySpeaker ? (
            <span className="member-priority" title="Priority Speaker" aria-label="Priority Speaker">
              <CrownIcon size={13} />
            </span>
          ) : null}
          {String(member.user.id) === String(meId) && !member.tagAdopted && Array.isArray(guild.tags) && guild.tags[0] ? (
            <button
              type="button"
              className="server-tag server-tag-adopt"
              data-testid="server-tag-adopt"
              title="Adopt this server's tag to show it next to your name"
              onClick={(e) => {
                e.stopPropagation();
                onAdoptTag && onAdoptTag(true);
              }}
            >
              Adopt {String(guild.tags[0]).toUpperCase().slice(0, 8)}
            </button>
          ) : null}
          {String(member.user.id) === String(meId) && member.tagAdopted ? (
            <button
              type="button"
              className="server-tag server-tag-unadopt"
              data-testid="server-tag-unadopt"
              title="Stop showing this server's tag"
              onClick={(e) => {
                e.stopPropagation();
                onAdoptTag && onAdoptTag(false);
              }}
            >
              Unadopt
            </button>
          ) : null}
        </span>
        {line ? <span className="member-subline">{line}</span> : null}
      </span>
    </div>
  );
}

function MemberList({ guild, userId, onMemberClick, onMemberContextMenu, prioritySpeakerIds, width, onOpenServerTag, onAdoptTag }) {
  const [query, setQuery] = useState('');
  const members = useMemo(() => {
    const list = (guild.members || []).filter((m) => m && m.user);
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => {
      const name = (m.nickname || m.user.displayName || m.user.username || '').toLowerCase();
      const sub = memberActivityText(m).toLowerCase();
      return name.includes(q) || (m.user.username || '').toLowerCase().includes(q) || sub.includes(q);
    });
  }, [guild.members, query]);

  const online = members.filter((m) => m.status !== 'offline');
  const offline = members.filter((m) => m.status === 'offline');

  const row = (m) => (
    <MemberRow
      key={m.user.id}
      member={m}
      guild={guild}
      meId={userId}
      onMemberClick={onMemberClick}
      onMemberContextMenu={onMemberContextMenu}
      prioritySpeaker={!!(prioritySpeakerIds && prioritySpeakerIds.has(String(m.user.id)))}
      serverTag={m.tagAdopted ? m.serverTag || (Array.isArray(guild.tags) && guild.tags[0]) || null : null}
      onOpenServerTag={onOpenServerTag}
      onAdoptTag={onAdoptTag}
    />
  );

  // Discord's member list: hoisted role groups first (badge + role name +
  // count), then Members (everyone online without a hoisted role), then
  // Offline. Every group header is a role badge + count.
  const hoisted = (guild.roles || [])
    .filter((r) => r && r.id !== guild.id && r.hoist)
    .sort((a, b) => (b.position || 0) - (a.position || 0));

  const groups = [];
  const assigned = new Set();
  for (const role of hoisted) {
    const membersForRole = online.filter((m) => {
      if (assigned.has(m.user.id)) return false;
      return (m.roles || []).includes(role.id);
    });
    if (!membersForRole.length) continue;
    membersForRole.forEach((m) => assigned.add(m.user.id));
    groups.push({
      key: role.id,
      label: role.name,
      role,
      color: roleColorHex(role.color),
      icon: role.icon || null,
      count: membersForRole.length,
      members: membersForRole,
    });
  }
  const restOnline = online.filter((m) => !assigned.has(m.user.id));
  if (restOnline.length) {
    groups.push({
      key: 'online',
      label: 'Online',
      count: restOnline.length,
      members: restOnline,
    });
  }
  if (offline.length) {
    groups.push({
      key: 'offline',
      label: 'Offline',
      count: offline.length,
      members: offline,
      dim: true,
    });
  }

  return (
    <aside
      className="members"
      aria-label="Member list"
      style={width ? { width: `${width}px`, flexBasis: `${width}px` } : undefined}
    >
      <div className="members-search">
        <input
          aria-label="Search members"
          placeholder="Search members"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="members-scroll" tabIndex={0} aria-label="Members">
        {groups.length === 0 ? (
          <div className="members-empty">No members match that search.</div>
        ) : (
          groups.map((g) => (
            <div key={g.key} className={`member-section ${g.dim ? 'member-section-dim' : ''}`}>
              <div
                className="member-group member-group-head"
                style={g.color ? { color: g.color } : undefined}
                data-testid={`member-group-${g.key}`}
              >
                {g.icon ? <RoleIcon icon={g.icon} size={14} /> : g.role ? <span className="member-group-dot" style={{ background: g.color || 'var(--muted-2)' }} /> : null}
                <span className="member-group-label">{g.label}</span>
                <span className="member-group-count" aria-label={`${g.count} members`}>— {g.count}</span>
              </div>
              {g.members.map(row)}
            </div>
          ))
        )}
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
        <button className="server-option" onClick={() => goto('explore')}>
          <span className="server-option-icon explore">
            <ParallaxMark size={28} />
          </span>
          <span className="server-option-body">
            <strong>Explore public servers</strong>
            <small>Browse the Discovery directory and find a community.</small>
          </span>
        </button>
      </div>
    </Modal>
  );
}

function CreateServerModal({ onClose, onSubmit, goto }) {
  const [name, setName] = useState('');
  const [iconFile, setIconFile] = useState(null);
  const [iconPreview, setIconPreview] = useState('');
  const [serverFor, setServerFor] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(
    () => () => {
      if (iconPreview) {
        try {
          URL.revokeObjectURL(iconPreview);
        } catch {
          /* ignore */
        }
      }
    },
    [iconPreview]
  );

  function pickIcon(file) {
    if (!file) return;
    if (iconPreview) {
      try {
        URL.revokeObjectURL(iconPreview);
      } catch {
        /* ignore */
      }
    }
    setIconFile(file);
    setIconPreview(URL.createObjectURL(file));
  }

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(name.trim(), { iconFile });
    } catch (err) {
      setError(err.message || 'Could not create the server');
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Create Your Server"
      subtitle="Give your new server a name. You can add more channels and invite people after."
      onClose={onClose}
    >
      <form onSubmit={submit} data-testid="create-server-form">
        <div className="field">
          <label>SERVER ICON (OPTIONAL)</label>
          <div className="create-server-icon-row">
            <span
              className="create-server-icon"
              data-testid="create-server-icon-preview"
              style={iconPreview ? { backgroundImage: `url(${iconPreview})` } : undefined}
            >
              {iconPreview ? null : (name.trim() || 'S').slice(0, 2).toUpperCase()}
            </span>
            <label className="btn btn-ghost btn-small">
              {iconFile ? 'Change icon' : 'Upload icon'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                hidden
                aria-label="Upload server icon"
                data-testid="server-icon-input"
                onChange={(e) => {
                  pickIcon(e.target.files && e.target.files[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {iconFile ? (
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => {
                  setIconFile(null);
                  setIconPreview('');
                }}
              >
                Remove
              </button>
            ) : null}
          </div>
        </div>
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
        <div className="field create-server-more" data-testid="create-server-tell-us-more">
          <label>TELL US MORE ABOUT YOUR SERVER</label>
          <div className="create-server-more-hint">
            In order to help you with your setup, is your new server for just a few friends or a larger community?
          </div>
          <div className="create-server-more-grid" role="radiogroup" aria-label="Tell us more about your server">
            <button
              type="button"
              role="radio"
              aria-checked={serverFor === 'community'}
              className={`create-server-for-option ${serverFor === 'community' ? 'active' : ''}`}
              data-testid="create-server-for-community"
              onClick={() => setServerFor(serverFor === 'community' ? null : 'community')}
            >
              <span className="create-server-for-emoji" aria-hidden="true">🌍</span>
              <span className="create-server-for-copy">
                <strong>For a club or community</strong>
                <span>Roles and discovery tools for larger groups.</span>
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={serverFor === 'friends'}
              className={`create-server-for-option ${serverFor === 'friends' ? 'active' : ''}`}
              data-testid="create-server-for-friends"
              onClick={() => setServerFor(serverFor === 'friends' ? null : 'friends')}
            >
              <span className="create-server-for-emoji" aria-hidden="true">💗</span>
              <span className="create-server-for-copy">
                <strong>For me and my friends</strong>
                <span>A cozy spot with a few channels for you and your crew.</span>
              </span>
            </button>
          </div>
          <div className="settings-row-hint">
            Not sure? You can <button type="button" className="link-btn" onClick={() => setServerFor(null)}>skip this question for now</button>.
          </div>
        </div>
        {error ? <div className="field-error">{error}</div> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || name.trim().length < 2}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
      <div className="create-server-invite-row">
        <div className="create-server-invite-title">Have an invite already?</div>
        <button type="button" className="btn btn-ghost create-server-join" onClick={() => goto('join')}>
          Join a Server
        </button>
      </div>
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

// Discord's Create Channel modal: three described types, a name field with an
// emoji button, a Private Channel toggle, and a two-step Next → Add members.
const CREATE_CHANNEL_TYPES = [
  { type: 0, label: 'Text', hint: 'Send messages, images, GIFs, emoji, opinions, and puns' },
  { type: 2, label: 'Voice', hint: 'Hang out together with voice, video, and screen share' },
  { type: 15, label: 'Forum', hint: 'Create a space for organized discussions' },
];
const VIEW_CHANNEL_BIT = 1n << 10n;
const CHANNEL_MUTE_OPTIONS = [
  { label: 'For 15 Minutes', seconds: 900 },
  { label: 'For 1 Hour', seconds: 3600 },
  { label: 'For 3 Hours', seconds: 10800 },
  { label: 'For 8 Hours', seconds: 28800 },
  { label: 'For 24 Hours', seconds: 86400 },
];

function LockGlyph({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M7 10V8a5 5 0 0 1 10 0v2h1.2c.7 0 1.3.6 1.3 1.3v8.4c0 .7-.6 1.3-1.3 1.3H5.8c-.7 0-1.3-.6-1.3-1.3v-8.4c0-.7.6-1.3 1.3-1.3H7Zm2 0h6V8a3 3 0 0 0-6 0v2Z"
        fill="currentColor"
      />
    </svg>
  );
}

function CreateChannelModal({
  onClose,
  onSubmit,
  initialType = 0,
  initialParentId = null,
  categories = [],
  members = [],
  roles = [],
}) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [type, setType] = useState(() => {
    const t = Number(initialType);
    return CREATE_CHANNEL_TYPES.some((x) => x.type === t) ? t : 0;
  });
  const [parentId, setParentId] = useState(initialParentId || '');
  const [isPrivate, setIsPrivate] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [pickedRoles, setPickedRoles] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);

  const parentCategory = categories.find((c) => String(c.id) === String(parentId)) || null;
  const inCategory = parentCategory ? ` in ${parentCategory.name}` : '';
  const currentType = CREATE_CHANNEL_TYPES.find((t) => t.type === Number(type)) || CREATE_CHANNEL_TYPES[0];

  async function submitStepOne(e) {
    e.preventDefault();
    if (!name.trim()) return;
    if (isPrivate) {
      setStep(2);
      return;
    }
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(name.trim(), type, parentId || null);
    } catch (err) {
      setError(err.message || 'Could not create the channel');
      setBusy(false);
    }
  }

  // Step 2 submits the channel; the parent handles applying the private
  // overwrites (see handleCreateChannel).
  async function submitStepTwo(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(name.trim(), type, parentId || null, {
        isPrivate: true,
        members: selectedMembers,
        roles: pickedRoles,
      });
    } catch (err) {
      setError(err.message || 'Could not create the channel');
      setBusy(false);
    }
  }

  const filteredMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    return (members || [])
      .filter((m) => m && m.user)
      .filter((m) => {
        if (!q) return true;
        const hay = `${m.user.username || ''} ${m.user.displayName || ''} ${m.nickname || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 50);
  }, [members, memberQuery]);

  const roleOptions = useMemo(
    () => (roles || []).filter((r) => r && r.id !== undefined && r.name),
    [roles]
  );

  if (step === 2) {
    return (
      <Modal title={null} hideClose onClose={onClose} className="create-channel-modal">
        <form onSubmit={submitStepTwo}>
          <div className="discord-modal-head">
            <h2 className="discord-modal-title">Add members or roles</h2>
            <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
              <CloseIcon size={18} />
            </button>
          </div>
          <div className="cc-step2-channel">
            {type === 2 ? <VolumeIcon size={16} /> : type === 15 ? <ThreadIcon size={16} /> : <HashIcon size={16} />}
            <span>{name.trim()}</span>
          </div>
          <div className="field">
            <input
              value={memberQuery}
              onChange={(e) => setMemberQuery(e.target.value)}
              placeholder="e.g. Moderators, @wumpus"
              autoFocus
            />
            <div className="cc-helper">Add individual members by starting with @, or type a role name</div>
          </div>
          <div className="cc-group-title">Roles</div>
          <div className="cc-role-row empty">
            <span className="cc-check" aria-hidden="true">
              <CheckIcon size={14} />
            </span>
            <span className="cc-role-copy">
              <span>You haven't created any roles yet</span>
            </span>
          </div>
          {roleOptions.length ? (
            <div className="cc-option-list">
              {roleOptions.map((r) => {
                const on = pickedRoles.includes(r.id);
                return (
                  <label key={r.id} className={`cc-option-row ${on ? 'on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        setPickedRoles((prev) => (on ? prev.filter((x) => x !== r.id) : [...prev, r.id]))
                      }
                    />
                    <span className="cc-option-check">{on ? <CheckIcon size={14} /> : null}</span>
                    <span className="cc-role-dot" style={{ background: r.color || '#99aab5' }} />
                    <span className="cc-option-name">{r.name}</span>
                  </label>
                );
              })}
            </div>
          ) : null}
          <div className="cc-group-title">Members</div>
          {filteredMembers.length ? (
            <div className="cc-option-list">
              {filteredMembers.map((m) => {
                const on = selectedMembers.includes(m.user.id);
                return (
                  <label key={m.user.id} className={`cc-option-row ${on ? 'on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        setSelectedMembers((prev) =>
                          on ? prev.filter((x) => x !== m.user.id) : [...prev, m.user.id]
                        )
                      }
                    />
                    <span className="cc-option-check">{on ? <CheckIcon size={14} /> : null}</span>
                    <Avatar user={m.user} size={24} />
                    <span className="cc-option-name">{m.nickname || m.user.displayName || m.user.username}</span>
                    <span className="cc-option-sub">{m.user.username}</span>
                  </label>
                );
              })}
            </div>
          ) : (
            <div className="cc-helper">No members match that search.</div>
          )}
          {error ? <div className="field-error">{error}</div> : null}
          <div className="modal-actions cc-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>
              Back
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Creating…' : 'Skip'}
            </button>
          </div>
        </form>
      </Modal>
    );
  }

  return (
    <Modal title={null} hideClose onClose={onClose} className="create-channel-modal">
      <form onSubmit={submitStepOne}>
        <div className="discord-modal-head">
          <h2 className="discord-modal-title">Create Channel</h2>
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>
        <div className="discord-modal-subtitle">in {parentCategory ? parentCategory.name : 'Text Channels'}</div>
        <div className="cc-section-title">Channel Type</div>
        <div className="cc-type-list" role="radiogroup" aria-label="Channel type">
          {CREATE_CHANNEL_TYPES.map((t) => {
            const active = Number(type) === t.type;
            return (
              <button
                type="button"
                key={t.type}
                role="radio"
                aria-checked={active}
                className={`cc-type-row ${active ? 'active' : ''}`}
                onClick={() => setType(t.type)}
              >
                <span className={`cc-radio ${active ? 'on' : ''}`} aria-hidden="true" />
                <span className="cc-type-copy">
                  <span className="cc-type-name">
                    {t.type === 15 ? <ThreadIcon size={18} /> : t.type === 2 ? <VolumeIcon size={18} /> : <HashIcon size={18} />}
                    {t.label}
                  </span>
                  <span className="cc-type-hint">{t.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="cc-section-title">Channel Name</div>
        <div className="cc-name-wrap">
          <span className="cc-name-icon">
            {type === 15 ? <ThreadIcon size={16} /> : type === 2 ? <VolumeIcon size={16} /> : <HashIcon size={16} />}
          </span>
          <input
            id="channel-name"
            className="cc-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="new-channel"
            maxLength={100}
            autoFocus
            required
          />
          <button
            type="button"
            className="cc-name-emoji"
            aria-label="Insert emoji"
            onClick={() => setEmojiOpen((v) => !v)}
          >
            <SmileIcon size={18} />
          </button>
          {emojiOpen ? (
            <div className="cc-emoji-pop">
              <EmojiPicker
                onPick={(char) => {
                  setName((v) => (v + char).slice(0, 100));
                  setEmojiOpen(false);
                }}
                onClose={() => setEmojiOpen(false)}
              />
            </div>
          ) : null}
        </div>
        <div className="cc-private-row">
          <span className="cc-private-copy">
            <span className="cc-private-title">
              <LockGlyph size={14} />
              Private Channel
            </span>
            <span className="cc-helper">
              Only selected members and roles will be able to view this channel.
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={isPrivate}
            aria-label="Private Channel"
            className={`cc-switch ${isPrivate ? 'on' : ''}`}
            onClick={() => setIsPrivate((v) => !v)}
          >
            <span className="cc-switch-knob" />
          </button>
        </div>
        {/* Discord's Create Channel modal has no CATEGORY select: the category
            comes from where you opened it (the "+" on a category sets
            initialParentId, shown in the "in <category>" subtitle). */}
        {error ? <div className="field-error">{error}</div> : null}
        <div className="modal-actions cc-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : isPrivate ? 'Next' : 'Create Channel'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Discord's Create Category modal: Category Name + emoji button, Private
// Category toggle with the "linked channels match this setting" helper.
function CreateCategoryModal({ onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(name.trim(), isPrivate);
    } catch (err) {
      setError(err.message || 'Could not create the category');
      setBusy(false);
    }
  }

  return (
    <Modal title={null} hideClose onClose={onClose} className="create-channel-modal">
      <form onSubmit={submit}>
        <div className="discord-modal-head">
          <h2 className="discord-modal-title">Create Category</h2>
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>
        <div className="cc-section-title">Category Name</div>
        <div className="cc-name-wrap">
          <input
            id="category-name"
            className="cc-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New Category"
            maxLength={100}
            autoFocus
            required
          />
          <button
            type="button"
            className="cc-name-emoji"
            aria-label="Insert emoji"
            onClick={() => setEmojiOpen((v) => !v)}
          >
            <SmileIcon size={18} />
          </button>
          {emojiOpen ? (
            <div className="cc-emoji-pop">
              <EmojiPicker
                onPick={(char) => {
                  setName((v) => (v + char).slice(0, 100));
                  setEmojiOpen(false);
                }}
                onClose={() => setEmojiOpen(false)}
              />
            </div>
          ) : null}
        </div>
        <div className="cc-private-row">
          <span className="cc-private-copy">
            <span className="cc-private-title">
              <LockGlyph size={14} />
              Private Category
            </span>
            <span className="cc-helper">
              By making a category private, only select members and roles will be able to view this category. Linked
              channels in this category will automatically match to this setting.
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={isPrivate}
            aria-label="Private Category"
            className={`cc-switch ${isPrivate ? 'on' : ''}`}
            onClick={() => setIsPrivate((v) => !v)}
          >
            <span className="cc-switch-knob" />
          </button>
        </div>
        {error ? <div className="field-error">{error}</div> : null}
        <div className="modal-actions cc-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Create Category'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function InviteModal({ invite, guild, onClose, onCreate }) {
  const [current, setCurrent] = useState(invite);
  const [copied, setCopied] = useState(false);
  const [expiry, setExpiry] = useState('0');
  const [maxUses, setMaxUses] = useState('0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [friends, setFriends] = useState([]);
  const [search, setSearch] = useState('');
  const [sentIds, setSentIds] = useState(() => ({}));
  const [sendingId, setSendingId] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const url = `${window.location.origin}/invite/${current.code}`;
  const codeLabel = current.code;

  useEffect(() => {
    if (invite) setCurrent(invite);
  }, [invite]);

  useEffect(() => {
    let alive = true;
    fetchFriends()
      .then((d) => {
        if (!alive) return;
        setFriends(Array.isArray(d && d.friends) ? d.friends : []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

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

  async function generate() {
    if (busy || !onCreate) return;
    setBusy(true);
    setError('');
    try {
      const hours = Number(expiry);
      const next = await onCreate({
        maxUses: Number(maxUses) || 0,
        ...(hours > 0 ? { expiresAt: Date.now() + hours * 3600 * 1000 } : {}),
      });
      if (next) setCurrent(next);
      setEditOpen(false);
    } catch (err) {
      setError(err.message || 'Could not create an invite');
    } finally {
      setBusy(false);
    }
  }

  async function inviteFriend(f) {
    const u = f.user || f;
    if (!u || !u.id || sendingId) return;
    setSendingId(u.id);
    try {
      if (u.username) {
        // Best-effort friend request so the recipient sees an invite ping.
        await sendFriendRequestWithNote(u.username, `Join me on Parallax: ${url}`).catch(() => {});
      }
      setSentIds((prev) => ({ ...prev, [u.id]: true }));
    } finally {
      setSendingId(null);
    }
  }

  const filtered = friends.filter((f) => {
    const u = f.user || f;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (u.displayName || '').toLowerCase().includes(q) || (u.username || '').toLowerCase().includes(q);
  });

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal invite-modal" role="dialog" aria-modal="true" aria-label={`Invite friends to ${guild.name}`}>
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Invite friends to {guild.name}</h2>
        <p className="modal-subtitle invite-subtitle">
          Recipients will join your server.
        </p>
        <div className="invite-friend-search">
          <SearchIcon size={16} />
          <input
            aria-label="Search for friends"
            placeholder="Search for friends"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="invite-friend-list" data-testid="invite-friend-list">
          {filtered.length === 0 ? (
            <div className="invite-friend-empty">
              {friends.length === 0 ? 'Add some friends first, or share the invite link below.' : 'No friends match that search.'}
            </div>
          ) : (
            filtered.map((f) => {
              const u = f.user || f;
              const sent = !!sentIds[u.id];
              return (
                <div className="invite-friend-row" key={u.id} data-testid={`invite-friend-${u.id}`}>
                  <Avatar user={u} size={32} status={u.status || null} />
                  <span className="invite-friend-text">
                    <strong>{u.displayName || u.username}</strong>
                    <span>@{u.username}</span>
                  </span>
                  <button
                    type="button"
                    className={`btn btn-small invite-friend-btn ${sent ? 'is-sent' : 'btn-primary'}`}
                    disabled={sent || sendingId === u.id}
                    onClick={() => inviteFriend(f)}
                  >
                    {sent ? 'Sent' : 'Invite'}
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="invite-other">
          <div className="invite-other-title">Or, send a server invite link to a friend</div>
          <div className="invite-code-row">
            <span className="invite-code-chip">
              Code: <span id="invite-code">{codeLabel}</span>
            </span>
          </div>
          <div className="invite-link-row">
            <input id="invite-url" readOnly value={url} aria-label="Invite link" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-primary btn-small" onClick={copy}>
              {copied ? 'Copied!' : 'Copy'}
            </button>
          </div>
          <p className="invite-hint">
            Your invite link{current.expiresAt ? ` expires ${new Date(current.expiresAt).toLocaleString()}` : ' never expires'}.
            {onCreate ? (
              <button type="button" className="invite-edit-link" onClick={() => setEditOpen((v) => !v)}>
                Edit invite link
              </button>
            ) : null}
          </p>
        </div>
        {onCreate ? (
          <div className="invite-options">
            <div className="invite-options-row">
              <div className="field">
                <label htmlFor="invite-expiry">EXPIRE AFTER</label>
                <select id="invite-expiry" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                  <option value="0">Never</option>
                  <option value="1">1 hour</option>
                  <option value="24">1 day</option>
                  <option value="168">7 days</option>
                  <option value="720">30 days</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="invite-max-uses">MAX NUMBER OF USES</label>
                <select id="invite-max-uses" value={maxUses} onChange={(e) => setMaxUses(e.target.value)}>
                  <option value="0">No limit</option>
                  <option value="1">1 use</option>
                  <option value="5">5 uses</option>
                  <option value="10">10 uses</option>
                  <option value="25">25 uses</option>
                </select>
              </div>
            </div>
            {error ? <div className="auth-error">{error}</div> : null}
            <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={generate}>
              {busy ? 'Generating…' : 'Generate New Link'}
            </button>
          </div>
        ) : null}
      </div>
    </div>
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

function BulkLeaveModal({ dms, user, onClose, onLeft, onToast }) {
  const groups = (dms || []).filter((d) => d.type === 3 && String(d.ownerId) !== String(user.id));
  const [selected, setSelected] = useState(() => new Set(groups.map((g) => g.id)));
  const [busy, setBusy] = useState(false);

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    if (busy || !selected.size) return;
    setBusy(true);
    let left = 0;
    for (const id of [...selected]) {
      try {
        await deleteChannel(id);
        onLeft?.(id);
        left += 1;
      } catch (err) {
        onToast?.(err.message || 'Could not leave that group');
      }
    }
    setBusy(false);
    if (left) onToast?.(`Left ${left} group DM${left === 1 ? '' : 's'}`, 'success');
    onClose?.();
  }

  return (
    <Modal
      title="Leave group DMs"
      subtitle="Pick the group conversations you no longer need. 1:1 DMs are not touched."
      onClose={onClose}
    >
      <div className="bulk-leave-list" data-testid="bulk-leave-modal">
        {groups.length === 0 ? (
          <p className="settings-muted">You are not in any group DMs you can leave.</p>
        ) : (
          groups.map((g) => (
            <label key={g.id} className="bulk-leave-row">
              <input type="checkbox" checked={selected.has(g.id)} onChange={() => toggle(g.id)} />
              <span>{dmChannelName(g, user)}</span>
              <span className="bulk-leave-sub">{g.recipients ? `${g.recipients.length} members` : 'Group DM'}</span>
            </label>
          ))
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-danger" disabled={busy || !selected.size} onClick={submit}>
            {busy ? 'Leaving…' : `Leave ${selected.size || ''}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default function AppShell({ token, user, guildId, channelId, messageId, navigate, onLogout, onUnauthorized, onUserUpdate, pendingInvite, onInviteConsumed, theme, onThemeChange, view, friendsTab, dmId, accounts = [], onSwitchAccount, onAddAccount, onRemoveAccount }) {
  const [guilds, setGuilds] = useState([]);
  const [railPrefs, setRailPrefs] = useState(() => loadRailPrefs());
  const [customEmojis, setCustomEmojis] = useState([]);
  const [customStickers, setCustomStickers] = useState([]);
  const [builtinStickers, setBuiltinStickers] = useState([]);
  const [guildDetail, setGuildDetail] = useState(null);
  const [messages, setMessages] = useState([]);
  // Keep the signed-in user's cosmetic fields in sync across already-rendered
  // messages and member lists after they save something in Settings.
  useEffect(() => {
    const uid = user && user.id;
    if (!uid) return;
    const cosmetics = {
      displayNameStyle: user.displayNameStyle || null,
      avatarDecoration: user.avatarDecoration || null,
      nameplate: user.nameplate || null,
      profileEffect: user.profileEffect || null,
      profileWidgets: user.profileWidgets || [],
    };
    setMessages((prev) => {
      let changed = false;
      const next = prev.map((m) => {
        if (!m.author || m.author.id !== uid) return m;
        changed = true;
        return {
          ...m,
          author: {
            ...m.author,
            ...cosmetics,
            displayName: user.displayName || m.author.displayName,
            username: user.username || m.author.username,
            avatar: user.avatar ?? m.author.avatar,
          },
        };
      });
      return changed ? next : prev;
    });
    setGuilds((prev) =>
      prev.map((g) => {
        const members = g.members || [];
        if (!members.some((m) => m.user && m.user.id === uid)) return g;
        return {
          ...g,
          members: members.map((m) =>
            m.user && m.user.id === uid
              ? {
                  ...m,
                  user: {
                    ...m.user,
                    ...cosmetics,
                    displayName: user.displayName || m.user.displayName,
                    avatar: user.avatar ?? m.user.avatar,
                  },
                }
              : m
          ),
        };
      })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id, user.displayName, user.username, user.avatar, user.displayNameStyle, user.avatarDecoration, user.nameplate, user.profileEffect, user.profileWidgets]);
  const queueRef = useRef([]);
  const flushingRef = useRef(false);
  const flushQueueRef = useRef(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [typing, setTyping] = useState({});
  const [modal, setModal] = useState(null);
  const [accountsModal, setAccountsModal] = useState(false);
  const [invite, setInvite] = useState(null);
  const [toast, setToast] = useState(null);
  const [booted, setBooted] = useState(false);
  const [membersOpen, setMembersOpen] = useState(true);
  const [membersWidth, setMembersWidth] = useState(() => {
    const v = Number(storageGet('membersWidth'));
    return v >= 200 && v <= 420 ? v : 268;
  });
  useEffect(() => {
    storageSet('membersWidth', String(membersWidth));
  }, [membersWidth]);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [titleFlash, setTitleFlash] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [highlightWords, setHighlightWords] = useState([]);
  const [resyncNotice, setResyncNotice] = useState(null);
  const [resyncNonce, setResyncNonce] = useState(0);
  const disconnectedAtRef = useRef(0);
  const [serverInfo, setServerInfo] = useState(null);
  const [messageDisplay, setMessageDisplay] = useState(() => loadMessageDisplay());
  const [newDividerId, setNewDividerId] = useState(null);
  const [channelType, setChannelType] = useState(0);
  const [channelParent, setChannelParent] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [hideVoiceNames, setHideVoiceNames] = useState(() => {
    try {
      return localStorage.getItem('hide_voice_names') === '1';
    } catch {
      return false;
    }
  });
  const [hideMutedChannels, setHideMutedChannels] = useState(() => {
    try {
      return localStorage.getItem('hide_muted_channels') === '1';
    } catch {
      return false;
    }
  });
  const [settingsSection, setSettingsSection] = useState('account');
  const openSettings = useCallback((sec = 'account') => {
    setSettingsSection(sec);
    setSettingsOpen(true);
  }, []);
  const toggleHideVoiceNames = useCallback(() => {
    setHideVoiceNames((v) => {
      const next = !v;
      try {
        localStorage.setItem('hide_voice_names', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  const toggleHideMuted = useCallback(() => {
    setHideMutedChannels((v) => {
      const next = !v;
      try {
        localStorage.setItem('hide_muted_channels', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  const [guildSettingsOpen, setGuildSettingsOpen] = useState(false);
  const [guildSettingsInitialSection, setGuildSettingsInitialSection] = useState(null);
  // View Server As Role: client-side preview of what a role can see/do.
  const [rolePreview, setRolePreview] = useState(null);
  const [browseChannelsOpen, setBrowseChannelsOpen] = useState(false);
  const [rulesGate, setRulesGate] = useState(null);
  const [upcomingEvents, setUpcomingEvents] = useState([]);
  const [guildTheme, setGuildTheme] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  const [attachmentMeta, setAttachmentMeta] = useState(null);
  const [channelInfo, setChannelInfo] = useState(null);
  const [avatarLightbox, setAvatarLightbox] = useState(null);
  const [lastEvent, setLastEvent] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [threadPanel, setThreadPanel] = useState(null);
  const [threadSearchTarget, setThreadSearchTarget] = useState(null);
  const [threads, setThreads] = useState([]);
  const [serverPrivacyOpen, setServerPrivacyOpen] = useState(false);
  const [threadsInboxOpen, setThreadsInboxOpen] = useState(false);
  const [eventsOpen, setEventsOpen] = useState(false);
  const [forwardTarget, setForwardTarget] = useState(null);
  const [memberAdmin, setMemberAdmin] = useState(null);
  const [channelSettings, setChannelSettings] = useState(null);
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [voiceTextOpen, setVoiceTextOpen] = useState(true);
  const [incomingCall, setIncomingCall] = useState(null);
  const [voiceMove, setVoiceMove] = useState(null);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [pinnedDms, setPinnedDms] = useState(() => (Array.isArray(user.pinnedDms) ? user.pinnedDms : []));
  const [hiddenDms, setHiddenDms] = useState(() => {
    try {
      const raw = localStorage.getItem('parallax_hidden_dms');
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  });
  const [pinnedChannels, setPinnedChannels] = useState(() => (Array.isArray(user.pinnedChannels) ? user.pinnedChannels : []));
  const [favouriteChannels, setFavouriteChannels] = useState(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('parallax_favourite_channels') || '[]');
      return Array.isArray(raw) ? raw.map(String) : [];
    } catch {
      return [];
    }
  });
  const [mutedChannelIds, setMutedChannelIds] = useState([]);
  const [channelNotif, setChannelNotif] = useState({});
  const [bulkLeaveOpen, setBulkLeaveOpen] = useState(false);
  const [profilePopout, setProfilePopout] = useState(null);
  const [badgesModal, setBadgesModal] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [pinsModal, setPinsModal] = useState(null);

  useEffect(() => {
    if (!pinsModal) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setPinsModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinsModal]);
  const [friendsData, setFriendsData] = useState({ friends: [], incoming: [], outgoing: [] });
  const [blocks, setBlocks] = useState([]);
  const [friendsNonce, setFriendsNonce] = useState(0);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [readStates, setReadStates] = useState({});
  const [unreadLocal, setUnreadLocal] = useState({});
  const [dms, setDms] = useState([]);
  const [dmsLoaded, setDmsLoaded] = useState(false);
  const [dmModal, setDmModal] = useState(null);
  const [dmProfileClosed, setDmProfileClosed] = useState(false);
  const [notifModal, setNotifModal] = useState(null);
  const [mentionRequest, setMentionRequest] = useState(null);
  const [notifNonce, setNotifNonce] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetchNotificationSettings()
      .then((res) => {
        if (cancelled || !res) return;
        const list = res.channels || [];
        setMutedChannelIds(list.filter((x) => x.level === 'none').map((x) => String(x.id)));
        const map = {};
        for (const s of list) map[String(s.channelId ?? s.id)] = { level: s.level || 'all', mutedUntil: s.mutedUntil || null };
        setChannelNotif(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [notifNonce]);
  const isMobile = useIsMobile();
  const keyboardOpen = useVisualViewport(isMobile);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileMembersOpen, setMobileMembersOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState(view === 'friends' ? 'friends' : 'messages');
  const jumpTriedRef = useRef(null);
  const lastChannelPathRef = useRef(null);
  const conversationId = dmId || channelId;
  const myMember = useMemo(
    () => (guildDetail && guildDetail.members ? guildDetail.members.find((m) => m.user && m.user.id === user.id) : null),
    [guildDetail, user.id]
  );
  const myPerms = useMemo(() => memberPermissions(guildDetail, myMember), [guildDetail, myMember]);
  const canManageChannels = hasPerm(myPerms, 4) && !rolePreview;

  const wsRef = useRef(null);
  const handlersRef = useRef(null);
  const toastTimer = useRef(null);
  const guildsRef = useRef(guilds);
  const guildDetailRef = useRef(guildDetail);
  const guildRef = useRef(guildId);
  const channelRef = useRef(channelId);
  const guildLoadRef = useRef(null);
  const guildFailedRef = useRef(new Set());
  const friendsPresenceRef = useRef({});
  const rulesAcceptedRef = useRef({});

  guildsRef.current = guilds;
  guildDetailRef.current = guildDetail;
  guildRef.current = guildId;
  channelRef.current = conversationId;

  // Rules screening: show on a member's first visit when the server has rules
  // configured and the member has not accepted them yet.
  useEffect(() => {
    if (!guildId) {
      setRulesGate(null);
      return undefined;
    }
    if (rulesAcceptedRef.current[guildId]) {
      setRulesGate(null);
      return undefined;
    }
    let alive = true;
    (async () => {
      try {
        const rules = await fetchRules(guildId).catch(() => null);
        if (!alive) return;
        const rulesOn = !!(rules && rules.enabled && !rules.accepted);
        if (rulesOn) {
          setRulesGate({ guildId, rules: rules || { enabled: false, items: [] } });
        } else {
          setRulesGate(null);
        }
      } catch {
        if (alive) setRulesGate(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [guildId, user.id]);

  const openRulesGate = useCallback(async (gid) => {
    if (!gid) return;
    let rules = { enabled: true, items: [] };
    try {
      const fetched = await fetchRules(gid);
      if (fetched) rules = { ...fetched, enabled: true };
    } catch {
      /* keep default enabled gate */
    }
    setRulesGate({ guildId: gid, rules });
  }, []);

  useEffect(() => {
    const onBlocked = () => {
      if (guildRef.current) openRulesGate(guildRef.current);
    };
    window.addEventListener('parallax:rules-blocked', onBlocked);
    return () => window.removeEventListener('parallax:rules-blocked', onBlocked);
  }, [openRulesGate]);

  const railPrefsRef = useRef(railPrefs);
  railPrefsRef.current = railPrefs;
  const railSyncTimer = useRef(null);
  const pendingServerRail = useRef(null);

  const applyRailPrefs = useCallback((next) => {
    const norm = normalizeRailPrefs(next, guildsRef.current || []);
    railPrefsRef.current = norm;
    setRailPrefs(norm);
    saveRailPrefs(norm);
    clearTimeout(railSyncTimer.current);
    railSyncTimer.current = setTimeout(() => {
      updateProfile({ guildFolders: norm.folders, guildOrder: flatGuildOrder(norm) }).catch(() => {});
    }, 700);
  }, []);

  const applyServerRail = useCallback((folders, order) => {
    if (!guildsRef.current || !guildsRef.current.length) {
      pendingServerRail.current = { folders, order };
      return;
    }
    const norm = normalizeRailPrefs(railPrefsFromServer(folders, order), guildsRef.current);
    railPrefsRef.current = norm;
    setRailPrefs(norm);
    saveRailPrefs(norm);
  }, []);

  // Reconcile stored rail layout with the guild list (join/leave/new guild).
  useEffect(() => {
    const pendingRail = pendingServerRail.current;
    if (pendingRail) {
      pendingServerRail.current = null;
      applyServerRail(pendingRail.folders, pendingRail.order);
      return;
    }
    const norm = normalizeRailPrefs(railPrefsRef.current, guilds);
    if (JSON.stringify(norm) !== JSON.stringify(railPrefsRef.current)) {
      railPrefsRef.current = norm;
      setRailPrefs(norm);
      saveRailPrefs(norm);
    }
  }, [guilds, applyServerRail]);

  const voice = useMemo(
    () =>
      createVoiceClient({
        userId: user.id,
        apiBase: API_BASE,
        wsSend: (message) => {
          const sock = wsRef.current;
          if (sock && sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(message));
        },
      }),
    [user.id]
  );
  const voiceRef = useRef(null);
  voiceRef.current = voice;
  const voiceSnap = useVoice(voice);
  useEffect(
    () => () => {
      try {
        voice.destroy?.();
      } catch {
        /* ignore */
      }
    },
    [voice]
  );

  const showToast = useCallback((text, kind = 'error') => {
    setToast({ text, kind });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const setAttachmentSpoilers = useCallback(
    async (m, spoiler) => {
      const imgs = (m.attachments || []).filter(
        (a) =>
          /^image\//.test(a.contentType || a.content_type || '') ||
          /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(a.url || '')
      );
      if (!imgs.length) return;
      for (const a of imgs) {
        try {
          const updated = await patchAttachmentMeta(m.id, a.id, { spoiler: !!spoiler });
          setMessages((prev) =>
            prev.map((mm) =>
              mm.id === m.id
                ? {
                    ...mm,
                    attachments: (mm.attachments || []).map((aa) =>
                      aa.id === a.id ? { ...aa, ...(updated || {}), spoiler: !!spoiler } : aa
                    ),
                  }
                : mm
            )
          );
        } catch (err) {
          showToast(err.message || 'Could not update that attachment');
          return;
        }
      }
      showToast(spoiler ? 'Spoiler added' : 'Spoiler removed', 'success');
    },
    [showToast]
  );

  useEffect(
    () => () => {
      clearTimeout(toastTimer.current);
    },
    []
  );

  // Call sound effects (join/leave/mute/camera-on) follow the voice snapshot.
  useCallSounds(voiceSnap);

  useEffect(() => {
    if (Array.isArray(user.pinnedDms)) setPinnedDms(user.pinnedDms);
    if (Array.isArray(user.pinnedChannels)) setPinnedChannels(user.pinnedChannels);
  }, [user.pinnedDms, user.pinnedChannels]);

  // Push-to-talk: hold the configured key while connected.
  useEffect(() => {
    if (!voiceSnap.joined || voiceSnap.inputMode !== 'ptt') return undefined;
    const wantsKey = (e) => {
      const key = e.key === ' ' ? 'Space' : e.key;
      return key === (voiceSnap.pttKey || 'Space');
    };
    const isTyping = (target) => {
      if (!target || !target.tagName) return false;
      const tag = target.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
    };
    const down = (e) => {
      if (!wantsKey(e) || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) voiceRef.current?.setPttHeld?.(true);
    };
    const up = (e) => {
      if (!wantsKey(e)) return;
      voiceRef.current?.setPttHeld?.(false);
    };
    const blur = () => voiceRef.current?.setPttHeld?.(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      voiceRef.current?.setPttHeld?.(false);
    };
  }, [voiceSnap.joined, voiceSnap.inputMode, voiceSnap.pttKey]);

  // Incoming DM / group-DM calls: ring when someone joins a DM voice channel we are in.
  const dismissedCallsRef = useRef(new Set());
  useEffect(() => {
    const states = voiceSnap.states || {};
    const occupied = new Set();
    for (const st of Object.values(states)) {
      if (st && st.channelId && !st.guildId) occupied.add(String(st.channelId));
    }
    for (const id of [...dismissedCallsRef.current]) if (!occupied.has(id)) dismissedCallsRef.current.delete(id);
  }, [voiceSnap.states]);

  useEffect(() => {
    if (!dmsLoaded) return;
    const states = voiceSnap.states || {};
    if (incomingCall) {
      const still = Object.values(states).some(
        (st) =>
          st &&
          String(st.channelId) === String(incomingCall.channel.id) &&
          String(st.userId) === String(incomingCall.caller.id)
      );
      if (!still) {
        setIncomingCall(null);
        if (incomingCall.caller) {
          showToast(`Missed call from ${incomingCall.caller.displayName || incomingCall.caller.username || 'someone'}`);
        }
      }
      return;
    }
    if (voiceSnap.joined) return;
    for (const st of Object.values(states)) {
      if (!st || !st.channelId || st.guildId || String(st.userId) === String(user.id)) continue;
      if (voiceSnap.desiredChannelId && String(voiceSnap.desiredChannelId) === String(st.channelId)) continue;
      const ch = dms.find((d) => String(d.id) === String(st.channelId) && (d.type === 1 || d.type === 3));
      if (!ch) continue;
      if (dismissedCallsRef.current.has(String(ch.id))) continue;
      const caller =
        (ch.recipients || []).find((u) => String(u.id) === String(st.userId)) || {
          id: st.userId,
          username: 'User',
          displayName: 'User',
        };
      setIncomingCall({ channel: ch, caller });
      break;
    }
  }, [voiceSnap.states, voiceSnap.joined, voiceSnap.desiredChannelId, dms, dmsLoaded, incomingCall, user.id, showToast]);

  // Mobile tabs mirror the /friends route.
  useEffect(() => {
    if (view === 'friends' && mobileTab !== 'you') setMobileTab('friends');
    else if (view !== 'friends' && mobileTab === 'friends') setMobileTab('messages');
  }, [view, mobileTab]);

  // Friends, blocks, read states and inbox badge.
  useEffect(() => {
    let cancelled = false;
    setFriendsLoading(true);
    fetchFriends()
      .then((d) => {
        if (cancelled || !d) return;
        setFriendsData({
          friends: Array.isArray(d.friends) ? d.friends : [],
          incoming: Array.isArray(d.incoming) ? d.incoming : [],
          outgoing: Array.isArray(d.outgoing) ? d.outgoing : [],
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setFriendsLoading(false);
      });
    fetchBlocks()
      .then((list) => {
        if (!cancelled) setBlocks(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [friendsNonce]);

  useEffect(() => {
    let cancelled = false;
    fetchDms()
      .then((list) => {
        if (cancelled) return;
        setDms(Array.isArray(list) ? list : []);
        setDmsLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setDmsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchReadStates()
      .then((list) => {
        if (cancelled) return;
        const map = {};
        (list || []).forEach((r) => {
          if (r && r.channelId) map[r.channelId] = r;
        });
        setReadStates(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Global shortcuts driven by the user's saved keybinds (I9).
  useEffect(() => {
    function isTypingTarget(el) {
      if (!el) return false;
      const tag = String(el.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    }
    function comboOf(e) {
      const mods = [];
      if (e.ctrlKey || e.metaKey) mods.push('ctrl');
      if (e.altKey) mods.push('alt');
      if (e.shiftKey) mods.push('shift');
      const key = String(e.key || '').toLowerCase();
      return [...mods, key].join('+');
    }
    function normalizeBinding(binding) {
      const keyAlias = (p) => {
        if (p === 'esc') return 'escape';
        if (p === 'space' || p === 'spacebar') return ' ';
        if (p === 'del') return 'delete';
        return p;
      };
      const parts = String(binding || '')
        .split('+')
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean)
        .map((p) => (p === 'meta' ? 'ctrl' : keyAlias(p)));
      const mods = parts.filter((p) => ['ctrl', 'alt', 'shift'].includes(p)).sort();
      const key = parts.find((p) => !['ctrl', 'alt', 'shift'].includes(p)) || '';
      return [...mods, key].join('+');
    }
    function readBindings() {
      const defaults = {
        mute: 'M',
        deafen: 'D',
      };
      try {
        return { ...defaults, ...JSON.parse(storageGet('keybinds') || '{}') };
      } catch {
        return defaults;
      }
    }
    const onKey = (e) => {
      // PTT handling lives in its own effect; don't double-handle plain keys while typing.
      const typing = isTypingTarget(e.target);
      const combo = comboOf(e);
      const bindings = readBindings();
      for (const [action, binding] of Object.entries(bindings)) {
        if (!binding || normalizeBinding(binding) !== combo) continue;
        const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
        if (typing && plain) continue;
        if (action === 'mute') {
          e.preventDefault();
          voiceRef.current?.toggleMute?.();
          return;
        }
        if (action === 'deafen') {
          e.preventDefault();
          voiceRef.current?.toggleDeaf?.();
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
    if (!channel || channel.type === 11 || channel.type === 12) return;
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
          onUnauthorized?.();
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
      code = storageGet('pending_invite');
    }
    if (!code) return;
    storageRemove('pending_invite');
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
    const loadPromise = fetchGuild(guildId)
      .then((full) => {
        if (cancelled) return;
        setGuildDetail(full);
        mergeGuild(full);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 403 || err.status === 404) {
          guildFailedRef.current.add(guildId);
          showToast('That server is not available');
          navigate('/', { replace: true });
        } else {
          showToast(err.message || 'Could not load the server');
        }
      });
    guildLoadRef.current = loadPromise;
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  const activeGuild = guilds.find((g) => g.id === guildId) || null;

  useEffect(() => {
    if (!guildId) {
      setThreads([]);
      return undefined;
    }
    let alive = true;
    const loadThreads = () => {
      fetchGuildThreads(guildId, { filter: 'active' })
        .then((list) => alive && setThreads(Array.isArray(list) ? list : []))
        .catch(() => {});
    };
    loadThreads();
    const timer = setInterval(loadThreads, 20000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [guildId]);
  useEffect(() => {
    setRolePreview(null);
  }, [guildId]);
  const allGuildChannels = activeGuild?.channels || [];
  const channels = rolePreview
    ? allGuildChannels.filter((c) => c.type === 4 || rolePreview.channelIds.includes(String(c.id)))
    : allGuildChannels;
  const activeChannel = channels.find((c) => c.id === channelId) || null;
  // While previewing as a role, jump to the first channel the role can see.
  useEffect(() => {
    if (!rolePreview || !activeGuild || activeChannel) return;
    const first = channels.find((c) => c.type !== 4 && c.type !== 2 && c.type !== 13);
    if (first) navigate(`/channels/${activeGuild.id}/${first.id}`, { replace: true });
  }, [rolePreview, activeGuild, activeChannel, channels, navigate]);
  const activeDm = dmId ? dms.find((c) => c.id === dmId) || null : null;

  // Landing on "/" while logged in with servers: open the first channel.
  useEffect(() => {
    if (!booted || guildId || view === 'friends' || view === 'dm' || dmId) return;
    const first = guilds[0];
    if (!first) return;
    const ch = first.channels && first.channels[0];
    navigate(ch ? `/channels/${first.id}/${ch.id}` : `/channels/${first.id}`, { replace: true });
  }, [booted, guildId, guilds, navigate, view, dmId]);

  // Re-open the DM profile panel whenever the conversation changes.
  useEffect(() => {
    setDmProfileClosed(false);
  }, [dmId]);

  // A DM URL that no longer points at one of our conversations falls back to Friends.
  useEffect(() => {
    if (view !== 'dm' || !dmId || !dmsLoaded) return;
    if (dms.some((c) => c.id === dmId)) return;
    navigate('/friends', { replace: true });
  }, [view, dmId, dmsLoaded, dms, navigate]);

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
    if (!conversationId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setMessages([]);
    setMessagesLoading(true);
    setNewDividerId(null);
    const previousRead = storageGet(`lastread:${conversationId}`);
    fetchMessages(conversationId, { limit: 50 })
      .then((rows) => {
        if (cancelled) return;
        const chrono = [...rows].reverse();
        setMessages(chrono);
        let divider = null;
        if (previousRead) {
          const idx = chrono.findIndex((m) => m.id === previousRead);
          if (idx >= 0 && idx < chrono.length - 1) divider = chrono[idx + 1].id;
        }
        setNewDividerId(divider);
        if (chrono.length) {
          const lastId = chrono[chrono.length - 1].id;
          storageSet(`lastread:${conversationId}`, lastId);
          ackChannel(conversationId, lastId)
            .then((state) => {
              if (!cancelled && state) {
                setReadStates((prev) => ({ ...prev, [conversationId]: state }));
              }
            })
            .catch(() => {});
          setUnreadLocal((prev) => {
            if (!prev[conversationId]) return prev;
            const next = { ...prev };
            delete next[conversationId];
            return next;
          });
        }
      })
      .catch((err) => {
        if (cancelled) return null;
        const gidNow = guildRef.current;
        const decide = () => {
          if (cancelled) return;
          if (gidNow && guildFailedRef.current.has(gidNow)) return;
          showToast(err.message || 'Could not load messages');
        };
        if (gidNow && guildLoadRef.current) return guildLoadRef.current.then(decide, decide);
        decide();
        return null;
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, showToast, resyncNonce]);

  // Deep link to a message that is not in the latest page: fetch around it.
  useEffect(() => {
    if (!messageId || !conversationId || messagesLoading) return;
    if (messages.some((m) => m.id === messageId)) {
      jumpTriedRef.current = null;
      return;
    }
    if (jumpTriedRef.current === messageId) return;
    jumpTriedRef.current = messageId;
    fetchMessages(conversationId, { limit: 50, around: messageId })
      .then((rows) => {
        if (Array.isArray(rows) && rows.length) setMessages([...rows].reverse());
      })
      .catch(() => {
        /* older backends without around: ignore */
      });
  }, [messageId, conversationId, messages, messagesLoading]);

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

  // Built-in sticker packs: always available, seeded server-side.
  useEffect(() => {
    let cancelled = false;
    fetchBuiltinStickers()
      .then((list) => {
        if (!cancelled && Array.isArray(list)) setBuiltinStickers(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Custom emoji + stickers from every server the user is in (usable anywhere).
  useEffect(() => {
    if (!guilds.length) {

      setCustomEmojis([]);
      setCustomStickers([]);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const batch = guilds.slice(0, 60);
      const [emojiLists, stickerLists] = await Promise.all([
        Promise.all(batch.map((g) => fetchGuildEmojis(g.id).catch(() => []))),
        Promise.all(batch.map((g) => fetchGuildStickers(g.id).catch(() => []))),
      ]);
      if (cancelled) return;
      setCustomEmojis(emojiLists.flat().filter(Boolean));
      setCustomStickers(stickerLists.flat().filter(Boolean));
    })();
    return () => {
      cancelled = true;
    };
  }, [guilds]);

  // Gateway event handling (always reads the latest closure).
  handlersRef.current = (msg) => {
    const { type, data } = msg || {};
    setLastEvent(msg);
    switch (type) {
      case 'READY': {
        if (Array.isArray(data?.pinnedDms)) setPinnedDms(data.pinnedDms);
        if (Array.isArray(data?.pinnedChannels)) setPinnedChannels(data.pinnedChannels);
        if (Array.isArray(data?.upcomingEvents)) setUpcomingEvents(data.upcomingEvents);
        if (Array.isArray(data?.highlights)) setHighlightWords(data.highlights.filter(Boolean));
        if (Array.isArray(data?.voiceStates)) {
          try {
            voiceRef.current?.handleWsMessage?.({ type: 'VOICE_STATE_LIST', data: { states: data.voiceStates } });
          } catch {
            /* ignore */
          }
        }
        if (data?.friends) {
          setFriendsData({
            friends: Array.isArray(data.friends.friends) ? data.friends.friends : [],
            incoming: Array.isArray(data.friends.incoming) ? data.friends.incoming : [],
            outgoing: Array.isArray(data.friends.outgoing) ? data.friends.outgoing : [],
          });
        }
        if (Array.isArray(data?.readStates)) {
          const map = {};
          data.readStates.forEach((r) => {
            if (r && r.channelId) map[r.channelId] = r;
          });
          setReadStates(map);
        }
        if (Array.isArray(data?.dms)) {
          setDms(data.dms);
          setDmsLoaded(true);
        }
        if (
          (Array.isArray(data?.guildFolders) && data.guildFolders.length) ||
          (Array.isArray(data?.guildOrder) && data.guildOrder.length)
        ) {
          applyServerRail(data.guildFolders || [], data.guildOrder || []);
        }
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
      case 'GUILD_SCHEDULED_EVENT_NOTIFY': {
        const ev = data && data.event;
        if (ev) {
          setUpcomingEvents((prev) => {
            const exists = prev.some((x) => x.id === ev.id);
            const next = exists ? prev.map((x) => (x.id === ev.id ? { ...x, ...ev } : x)) : [...prev, ev];
            return next.sort((a, b) => (a.scheduledStartTime || 0) - (b.scheduledStartTime || 0)).slice(0, 20);
          });
          const kind = data.kind === 'start' ? 'Event starting now' : 'Event starting soon';
          showToast?.(`${kind}: ${ev.name}`);
        }
        break;
      }
      case 'MESSAGE_CREATE': {
        if (!data) break;
        if (data.author && data.author.id !== user.id) {
          try {
            const contentText = String(data.content || '');
            const lowerContent = contentText.toLowerCase();
            const mentioned =
              (Array.isArray(data.mentions) && data.mentions.some((m) => m && m.id === user.id)) ||
              /(?:^|\s)@(everyone|here)\b/i.test(contentText) ||
              (Array.isArray(highlightWords) &&
                highlightWords.some((w) => w && lowerContent.includes(String(w).toLowerCase())));
            const viewing =
              data.channelId === channelRef.current &&
              typeof document !== 'undefined' &&
              document.visibilityState === 'visible';
            if (mentioned && !viewing) {
              setTitleFlash(true);
            }
            if (!viewing) {
              playSound(mentioned ? 'mention' : 'message');
              let targetUrl = `/channels/@me/${data.channelId}`;
              let where = 'Direct Message';
              for (const g of guildsRef.current || []) {
                const ch = (g.channels || []).find((c) => c.id === data.channelId);
                if (ch) {
                  targetUrl = `/channels/${g.id}/${data.channelId}`;
                  where = `#${ch.name} · ${g.name}`;
                  break;
                }
              }
              const authorName = data.author.displayName || data.author.username || 'Someone';
              const body = data.content
                ? String(data.content).slice(0, 160)
                : data.sticker
                  ? 'Sent a sticker'
                  : data.attachments && data.attachments.length
                    ? 'Sent an attachment'
                    : '';
              showDesktopNotification({
                title: mentioned ? `${authorName} mentioned you in ${where}` : `${authorName} · ${where}`,
                body,
                tag: `msg-${data.channelId}`,
                url: targetUrl,
              });
            } else if (mentioned) {
              playSound('mention');
            }
          } catch {
            /* notifications/sounds are best-effort */
          }
        }
        setDms((prev) => {
          const idx = prev.findIndex((c) => c.id === data.channelId);
          if (idx <= 0) return prev;
          const item = prev[idx];
          return [item, ...prev.slice(0, idx), ...prev.slice(idx + 1)];
        });
        if (data.channelId !== channelRef.current) {
          if (data.author && data.author.id !== user.id) {
            setUnreadLocal((prev) => ({
              ...prev,
              [data.channelId]: (prev[data.channelId] || 0) + 1,
            }));
          }
          break;
        }
        setMessages((prev) => {
          if (prev.some((m) => m.id === data.id)) return prev;
          if (data.nonce) {
            const idx = prev.findIndex((m) => String(m.id).startsWith('temp-') && m.nonce === data.nonce);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = data;
              return next;
            }
          }
          return [...prev, data];
        });
        storageSet(`lastread:${data.channelId}`, data.id);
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
      case 'CHANNEL_ACK': {
        if (!data || !data.channelId) break;
        setReadStates((prev) => ({
          ...prev,
          [data.channelId]: {
            channelId: data.channelId,
            lastMessageId: data.lastMessageId || null,
            lastReadAt: data.lastReadAt,
            mentionCount: 0,
          },
        }));
        setUnreadLocal((prev) => {
          if (!prev[data.channelId]) return prev;
          const next = { ...prev };
          delete next[data.channelId];
          return next;
        });
        break;
      }
      case 'DM_CHANNEL_CREATE': {
        if (!data) break;
        setDms((prev) =>
          prev.some((c) => c.id === data.id)
            ? prev.map((c) => (c.id === data.id ? { ...c, ...data } : c))
            : [data, ...prev]
        );
        break;
      }
      case 'CHANNEL_UPDATE': {
        if (!data) break;
        if (!data.guildId) {
          setDms((prev) => prev.map((c) => (c.id === data.id ? { ...c, ...data } : c)));
        } else {
          const upd = (chs) => (chs || []).map((c) => (c.id === data.id ? { ...c, ...data } : c));
          setGuilds((prev) => prev.map((g) => (g.id === data.guildId ? { ...g, channels: upd(g.channels) } : g)));
          setGuildDetail((prev) => (prev && prev.id === data.guildId ? { ...prev, channels: upd(prev.channels) } : prev));
        }
        break;
      }
      case 'CHANNEL_DELETE': {
        if (!data) break;
        const deletedId = data.channelId || data.id;
        if (!data.guildId && deletedId) {
          setDms((prev) => prev.filter((c) => c.id !== deletedId));
          if (channelRef.current === deletedId) {
            setDmModal(null);
            navigate('/friends', { replace: true });
          }
        } else if (data.guildId && deletedId) {
          const drop = (chs) => (chs || []).filter((c) => c.id !== deletedId);
          setGuilds((prev) => prev.map((g) => (g.id === data.guildId ? { ...g, channels: drop(g.channels) } : g)));
          setGuildDetail((prev) => (prev && prev.id === data.guildId ? { ...prev, channels: drop(prev.channels) } : prev));
        }
        break;
      }
      case 'FRIEND_REQUEST':
      case 'FRIEND_REQUEST_REMOVE':
      case 'FRIEND_ADD':
      case 'FRIEND_REMOVE':
      case 'BLOCK_ADD':
      case 'BLOCK_REMOVE': {
        setFriendsNonce((n) => n + 1);
        break;
      }
      case 'ROLE_CREATE':
      case 'ROLE_UPDATE': {
        if (!data) break;
        setGuildDetail((prev) => {
          if (!prev || prev.id !== data.guildId) return prev;
          const ids = new Set((prev.roles || []).map((r) => r.id));
          const roles = ids.has(data.id)
            ? prev.roles.map((r) => (r.id === data.id ? data : r))
            : [...(prev.roles || []), data];
          return { ...prev, roles };
        });
        break;
      }
      case 'ROLE_DELETE': {
        if (!data) break;
        setGuildDetail((prev) =>
          prev && prev.id === data.guildId
            ? { ...prev, roles: (prev.roles || []).filter((r) => r.id !== data.roleId) }
            : prev
        );
        break;
      }
      case 'GUILD_MEMBER_UPDATE': {
        if (!data || !data.member) break;
        setGuildDetail((prev) =>
          prev && prev.id === data.guildId
            ? { ...prev, members: (prev.members || []).map((m) => (m.user.id === data.member.user.id ? { ...m, ...data.member } : m)) }
            : prev
        );
        break;
      }
      case 'GUILD_MEMBER_REMOVE': {
        if (!data) break;
        setGuildDetail((prev) =>
          prev && prev.id === data.guildId
            ? { ...prev, members: (prev.members || []).filter((m) => m.user.id !== data.userId) }
            : prev
        );
        break;
      }
      case 'GUILD_THEME_UPDATE': {
        if (data && data.guildId && String(data.guildId) === String(guildRef.current)) {
          setGuildTheme(data.accent || data.gradient ? data : null);
        }
        break;
      }
      case 'GUILD_UPDATE': {
        if (!data || !data.id) break;
        if (guildRef.current === data.id && Array.isArray(data.members)) setGuildDetail(data);
        mergeGuild(data);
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
        {
          const prefs = { enabled: true, frequency: 'all', fromFriends: true, ...(user.friendOnlineNotify || {}) };
          const prevStatus = friendsPresenceRef.current[data.userId];
          friendsPresenceRef.current[data.userId] = data.status;
          const online = (st) => st === 'online' || st === 'idle' || st === 'dnd';
          if (prefs.enabled && prefs.frequency !== 'off' && !online(prevStatus) && online(data.status)) {
            const friend = (friendsData.friends || []).find((f) => f.user && f.user.id === data.userId);
            if (friend) {
              const fname = (friend.user.displayName || friend.user.username || 'A friend').trim();
              try {
                playSound('message');
              } catch {
                /* ignore */
              }
              showToast(`${fname} is now online`);
              showDesktopNotification({
                title: 'Friend online',
                body: `${fname} is now online.`,
                tag: `friend-online-${data.userId}`,
              }).catch(() => {});
            }
          }
        }
        setFriendsData((prev) => ({
          ...prev,
          friends: (prev.friends || []).map((f) =>
            f.user && f.user.id === data.userId
              ? {
                  ...f,
                  status: data.status,
                  user: {
                    ...f.user,
                    presence: data.status,
                    customStatus: data.customStatus !== undefined ? data.customStatus : f.user.customStatus,
                  },
                }
              : f
          ),
        }));
        setDms((prev) =>
          prev.map((c) => {
            if (!Array.isArray(c.recipients)) return c;
            if (!c.recipients.some((u) => u.id === data.userId)) return c;
            return {
              ...c,
              recipients: c.recipients.map((u) =>
                u.id === data.userId
                  ? {
                      ...u,
                      presence: data.status,
                      customStatus: data.customStatus !== undefined ? data.customStatus : u.customStatus,
                    }
                  : u
              ),
            };
          })
        );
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
      case 'REACTION_ADD': {
        if (!data) break;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== data.messageId) return m;
            const list = [...(m.reactions || [])];
            const idx = list.findIndex((r) => r.emoji === data.emoji);
            const mine = data.userId === user.id;
            if (idx >= 0) {
              const r = list[idx];
              const users = Array.isArray(r.users) ? r.users : [];
              if (!users.includes(data.userId)) {
                list[idx] = {
                  ...r,
                  count: (r.count || 0) + 1,
                  users: [...users, data.userId],
                  me: r.me || mine,
                };
              }
            } else {
              list.push({
                emoji: data.emoji,
                count: 1,
                me: mine,
                users: [data.userId],
              });
            }
            return { ...m, reactions: list };
          })
        );
        break;
      }
      case 'REACTION_REMOVE': {
        if (!data) break;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== data.messageId) return m;
            const list = [];
            for (const r of m.reactions || []) {
              if (r.emoji !== data.emoji) {
                list.push(r);
                continue;
              }
              const users = (Array.isArray(r.users) ? r.users : []).filter((id) => id !== data.userId);
              const count = Math.max(0, (r.count || 0) - 1);
              if (count > 0) {
                list.push({
                  ...r,
                  count,
                  users,
                  me: data.userId === user.id ? false : r.me,
                });
              }
            }
            return { ...m, reactions: list };
          })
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
      case 'POLL_UPDATE': {
        if (!data || !data.poll) break;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === data.messageId || (m.poll && m.poll.id === data.poll.id) ? { ...m, poll: data.poll } : m
          )
        );
        break;
      }
      case 'THREAD_DELETE': {
        if (!data) break;
        setThreadPanel((prev) =>
          prev && prev.thread && (prev.thread.id === data.threadId || prev.thread.id === data.id) ? null : prev
        );
        break;
      }
      case 'ERROR': {
        if (data?.message) showToast(data.message);
        try {
          const vs = voiceRef.current?.getSnapshot?.();
          if (vs && vs.desiredChannelId && !vs.joined) voiceRef.current?.leave?.();
        } catch {
          /* ignore */
        }
        break;
      }
      case 'VOICE_SOUNDBOARD_SEND': {
        if (!data) break;
        try {
          const snap = voiceRef.current?.getSnapshot?.();
          const sound = data.sound || {};
          if (
            snap &&
            snap.joined &&
            String(snap.channelId) === String(data.channelId) &&
            !snap.selfDeaf &&
            sound.url
          ) {
            playAudioUrl(mediaUrl(sound.url), { volume: (Number(sound.volume) || 100) / 100 });
          }
        } catch {
          /* soundboard playback is best-effort */
        }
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
        const downMs = disconnectedAtRef.current ? Date.now() - disconnectedAtRef.current : 0;
        disconnectedAtRef.current = 0;
        if (downMs > 5000) {
          setResyncNotice({ downMs, at: Date.now() });
          setResyncNonce((n) => n + 1);
        }
        try {
          voiceRef.current?.handleSocketOpen?.();
        } catch {
          /* ignore */
        }
      };
      ws.onmessage = (e) => {
        let msg;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        try {
          if (voiceRef.current?.handleWsMessage?.(msg)) return;
        } catch {
          /* never let a voice message break the app gateway */
        }
        handlersRef.current?.(msg);
      };
      ws.onclose = (event) => {
        if (wsRef.current === ws) wsRef.current = null;
        if (stopped) return;
        if (event && event.code === 4001) {
          onUnauthorized?.();
          return;
        }
        setWsStatus('disconnected');
        disconnectedAtRef.current = Date.now();
        try {
          voiceRef.current?.handleSocketClose?.();
        } catch {
          /* ignore */
        }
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

    // Wait for the page to finish loading before opening the gateway socket so
    // a load-time redirect can't interrupt the handshake (shows up as console
    // errors in Firefox).
    const startConnect = () => {
      if (!stopped) connect();
    };
    if (typeof document !== 'undefined' && document.readyState !== 'complete') {
      window.addEventListener('load', startConnect, { once: true });
    } else {
      setTimeout(startConnect, 0);
    }
    pingTimer = setInterval(() => {
      const sock = wsRef.current;
      if (sock && sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify({ type: 'PING' }));
    }, 30000);

    return () => {
      stopped = true;
      window.removeEventListener('load', startConnect);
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

  function sendGateway(payload) {
    const sock = wsRef.current;
    if (sock && sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(payload));
  }

  const copyToClipboard = useCallback(
    async (text) => {
      try {
        await navigator.clipboard.writeText(String(text));
        showToast('Copied to clipboard', 'success');
      } catch {
        showToast('Clipboard is not available in this browser');
      }
    },
    [showToast]
  );

  function applyUserUpdate(updated) {
    if (!updated) return;
    onUserUpdate?.(updated);
    setGuildDetail((prev) =>
      prev
        ? {
            ...prev,
            members: prev.members.map((m) =>
              m.user && m.user.id === updated.id ? { ...m, user: { ...m.user, ...updated } } : m
            ),
          }
        : prev
    );
  }

  async function handleUpdateProfile(payload) {
    const updated = await updateProfile(payload);
    applyUserUpdate(updated);
    showToast('Profile updated', 'success');
    return updated;
  }

  async function handleAvatarUpload(file) {
    const updated = await uploadMyAvatar(file);
    applyUserUpdate(updated);
    showToast('Avatar updated', 'success');
    return updated;
  }
  async function handleAvatarRemove() {
    const updated = await deleteMyAvatar();
    applyUserUpdate(updated);
    showToast('Avatar removed', 'success');
    return updated;
  }
  async function handleBannerUpload(file) {
    const updated = await uploadMyBanner(file);
    applyUserUpdate(updated);
    showToast('Banner updated', 'success');
    return updated;
  }
  async function handleBannerRemove() {
    const updated = await deleteMyBanner();
    applyUserUpdate(updated);
    showToast('Banner removed', 'success');
    return updated;
  }

  // Auto-idle: after 5 minutes without any input, an "online" user flips to
  // idle; the next interaction flips them back. Manual statuses are untouched
  // and the custom status stays set throughout.
  const manualPresenceRef = useRef(user.presence && user.presence !== 'offline' ? user.presence : 'online');
  const autoIdleRef = useRef(false);
  const lastActivityRef = useRef(Date.now());
  const timedPresenceRef = useRef(null);

  // Restore a timed presence (Idle/DND/Invisible for N minutes) after a reload.
  useEffect(() => {
    try {
      const raw = localStorage.getItem('parallax_presence_timer');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.expiresAt || !parsed.status) return;
      const remaining = parsed.expiresAt - Date.now();
      if (remaining <= 0) {
        localStorage.removeItem('parallax_presence_timer');
        return;
      }
      timedPresenceRef.current = setTimeout(() => {
        try {
          localStorage.removeItem('parallax_presence_timer');
        } catch {
          /* ignore */
        }
        timedPresenceRef.current = null;
        setPresence('online');
      }, remaining);
    } catch {
      /* ignore */
    }
    return () => {
      if (timedPresenceRef.current) clearTimeout(timedPresenceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const bump = () => {
      lastActivityRef.current = Date.now();
      if (!autoIdleRef.current) return;
      autoIdleRef.current = false;
      if (manualPresenceRef.current === 'online') {
        updateProfile({ presence: 'online' })
          .then((updated) => updated && onUserUpdate?.(updated))
          .catch(() => {});
      }
    };
    const opts = { passive: true };
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'pointerdown', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, bump, opts));
    const iv = setInterval(() => {
      if (autoIdleRef.current) return;
      if (manualPresenceRef.current !== 'online') return;
      if (timedPresenceRef.current) return;
      if (Date.now() - lastActivityRef.current >= 5 * 60 * 1000) {
        autoIdleRef.current = true;
        updateProfile({ presence: 'idle' })
          .then((updated) => updated && onUserUpdate?.(updated))
          .catch(() => {});
      }
    }, 15000);
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bump, opts));
      clearInterval(iv);
    };
  }, [onUserUpdate]);

  async function setPresence(status) {
    manualPresenceRef.current = status;
    autoIdleRef.current = false;
    lastActivityRef.current = Date.now();
    clearTimedPresence();
    try {
      const updated = await updateProfile({ presence: status });
      onUserUpdate?.(updated);
    } catch (err) {
      showToast(err.message || 'Could not update your status');
    }
  }

  // Timed status (P1-5): pick a duration for Idle / DND / Invisible and revert
  // to Online when it runs out. Persisted in localStorage so a reload keeps it.
  function clearTimedPresence() {
    if (timedPresenceRef.current) {
      clearTimeout(timedPresenceRef.current);
      timedPresenceRef.current = null;
    }
    try {
      localStorage.removeItem('parallax_presence_timer');
    } catch {
      /* ignore */
    }
  }

  function setTimedPresence(status, ms) {
    const expiresAt = ms ? Date.now() + ms : null;
    if (timedPresenceRef.current) {
      clearTimeout(timedPresenceRef.current);
      timedPresenceRef.current = null;
    }
    if (expiresAt) {
      try {
        localStorage.setItem('parallax_presence_timer', JSON.stringify({ status, expiresAt }));
      } catch {
        /* ignore */
      }
      timedPresenceRef.current = setTimeout(() => {
        try {
          localStorage.removeItem('parallax_presence_timer');
        } catch {
          /* ignore */
        }
        timedPresenceRef.current = null;
        setPresence('online');
      }, Math.max(0, expiresAt - Date.now()));
    } else {
      try {
        localStorage.removeItem('parallax_presence_timer');
      } catch {
        /* ignore */
      }
    }
    return setPresence(status);
  }

  function presenceSubmenu(status) {
    const opts = [
      ['15 Minutes', 15 * 60 * 1000],
      ['1 Hour', 60 * 60 * 1000],
      ['8 Hours', 8 * 60 * 60 * 1000],
      ['24 Hours', 24 * 60 * 60 * 1000],
      ['3 Days', 3 * 24 * 60 * 60 * 1000],
      ['Forever', null],
    ];
    return opts.map(([label, ms]) => ({
      label,
      onClick: () => setTimedPresence(status, ms),
    }));
  }

  function handleLogoutAll() {
    onLogout?.({ all: true });
  }

  function openUserStatusMenu(e) {
    const rect = e && e.currentTarget ? e.currentTarget.getBoundingClientRect() : null;
    const x = (e && e.clientX) || (rect ? rect.left : 16);
    const y = (e && e.clientY) || (rect ? rect.top - 160 : 300);
    const current = (user && user.presence) || 'online';
    setContextMenu({
      x,
      y,
      header: user.displayName || user.username,
      items: [
        {
          label: 'Online',
          icon: <span className="status-menu-dot status-online" />,
          checked: current === 'online',
          onClick: () => setPresence('online'),
        },
        {
          label: 'Idle',
          icon: <span className="status-menu-dot status-idle" />,
          children: presenceSubmenu('idle'),
        },
        {
          label: 'Do Not Disturb',
          icon: <span className="status-menu-dot status-dnd" />,
          hint: 'You will not receive desktop notifications',
          children: presenceSubmenu('dnd'),
        },
        {
          label: 'Invisible',
          icon: <span className="status-menu-dot status-offline" />,
          hint: 'You will appear offline',
          children: presenceSubmenu('invisible'),
        },
        { divider: true },
        {
          label: 'Profile',
          icon: <MembersIcon size={16} />,
          onClick: () =>
            setProfilePopout({
              member: { user: { ...user }, roles: [], nickname: null },
              x: Math.max(20, window.innerWidth - 340),
              y: Math.max(20, window.innerHeight - 640),
            }),
        },
        { label: 'Edit Profile', icon: <EditIcon size={16} />, onClick: () => setEditProfileOpen(true) },
        {
          label: 'Badges',
          icon: <StarIcon size={16} />,
          onClick: () => setBadgesModal({ user: { ...user }, member: null }),
        },
        {
          label: 'Copy User ID',
          icon: <CopyIcon size={16} />,
          onClick: () => copyToClipboard(user.id),
        },
        { divider: true },
        {
          label: 'Switch Accounts',
          icon: <MembersIcon size={16} />,
          children: [
            ...(accounts || []).map((a) => ({
              label: a.displayName || a.username || 'Account',
              hint: a.username ? `@${a.username}` : undefined,
              icon: <Avatar user={{ id: a.id, username: a.username, displayName: a.displayName, avatar: a.avatar }} size={20} status="online" />,
              checked: a.id === (user && user.id),
              onClick: () => {
                if (a.id === (user && user.id)) return;
                const ok = onSwitchAccount?.(a.id);
                if (ok) showToast(`Switched to ${a.displayName || a.username || 'account'}`, 'success');
              },
            })),
            ...((accounts || []).length ? [{ divider: true }] : []),
            {
              label: 'Add an Account',
              icon: <PlusIcon size={16} />,
              onClick: () => onAddAccount?.(),
            },
            {
              label: 'Manage Accounts',
              icon: <GearIcon size={16} />,
              onClick: () => setAccountsModal(true),
            },
          ],
        },
        { divider: true },
        { label: 'Log Out', icon: <DoorIcon size={16} />, danger: true, onClick: () => onLogout?.() },
      ],
    });
  }

  function openChannelContextMenu(c, e) {
    const channelNotifLevel = (id) => (channelNotif[String(id)] && channelNotif[String(id)].level) || 'all';
    const NOTIF_LEVEL_LABEL = { all: 'All Messages', mentions: 'Only @mentions', none: 'Nothing' };
    const setChannelLevel = async (id, level) => {
      setChannelNotif((prev) => ({ ...prev, [String(id)]: { ...(prev[String(id)] || {}), level } }));
      setMutedChannelIds((prev) => (level === 'none' ? [...new Set([...prev, String(id)])] : prev.filter((x) => x !== String(id))));
      try {
        await patchNotificationSettings({ scope: 'channel', id, level });
        showToast(level === 'none' ? `Muted #${c.name}` : `Notifications set to ${NOTIF_LEVEL_LABEL[level] || level}`, 'success');
      } catch (err) {
        showToast(err.message || 'Could not update notification settings');
      }
      setNotifNonce((n) => n + 1);
    };
    const channelNotifChildren = (ch) => {
      const current = channelNotifLevel(ch.id);
      return [
        {
          kind: 'radio',
          label: 'Use Category Default',
          subtext: NOTIF_LEVEL_LABEL[current] || 'All Messages',
          checked: false,
          onClick: async () => {
            setChannelNotif((prev) => {
              const next = { ...prev };
              delete next[String(ch.id)];
              return next;
            });
            setMutedChannelIds((prev) => prev.filter((x) => x !== String(ch.id)));
            try {
              await patchNotificationSettings({ scope: 'channel', id: ch.id, level: 'all', mutedUntil: null });
              showToast(`#${ch.name} now uses the category default`, 'success');
            } catch (err) {
              showToast(err.message || 'Could not reset notification settings');
            }
            setNotifNonce((n) => n + 1);
          },
          keepOpen: false,
        },
        { kind: 'radio', label: 'All Messages', checked: current === 'all', onClick: () => setChannelLevel(ch.id, 'all'), keepOpen: false },
        { kind: 'radio', label: 'Only @mentions', checked: current === 'mentions', onClick: () => setChannelLevel(ch.id, 'mentions'), keepOpen: false },
        { kind: 'radio', label: 'Nothing', checked: current === 'none', onClick: () => setChannelLevel(ch.id, 'none'), keepOpen: false },
      ];
    };
    const channelMuteChildren = (ch) => [
      ...CHANNEL_MUTE_OPTIONS.map((o) => ({
        label: o.label,
        onClick: async () => {
          try {
            await patchNotificationSettings({ scope: 'channel', id: ch.id, mutedUntil: Date.now() + o.seconds * 1000 });
            setChannelNotif((prev) => ({
              ...prev,
              [String(ch.id)]: { ...(prev[String(ch.id)] || { level: 'all' }), mutedUntil: Date.now() + o.seconds * 1000 },
            }));
            setNotifNonce((n) => n + 1);
            showToast(`Muted #${ch.name} ${o.label.toLowerCase()}`, 'success');
          } catch (err) {
            showToast(err.message || 'Could not mute that channel');
          }
        },
      })),
      {
        label: 'Until I turn it back on',
        onClick: () => setChannelLevel(ch.id, 'none'),
      },
    ];
    e.preventDefault();
    e.stopPropagation();
    const cats = (channels || []).filter((x) => x.type === 4);
    const moveChildren = [];
    for (const cat of cats) {
      if (String(cat.id) === String(c.parentId)) continue;
      moveChildren.push({
        label: cat.name,
        onClick: async () => {
          try {
            const updated = await updateChannel(c.id, { parentId: cat.id });
            applyChannelUpdate(updated || { id: c.id, parentId: cat.id });
            showToast(`Moved #${c.name} to ${cat.name}`, 'success');
          } catch (err) {
            showToast(err.message || 'Could not move that channel');
          }
        },
      });
    }
    if (c.parentId) {
      moveChildren.push({
        label: 'No Category',
        onClick: async () => {
          try {
            const updated = await updateChannel(c.id, { parentId: null });
            applyChannelUpdate(updated || { id: c.id, parentId: null });
            showToast(`Removed #${c.name} from its category`, 'success');
          } catch (err) {
            showToast(err.message || 'Could not move that channel');
          }
        },
      });
    }

    if (c.type === 4) {
      // Discord-shaped category menu: Collapse Category · Collapse All ·
      // Mute Category ▸ · Notification Settings ▸ · Move to… ▸ ·
      // Edit, Delete (danger) · Copy Category ID.
      const catChildren = (channels || []).filter((x) => x.type !== 4 && String(x.parentId) === String(c.id));
      const catNotifLevel = channelNotifLevel(c.id);
      const collapsedMap = (() => {
        try {
          return JSON.parse(storageGet(`sidebar-collapsed:${guildId}`) || '{}');
        } catch {
          return {};
        }
      })();
      const isCollapsed = !!collapsedMap[String(c.id)];
      const setCollapsedFlag = (nextCollapsed) => {
        const next = { ...collapsedMap };
        if (nextCollapsed) next[String(c.id)] = true;
        else delete next[String(c.id)];
        try {
          storageSet(`sidebar-collapsed:${guildId}`, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        // The sidebar reads collapsed state from its own hook; force a
        // re-read by writing then dispatching a storage event.
        try {
          window.dispatchEvent(new Event('parallax-collapsed-changed'));
        } catch {
          /* ignore */
        }
      };
      const items = [
        {
          label: 'Collapse Category',
          checkbox: true,
          checked: isCollapsed,
          keepOpen: true,
          onClick: () => setCollapsedFlag(!isCollapsed),
        },
        {
          label: 'Collapse All',
          onClick: () => {
            const next = {};
            for (const cat of (channels || []).filter((x) => x.type === 4)) next[String(cat.id)] = true;
            try {
              storageSet(`sidebar-collapsed:${guildId}`, JSON.stringify(next));
              window.dispatchEvent(new Event('parallax-collapsed-changed'));
            } catch {
              /* ignore */
            }
          },
        },
        { divider: true },
        {
          label: 'Mute Category',
          hint: catNotifLevel === 'none' ? 'Muted' : null,
          children: [
            {
              label: 'Mute Category',
              onClick: async () => {
                try {
                  await patchNotificationSettings({ scope: 'guild', id: guildId, level: 'none' });
                  await Promise.all(
                    catChildren.map((child) =>
                      patchNotificationSettings({ scope: 'channel', id: child.id, level: 'none' }).catch(() => {})
                    )
                  );
                  showToast(`Muted ${c.name}`, 'success');
                } catch (err) {
                  showToast(err.message || 'Could not mute that category');
                }
              },
            },
            {
              label: 'Unmute Category',
              onClick: async () => {
                try {
                  await Promise.all(
                    catChildren.map((child) =>
                      patchNotificationSettings({ scope: 'channel', id: child.id, level: 'all' }).catch(() => {})
                    )
                  );
                  showToast(`Unmuted ${c.name}`, 'success');
                } catch (err) {
                  showToast(err.message || 'Could not unmute that category');
                }
              },
            },
          ],
        },
        {
          label: 'Notification Settings',
          hint: catNotifLevel === 'none' ? 'Muted' : catNotifLevel === 'mentions' ? 'Only @mentions' : 'All Messages',
          children: [
            {
              label: 'All Messages',
              onClick: async () => {
                await Promise.all(
                  catChildren.map((child) =>
                    patchNotificationSettings({ scope: 'channel', id: child.id, level: 'all' }).catch(() => {})
                  )
                );
                showToast(`${c.name} notifications: All Messages`, 'success');
              },
            },
            {
              label: 'Only @mentions',
              onClick: async () => {
                await Promise.all(
                  catChildren.map((child) =>
                    patchNotificationSettings({ scope: 'channel', id: child.id, level: 'mentions' }).catch(() => {})
                  )
                );
                showToast(`${c.name} notifications: Only @mentions`, 'success');
              },
            },
            {
              label: 'Nothing',
              onClick: async () => {
                await Promise.all(
                  catChildren.map((child) =>
                    patchNotificationSettings({ scope: 'channel', id: child.id, level: 'none' }).catch(() => {})
                  )
                );
                showToast(`${c.name} notifications: Nothing`, 'success');
              },
            },
          ],
        },
        {
          label: 'Move to…',
          children: [
            {
              label: 'Top',
              onClick: async () => {
                try {
                  const list = channels.map((x) => ({ id: x.id, position: 0, parentId: x.parentId || null }));
                  const cats = channels.filter((x) => x.type === 4).sort((a, b) => (a.position || 0) - (b.position || 0));
                  const others = cats.filter((x) => String(x.id) !== String(c.id));
                  const ordered = [c, ...others];
                  const payload = [];
                  for (const cat of ordered) {
                    payload.push({ id: cat.id, parentId: null, position: payload.length });
                    for (const child of channels.filter((x) => x.type !== 4 && String(x.parentId) === String(cat.id)).sort((a, b) => (a.position || 0) - (b.position || 0))) {
                      payload.push({ id: child.id, parentId: cat.id, position: payload.length });
                    }
                  }
                  for (const child of channels.filter((x) => x.type !== 4 && !cats.some((cat) => String(cat.id) === String(x.parentId))).sort((a, b) => (a.position || 0) - (b.position || 0))) {
                    payload.push({ id: child.id, parentId: null, position: payload.length });
                  }
                  await handleReorderChannels(payload);
                  showToast(`Moved ${c.name} to top`, 'success');
                } catch (err) {
                  showToast(err.message || 'Could not move that category');
                }
              },
            },
            {
              label: 'Bottom',
              onClick: async () => {
                try {
                  const cats = channels.filter((x) => x.type === 4).sort((a, b) => (a.position || 0) - (b.position || 0));
                  const others = cats.filter((x) => String(x.id) !== String(c.id));
                  const ordered = [...others, c];
                  const payload = [];
                  for (const cat of ordered) {
                    payload.push({ id: cat.id, parentId: null, position: payload.length });
                    for (const child of channels.filter((x) => x.type !== 4 && String(x.parentId) === String(cat.id)).sort((a, b) => (a.position || 0) - (b.position || 0))) {
                      payload.push({ id: child.id, parentId: cat.id, position: payload.length });
                    }
                  }
                  for (const child of channels.filter((x) => x.type !== 4 && !cats.some((cat) => String(cat.id) === String(x.parentId))).sort((a, b) => (a.position || 0) - (b.position || 0))) {
                    payload.push({ id: child.id, parentId: null, position: payload.length });
                  }
                  await handleReorderChannels(payload);
                  showToast(`Moved ${c.name} to bottom`, 'success');
                } catch (err) {
                  showToast(err.message || 'Could not move that category');
                }
              },
            },
          ],
        },
        { divider: true },
      ];
      if (canManageChannels) {
        items.push(
          {
            label: 'Edit Category',
            icon: <EditIcon size={16} />,
            onClick: async () => {
              const next = window.prompt('Category name', c.name);
              if (!next || !next.trim() || next.trim() === c.name) return;
              try {
                const updated = await updateChannel(c.id, { name: next.trim().slice(0, 100) });
                applyChannelUpdate(updated);
                showToast('Category renamed', 'success');
              } catch (err) {
                showToast(err.message || 'Could not rename that category');
              }
            },
          },
          {
            label: 'Delete Category',
            icon: <TrashIcon size={16} />,
            danger: true,
            onClick: async () => {
              if (!window.confirm(`Delete the category "${c.name}"? Its channels stay, just uncategorized.`)) return;
              try {
                await removeChannel(c.id);
                await reloadGuildDetail().catch(() => {});
                showToast('Category deleted', 'success');
              } catch (err) {
                showToast(err.message || 'Could not delete that category');
              }
            },
          }
        );
      }
      items.push(
        { divider: true },
        {
          label: 'Copy Category ID',
          icon: <CopyIcon size={16} />,
          onClick: () => copyToClipboard(c.id),
        }
      );
      setContextMenu({ x: e.clientX, y: e.clientY, items });
      return;
    }

    // Discord's channel context menu (text, voice and forum):
    // Mark As Read · Add to Favorites · Invite to Channel/Voice, Invite to
    // Pin, Copy Link · Mute ▸ · Notification Settings ▸ ·
    // Move to… ▸ · Edit, Duplicate, Create <type> Channel, Delete ·
    // Copy Channel ID.
    const isVoice = c.type === 2;
    const isFavourite = favouriteChannels.includes(String(c.id));
    const pinned = pinnedChannels.includes(String(c.id));
    const chLevel = channelNotifLevel(String(c.id));
    const items = [
      { label: 'Mark As Read', onClick: () => markChannelRead(c.id) },
      { divider: true },
      {
        label: isFavourite ? 'Remove from Favorites' : 'Add to Favorites',
        icon: <StarIcon size={16} />,
        onClick: () => toggleFavouriteChannel(c),
      },
      { divider: true },
    ];

    if (isVoice) {
      items.push(
        { label: 'Invite to Voice', onClick: () => openInvite(c.id) }
      );
    } else {
      items.push({ label: 'Invite to Channel', onClick: () => openInvite(c.id) });
    }
    items.push(
      { label: pinned ? 'Unpin Channel' : 'Pin Channel to Top', onClick: () => togglePinnedChannel(c.id) },
      { label: 'Copy Link', onClick: () => copyToClipboard(`${window.location.origin}/channels/${guildId}/${c.id}`) }
    );
    if (isVoice) {
      items.push(
        { label: 'Open Chat', onClick: () => navigate(`/channels/${guildId}/${c.id}`) },
        {
          label: 'Hide Names',
          checkbox: true,
          checked: !!hideVoiceNames,
          keepOpen: true,
          onClick: () => toggleHideVoiceNames(),
        }
      );
      if (c.status) {
        items.push({
          label: 'Set Channel Status',
          onClick: async () => {
            const next = window.prompt('Set a status for this voice channel', c.status || '');
            if (next === null) return;
            try {
              const updated = await updateChannel(c.id, { status: next.trim() || null });
              applyChannelUpdate(updated || { id: c.id, status: next.trim() || null });
              showToast(next.trim() ? 'Channel status set' : 'Channel status cleared', 'success');
            } catch (err) {
              showToast(err.message || 'Could not set that channel status');
            }
          },
        });
      }
      items.push({ divider: true });
    } else {
      items.push({ divider: true });
    }
    items.push({
      label: 'Mute Channel',
      hint: chLevel === 'none' ? 'Muted' : null,
      children: channelMuteChildren(c),
    });
    items.push({
      label: 'Notification Settings',
      hint: NOTIF_LEVEL_LABEL[chLevel] || 'All Messages',
      children: channelNotifChildren(c),
    });
    if (moveChildren.length) {
      items.push({ divider: true }, { label: 'Move to...', children: moveChildren });
    }
    if (canManageChannels) {
      items.push(
        { divider: true },
        {
          label: 'Edit Channel',
          onClick: () => {
            setChannelSettings({ channel: c, guildId });
            setGuildSettingsOpen(false);
          },
        },
        {
          label: 'Duplicate Channel',
          onClick: async () => {
            try {
              const clone = await createGuildChannel(guildId, {
                name: `${c.name}-copy`.slice(0, 100),
                type: c.type,
                parentId: c.parentId || null,
                topic: c.topic || undefined,
              });
              const full = await reloadGuildDetail().catch(() => null);
              if (full) setGuildDetail(full);
              showToast(`Duplicated #${c.name}`, 'success');
              if (clone && clone.id) navigate(`/channels/${guildId}/${clone.id}`);
            } catch (err) {
              showToast(err.message || 'Could not duplicate that channel');
            }
          },
        },
        {
          label: isVoice ? 'Create Voice Channel' : c.type === 15 ? 'Create Forum Channel' : 'Create Text Channel',
          onClick: () => {
            setChannelType(isVoice ? 2 : 0);
            setChannelParent(c.parentId || null);
            setModal('channel');
          },
        },
        {
          label: 'Delete Channel',
          danger: true,
          onClick: async () => {
            if (!window.confirm(`Delete #${c.name}? This cannot be undone.`)) return;
            try {
              await removeChannel(c.id);
              if (String(channelId) === String(c.id)) {
                const rest = (channels || []).find((x) => x.id !== c.id && x.type !== 4);
                if (rest) navigate(`/channels/${guildId}/${rest.id}`);
              }
              await reloadGuildDetail().catch(() => {});
              showToast(`Deleted #${c.name}`, 'success');
            } catch (err) {
              showToast(err.message || 'Could not delete that channel');
            }
          },
        }
      );
    }
    items.push(
      { divider: true },
      { label: 'Copy Channel ID', icon: <CopyIcon size={16} />, onClick: () => copyToClipboard(c.id) }
    );
    setContextMenu({ x: e.clientX, y: e.clientY, items });
  }

  function openRailContextMenu(e) {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: 'Add a Server', icon: <PlusIcon size={16} />, onClick: () => setModal('add') },
        {
          label: 'Create a Server',
          icon: <PlusIcon size={16} />,
          onClick: () => gotoModal('create'),
        },
        {
          label: 'Join a Server',
          icon: <MembersIcon size={16} />,
          onClick: () => gotoModal('join'),
        },
      ],
    });
  }

  function openGuildContextMenu(g, e) {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      header: g.name,
      items: [
        { label: 'Open Server', onClick: () => selectGuild(g.id) },
        {
          label: 'Copy Server ID',
          icon: <CopyIcon size={16} />,
          onClick: () => copyToClipboard(g.id),
        },
        {
          label: 'Copy Server Name',
          icon: <CopyIcon size={16} />,
          onClick: () => copyToClipboard(g.name),
        },
        { divider: true },
        {
          label: 'Invite People',
          icon: <LinkIcon size={16} />,
          disabled: g.id !== guildId,
          hint: g.id !== guildId ? 'open first' : undefined,
          onClick: openInvite,
        },
        {
          label: 'Server Settings',
          icon: <GearIcon size={16} />,
          onClick: () => {
            if (g.id !== guildId) selectGuild(g.id);
            setGuildSettingsOpen(true);
          },
        },
        {
          label: 'Server Events',
          icon: <EventsIcon size={16} />,
          onClick: () => {
            if (g.id !== guildId) selectGuild(g.id);
            setEventsOpen(true);
          },
        },
        {
          label: 'Notification Settings',
          icon: <BellIcon size={16} />,
          onClick: (e) => setNotifModal({ scope: 'guild', target: g, anchor: { x: Math.max(8, (e?.clientX || window.innerWidth - 380)), y: Math.min(window.innerHeight - 500, e?.clientY || 120) } }),
        },
        {
          label: 'Create Channel',
          icon: <HashIcon size={16} />,
          onClick: () => {
            if (g.id !== guildId) selectGuild(g.id);
            setChannelType(0);
            setChannelParent(null);
            setModal('channel');
          },
        },
        {
          label: 'Mark as Read',
          icon: <CheckIcon size={16} />,
          onClick: () => markGuildRead(g),
        },
        {
          label: 'Report Server',
          icon: <CloseIcon size={16} />,
          danger: true,
          onClick: () =>
            setReportTarget({
              targetType: 'guild',
              targetId: g.id,
              targetLabel: g.name,
              guildId: g.id,
            }),
        },
        ...(railPrefsRef.current.folders || []).map((folder) => ({
          label: `Move to Folder: ${folder.name}`,
          icon: <ChevronIcon size={14} />,
          disabled: folderOfGuild(railPrefsRef.current, g.id) === folder.id,
          onClick: () => applyRailPrefs(addGuildToFolder(railPrefsRef.current, g.id, folder.id)),
        })),
        ...(folderOfGuild(railPrefsRef.current, g.id)
          ? [
              {
                label: 'Remove from Folder',
                icon: <CloseIcon size={16} />,
                onClick: () => applyRailPrefs(removeFromFolder(railPrefsRef.current, g.id)),
              },
            ]
          : [
              {
                label: 'New Folder with Server',
                icon: <PlusIcon size={16} />,
                onClick: () => createFolderWithGuild(g),
              },
            ]),
        { divider: true },
        {
          label: g.ownerId === user.id ? 'Delete Server' : 'Leave Server',
          icon: <DoorIcon size={16} />,
          danger: true,
          onClick: () => leaveGuildFlow(g),
        },
      ],
    });
  }

  function openMemberContextMenu(m, e) {
    e.preventDefault();
    e.stopPropagation();
    const member = guildDetail?.members?.find((x) => x.user.id === m.user.id) || m;
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      header: member.user.displayName || member.user.username,
      items: [
        {
          label: 'View Profile',
          icon: <MembersIcon size={16} />,
          onClick: () => setProfilePopout({ member, x: Math.max(20, e.clientX - 140), y: e.clientY }),
        },
        ...(member.user.id !== user.id
          ? [
              {
                label: 'Message',
                icon: <ReplyIcon size={16} />,
                onClick: () => openDmWithUser(member.user),
              },
            ]
          : []),
        { divider: true },
        {
          label: 'Copy User ID',
          icon: <CopyIcon size={16} />,
          onClick: () => copyToClipboard(member.user.id),
        },
        {
          label: 'Copy Username',
          icon: <CopyIcon size={16} />,
          onClick: () => copyToClipboard(member.user.username),
        },
        ...(activeGuild
          ? [
              {
                label: 'Manage Member',
                icon: <GearIcon size={16} />,
                onClick: () => setMemberAdmin(guildDetail?.members?.find((x) => x.user.id === member.user.id) || member),
              },
            ]
          : []),
        ...(member.user.id !== user.id
          ? [
              { divider: true },
              {
                label: 'Report User',
                icon: <CloseIcon size={16} />,
                danger: true,
                onClick: () =>
                  setReportTarget({
                    targetType: 'user',
                    targetId: member.user.id,
                    targetLabel: member.user.username,
                    guildId: guildId || null,
                  }),
              },
              {
                label: 'Block User',
                icon: <CloseIcon size={16} />,
                danger: true,
                onClick: () => {
                  blockUser(member.user.id)
                    .then(() => {
                      setFriendsNonce((n) => n + 1);
                      showToast(`Blocked ${member.user.displayName || member.user.username}`, 'success');
                    })
                    .catch((err) => showToast(err.message || 'Could not block that user'));
                },
              },
            ]
          : []),
      ],
    });
  }

  const onTyping = useCallback((cid) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'TYPING_START', channelId: cid }));
    }
  }, []);

  const applySpoilers = useCallback(async (messageId, ids) => {
    if (!messageId || !ids || !ids.length) return;
    for (const aid of ids) {
      try {
        const updated = await patchAttachmentMeta(messageId, aid, { spoiler: true });
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  attachments: (m.attachments || []).map((a) =>
                    a.id === aid ? { ...a, ...(updated || {}), spoiler: true } : a
                  ),
                }
              : m
          )
        );
      } catch {
        /* message is already sent; spoiler flag is best-effort */
      }
    }
  }, []);

  const flushQueue = useCallback(async () => {
    if (flushingRef.current) return;
    const sock = wsRef.current;
    if (!sock || sock.readyState !== WebSocket.OPEN) return;
    flushingRef.current = true;
    try {
      while (queueRef.current.length) {
        const item = queueRef.current[0];
        try {
          const msg = item.simple
            ? await sendMessage(item.cid, item.content, item.payload.nonce, item.payload.replyTo)
            : await sendMessageFull(item.cid, item.payload);
          queueRef.current.shift();
          if (channelRef.current === item.cid) {
            setMessages((prev) => {
              const without = prev.filter((m) => m.id !== item.tempId);
              if (without.some((m) => m.id === msg.id)) return without;
              return [...without, msg];
            });
          }
          if (item.spoilers && item.spoilers.length) applySpoilers(msg.id, item.spoilers);
        } catch (err) {
          if (!err || !err.status) break; // offline again: keep the queue for the next reconnect
          queueRef.current.shift();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === item.tempId
                ? { ...m, queued: false, pending: false, failed: true, error: (err && err.message) || 'Could not send' }
                : m
            )
          );
        }
      }
    } finally {
      flushingRef.current = false;
    }
  }, [applySpoilers]);
  flushQueueRef.current = flushQueue;

  useEffect(() => {
    if (wsStatus === 'connected') {
      try {
        flushQueueRef.current?.();
      } catch {
        /* ignore */
      }
    }
  }, [wsStatus]);

  const handleSend = useCallback(
    async (content, replyTo, opts = {}) => {
      const cid = channelRef.current;
      if (!cid) return;
      const nonce = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const attachmentIds = Array.isArray(opts.attachmentIds) ? opts.attachmentIds.filter(Boolean) : [];
      const spoilers = Array.isArray(opts.spoilers) ? opts.spoilers.filter(Boolean) : [];
      const simple = !(opts.tts || attachmentIds.length || opts.stickerId);
      const tempId = `temp-${nonce}`;
      const replyMsg = replyTo ? messagesRef.current.find((m) => m.id === replyTo) : null;
      const voiceMeta = opts.voiceDurationMs
        ? { durationMs: opts.voiceDurationMs, waveform: opts.waveform || null }
        : null;
      const sock = wsRef.current;
      const socketOpen = !!(sock && sock.readyState === WebSocket.OPEN);
      const temp = {
        id: tempId,
        nonce,
        channelId: cid,
        content: content || '',
        author: {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          avatar: user.avatar || null,
          displayNameStyle: user.displayNameStyle || null,
          avatarDecoration: user.avatarDecoration || null,
          nameplate: user.nameplate || null,
          profileEffect: user.profileEffect || null,
        },
        createdAt: Date.now(),
        pending: socketOpen,
        ...(socketOpen ? {} : { queued: true }),
        ...(opts.tts ? { tts: true } : {}),
        ...(replyTo
          ? {
              replyTo: replyMsg
                ? {
                    id: replyMsg.id,
                    author: replyMsg.author,
                    content: replyMsg.content || '',
                  }
                : { id: replyTo, author: { displayName: 'message', username: 'message' }, content: '' },
            }
          : {}),
        ...(voiceMeta
          ? {
              voiceMessage: {
                ...voiceMeta,
                ...(opts.voiceLocalUrl ? { localUrl: opts.voiceLocalUrl } : {}),
              },
              attachments: opts.voiceLocalUrl
                ? [
                    {
                      id: 'local-voice',
                      url: opts.voiceLocalUrl,
                      filename: opts.voiceLocalName || 'voice-message.webm',
                      contentType: opts.voiceLocalMime || 'audio/webm',
                    },
                  ]
                : [],
            }
          : {}),
      };
      const buildPayload = () => ({
        content,
        nonce,
        ...(replyTo ? { replyTo } : {}),
        ...(opts.tts ? { tts: true } : {}),
        ...(attachmentIds.length ? { attachmentIds } : {}),
        ...(opts.stickerId ? { stickerId: opts.stickerId } : {}),
        ...(voiceMeta ? { voiceDurationMs: voiceMeta.durationMs, ...(voiceMeta.waveform ? { waveform: voiceMeta.waveform } : {}) } : {}),
      });
      const queuePayload = { tempId, cid, payload: buildPayload(), simple, content, spoilers };
      // Optimistic append: the bubble appears immediately and is reconciled
      // with the API/WS message by nonce (or marked failed with retry/delete).
      setMessages((prev) => {
        const item = {
          ...temp,
          ...(socketOpen ? {} : { _payload: { ...queuePayload } }),
        };
        return [...prev, item];
      });
      if (!socketOpen) {
        // Gateway is down: hold the message and flush in order once it reconnects.
        queueRef.current.push(queuePayload);
        return;
      }
      try {
        const msg = simple
          ? await sendMessage(cid, content, nonce, replyTo)
          : await sendMessageFull(cid, buildPayload());
        setMessages((prev) => {
          const cleaned = prev.filter(
            (m) => m.id !== tempId && !(String(m.id).startsWith('temp-') && m.nonce === nonce)
          );
          return cleaned.some((m) => m.id === msg.id) ? cleaned : [...cleaned, msg];
        });
        if (spoilers.length) applySpoilers(msg.id, spoilers);
      } catch (err) {
        if (err && (err.code === 'RULES_NOT_ACCEPTED' || err.status === 429)) {
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          throw err;
        }
        if (!err || !err.status) {
          // Network failure: queue and auto-flush after reconnect.
          queueRef.current.push(queuePayload);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempId
                ? {
                    ...m,
                    pending: false,
                    queued: true,
                    failed: false,
                    error: null,
                    _payload: { ...queuePayload },
                  }
                : m
            )
          );
          return;
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempId
              ? {
                  ...m,
                  pending: false,
                  failed: true,
                  error: (err && err.message) || 'Could not send',
                  _payload: { ...queuePayload },
                }
              : m
          )
        );
      }
    },
    [user, applySpoilers]
  );

  const handleRetryMessage = useCallback(async (message) => {
    if (!message || !message._payload) return;
    const { cid, payload, tempId, simple, content, spoilers } = message._payload;
    setMessages((prev) =>
      prev.map((m) => (m.id === tempId ? { ...m, pending: true, queued: false, failed: false, error: null } : m))
    );
    try {
      const msg = simple
        ? await sendMessage(cid, content ?? payload.content, payload.nonce, payload.replyTo)
        : await sendMessageFull(cid, payload);
      setMessages((prev) => {
        const cleaned = prev.filter((m) => m.id !== tempId && !(String(m.id).startsWith('temp-') && m.nonce === payload.nonce));
        return cleaned.some((m) => m.id === msg.id) ? cleaned : [...cleaned, msg];
      });
      if (spoilers && spoilers.length) applySpoilers(msg.id, spoilers);
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === tempId
            ? { ...m, pending: false, failed: true, error: (err && err.message) || 'Could not send' }
            : m
        )
      );
    }
  }, [applySpoilers]);

  const handleRemoveLocalMessage = useCallback((id) => {
    queueRef.current = queueRef.current.filter((it) => it.tempId !== id);
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const handleToggleReaction = useCallback(
    async (message, emoji) => {
      try {
        const existing = (message.reactions || []).find((r) => r.emoji === emoji);
        if (existing && existing.me) {
          await removeReaction(message.id, emoji);
        } else {
          await addReaction(message.id, emoji);
        }
      } catch (err) {
        showToast(err.message || 'Could not update reaction');
      }
    },
    [showToast]
  );

  const handleTogglePin = useCallback(
    async (message) => {
      const cid = channelRef.current;
      if (!cid) return;
      try {
        if (message.pinned) await unpinMessage(cid, message.id);
        else await pinMessage(cid, message.id);
        setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, pinned: !message.pinned } : m)));
        showToast(message.pinned ? 'Message unpinned' : 'Message pinned', 'success');
      } catch (err) {
        showToast(err.message || 'Could not update pin');
      }
    },
    [showToast]
  );

  async function openPins() {
    const cid = channelRef.current;
    if (!cid) return;
    try {
      const pins = await fetchPins(cid);
      setPinsModal(Array.isArray(pins) ? pins : []);
    } catch (err) {
      showToast(err.message || 'Could not load pinned messages');
    }
  }

  async function togglePinnedChannel(id) {
    const has = pinnedChannels.includes(String(id));
    const next = has ? pinnedChannels.filter((x) => String(x) !== String(id)) : [...pinnedChannels, String(id)];
    setPinnedChannels(next);
    try {
      const updated = await updateProfile({ pinnedChannels: next });
      onUserUpdate?.(updated || { ...user, pinnedChannels: next });
    } catch (err) {
      setPinnedChannels(pinnedChannels);
      showToast(err.message || 'Could not update pinned channels');
    }
  }

  function toggleFavouriteChannel(c) {
    const id = String(c.id);
    const has = favouriteChannels.includes(id);
    const next = has ? favouriteChannels.filter((x) => x !== id) : [...favouriteChannels, id];
    setFavouriteChannels(next);
    try {
      localStorage.setItem('parallax_favourite_channels', JSON.stringify(next));
    } catch {
      /* ignore */
    }
    showToast(has ? `Removed #${c.name} from Favourites` : `Added #${c.name} to Favourites`, 'success');
  }

  async function toggleMuteChannel(c) {
    const id = String(c.id);
    const muting = !mutedChannelIds.includes(id);
    try {
      await patchNotificationSettings({ scope: 'channel', id: c.id, level: muting ? 'none' : 'all' });
      setMutedChannelIds((prev) => (muting ? [...prev, id] : prev.filter((x) => x !== id)));
      showToast(muting ? `Muted #${c.name}` : `Unmuted #${c.name}`, 'success');
      setNotifNonce((n) => n + 1);
    } catch (err) {
      showToast(err.message || 'Could not mute that channel');
    }
  }

  function closeDmConversation(id) {
    setHiddenDms((prev) => {
      const next = [...new Set([...prev, String(id)])];
      try {
        localStorage.setItem('parallax_hidden_dms', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
    if (String(channelRef.current) === String(id)) navigate('/friends');
    showToast('Conversation closed', 'success');
  }

  async function togglePinnedDm(id) {
    const has = pinnedDms.includes(String(id));
    const next = has ? pinnedDms.filter((x) => String(x) !== String(id)) : [...pinnedDms, String(id)];
    setPinnedDms(next);
    try {
      const updated = await updateProfile({ pinnedDms: next });
      onUserUpdate?.(updated || { ...user, pinnedDms: next });
    } catch (err) {
      setPinnedDms(pinnedDms);
      showToast(err.message || 'Could not update pinned conversations');
    }
  }

  async function movePinned(kind, id, dir) {
    const list = kind === 'dm' ? pinnedDms : pinnedChannels;
    const idx = list.findIndex((x) => String(x) === String(id));
    if (idx < 0) return;
    const to = idx + dir;
    if (to < 0 || to >= list.length) return;
    const next = [...list];
    const [item] = next.splice(idx, 1);
    next.splice(to, 0, item);
    if (kind === 'dm') {
      setPinnedDms(next);
      try {
        const updated = await updateProfile({ pinnedDms: next });
        onUserUpdate?.(updated || { ...user, pinnedDms: next });
      } catch (err) {
        setPinnedDms(list);
        showToast(err.message || 'Could not reorder pinned conversations');
      }
    } else {
      setPinnedChannels(next);
      try {
        const updated = await updateProfile({ pinnedChannels: next });
        onUserUpdate?.(updated || { ...user, pinnedChannels: next });
      } catch (err) {
        setPinnedChannels(list);
        showToast(err.message || 'Could not reorder pinned channels');
      }
    }
  }

  async function handleCrosspost(message) {
    const cid = channelRef.current;
    if (!cid) return;
    try {
      const res = await crosspostMessage(cid, message.id);
      const count = (res && res.crosspostedTo && res.crosspostedTo.length) || 0;
      showToast(count ? `Published to ${count} channel${count === 1 ? '' : 's'}` : 'Published', 'success');
    } catch (err) {
      showToast(err.message || 'Could not publish that message');
    }
  }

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

  async function handleCreateServer(name, opts = {}) {
    let full = await createGuild(name);
    if (opts && opts.iconFile) {
      try {
        const att = await uploadFile(opts.iconFile);
        if (att && att.url) {
          await patchGuild(full.id, { icon: att.url });
        }
      } catch (err) {
        showToast(err.message || 'Server created, but the icon could not be uploaded');
      }
    }
    mergeGuild(full);
    setGuildDetail(full);
    setModal(null);
    setDrawerOpen(false);
    setMobileTab('messages');
    const ch =
      (full.channels || []).find((c) => c.name === 'general') || (full.channels || [])[0];
    navigate(ch ? `/channels/${full.id}/${ch.id}` : `/channels/${full.id}`);
  }

  async function handleJoinServer(rawCode) {
    await joinByCode(rawCode);
    setModal(null);
  }

  async function handleCreateChannel(name, type = 0, parentId = null, privacy = null) {
    if (!guildId) return;
    const channel = await createGuildChannel(guildId, {
      name,
      type: Number(type) || 0,
      ...(parentId ? { parentId } : {}),
    });
    addChannel(channel);
    setModal(null);
    setDrawerOpen(false);
    setChannelParent(null);
    // Private channels: only the selected members/roles may view them.
    // Existing overwrites (e.g. from the parent category) always grant the
    // guild's @everyone role, so a private channel denies @everyone and
    // re-allows the picked roles and members.
    if (privacy && privacy.isPrivate) {
      const gid = channel.guildId || guildId;
      const everyone = { type: 'role', targetId: gid, allow: '0', deny: String(VIEW_CHANNEL_BIT) };
      const roleWrites = (privacy.roles || [])
        .filter((rid) => String(rid) !== String(gid))
        .map((rid) => ({ type: 'role', targetId: rid, allow: String(VIEW_CHANNEL_BIT), deny: '0' }));
      const memberWrites = (privacy.members || []).map((uid) => ({
        type: 'member',
        targetId: uid,
        allow: String(VIEW_CHANNEL_BIT),
        deny: '0',
      }));
      try {
        for (const w of [everyone, ...roleWrites, ...memberWrites]) {
          await putOverwrite(channel.id, w.targetId, { type: w.type, allow: w.allow, deny: w.deny });
        }
      } catch {
        showToast('Channel created, but its private permissions could not be applied.');
      }
    }
    if (channel.type !== 4) navigate(`/channels/${guildId}/${channel.id}`);
  }

  async function handleCreateCategory(name, isPrivate) {
    if (!guildId) return;
    const channel = await createGuildChannel(guildId, { name, type: 4 });
    addChannel(channel);
    setModal(null);
    setDrawerOpen(false);
    setChannelParent(null);
    if (isPrivate) {
      try {
        await putOverwrite(channel.id, guildId, {
          type: 'role',
          allow: '0',
          deny: String(VIEW_CHANNEL_BIT),
        });
      } catch {
        showToast('Category created, but its private permission could not be applied.');
      }
    }
  }

  async function handleReorderChannels(list) {
    if (!guildId) return;
    list = (list || []).filter((x) => x && x.id);
    // optimistic update
    const applyList = (chs) => {
      const byId = new Map(list.map((x) => [x.id, x]));
      return (chs || []).map((c) => {
        const u = byId.get(c.id);
        return u ? { ...c, position: u.position, ...(c.type === 4 ? {} : { parentId: u.parentId ?? null }) } : c;
      });
    };
    setGuilds((prev) => prev.map((g) => (g.id === guildId ? { ...g, channels: applyList(g.channels) } : g)));
    setGuildDetail((prev) => (prev && prev.id === guildId ? { ...prev, channels: applyList(prev.channels) } : prev));
    try {
      const updated = await reorderChannels(guildId, list);
      if (Array.isArray(updated)) {
        setGuilds((prev) => prev.map((g) => (g.id === guildId ? { ...g, channels: updated } : g)));
        setGuildDetail((prev) => (prev && prev.id === guildId ? { ...prev, channels: updated } : prev));
      }
    } catch (err) {
      showToast(err.message || 'Could not reorder channels');
      reloadGuildDetail().catch(() => {});
    }
  }

  async function handleVoiceChannelClick(c) {
    if (!guildId) return;
    const snap = voiceRef.current?.getSnapshot?.();
    if (!(snap && snap.joined && snap.channelId === c.id)) {
      try {
        await voice.join(guildId, c.id);
      } catch (err) {
        showToast(err?.message || 'Could not join voice');
        return;
      }
    }
    setDrawerOpen(false);
    navigate(`/channels/${guildId}/${c.id}`);
  }

  async function openInvite() {
    if (!guildId) return;
    try {
      const inv = await createInvite(guildId, {});
      setInvite(inv);
      setModal('invite');
    } catch (err) {
      showToast(err.message || 'Could not create an invite');
    }
  }

  function selectGuild(id) {
    if (!id) {
      navigate('/friends');
      return;
    }
    const g = guildsRef.current.find((x) => x.id === id);
    const ch = g && g.channels && g.channels[0];
    navigate(ch ? `/channels/${g.id}/${ch.id}` : `/channels/${g.id}`);
  }

  async function refreshDms() {
    try {
      const list = await fetchDms();
      const arr = Array.isArray(list) ? list : [];
      setDms(arr);
      setDmsLoaded(true);
      return arr;
    } catch {
      return null;
    }
  }

  async function callUser(targetUser) {
    if (!targetUser || targetUser.id === user.id) return;
    try {
      const channel = await createDm(targetUser.id);
      setDms((prev) => [channel, ...prev.filter((c) => c.id !== channel.id)]);
      navigate(`/channels/@me/${channel.id}`);
      handleStartDmCall(channel, { video: false });
    } catch (err) {
      showToast(err.message || 'Could not start that call');
    }
  }

  async function refreshUser() {
    try {
      const me = await fetchMe();
      if (me) onUserUpdate && onUserUpdate(me);
      return me;
    } catch {
      return null;
    }
  }

  async function openDmWithUser(targetUser, initialText = null) {
    if (!targetUser || targetUser.id === user.id) return;
    try {
      const channel = await createDm(targetUser.id);
      setDms((prev) => [channel, ...prev.filter((c) => c.id !== channel.id)]);
      if (initialText) {
        try {
          await sendMessage(channel.id, initialText);
        } catch {
          showToast('Message was not sent');
        }
      }
      setMobileTab('messages');
      setDrawerOpen(false);
      setMobileMembersOpen(false);
      navigate(`/channels/@me/${channel.id}`);
    } catch (err) {
      showToast(err.message || 'Could not open that conversation');
    }
  }

  async function handleStartDmCall(channel, { video = false } = {}) {
    const snap = voiceRef.current?.getSnapshot?.();
    if (snap && snap.joined && snap.channelId === channel.id) {
      try {
        voiceRef.current?.leave?.();
      } catch {
        /* ignore */
      }
      return;
    }
    try {
      await voiceRef.current?.join?.(null, channel.id);
      if (video) {
        try {
          await voiceRef.current?.setVideo?.(true);
        } catch {
          /* camera optional */
        }
      }
    } catch (err) {
      showToast(err?.message || 'Could not start the call');
    }
  }

  async function acceptIncomingCall() {
    const call = incomingCall;
    if (!call) return;
    setIncomingCall(null);
    try {
      await voiceRef.current?.join?.(null, call.channel.id);
      navigate(`/channels/@me/${call.channel.id}`);
    } catch (err) {
      showToast(err?.message || 'Could not join the call');
    }
  }

  function declineIncomingCall(reason) {
    const call = incomingCall;
    if (!call) return;
    dismissedCallsRef.current.add(String(call.channel.id));
    setIncomingCall(null);
    if (reason === 'missed' && call.caller) {
      showToast(`Missed call from ${call.caller.displayName || call.caller.username || 'someone'}`);
    }
  }

  // Stage channel actions (raise hand, approve/deny, invite/demote speakers).
  async function handleStageRequest() {
    if (!activeChannel) return;
    try {
      await requestStageSpeak(activeChannel.id);
    } catch (err) {
      showToast(err.message || 'Could not raise your hand');
    }
  }

  async function handleStageCancelRequest() {
    if (!activeChannel) return;
    try {
      await cancelStageSpeak(activeChannel.id);
    } catch (err) {
      showToast(err.message || 'Could not lower your hand');
    }
  }

  async function handleStageApprove(uid) {
    if (!activeChannel) return;
    try {
      await approveStageRequest(activeChannel.id, uid, true);
    } catch (err) {
      showToast(err.message || 'Could not approve that request');
    }
  }

  async function handleStageDeny(uid) {
    if (!activeChannel) return;
    try {
      await approveStageRequest(activeChannel.id, uid, false);
    } catch (err) {
      showToast(err.message || 'Could not deny that request');
    }
  }

  async function handleStagePromote(channelId, uid) {
    const cid = channelId || activeChannel?.id;
    if (!cid) return;
    try {
      await promoteStageSpeaker(cid, uid);
    } catch (err) {
      showToast(err.message || 'Could not invite that member to speak');
    }
  }

  async function handleStageDemote(channelId, uid) {
    const cid = channelId || activeChannel?.id;
    if (!cid) return;
    try {
      await demoteStageSpeaker(cid, uid);
    } catch (err) {
      showToast(err.message || 'Could not move that speaker to the audience');
    }
  }

  async function handleSaveVoiceStatus(next) {
    if (!activeChannel) return;
    const updated = await updateChannel(activeChannel.id, { status: next });
    applyChannelUpdate(updated);
  }

  async function submitVoiceMove(targetChannelId) {
    const m = voiceMove;
    if (!m || !guildId) return;
    try {
      await patchVoiceState(guildId, m.userId, { channelId: targetChannelId });
      setVoiceMove(null);
    } catch (err) {
      showToast(err.message || 'Could not move that member');
    }
  }

  function openVoiceMemberMenu(member, e) {
    const snap = voiceRef.current?.getSnapshot?.() || voiceSnap;
    const uid = String(member.userId);
    if (uid === String(user.id)) {
      openVoiceUserMenu(member, e);
      return;
    }
    const target = (guildDetail?.members || []).find((x) => x.user && String(x.user.id) === uid);
    const u = target?.user || (uid === String(user.id) ? user : null) || usersById?.[uid] || { id: uid, username: `User ${uid.slice(-4)}` };
    const isStage = activeChannel?.type === 13;
    const canMute = !!activeGuild && hasPerm(myPerms, 22);
    const canDeafen = !!activeGuild && hasPerm(myPerms, 23);
    const canMove = !!activeGuild && hasPerm(myPerms, 24);
    const stageMod = isStage && (canMute || canMove);
    const items = voiceMemberMenuItems({
      member,
      snapshot: snap,
      currentUser: user,
      canMute,
      canDeafen,
      canMove,
      canDisconnect: canMove,
      canStageModerate: stageMod,
      onVolume: (id, v) => voiceRef.current?.setLocalVolume?.(id, v),
      onLocalMute: (id, muted) => voiceRef.current?.setLocalMute?.(id, muted),
      onServerMute: async (id, next) => {
        try {
          await patchVoiceState(guildId, id, { mute: next });
        } catch (err) {
          showToast(err.message || 'Could not update server mute');
        }
      },
      onServerDeafen: async (id, next) => {
        try {
          await patchVoiceState(guildId, id, { deaf: next });
        } catch (err) {
          showToast(err.message || 'Could not update server deafen');
        }
      },
      onMove: (id) => {
        const targetMember = (snap.states && snap.states[id]) || member;
        setVoiceMove({ userId: id, name: u.displayName || u.username, fromChannelId: targetMember.channelId });
      },
      onDisconnect: async (id) => {
        try {
          await disconnectVoiceUser(guildId, id);
        } catch (err) {
          showToast(err.message || 'Could not disconnect that member');
        }
      },
      onPromote: (id) => handleStagePromote(isStage ? activeChannel.id : member.channelId, id),
      onDemote: (id) => handleStageDemote(isStage ? activeChannel.id : member.channelId, id),
    });
    const extraTop = [
      {
        label: 'Profile',
        icon: <MembersIcon size={16} />,
        onClick: () =>
          setProfilePopout({
            member: target || { user: u, roles: [] },
            x: Math.max(20, e.clientX - 140),
            y: Math.max(20, e.clientY - 80),
          }),
      },
      {
        label: 'Mention',
        icon: <ReplyIcon size={16} />,
        onClick: () => {
          setMentionRequest({ userId: uid, name: u.displayName || u.username });
          if (activeChannel && (activeChannel.type === 2 || activeChannel.type === 13)) setVoiceTextOpen(true);
        },
      },
      { divider: true },
    ];
    const extraBottom = [
      { divider: true },
      {
        label: 'Copy User ID',
        icon: <CopyIcon size={16} />,
        onClick: () => copyToClipboard(uid),
      },
    ];
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      header: u.displayName || u.username,
      items: [...extraTop, ...items, ...extraBottom],
    });
  }

  // Right-click on the voice user panel / self row: Discord's voice-user menu.
  function openVoiceUserMenu(st, e) {
    const uid = String(st && st.userId != null ? st.userId : user.id);
    const self = uid === String(user.id);
    const target = (guildDetail?.members || []).find((x) => x.user && String(x.user.id) === uid);
    const u = target?.user || (self ? user : null) || usersById?.[uid] || { id: uid, username: `User ${uid.slice(-4)}` };
    const snap = voiceRef.current?.getSnapshot?.() || voiceSnap;
    const state = (snap.states && snap.states[uid]) || st || {};
    const items = [
      {
        label: 'Profile',
        icon: <MembersIcon size={16} />,
        onClick: () =>
          setProfilePopout({
            member: target || { user: u, roles: [] },
            x: Math.max(20, e.clientX - 140),
            y: Math.max(20, e.clientY - 80),
          }),
      },
    ];
    if (!self) {
      items.push({
        label: 'Mention',
        icon: <ReplyIcon size={16} />,
        onClick: () => {
          setMentionRequest({ userId: uid, name: u.displayName || u.username });
          if (activeChannel && (activeChannel.type === 2 || activeChannel.type === 13)) setVoiceTextOpen(true);
        },
      });
    }
    items.push(
      { divider: true },
      {
        label: self ? (snap.selfMute ? 'Unmute' : 'Mute') : (snap.localMuted && snap.localMuted[uid] ? 'Unmute' : 'Mute'),
        icon: <MicIcon size={16} />,
        onClick: () => {
          if (self) {
            voiceRef.current?.toggleMute?.();
          } else {
            const cur = !!(snap.localMuted && snap.localMuted[uid]);
            voiceRef.current?.setLocalMute?.(uid, !cur);
          }
        },
      },
      {
        label: self ? (snap.selfDeaf ? 'Undeafen' : 'Deafen') : (snap.localDeaf && snap.localDeaf[uid] ? 'Undeafen' : 'Deafen'),
        icon: <HeadphonesIcon size={16} />,
        onClick: () => {
          if (self) {
            voiceRef.current?.toggleDeaf?.();
          } else {
            const cur = !!(snap.localDeaf && snap.localDeaf[uid]);
            voiceRef.current?.setLocalDeaf?.(uid, !cur);
          }
        },
      }
    );
    if (!self && activeGuild) {
      const canServerMute = hasPerm(myPerms, 22);
      const canServerDeafen = hasPerm(myPerms, 23);
      if (canServerMute || canServerDeafen) {
        items.push({ divider: true });
        if (canServerMute) {
          items.push({
            label: state.serverMute ? 'Remove Server Mute' : 'Server Mute',
            icon: <MicIcon size={16} />,
            onClick: async () => {
              try {
                await patchVoiceState(guildId, uid, { mute: !state.serverMute });
              } catch (err) {
                showToast(err.message || 'Could not update server mute');
              }
            },
          });
        }
        if (canServerDeafen) {
          items.push({
            label: state.serverDeaf ? 'Remove Server Deafen' : 'Server Deafen',
            icon: <HeadphonesIcon size={16} />,
            onClick: async () => {
              try {
                await patchVoiceState(guildId, uid, { deaf: !state.serverDeaf });
              } catch (err) {
                showToast(err.message || 'Could not update server deafen');
              }
            },
          });
        }
      }
    }
    items.push(
      { divider: true },
      {
        label: 'Copy User ID',
        icon: <CopyIcon size={16} />,
        onClick: () => copyToClipboard(uid),
      }
    );
    setContextMenu({ x: e.clientX, y: e.clientY, header: u.displayName || u.username, items });
  }

  function markChannelRead(cid) {
    ackChannel(cid)
      .then((state) => {
        if (state) setReadStates((prev) => ({ ...prev, [cid]: state }));
        setUnreadLocal((prev) => {
          if (!prev[cid]) return prev;
          const next = { ...prev };
          delete next[cid];
          return next;
        });
      })
      .catch(() => {});
  }

  function openDmContextMenu(channel, e) {
    e.preventDefault();
    e.stopPropagation();
    const other = dmOthers(channel, user)[0];
    const items = [];
    const isPinned = pinnedDms.includes(String(channel.id));
    items.push({
      label: isPinned ? 'Unpin Conversation' : 'Pin Conversation',
      icon: <PinIcon size={16} />,
      onClick: () => togglePinnedDm(channel.id),
    });
    if (isPinned) {
      const idx = pinnedDms.findIndex((x) => String(x) === String(channel.id));
      if (idx > 0) items.push({ label: 'Move Up in Pinned', onClick: () => movePinned('dm', channel.id, -1) });
      if (idx >= 0 && idx < pinnedDms.length - 1) {
        items.push({ label: 'Move Down in Pinned', onClick: () => movePinned('dm', channel.id, 1) });
      }
    }
    items.push({ divider: true });
    if (channel.type === 3) {
      items.push({
        label: 'Group DM Settings',
        icon: <GearIcon size={16} />,
        onClick: () => setDmModal({ type: 'dmSettings', channelId: channel.id }),
      });
    } else if (other) {
      items.push({
        label: 'Message',
        icon: <ReplyIcon size={16} />,
        onClick: () => navigate(`/channels/@me/${channel.id}`),
      });
      items.push({
        label: 'View Profile',
        icon: <MembersIcon size={16} />,
        onClick: () => {
          navigate(`/channels/@me/${channel.id}`);
        },
      });
    }
    items.push({
      label: 'Mark as Read',
      icon: <CheckIcon size={16} />,
      onClick: () => markChannelRead(channel.id),
    });
    items.push({
      label: 'Notification Settings',
      icon: <BellIcon size={16} />,
      onClick: () =>
        setNotifModal({
          scope: 'channel',
          target: { id: channel.id, name: dmChannelName(channel, user) },
        }),
    });
    items.push({ divider: true });
    items.push({
      label: 'Copy Channel ID',
      icon: <CopyIcon size={16} />,
      onClick: () => copyToClipboard(channel.id),
    });
    if (other) {
      items.push({
        label: 'Copy User ID',
        icon: <CopyIcon size={16} />,
        onClick: () => copyToClipboard(other.id),
      });
    }
    setContextMenu({ x: e.clientX, y: e.clientY, header: dmChannelName(channel, user), items });
  }

  function handleDmCreated(channel) {
    setDms((prev) => [channel, ...prev.filter((c) => c.id !== channel.id)]);
    setDmModal(null);
    setMobileTab('messages');
    setDrawerOpen(false);
    navigate(`/channels/@me/${channel.id}`);
  }

  function handleDmLeft(channelIdToRemove) {
    setDms((prev) => prev.filter((c) => c.id !== channelIdToRemove));
    setDmModal(null);
    navigate('/friends', { replace: true });
  }

  async function handleAdoptTag(adopt) {
    const gid = guildRef.current || guildId;
    if (!gid) return;
    try {
      const res = adopt ? await adoptServerTag(gid) : await unadoptServerTag(gid);
      const adopted = !!(res && res.adopted);
      const tag = (() => {
        const g = (guildDetailRef.current && guildDetailRef.current.id === gid ? guildDetailRef.current : null) || guilds.find((x) => x.id === gid);
        return g && Array.isArray(g.tags) && g.tags[0] ? String(g.tags[0]).slice(0, 8) : null;
      })();
      const patchMember = (m) =>
        m && m.user && String(m.user.id) === String(user.id) ? { ...m, tagAdopted: adopted, serverTag: adopted ? tag : null } : m;
      setGuildDetail((prev) => (prev && prev.id === gid ? { ...prev, members: (prev.members || []).map(patchMember) } : prev));
      setGuilds((prev) => prev.map((x) => (x.id === gid ? { ...x, tagAdopted: adopted } : x)));
      showToast(adopted ? 'Server tag adopted' : 'Server tag removed from your profile', 'success');
    } catch (err) {
      showToast(err.message || 'Could not update your server tag');
    }
  }

  async function reloadGuildDetail() {
    const gid = guildRef.current;
    if (!gid) return null;
    const full = await fetchGuild(gid);
    if (full) {
      setGuildDetail(full);
      mergeGuild(full);
    }
    return full;
  }

  function applyChannelUpdate(updated) {
    if (!updated) return;
    const upd = (chs) => (chs || []).map((c) => (c.id === updated.id ? { ...c, ...updated } : c));
    setGuilds((prev) => prev.map((g) => (g.id === (updated.guildId || guildId) ? { ...g, channels: upd(g.channels) } : g)));
    setGuildDetail((prev) => (prev && prev.id === (updated.guildId || guildId) ? { ...prev, channels: upd(prev.channels) } : prev));
  }

  async function handleChannelDeleted(deleted) {
    const gid = deleted.guildId || guildId;
    const drop = (chs) => (chs || []).filter((c) => c.id !== deleted.id);
    setChannelSettings(null);
    setGuilds((prev) => prev.map((g) => (g.id === gid ? { ...g, channels: drop(g.channels) } : g)));
    const full = await reloadGuildDetail().catch(() => null);
    const list = (full && full.channels) || [];
    const next = list.find((c) => c.type !== 4);
    if (next) navigate(`/channels/${gid}/${next.id}`, { replace: true });
    else navigate(`/channels/${gid}`, { replace: true });
  }

  function openThreadList() {
    if (!activeGuild || !activeChannel) return;
    setThreadPanel({ channel: activeChannel, thread: null, guildId: activeGuild.id });
    setSearchOpen(false);
  }

  function openThreadContextMenu(t, e) {
    e.preventDefault();
    e.stopPropagation();
    const parent = channels.find((c) => c.id === t.parentId) || activeChannel;
    const meta = t.threadMetadata || {};
    const open = () => {
      if (parent) setThreadPanel({ channel: parent, thread: t, guildId });
    };
    const update = (payload, msg) => {
      patchThread(t.parentId, t.id, payload)
        .then(() => showToast(msg, 'success'))
        .catch((err) => showToast(err.message || 'Could not update the thread'));
    };
    const muteItems = [
      ['For 15 Minutes', 15 * 60 * 1000],
      ['For 30 Minutes', 30 * 60 * 1000],
      ['For 1 Hour', 60 * 60 * 1000],
      ['For 8 Hours', 8 * 60 * 60 * 1000],
      ['For 24 Hours', 24 * 60 * 60 * 1000],
    ].map(([label, ms]) => ({
      label,
      onClick: () => {
        showToast(`Thread muted ${label.toLowerCase()}`, 'success');
      },
    }));
    const notifChildren = [
      {
        label: 'All Messages',
        onClick: () => setNotifModal({ scope: 'channel', target: { id: t.id, name: t.name } }),
      },
      {
        label: 'Only @mentions',
        onClick: () => setNotifModal({ scope: 'channel', target: { id: t.id, name: t.name } }),
      },
      {
        label: 'Nothing',
        onClick: () => setNotifModal({ scope: 'channel', target: { id: t.id, name: t.name } }),
      },
      { divider: true },
      {
        label: 'Thread Notification Settings',
        onClick: () => setNotifModal({ scope: 'channel', target: { id: t.id, name: t.name } }),
      },
    ];
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      header: t.name,
      items: [
        { label: 'Open in Full View', onClick: open },
        {
          label: 'Mute Thread',
          children: muteItems,
        },
        {
          label: 'Notification Settings',
          children: notifChildren,
        },
        { divider: true },
        {
          label: 'Edit Thread',
          onClick: () => {
            if (parent) setThreadPanel({ channel: parent, thread: t, guildId, editingThread: true });
          },
        },
        {
          label: 'Search',
          onClick: () => {
            setThreadSearchTarget({ thread: t });
            setSearchOpen(true);
          },
        },
        {
          label: 'Pins',
          onClick: () => {
            if (parent) {
              setThreadPanel({ channel: parent, thread: t, guildId });
              fetchPins(t.id)
                .then((pins) => setPinsModal(Array.isArray(pins) ? pins : []))
                .catch(() => setPinsModal([]));
            }
          },
        },
        { divider: true },
        {
          label: meta.archived ? 'Reopen Thread' : 'Close Thread',
          onClick: () => update({ archived: !meta.archived }, meta.archived ? 'Thread reopened' : 'Thread closed'),
        },
        {
          label: meta.locked ? 'Unlock Thread' : 'Lock Thread',
          onClick: () => update({ locked: !meta.locked }, meta.locked ? 'Thread unlocked' : 'Thread locked'),
        },
        {
          label: 'Delete Thread',
          danger: true,
          onClick: () => {
            if (!window.confirm(`Delete "${t.name}"?`)) return;
            deleteChannel(t.id)
              .then(() => {
                showToast('Thread deleted', 'success');
                setThreadPanel((prev) => (prev && prev.thread && prev.thread.id === t.id ? null : prev));
              })
              .catch((err) => showToast(err.message || 'Could not delete the thread'));
          },
        },
        { divider: true },
        {
          label: 'Leave Thread',
          onClick: () => {
            leaveThread(t.parentId, t.id, user.id)
              .then(() => showToast('Left thread', 'success'))
              .catch(() => showToast('Could not leave the thread'));
          },
        },
        { divider: true },
        {
          label: 'Copy Link',
          onClick: () => copyToClipboard(`${window.location.origin}/channels/${t.guildId || guildId}/${t.parentId}/${t.id}`),
        },
        {
          label: 'Copy Thread ID',
          onClick: () => copyToClipboard(t.id),
        },
      ],
    });
  }

  async function handleCreateThread() {
    if (!activeChannel) return;
    setThreadPanel((prev) =>
      prev && prev.channel && prev.channel.id === activeChannel.id
        ? { ...prev, thread: null, creating: true }
        : { channel: activeChannel, thread: null, guildId, creating: true }
    );
    setSearchOpen(false);
  }

  function handlePollUpdate(poll, messageId) {
    if (!poll) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId || (m.poll && m.poll.id === poll.id) ? { ...m, poll } : m))
    );
  }

  async function handlePollVote(message, answerIds) {
    if (!message?.poll) return;
    try {
      const poll = await votePoll(message.poll.id, { answerId: answerIds[0], answerIds });
      handlePollUpdate(poll, message.id);
    } catch (err) {
      showToast(err.message || 'Could not vote');
    }
  }

  async function handlePollRetract(message) {
    if (!message?.poll) return;
    try {
      const poll = await retractPollVote(message.poll.id);
      handlePollUpdate(poll, message.id);
    } catch (err) {
      showToast(err.message || 'Could not retract your vote');
    }
  }

  async function handlePollClose(message) {
    if (!message?.poll) return;
    try {
      const poll = await closePoll(message.poll.id);
      handlePollUpdate(poll, message.id);
      showToast('Poll ended', 'success');
    } catch (err) {
      showToast(err.message || 'Could not close the poll');
    }
  }

  function handlePollCreated(res) {
    if (!res) return;
    const msg = res.message ? { ...res.message, poll: res.poll || res.message.poll } : null;
    if (!msg) return;
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
  }

  function applyMemberUpdate(updated, action) {
    if (!guildDetail) return;
    if (action === 'remove') {
      setGuildDetail((prev) => (prev ? { ...prev, members: prev.members.filter((m) => m.user.id !== updated?.user?.id) } : prev));
      return;
    }
    if (!updated || !updated.user) return;
    setGuildDetail((prev) =>
      prev
        ? { ...prev, members: (prev.members || []).map((m) => (m.user.id === updated.user.id ? { ...m, ...updated } : m)) }
        : prev
    );
  }

  async function runSlashCommand(name, args, channel) {
    try {
      if (name === 'nick') {
        if (!guildId) {
          showToast('Nicknames are only available in servers');
          return true;
        }
        if (!args.trim()) {
          showToast('Usage: /nick <nickname>');
          return true;
        }
        await patchMember(guildId, user.id, { nickname: args.trim() });
        await reloadGuildDetail();
        showToast('Nickname updated', 'success');
        return true;
      }
      if (name === 'poll') {
        const parts = args.split('|').map((x) => x.trim()).filter(Boolean);
        if (parts.length < 3) {
          showToast('Usage: /poll question | option 1 | option 2');
          return true;
        }
        const res = await createPoll(channel.id, {
          question: parts[0],
          answers: parts.slice(1),
          durationSeconds: 86400,
        });
        handlePollCreated(res);
        return true;
      }
      if (name === 'join') {
        const q = args.trim().toLowerCase();
        const target = (channels || []).find(
          (c) => (c.type === 2 || c.type === 13) && (!q || c.name.toLowerCase().includes(q))
        );
        if (!target) {
          showToast('No matching voice channel');
          return true;
        }
        await handleVoiceChannelClick(target);
        return true;
      }
      if (name === 'leave') {
        try {
          voiceRef.current?.leave?.();
        } catch {
          /* ignore */
        }
        return true;
      }
      if (name === 'invite') {
        await openInvite();
        return true;
      }
      if (name === 'gif') {
        showToast('GIF search is not configured on this server');
        return true;
      }
      try {
        const cmdData = await fetchCommands();
        const appCmd = (cmdData?.application || []).find(
          (c) => c.name === name && (!c.guildId || c.guildId === guildId) && (!c.guildId ? true : true)
        );
        if (appCmd) {
          await invokeInteraction({
            applicationId: appCmd.applicationId,
            commandName: appCmd.name,
            channelId: channel.id,
            ...(guildId ? { guildId } : {}),
            ...(args && args.trim() ? { options: [{ name: 'input', value: args.trim() }] } : {}),
          });
          showToast(`/${appCmd.name} sent to the app`, 'success');
          return true;
        }
      } catch (err) {
        showToast(err.message || 'Could not run that app command');
        return true;
      }
      return false;
    } catch (err) {
      showToast(err.message || 'Command failed');
      return true;
    }
  }

  function gotoModal(target) {
    if (target === 'explore') {
      setModal(null);
      navigate('/discover');
      return;
    }
    setModal(target);
  }

  const typingUsers = useMemo(() => {
    if (!conversationId) return [];
    return Object.values(typing[conversationId] || {});
  }, [typing, conversationId]);

  const usersById = useMemo(() => {
    const map = {};
    (guildDetail?.members || []).forEach((m) => {
      if (m && m.user) map[m.user.id] = m.user;
    });
    map[user.id] = map[user.id] || user;
    return map;
  }, [guildDetail, user]);

  const voiceChannel = useMemo(() => {
    if (!voiceSnap?.channelId) return null;
    for (const g of guilds) {
      const found = (g.channels || []).find((c) => c.id === voiceSnap.channelId);
      if (found) return found;
    }
    if (guildDetail && guildDetail.channels) {
      return guildDetail.channels.find((c) => c.id === voiceSnap.channelId) || null;
    }
    return { id: voiceSnap.channelId, name: 'Voice', type: 2 };
  }, [voiceSnap?.channelId, guilds, guildDetail]);

  const dmUsersById = useMemo(() => {
    const map = {};
    (activeDm?.recipients || []).forEach((u) => {
      if (u && u.id) map[u.id] = u;
    });
    map[user.id] = map[user.id] || user;
    return map;
  }, [activeDm, user]);

  useEffect(() => {
    if (guildId && channelId) lastChannelPathRef.current = `/channels/${guildId}/${channelId}`;
  }, [guildId, channelId]);

  const unreadTotal = useMemo(() => {
    const mentions = Object.values(readStates).reduce((n, r) => n + (r && r.mentionCount ? r.mentionCount : 0), 0);
    const local = Object.values(unreadLocal).reduce((n, x) => n + x, 0);
    return mentions + local;
  }, [readStates, unreadLocal]);

  // Web Audio needs a user gesture before it can make noise.
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const activeMobileTab =
    mobileTab === 'you'
      ? mobileTab
      : view === 'friends'
        ? 'friends'
        : 'messages';

  function goBackToMessages() {
    setMobileTab('messages');
    setDrawerOpen(false);
    setMobileMembersOpen(false);
    if (view === 'friends') {
      const last = lastChannelPathRef.current;
      if (last) {
        navigate(last);
        return;
      }
      const g = guilds.find((x) => x.id === guildId) || guilds[0];
      const ch = g && g.channels && g.channels[0];
      navigate(g ? (ch ? `/channels/${g.id}/${ch.id}` : `/channels/${g.id}`) : '/');
    }
  }

  function handleMobileTab(tab) {
    setDrawerOpen(false);
    setMobileMembersOpen(false);
    if (tab === 'friends') {
      setMobileTab('friends');
      if (view !== 'friends') navigate('/friends');
      return;
    }
    if (tab === 'messages') {
      setMobileTab('messages');
      if (view === 'friends') {
        const last = lastChannelPathRef.current;
        if (last) {
          navigate(last);
          return;
        }
        const g = guilds.find((x) => x.id === guildId) || guilds[0];
        const ch = g && g.channels && g.channels[0];
        navigate(g ? (ch ? `/channels/${g.id}/${ch.id}` : `/channels/${g.id}`) : '/');
      }
      return;
    }
    setMobileTab(tab);
  }

  const blockedIds = useMemo(() => {
    const set = new Set();
    (blocks || []).forEach((b) => {
      const id = b && (b.user ? b.user.id : b.userId || b.id);
      if (id) set.add(id);
    });
    return set;
  }, [blocks]);

  const membersGuild = useMemo(() => {
    const src = guildDetail || activeGuild;
    if (!src || !Array.isArray(src.members) || blockedIds.size === 0) return src;
    return { ...src, members: src.members.filter((m) => !(m.user && blockedIds.has(m.user.id))) };
  }, [guildDetail, activeGuild, blockedIds]);

  const guildBadges = useMemo(() => {
    const out = {};
    for (const g of guilds) {
      let unread = 0;
      let mentions = 0;
      for (const c of g.channels || []) {
        if (c.type !== 0 && c.type !== 5) continue;
        const local = (unreadLocal && unreadLocal[c.id]) || 0;
        if (local > 0) unread += local;
        const rs = readStates[c.id];
        if (rs && rs.mentionCount) mentions += rs.mentionCount;
      }
      out[g.id] = { unread, mentions };
    }
    return out;
  }, [guilds, readStates, unreadLocal]);

  async function markGuildRead(g) {
    const chans = (g.channels || []).filter((c) => c.type === 0 || c.type === 5);
    await Promise.all(
      chans.map((c) =>
        ackChannel(c.id).catch(() => {})
      )
    );
    setUnreadLocal((prev) => {
      const next = { ...prev };
      chans.forEach((c) => delete next[c.id]);
      return next;
    });
    setReadStates((prev) => {
      const next = { ...prev };
      chans.forEach((c) => {
        if (next[c.id]) next[c.id] = { ...next[c.id], mentionCount: 0 };
      });
      return next;
    });
    showToast(`Marked ${g.name} as read`, 'success');
  }

  async function leaveGuildFlow(g) {
    const isOwner = g.ownerId === user.id;
    if (isOwner) {
      if (
        !window.confirm(
          `Delete ${g.name}? This removes the server for everyone and can't be undone.`
        )
      )
        return;
      try {
        await deleteGuild(g.id);
      } catch (err) {
        showToast(err.message || 'Could not delete that server');
        return;
      }
      showToast(`Deleted ${g.name}`, 'success');
    } else {
      if (!window.confirm(`Leave ${g.name}? You'll need an invite to join again.`)) return;
      try {
        await leaveGuild(g.id, user.id);
      } catch (err) {
        showToast(err.message || 'Could not leave that server');
        return;
      }
      showToast(`Left ${g.name}`, 'success');
    }
    const nextGuilds = guildsRef.current.filter((x) => x.id !== g.id);
    setGuilds(nextGuilds);
    applyRailPrefs({ ...railPrefsRef.current, order: railPrefsRef.current.order.filter((t) => t !== g.id) });
    if (guildId === g.id) navigate('/friends');
  }

  function createFolderWithGuild(g) {
    const name = window.prompt('Folder name', `${g.name} folder`);
    if (name === null) return;
    applyRailPrefs(createFolder(railPrefsRef.current, { name: (name || 'Folder').trim().slice(0, 40) || 'Folder', guildIds: [g.id] }));
  }

  const rolePreviewNoSend = !!(rolePreview && !hasPerm(rolePreview.permissions, 11));
  const postingBlocked = !!(rulesGate && rulesGate.rules && rulesGate.rules.enabled && rulesGate.guildId === guildId) || rolePreviewNoSend;
  const showFriends = view === 'friends';
  const showDmSidebar = showFriends || !!dmId;
  const dmOther = activeDm ? dmOthers(activeDm, user)[0] : null;
  const dmStatus = dmOther ? dmOther.presence || 'offline' : null;
  const activeDmName = activeDm ? dmChannelName(activeDm, user) : null;
  // Right-hand DM profile panel shows the single other participant (group DMs get none).
  const dmOtherUser = activeDm && activeDm.type === 1 ? dmOthers(activeDm, user)[0] || null : null;
  const dmFriendIds = useMemo(
    () => (friendsData.friends || []).map((f) => (f.user ? f.user.id : f.id || f.userId)),
    [friendsData.friends]
  );
  const dmIsFriend = !!(dmOtherUser && dmFriendIds.includes(dmOtherUser.id));

  // Tab title carries the unread count (and the favicon gets a badge).
  useEffect(() => {
    if (titleFlash && flashOn) document.title = '🔔 New mention · Parallax';
    else if (unreadTotal > 0) document.title = `(${unreadTotal > 99 ? '99+' : unreadTotal}) Parallax`;
    else if (activeDm) document.title = `${activeDmName || 'Direct Message'} | Parallax`;
    else if (activeGuild && activeChannel) {
      document.title = `${activeChannel.type === 0 ? '#' : ''}${activeChannel.name} · ${activeGuild.name} | Parallax`;
    } else document.title = 'Parallax';
    setFaviconBadge(unreadTotal);
  }, [unreadTotal, activeDm, activeDmName, activeGuild, activeChannel, titleFlash, flashOn]);

  // Tab/screen flash for highlight mentions (title alternates until focused).
  useEffect(() => {
    if (!titleFlash) {
      setFlashOn(false);
      return undefined;
    }
    const t = setInterval(() => setFlashOn((v) => !v), 1000);
    return () => clearInterval(t);
  }, [titleFlash]);

  useEffect(() => {
    const clearFlash = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') setTitleFlash(false);
    };
    document.addEventListener('visibilitychange', clearFlash);
    window.addEventListener('focus', clearFlash);
    return () => {
      document.removeEventListener('visibilitychange', clearFlash);
      window.removeEventListener('focus', clearFlash);
    };
  }, []);
  const dmSettingsChannel =
    dmModal && dmModal.type === 'dmSettings'
      ? dms.find((c) => c.id === dmModal.channelId) || null
      : null;
  const mobileOverlayTab = isMobile && mobileTab === 'you';

  const prioritySpeakerIds = useMemo(() => {
    const set = new Set();
    Object.values((voiceSnap && voiceSnap.states) || {}).forEach((s) => {
      if (s && s.prioritySpeaker && s.userId != null) set.add(String(s.userId));
    });
    return set;
  }, [voiceSnap]);

  const memberListHandlers = {
    guild: membersGuild,
    userId: user.id,
    prioritySpeakerIds,
    onMemberClick: (m, e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      setProfilePopout({
        member: m,
        x: Math.max(16, rect.left - 300),
        y: Math.min(rect.bottom, window.innerHeight - 420),
      });
    },
    onMemberContextMenu: openMemberContextMenu,
    onOpenServerTag: (info) => setServerInfo(info),
    onAdoptTag: (adopt) => handleAdoptTag(adopt),
  };

  function startMembersResize(e) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = membersWidth;
    const move = (ev) => {
      const maxByViewport = Math.max(200, window.innerWidth - 360);
      const w = Math.max(200, Math.min(420, maxByViewport, startW + (startX - ev.clientX)));
      setMembersWidth(w);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  const topbarTitle =
    activeMobileTab === 'friends'
      ? 'Friends'
      : activeMobileTab === 'you'
          ? 'You'
          : activeDm
            ? activeDmName
            : activeGuild
              ? activeChannel
                ? `${activeChannel.type === 0 ? '#' : ''}${activeChannel.name}`
                : activeGuild.name
              : 'Parallax';

  const topbarSubtitle =
    activeMobileTab === 'messages'
      ? activeDm
        ? activeDm.type === 3
          ? `${(activeDm.recipients || []).length} members`
          : presenceLabel(dmStatus, dmOther)
        : activeGuild && activeChannel
          ? activeGuild.name
          : null
      : null;

  // Apply the active server's accent / gradient theme to client chrome (C10).
  useEffect(() => {
    if (!guildId) {
      setGuildTheme(null);
      return undefined;
    }
    let alive = true;
    fetchGuildTheme(guildId)
      .then((t) => {
        if (alive) setGuildTheme(t && (t.accent || t.gradient) ? t : null);
      })
      .catch(() => {
        if (alive) setGuildTheme(null);
      });
    return () => {
      alive = false;
    };
  }, [guildId]);

  const guildThemeStyle = useMemo(() => {
    if (!guildTheme) return undefined;
    const style = {};
    if (guildTheme.accent) style['--guild-accent'] = guildTheme.accent;
    if (guildTheme.gradient) style['--guild-gradient'] = guildTheme.gradient;
    return style;
  }, [guildTheme]);

  return (
    <div
      className={`app ${isMobile ? 'is-mobile' : ''} ${keyboardOpen ? 'keyboard-open' : ''} ${
        drawerOpen ? 'drawer-open' : ''
      } ${guildTheme ? 'has-guild-theme' : ''}`}
      style={guildThemeStyle}
      data-guild-theme={guildTheme ? '1' : '0'}
    >
      {isMobile ? (
        <MobileTopBar
          title={topbarTitle}
          subtitle={topbarSubtitle}
          onMenu={() => setDrawerOpen((v) => !v)}
          onBack={activeMobileTab === 'you' ? goBackToMessages : undefined}
          showMenu={activeMobileTab === 'messages' || activeMobileTab === 'friends'}
          right={
            activeMobileTab === 'messages' && activeDm ? (
              <>
                <button
                  type="button"
                  className="mobile-topbar-btn"
                  aria-label="Start Voice Call"
                  title="Start Voice Call"
                  onClick={() => handleStartDmCall(activeDm, { video: false })}
                >
                  <PhoneIcon size={21} />
                </button>
                {activeDm.type === 3 ? (
                  <button
                    type="button"
                    className="mobile-topbar-btn"
                    aria-label="Group DM settings"
                    title="Group DM Settings"
                    onClick={() => setDmModal({ type: 'dmSettings', channelId: activeDm.id })}
                  >
                    <GearIcon size={21} />
                  </button>
                ) : null}
              </>
            ) : activeMobileTab === 'messages' && activeGuild && activeChannel && activeChannel.type === 0 ? (
              <>
                <button
                  type="button"
                  className="mobile-topbar-btn"
                  aria-label="Pinned messages"
                  title="Pinned messages"
                  onClick={openPins}
                >
                  <PinIcon size={21} />
                </button>
                <button
                  type="button"
                  className="mobile-topbar-btn"
                  aria-label="Show member list"
                  title="Members"
                  onClick={() => setMobileMembersOpen((v) => !v)}
                >
                  <MembersIcon size={21} />
                </button>
              </>
            ) : null
          }
        />
      ) : null}
      <div className="app-body">
        {!mobileOverlayTab ? (
          <div className={`drawer ${drawerOpen ? 'open' : ''}`}>
            <ServerRail
              guilds={guilds}
              activeGuildId={activeGuild ? guildId : null}
              onSelect={selectGuild}
              onAdd={() => setModal('add')}
              onGuildContextMenu={openGuildContextMenu}
              onRailContextMenu={openRailContextMenu}
              unreadByGuild={guildBadges}
              prefs={railPrefs}
              onChangePrefs={applyRailPrefs}
              user={user}
            />
            {showDmSidebar ? (
              <DmSidebar
                dms={dms.filter((d) => !hiddenDms.includes(String(d.id)))}
                user={user}
                activeDmId={dmId}
                friendsActive={showFriends}
                friendsData={friendsData}
                readStates={readStates}
                unreadLocal={unreadLocal}
                onSelectDm={(id) => {
                  setDrawerOpen(false);
                  setMobileTab('messages');
                  navigate(`/channels/@me/${id}`);
                }}
                onOpenFriends={() => {
                  setDrawerOpen(false);
                  navigate('/friends');
                }}
                onNewGroup={() => setDmModal({ type: 'createGroup' })}
                onDmContextMenu={openDmContextMenu}
                onUserContextMenu={openVoiceUserMenu}
                voice={voice}
                voiceSnap={voiceSnap}
                onUserMenu={() => openSettings('account')}
                onUserStatusMenu={openUserStatusMenu}
                pinnedDms={pinnedDms}
                onTogglePinDm={togglePinnedDm}
                onCloseDm={closeDmConversation}
                onBulkLeave={() => setBulkLeaveOpen(true)}
              />
            ) : activeGuild ? (
              <ChannelSidebar
                guild={activeGuild}
                channels={channels}
                activeChannelId={channelId}
                user={user}
                voice={voice}
                voiceSnap={voiceSnap}
                usersById={usersById}
                voiceChannel={voiceChannel}
                onSelectChannel={(cid) => {
                  setDrawerOpen(false);
                  navigate(`/channels/${activeGuild.id}/${cid}`);
                }}
                onCreateChannel={rolePreview ? undefined : (parentId) => {
                  setChannelType(0);
                  setChannelParent(parentId || null);
                  setModal('channel');
                }}
                onCreateVoiceChannel={rolePreview ? undefined : (parentId) => {
                  setChannelType(2);
                  setChannelParent(parentId || null);
                  setModal('channel');
                }}
                canManageChannels={canManageChannels}
                onReorderChannels={handleReorderChannels}
                onVoiceChannelClick={handleVoiceChannelClick}
                onChannelContextMenu={openChannelContextMenu}
                onInvite={rolePreview ? undefined : openInvite}
                onOpenSettings={() => setGuildSettingsOpen(true)}
                onOpenAppDirectory={() => {
                  setGuildSettingsOpen(true);
                  setGuildSettingsInitialSection('appdirectory');
                }}
                onEditChannel={(c) => setChannelSettings({ channel: c, guildId })}
                upcomingEvents={upcomingEvents.filter((e) => e && e.guildId === guildId).sort((a, b) => (a.scheduledStartTime || 0) - (b.scheduledStartTime || 0))}
                onOpenEvents={() => setEventsOpen(true)}
                onUserMenu={() => openSettings('account')}
                onUserStatusMenu={openUserStatusMenu}
                onVoiceUserContextMenu={openVoiceUserMenu}
                hideVoiceNames={hideVoiceNames}
                onOpenAdd={() => setModal('add')}
                readStates={readStates}
                unreadLocal={unreadLocal}
                pinnedChannels={pinnedChannels}
                onBrowseChannels={() => setBrowseChannelsOpen(true)}
                onCreateEvent={() => setEventsOpen(true)}
                onCreateCategory={() => {
                  setChannelParent(null);
                  setModal('category');
                }}
                notifNonce={notifNonce}
                onOpenNotifications={() => {
                  setNotifModal({ scope: 'guild', target: activeGuild, anchor: { x: Math.max(8, window.innerWidth - 380), y: 120 } });
                }}
                onOpenPrivacy={() => setServerPrivacyOpen(true)}
                onCopyServerInfo={() => copyToClipboard(`${activeGuild.name} · ${activeGuild.id}`)}
                onMarkRead={() => markGuildRead(activeGuild)}
                onOpenSettingsSection={(section) => {
                  setGuildSettingsInitialSection(section || 'profile');
                  setGuildSettingsOpen(true);
                }}
                folders={(railPrefs.folders || []).map((f) => ({ id: f.id, name: f.name }))}
                guildFolderId={(folderOfGuild(railPrefs, activeGuild.id) || {}).id || null}
                canMoveFirst={(railPrefs.order || []).find((t) => !String(t).startsWith('f:')) !== activeGuild.id}
                canMoveLast={(railPrefs.order || []).filter((t) => !String(t).startsWith('f:')).slice(-1)[0] !== activeGuild.id}
                onMoveToFolder={(folderId) => applyRailPrefs(addGuildToFolder(railPrefsRef.current, activeGuild.id, folderId))}
                onRemoveFromFolder={() => applyRailPrefs(removeFromFolder(railPrefsRef.current, activeGuild.id))}
                onMoveFirst={() => applyRailPrefs(placeGuildAtStart(railPrefsRef.current, activeGuild.id))}
                onMoveLast={() => applyRailPrefs(placeGuildAtEnd(railPrefsRef.current, activeGuild.id))}
                onReportServer={() =>
                  setReportTarget({
                    targetType: 'guild',
                    targetId: activeGuild.id,
                    targetLabel: activeGuild.name,
                    guildId: activeGuild.id,
                  })
                }
                onLeaveServer={() => leaveGuildFlow(activeGuild)}
                onCopyServerId={() => copyToClipboard(activeGuild.id)}
                onCopyServerIcon={() => copyToClipboard(activeGuild.icon ? mediaUrl(activeGuild.icon) : '')}
                hideMutedChannels={hideMutedChannels}
                onToggleHideMuted={toggleHideMuted}
                onOpenThread={(t) => {
                  const parent = (channels || []).find((c) => c.id === t.parentId) || activeChannel;
                  if (parent) setThreadPanel({ channel: parent, thread: t, guildId });
                }}
                onThreadContextMenu={openThreadContextMenu}
              />
            ) : null}
          </div>
        ) : null}
        {isMobile && drawerOpen ? (
          <div className="mobile-backdrop drawer-backdrop" onClick={() => setDrawerOpen(false)} />
        ) : null}

        {mobileOverlayTab && mobileTab === 'you' ? (
          <MobileYouPanel
            user={user}
            onStatus={setPresence}
            onSettings={() => openSettings('account')}
            onLogout={() => onLogout?.()}
            onLogoutAll={handleLogoutAll}
            onCopyId={copyToClipboard}
          />
        ) : showFriends ? (
          <FriendsView
            data={friendsData}
            blocks={blocks}
            loading={friendsLoading}
            initialTab={friendsTab}
            onOpenDm={openDmWithUser}
            onRefresh={() => setFriendsNonce((n) => n + 1)}
            onToast={showToast}
            navigateDiscover={() => navigate('/discover')}
          />
        ) : activeDm ? (
          <div className="dm-shell" data-testid="dm-shell">
          <main className="chat dm-chat">
            {voiceSnap.joined && voiceSnap.channelId === activeDm.id ? (
              <div className="dm-voice-strip-wrap" data-testid="dm-call-stage">
                <VoiceStrip
                  client={voice}
                  currentUser={user}
                  users={dmUsersById}
                  channel={activeDm}
                  guildId={null}
                  channelId={activeDm.id}
                  voiceStates={voiceSnap.states}
                  className="dm-call-strip"
                  stage
                  canPrioritySpeaker
                  onOpenSettings={() => openSettings('voice')}
                  onDisconnect={() => {
                    try {
                      voice.leave?.();
                    } catch {
                      /* ignore */
                    }
                  }}
                />
              </div>
            ) : null}
            <Chat
              guild={{ id: null, name: activeDmName, ownerId: null }}
              channel={activeDm}
              channels={dms}
              members={(activeDm.recipients || []).map((u) => ({
                user: u,
                status: u.presence || 'offline',
              }))}
              roles={[]}
              messages={messages}
              loading={messagesLoading}
              user={user}
              typingUsers={typingUsers}
              display={messageDisplay}
              newDividerId={newDividerId}
              jumpMessageId={messageId}
              onSend={handleSend}
              blockedIds={blockedIds}
              customEmojis={customEmojis}
              stickers={customStickers}
              builtinStickers={builtinStickers}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onRetryMessage={handleRetryMessage}
              onRemoveLocal={handleRemoveLocalMessage}
              onTyping={onTyping}
              onToggleReaction={handleToggleReaction}
              onTogglePin={handleTogglePin}
              onOpenPins={openPins}
              onStartCall={handleStartDmCall}
              onDmSettings={(ch) => setDmModal({ type: 'dmSettings', channelId: ch.id })}
              onAddDmMember={(ch) => setDmModal({ type: 'dmSettings', channelId: ch.id })}
              onOpenSearch={() => setSearchOpen(true)}
              onOpenServerTag={(info) => setServerInfo(info)}
              voiceStates={voiceSnap.states}
              onForward={(m) => setForwardTarget(m)}
              onPollVote={handlePollVote}
              onPollRetract={handlePollRetract}
              onPollClose={handlePollClose}
              onPollCreated={handlePollCreated}
              onToast={showToast}
              onRunCommand={runSlashCommand}
              postingDisabled={postingBlocked}
              onAcceptRules={() => guildId && setRulesGate((prev) => prev || { guildId, rules: { enabled: true, items: [] } })}
              onReportMessage={(m) =>
                setReportTarget({
                  targetType: 'message',
                  targetId: m.id,
                  targetLabel: `message by ${m.author?.displayName || m.author?.username || 'someone'}`,
                  guildId: null,
                })
              }
              onEditAttachmentMeta={(m) => setAttachmentMeta({ message: m })}
              onSetAttachmentSpoilers={setAttachmentSpoilers}
              wsStatus={wsStatus}
              mentionRequest={mentionRequest}
              onMentionHandled={() => setMentionRequest(null)}
              inDmCall={!!(voiceSnap.joined && voiceSnap.channelId === activeDm.id)}
              onLeaveDmCall={() => {
                try {
                  voice.leave?.();
                } catch {
                  /* ignore */
                }
              }}
            />
          </main>
          {!isMobile && !dmProfileClosed ? (
            <DmProfilePanel
              user={dmOtherUser}
              me={user}
              guilds={guilds}
              friends={friendsData.friends || []}
              friendIds={dmFriendIds}
              isFriend={dmIsFriend}
              isBlocked={!!(dmOtherUser && blockedIds.has(dmOtherUser.id))}
              onClose={() => setDmProfileClosed(true)}
              onMessage={(peer, text) => {
                openDmWithUser(peer, text);
              }}
              onCopyId={copyToClipboard}
              onBlock={(u) => {
                blockUser(u.id)
                  .then(() => {
                    setFriendsNonce((n) => n + 1);
                    setBlocks((prev) => [...prev, { userId: u.id, user: u }]);
                    showToast(`Blocked ${u.displayName || u.username}`, 'success');
                  })
                  .catch((err) => showToast(err.message || 'Could not block that user'));
              }}
              onUnblock={(u) => {
                unblockUser(u.id)
                  .then(() => {
                    setFriendsNonce((n) => n + 1);
                    setBlocks((prev) => prev.filter((b) => (b && (b.user ? b.user.id : b.userId || b.id)) !== u.id));
                    showToast(`Unblocked ${u.displayName || u.username}`);
                  })
                  .catch((err) => showToast(err.message || 'Could not unblock that user'));
              }}
              onAddFriend={(u) => {
                sendFriendRequestWithNote(u.username)
                  .then(() => {
                    setFriendsNonce((n) => n + 1);
                    showToast(`Friend request sent to ${u.displayName || u.username}`, 'success');
                  })
                  .catch((err) => showToast(err.message || 'Could not send friend request'));
              }}
              onRemoveFriend={(u) => {
                removeFriend(u.id)
                  .then(() => {
                    setFriendsNonce((n) => n + 1);
                    showToast(`Removed ${u.displayName || u.username} from friends`);
                  })
                  .catch((err) => showToast(err.message || 'Could not remove friend'));
              }}
            />
          ) : null}
          </div>
        ) : dmId ? (
          <div className="chat-empty">
            <h3>Loading conversation…</h3>
          </div>
        ) : activeGuild ? (
          <>
            <main className="chat">
              {activeChannel && (activeChannel.type === 2 || activeChannel.type === 13) ? (
                (() => {
                  const voiceHeaderExtra = (
                    <>
                      <button
                        type="button"
                        className={`voice-icon-btn ${voiceTextOpen ? 'voice-icon-btn-active' : ''}`}
                        title="Text chat"
                        aria-label="Toggle text chat"
                        aria-pressed={voiceTextOpen}
                        data-testid="voice-toggle-text"
                        onClick={() => setVoiceTextOpen((v) => !v)}
                      >
                        <HashIcon size={18} />
                      </button>
                      <button
                        type="button"
                        className={`voice-icon-btn ${soundboardOpen ? 'voice-icon-btn-active' : ''}`}
                        title="Soundboard"
                        aria-label="Open soundboard"
                        aria-pressed={soundboardOpen}
                        onClick={() => setSoundboardOpen(true)}
                      >
                        <VolumeIcon size={18} />
                      </button>
                    </>
                  );
                  const isStage = activeChannel.type === 13;
                  const joinedHere = voiceSnap.joined && voiceSnap.channelId === activeChannel.id;
                  const stopVoice = () => {
                    try {
                      voice.leave?.();
                    } catch {
                      /* ignore */
                    }
                  };
                  return (
                    <div className={`voice-pane-wrap ${voiceTextOpen ? 'with-side' : ''}`}>
                      <div className="voice-pane-main">
                        <VoiceStatusLine
                          channel={activeChannel}
                          canEdit={canManageChannels || joinedHere}
                          onSave={handleSaveVoiceStatus}
                          onToast={showToast}
                        />
                        {isStage ? (
                          <StageView
                            client={voice}
                            currentUser={user}
                            users={usersById}
                            voiceStates={voiceSnap.states}
                            channel={activeChannel}
                            guildId={activeGuild?.id}
                            stage={voiceSnap.stage}
                            canRequest={hasPerm(myPerms, 32)}
                            canModerate={hasPerm(myPerms, 22) || hasPerm(myPerms, 24)}
                            onRequest={handleStageRequest}
                            onCancelRequest={handleStageCancelRequest}
                            onApprove={handleStageApprove}
                            onDeny={handleStageDeny}
                            onPromote={(uid) => handleStagePromote(activeChannel.id, uid)}
                            onDemote={(uid) => handleStageDemote(activeChannel.id, uid)}
                            onDisconnect={stopVoice}
                            onMemberMenu={openVoiceMemberMenu}
                            headerExtra={voiceHeaderExtra}
                            canPrioritySpeaker={hasPerm(myPerms, 8)}
                            hideNames={hideVoiceNames}
                            onOpenSettings={() => openSettings('voice')}
                          />
                        ) : joinedHere ? (
                          <VoiceCallView
                            client={voice}
                            currentUser={user}
                            users={usersById}
                            channel={activeChannel}
                            voiceStates={voiceSnap.states}
                            className="voice-call-pane"
                            onDisconnect={stopVoice}
                            onMemberMenu={openVoiceMemberMenu}
                            headerExtra={voiceHeaderExtra}
                            canPrioritySpeaker={hasPerm(myPerms, 8)}
                            hideNames={hideVoiceNames}
                            onOpenSettings={() => openSettings('voice')}
                            onInvite={() => openInvite(activeChannel.id)}
                          />
                        ) : (
                          <div className="voice-lobby">
                            <div className="voice-lobby-icon">
                              <VolumeIcon size={40} />
                            </div>
                            <h3>{activeChannel.name}</h3>
                            <p>{activeChannel.topic || 'Hang out together with voice, video and screen share.'}</p>
                            <div className="voice-lobby-actions">
                              <button className="btn btn-primary" onClick={() => handleVoiceChannelClick(activeChannel)}>
                                Join Voice
                              </button>
                              <button className="btn btn-ghost" onClick={() => setVoiceTextOpen((v) => !v)}>
                                Text Chat
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                      {!isStage && voiceTextOpen ? (
                        <div className="voice-side-panels">
                          <VoiceTextPanel
                            channel={activeChannel}
                            messages={messages}
                            user={user}
                            onSend={(text) => handleSend(text, null, {})}
                            onToast={showToast}
                            mentionRequest={mentionRequest}
                            onMentionHandled={() => setMentionRequest(null)}
                            onClose={() => setVoiceTextOpen(false)}
                            canEdit={canManageChannels}
                            onEditChannel={(c) => setChannelSettings({ channel: c, guildId })}
                          />
                        </div>
                      ) : null}
                    </div>
                  );
                })()
              ) : activeChannel && activeChannel.type === 15 ? (
                <ForumView
                  channel={activeChannel}
                  guild={activeGuild}
                  user={user}
                  onToast={showToast}
                  onOpenPost={(thread) =>
                    setThreadPanel({ channel: activeChannel, thread, guildId: activeGuild?.id || guildId })
                  }
                />
              ) : activeChannel ? (
                <Chat
                  guild={activeGuild}
                  channel={activeChannel}
                  channels={channels}
                  members={guildDetail?.members || []}
                  roles={guildDetail?.roles || []}
                  messages={messages}
                  loading={messagesLoading}
                  user={user}
                  typingUsers={typingUsers}
                  display={messageDisplay}
                  newDividerId={newDividerId}
                  jumpMessageId={messageId}
                  onSend={handleSend}
              blockedIds={blockedIds}
              customEmojis={customEmojis}
              stickers={customStickers}
              builtinStickers={builtinStickers}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                  onRetryMessage={handleRetryMessage}
                  onRemoveLocal={handleRemoveLocalMessage}
                  onTyping={onTyping}
                  onInvite={openInvite}
                  onToggleMembers={() => (isMobile ? setMobileMembersOpen((v) => !v) : setMembersOpen((v) => !v))}
                  onToggleReaction={handleToggleReaction}
                  onTogglePin={handleTogglePin}
                  onOpenPins={openPins}
                  onOpenSearch={() => setSearchOpen(true)}
                  onOpenServerTag={(info) => setServerInfo(info)}
                  voiceStates={voiceSnap.states}
                  onOpenAnnouncement={() => setAnnouncementOpen(true)}
                  onCrosspost={handleCrosspost}
                  canCrosspost={hasPerm(myPerms, 13)}
                  canBypassSlowmode={hasPerm(myPerms, 13) || hasPerm(myPerms, 4)}
                  onOpenThreads={openThreadList}
                  onOpenEvents={() => setEventsOpen(true)}
                  onCreateThread={handleCreateThread}
                  threads={threads}
                  onOpenThread={(t) => {
                    if (!t) {
                      openThreadList();
                      return;
                    }
                    const parent = channels.find((c) => c.id === t.parentId) || activeChannel;
                    if (parent) setThreadPanel({ channel: parent, thread: t, guildId });
                  }}
                  onForward={(m) => setForwardTarget(m)}
                  onPollVote={handlePollVote}
                  onPollRetract={handlePollRetract}
                  onPollClose={handlePollClose}
                  onPollCreated={handlePollCreated}
                  onToast={showToast}
                  onRunCommand={runSlashCommand}
                  postingDisabled={postingBlocked}
                  onAcceptRules={() => guildId && setRulesGate((prev) => prev || { guildId, rules: { enabled: true, items: [] } })}
                  onReportMessage={(m) =>
                    setReportTarget({
                      targetType: 'message',
                      targetId: m.id,
                      targetLabel: `message by ${m.author?.displayName || m.author?.username || 'someone'}`,
                      guildId: guildId || null,
                    })
                  }
                  onEditAttachmentMeta={(m) => setAttachmentMeta({ message: m })}
              onSetAttachmentSpoilers={setAttachmentSpoilers}
              wsStatus={wsStatus}
              mentionRequest={mentionRequest}
              onMentionHandled={() => setMentionRequest(null)}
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
              {rolePreview ? (
                <div className="role-preview-banner" role="status" data-testid="role-preview-banner">
                  <span>
                    Viewing server as <strong>{rolePreview.role.name}</strong> — channels and actions are limited to what
                    this role can see and do.
                  </span>
                  <button
                    type="button"
                    className="ws-banner-action"
                    data-testid="role-preview-exit"
                    onClick={() => setRolePreview(null)}
                  >
                    Exit Preview
                  </button>
                </div>
              ) : null}
              {wsStatus !== 'connected' ? (
                <div className="ws-banner" role="status">
                  {wsStatus === 'connecting' ? 'Connecting to gateway…' : 'Gateway disconnected — reconnecting…'}
                </div>
              ) : null}
              {resyncNotice && wsStatus === 'connected' ? (
                <div className="ws-banner ws-resync-banner" role="status" data-testid="resync-notice">
                  <span>
                    Connection restored after {Math.max(1, Math.round(resyncNotice.downMs / 1000))}s — refreshed the
                    open channel. Missed messages or read state elsewhere may be stale.
                  </span>
                  <button
                    type="button"
                    className="ws-banner-action"
                    onClick={() => {
                      setResyncNotice(null);
                      try {
                        window.location.reload();
                      } catch {
                        /* ignore */
                      }
                    }}
                  >
                    Reload
                  </button>
                  <button
                    type="button"
                    className="ws-banner-action"
                    aria-label="Dismiss reconnection notice"
                    onClick={() => setResyncNotice(null)}
                  >
                    Dismiss
                  </button>
                </div>
              ) : null}
            </main>
            {!isMobile && threadPanel && String(threadPanel.guildId || guildId) === String(guildId) ? (
              <ThreadsPanel
                guild={guildDetail || activeGuild}
                startCreating={!!threadPanel.creating}
                editingThread={!!threadPanel.editingThread}
                channel={threadPanel.channel}
                thread={threadPanel.thread}
                user={user}
                members={guildDetail?.members || []}
                lastEvent={lastEvent}
                toast={showToast}
                onClose={() => setThreadPanel(null)}
                onCloseThread={() => setThreadPanel((prev) => (prev ? { ...prev, thread: null } : prev))}
                onSelectThread={(t) => setThreadPanel((prev) => (prev ? { ...prev, thread: t } : prev))}
                onOpenNotification={(t) => setNotifModal({ scope: 'channel', target: { id: t.id, name: t.name } })}
                notifNonce={notifNonce}
                onOpenInbox={() => setThreadsInboxOpen(true)}
                onThreadsChanged={(t) => {
                  setThreadPanel((prev) => (prev && prev.thread && prev.thread.id === t.id ? { ...prev, thread: t } : prev));
                }}
              />
            ) : null}
            {!isMobile && membersOpen && !threadPanel ? (
              <>
                <div
                  className="members-resizer"
                  data-testid="members-resizer"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize member list"
                  onMouseDown={startMembersResize}
                />
                <MemberList {...memberListHandlers} width={membersWidth} />
              </>
            ) : null}
          </>
        ) : (
          <div className="no-guild">
            <div className="no-guild-card">
              <div className="no-guild-logo">
                <ParallaxMark size={56} />
              </div>
              <h2>{booted ? 'Welcome to Parallax' : 'Loading your servers…'}</h2>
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
                  <button className="btn btn-ghost" onClick={() => navigate('/discover')}>
                    Explore
                  </button>
                </div>
              ) : null}
              <div className="no-guild-user">
                <Avatar user={user} size={28} status="online" />
                <span>{user.displayName || user.username}</span>
                <button className="link-btn" aria-label="User settings" onClick={() => openSettings('account')}>
                  Settings
                </button>
                <button className="link-btn" onClick={() => onLogout?.()}>
                  Log Out
                </button>
              </div>
            </div>
          </div>
        )}

        {isMobile && mobileMembersOpen && !showFriends && !mobileOverlayTab && activeGuild ? (
          <>
            <div className="mobile-backdrop members-backdrop" onClick={() => setMobileMembersOpen(false)} />
            <div className="mobile-members-sheet" role="dialog" aria-label="Member list">
              <div className="mobile-sheet-head">
                <span>Members</span>
                <button type="button" aria-label="Close members" onClick={() => setMobileMembersOpen(false)}>
                  <CloseIcon size={18} />
                </button>
              </div>
              <MemberList {...memberListHandlers} />
            </div>
          </>
        ) : null}
      </div>

      {accountsModal ? (
        <Modal title="Manage Accounts" subtitle="Accounts signed in on this device" onClose={() => setAccountsModal(false)}>
          <div className="accounts-list" data-testid="accounts-list">
            {(accounts || []).length ? (
              (accounts || []).map((a) => {
                const cur = a.id === (user && user.id);
                return (
                  <div className={`accounts-row ${cur ? 'active' : ''}`} key={a.id} data-testid={`account-row-${a.id}`}>
                    <Avatar user={{ id: a.id, username: a.username, displayName: a.displayName, avatar: a.avatar }} size={32} status="online" />
                    <div className="accounts-copy">
                      <div className="accounts-name">{a.displayName || a.username}</div>
                      <div className="accounts-tag">@{a.username}</div>
                    </div>
                    {cur ? (
                      <span className="accounts-current">Current</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        data-testid={`account-switch-${a.id}`}
                        onClick={() => {
                          const ok = onSwitchAccount?.(a.id);
                          if (ok) {
                            setAccountsModal(false);
                            showToast(`Switched to ${a.displayName || a.username || 'account'}`, 'success');
                          }
                        }}
                      >
                        Switch
                      </button>
                    )}
                    {!cur ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-small accounts-remove"
                        data-testid={`account-remove-${a.id}`}
                        onClick={() => onRemoveAccount?.(a.id)}
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                );
              })
            ) : (
              <div className="accounts-empty">No other accounts saved on this device yet.</div>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => { setAccountsModal(false); onAddAccount?.(); }}>
              Add an Account
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setAccountsModal(false)}>
              Done
            </button>
          </div>
        </Modal>
      ) : null}
      {soundboardOpen && guildId && voiceSnap.channelId ? (
        <SoundboardModal
          guildId={guildId}
          channelId={voiceSnap.channelId}
          sendGateway={sendGateway}
          onClose={() => setSoundboardOpen(false)}
          toast={showToast}
          guildName={activeGuild?.name || ''}
          canManage={canManageChannels || hasPerm(myPerms, 31)}
          onAddSound={() => {
            setSoundboardOpen(false);
            setGuildSettingsInitialSection('expressions');
            setGuildSettingsOpen(true);
          }}
        />
      ) : null}
      {threadsInboxOpen ? (
        <ThreadsInbox
          guilds={guilds}
          user={user}
          onClose={() => setThreadsInboxOpen(false)}
          onOpenThread={(gid, info) => {
            const g = guilds.find((x) => String(x.id) === String(gid));
            const ch =
              (g && (g.channels || []).find((c) => String(c.id) === String(info.channelId))) ||
              (guildDetail && guildDetail.channels ? guildDetail.channels.find((c) => String(c.id) === String(info.channelId)) : null) ||
              { id: info.channelId, name: 'thread', type: 0, guildId: gid };
            setThreadsInboxOpen(false);
            navigate(`/channels/${gid}/${info.channelId}`);
            setThreadPanel({ channel: ch, thread: info.thread, guildId: gid });
          }}
        />
      ) : null}
      {searchOpen ? (
        <SearchPanel
          initialThread={threadSearchTarget && threadSearchTarget.thread ? threadSearchTarget.thread : null}
          guild={guildDetail || activeGuild || null}
          channel={activeChannel || activeDm || null}
          guilds={guilds}
          dms={dms}
          user={user}
          onClose={() => {
            setSearchOpen(false);
            setThreadSearchTarget(null);
          }}
          onJump={(to) => {
            setSearchOpen(false);
            navigate(to);
          }}
          toast={showToast}
        />
      ) : null}

      <div className="mobile-nav-host" hidden={!isMobile}>
        <MobileTabBar
          tab={activeMobileTab}
          onChange={handleMobileTab}
          unread={unreadTotal}
        />
      </div>

      {browseChannelsOpen && activeGuild ? (
        <BrowseChannelsModal
          guild={guildDetail || activeGuild}
          channels={channels}
          activeChannelId={channelId}
          onSelect={(c) => {
            if (c.type === 2 || c.type === 13) handleVoiceChannelClick(c);
            else navigate(`/channels/${activeGuild.id}/${c.id}`);
          }}
          onClose={() => setBrowseChannelsOpen(false)}
        />
      ) : null}
      {channelInfo ? <ChannelInfoModal channel={channelInfo} onClose={() => setChannelInfo(null)} /> : null}
      {reportTarget ? (
        <ReportModal
          targetType={reportTarget.targetType}
          targetId={reportTarget.targetId}
          targetLabel={reportTarget.targetLabel}
          guildId={reportTarget.guildId}
          onClose={() => setReportTarget(null)}
          toast={showToast}
        />
      ) : null}
      {attachmentMeta ? (
        <AttachmentMetaModal
          message={attachmentMeta.message}
          onClose={() => setAttachmentMeta(null)}
          toast={showToast}
          onSaved={(messageId, updated) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      attachments: (m.attachments || []).map((a) => {
                        const up = updated.find((u) => u && u.id === a.id);
                        return up ? { ...a, ...up } : a;
                      }),
                    }
                  : m
              )
            );
          }}
        />
      ) : null}
      {rulesGate && guildId && (guildDetail || activeGuild) && rulesGate.guildId === guildId ? (
        <RulesGate
          guild={guildDetail || activeGuild}
          rules={rulesGate.rules}
          toast={showToast}
          onAccepted={() => {
            rulesAcceptedRef.current[guildId] = true;
            setRulesGate(null);
            showToast('Welcome in!', 'success');
          }}
        />
      ) : null}
      {modal === 'add' ? <AddServerModal onClose={() => setModal(null)} goto={gotoModal} /> : null}
      {modal === 'create' ? (
        <CreateServerModal onClose={() => setModal(null)} onSubmit={handleCreateServer} goto={gotoModal} />
      ) : null}
      {modal === 'join' ? <JoinServerModal onClose={() => setModal(null)} onSubmit={handleJoinServer} goto={gotoModal} /> : null}
      {modal === 'channel' ? (
        <CreateChannelModal
          onClose={() => {
            setModal(null);
            setChannelParent(null);
          }}
          onSubmit={handleCreateChannel}
          initialType={channelType}
          initialParentId={channelParent}
          categories={(channels || []).filter((c) => c.type === 4)}
          members={guildDetail?.members || []}
          roles={guildDetail?.roles || []}
        />
      ) : null}
      {modal === 'category' ? (
        <CreateCategoryModal
          onClose={() => {
            setModal(null);
            setChannelParent(null);
          }}
          onSubmit={handleCreateCategory}
        />
      ) : null}
      {modal === 'invite' && invite ? (
        <InviteModal
          invite={invite}
          guild={activeGuild || { name: 'your server' }}
          onClose={() => setModal(null)}
          onCreate={async (opts) => {
            const next = await createInvite(guildId, { ...opts });
            setInvite(next);
            showToast('Invite created', 'success');
            return next;
          }}
        />
      ) : null}
      {modal === 'user' ? <UserModal user={user} onClose={() => setModal(null)} onLogout={onLogout} /> : null}

      {dmModal && dmModal.type === 'createGroup' ? (
        <GroupDmModal
          friendsData={friendsData}
          user={user}
          onClose={() => setDmModal(null)}
          onCreated={handleDmCreated}
          onToast={showToast}
        />
      ) : null}
      {dmModal && dmModal.type === 'dmSettings' && dmSettingsChannel ? (
        <DmSettingsModal
          channel={dmSettingsChannel}
          friendsData={friendsData}
          user={user}
          onClose={() => setDmModal(null)}
          onRefreshDms={refreshDms}
          onLeft={handleDmLeft}
          onToast={showToast}
        />
      ) : null}
      {notifModal ? (
        <NotificationSettingsModal
          scope={notifModal.scope}
          target={notifModal.target}
          anchor={notifModal.anchor || null}
          onClose={() => setNotifModal(null)}
          onSaved={() => setNotifNonce((n) => n + 1)}
          onToast={showToast}
        />
      ) : null}
      {pinsModal ? (
        <div className="pins-scrim" onMouseDown={(e) => e.target === e.currentTarget && setPinsModal(null)}>
          <aside
            className="pins-modal pins-drawer"
            role="dialog"
            aria-label="Pinned messages"
            data-testid="pins-drawer"
          >
            <div className="pins-head">
              <h2 className="pins-title">
                <PinIcon size={16} /> Pinned Messages
              </h2>
              <button className="modal-close pins-close" aria-label="Close" onClick={() => setPinsModal(null)}>
                <CloseIcon size={18} />
              </button>
            </div>
            <div className="pins-list">
              {pinsModal.length === 0 ? (
                <div className="pins-empty">
                  <div className="pins-empty-art" aria-hidden="true">
                    <PinIcon size={40} />
                  </div>
                  <div className="pins-empty-title">This channel doesn't have any pinned messages... yet.</div>
                  <div className="pins-empty-sub pins-empty-tip">
                    <strong>Protip:</strong> Users with the &apos;Pin Messages&apos; permission can pin a message from its
                    context menu.
                  </div>
                </div>
              ) : (
                pinsModal.map((pm) => (
                  <button
                    key={pm.id}
                    className="pin-row"
                    onClick={() => {
                      setPinsModal(null);
                      navigate(`/channels/${guildId}/${channelId}/${pm.id}`);
                    }}
                  >
                    <span className="pin-row-author">@{pm.author?.displayName || pm.author?.username || 'Unknown'}</span>
                    <span className="pin-row-content">{String(pm.content || '').slice(0, 140)}</span>
                  </button>
                ))
              )}
            </div>
            <div className="pins-foot">
              <strong>Protip:</strong> Users with the &apos;Pin Messages&apos; permission can pin a message from its context menu.
            </div>
          </aside>
        </div>
      ) : null}
      {serverPrivacyOpen && activeGuild ? (
        <ServerPrivacyModal guild={activeGuild} onClose={() => setServerPrivacyOpen(false)} />
      ) : null}
      {settingsOpen ? (
        <SettingsModal
          user={user}
          theme={theme}
          onThemeChange={onThemeChange}
          messageDisplay={messageDisplay}
          onMessageDisplayChange={(value) => {
            setMessageDisplay(value);
            saveMessageDisplay(value);
          }}
          voice={voice}
          onClose={() => setSettingsOpen(false)}
          onLogout={() => onLogout?.()}
          onLogoutAll={handleLogoutAll}
          onUpdateProfile={handleUpdateProfile}
          onCopyId={copyToClipboard}
          onAvatarUpload={handleAvatarUpload}
          onAvatarRemove={handleAvatarRemove}
          onBannerUpload={handleBannerUpload}
          onBannerRemove={handleBannerRemove}
          onRefreshDms={refreshDms}
          onRefreshUser={refreshUser}
          guilds={guilds}
          onToast={showToast}
          initialSection={settingsSection}
        />
      ) : null}
      {editProfileOpen ? (
        <EditProfileModal
          user={user}
          onClose={() => setEditProfileOpen(false)}
          onSave={handleUpdateProfile}
          onOpenFullSettings={() => openSettings('profiles')}
          toast={showToast}
        />
      ) : null}
      {guildSettingsOpen && activeGuild ? (
        <GuildSettingsModal
          guild={guildDetail || activeGuild}
          user={user}
          initialSection={guildSettingsInitialSection || 'profile'}
          onViewAsRole={async (role) => {
            try {
              const prev = await fetchRolePreview(guildId, role.id);
              setRolePreview({
                role,
                permissions: prev.permissions,
                channelIds: (prev.channels || []).map((c) => String(c.id)),
              });
              setGuildSettingsOpen(false);
              setGuildSettingsInitialSection(null);
            } catch (err) {
              showToast(err.message || 'Could not preview that role');
            }
          }}
          onClose={() => {
            setGuildSettingsOpen(false);
            setGuildSettingsInitialSection(null);
          }}
          reloadGuild={reloadGuildDetail}
          onGuildUpdate={() => {
            setGuilds((prev) => prev.map((g) => (g.id === guildId ? { ...g, ...(guildDetail || {}) } : g)));
          }}
          onToast={showToast}
        />
      ) : null}
      {channelSettings ? (
        <ChannelSettingsModal
          channel={channelSettings.channel}
          guild={guildDetail || activeGuild}
          myPerms={myPerms}
          toast={showToast}
          onClose={() => setChannelSettings(null)}
          onSaved={async (updated) => {
            applyChannelUpdate(updated);
            setChannelSettings((prev) => (prev && updated ? { ...prev, channel: { ...prev.channel, ...updated } } : prev));
          }}
          onDeleted={handleChannelDeleted}
        />
      ) : null}
      {memberAdmin ? (
        <MemberAdminModal
          guild={guildDetail || activeGuild}
          member={memberAdmin}
          currentUser={user}
          toast={showToast}
          onClose={() => setMemberAdmin(null)}
          onChanged={applyMemberUpdate}
        />
      ) : null}
      {eventsOpen && activeGuild ? (
        <EventsModal
          guild={guildDetail || activeGuild}
          user={user}
          onClose={() => setEventsOpen(false)}
          toast={showToast}
          onOpenRoles={() => {
            setEventsOpen(false);
            setGuildSettingsInitialSection('roles');
            setGuildSettingsOpen(true);
          }}
        />
      ) : null}
      {forwardTarget ? (
        <ForwardModal
          message={forwardTarget}
          guilds={guilds}
          dms={dms}
          user={user}
          toast={showToast}
          onClose={() => setForwardTarget(null)}
        />
      ) : null}
      {serverInfo ? (
        <ServerInfoModal
          info={serverInfo}
          guilds={guilds}
          onClose={() => setServerInfo(null)}
          onOpenGuild={(gid) => navigate(`/channels/${gid}`)}
          toast={showToast}
        />
      ) : null}
      {avatarLightbox ? (
        <Lightbox src={avatarLightbox.src} alt={avatarLightbox.alt} onClose={() => setAvatarLightbox(null)} />
      ) : null}
      {profilePopout ? (
        <ProfilePopout
          member={profilePopout.member}
          guild={guildDetail || activeGuild}
          x={profilePopout.x}
          y={profilePopout.y}
          onClose={() => setProfilePopout(null)}
          onCopyId={copyToClipboard}
          onMessage={
            profilePopout.member && profilePopout.member.user.id !== user.id
              ? (u, text) => {
                  setProfilePopout(null);
                  openDmWithUser(u, text || null);
                }
              : null
          }
          onAddFriend={
            profilePopout.member && profilePopout.member.user.id !== user.id
              ? (u) => {
                  sendFriendRequestWithNote(u.username)
                    .then(() => {
                      setFriendsNonce((n) => n + 1);
                      showToast(`Friend request sent to ${u.displayName || u.username}`, 'success');
                    })
                    .catch((err) => showToast(err.message || 'Could not send friend request'));
                }
              : null
          }
          onRemoveFriend={
            profilePopout.member && profilePopout.member.user.id !== user.id
              ? (u) => {
                  removeFriend(u.id)
                    .then(() => {
                      setFriendsNonce((n) => n + 1);
                      showToast(`Removed ${u.displayName || u.username} from friends`);
                    })
                    .catch((err) => showToast(err.message || 'Could not remove friend'));
                }
              : null
          }
          onBlock={
            profilePopout.member && profilePopout.member.user.id !== user.id
              ? (u) => {
                  blockUser(u.id)
                    .then(() => {
                      setFriendsNonce((n) => n + 1);
                      setBlocks((prev) => [...prev, { userId: u.id, user: u }]);
                      showToast(`Blocked ${u.displayName || u.username}`, 'success');
                    })
                    .catch((err) => showToast(err.message || 'Could not block that user'));
                }
              : null
          }
          onUnblock={
            profilePopout.member && profilePopout.member.user.id !== user.id
              ? (u) => {
                  unblockUser(u.id)
                    .then(() => {
                      setFriendsNonce((n) => n + 1);
                      setBlocks((prev) => prev.filter((b) => (b && (b.user ? b.user.id : b.userId || b.id)) !== u.id));
                      showToast(`Unblocked ${u.displayName || u.username}`);
                    })
                    .catch((err) => showToast(err.message || 'Could not unblock that user'));
                }
              : null
          }
          onManageMember={(m) => {
            setProfilePopout(null);
            setMemberAdmin(guildDetail?.members?.find((x) => x.user.id === m.user.id) || m);
          }}
          canManageRoles={hasPerm(myPerms, 28)}
          onCall={
            profilePopout.member && profilePopout.member.user.id !== user.id
              ? (u) => {
                  setProfilePopout(null);
                  callUser(u);
                }
              : null
          }
          myUserId={user.id}
          guilds={guilds}
          friends={friendsData.friends || []}
          isFriend={(friendsData.friends || []).some((f) => (f.user ? f.user.id : f.id) === profilePopout.member.user.id)}
          isBlocked={blockedIds.has(profilePopout.member.user.id)}
          friendSince={
            ((friendsData.friends || []).find((f) => (f.user ? f.user.id : f.id) === profilePopout.member.user.id) || {})
              .createdAt || null
          }
          onViewAvatar={(src, alt) => setAvatarLightbox({ src, alt })}
          onOpenBadges={() => {
            const m = profilePopout.member;
            setBadgesModal({ user: { ...(m.user || {}) }, member: m });
            setProfilePopout(null);
          }}
          onEditProfile={() => {
            setProfilePopout(null);
            setEditProfileOpen(true);
          }}
          accounts={accounts || []}
          onSwitchAccount={(id) => {
            if (id === user.id) return;
            const ok = onSwitchAccount?.(id);
            if (ok) {
              setProfilePopout(null);
              showToast(`Switched to ${(accounts || []).find((a) => a.id === id)?.displayName || 'account'}`, 'success');
            }
          }}
          onAddAccount={() => {
            setProfilePopout(null);
            onAddAccount?.();
          }}
          onManageAccounts={() => {
            setProfilePopout(null);
            setAccountsModal(true);
          }}
        />
      ) : null}
      {badgesModal ? (
        <BadgesModal
          user={badgesModal.user}
          member={badgesModal.member}
          myUserId={user.id}
          toast={showToast}
          onClose={() => setBadgesModal(null)}
          onOpenMyBadges={() => openSettings('profiles')}
        />
      ) : null}
      {announcementOpen && activeChannel ? (
        <AnnouncementPanel
          guildId={guildId}
          channel={activeChannel}
          guilds={guilds}
          onClose={() => setAnnouncementOpen(false)}
          onToast={showToast}
        />
      ) : null}
      {bulkLeaveOpen ? (
        <BulkLeaveModal
          dms={dms}
          user={user}
          onClose={() => setBulkLeaveOpen(false)}
          onLeft={(id) => setDms((prev) => prev.filter((d) => d.id !== id))}
          onToast={showToast}
        />
      ) : null}
      {contextMenu ? (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          header={contextMenu.header}
          onClose={() => setContextMenu(null)}
        />
      ) : null}
      {incomingCall ? (
        <IncomingCallModal
          caller={incomingCall.caller}
          channel={incomingCall.channel}
          onAccept={acceptIncomingCall}
          onDecline={declineIncomingCall}
        />
      ) : null}
      {voiceMove ? (
        <Modal
          title={`Move ${voiceMove.name || 'member'}`}
          subtitle="Move them to another voice or stage channel in this server."
          onClose={() => setVoiceMove(null)}
        >
          <div className="voice-move-list">
            {(channels || [])
              .filter((c) => (c.type === 2 || c.type === 13) && c.id !== voiceMove.fromChannelId)
              .map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="voice-move-row"
                  onClick={() => submitVoiceMove(c.id)}
                >
                  <VolumeIcon size={18} />
                  <span>{c.name}</span>
                  {c.type === 13 ? <span className="voice-move-tag">Stage</span> : null}
                </button>
              ))}
            {(channels || []).filter((c) => (c.type === 2 || c.type === 13) && c.id !== voiceMove.fromChannelId).length === 0 ? (
              <p className="settings-muted">There are no other voice channels in this server.</p>
            ) : null}
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost btn-danger"
                onClick={() => {
                  submitVoiceMove(null);
                }}
              >
                Disconnect
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setVoiceMove(null)}>
                Cancel
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
      {toast ? (
        <div className={`toast ${toast.kind || 'error'}`} role="alert">
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}

// Silence unused-import lint in builds where tree-shaking leaves icons referenced only in future milestones.
void [CloseIcon, Toggle, getToken];
