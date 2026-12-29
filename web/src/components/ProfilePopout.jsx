import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Avatar, { colorFor } from '../Avatar.jsx';
import { CheckIcon, CloseIcon, CopyIcon, EyeIcon, MembersIcon, MoreIcon, PhoneIcon, ReplyIcon, SmileIcon, UserPlusIcon } from '../icons.jsx';
import {
  fetchGuildMemberProfile,
  fetchMutual,
  fetchUser,
  fetchUserBadges,
  fetchUserConnections,
  mediaUrl,
} from '../api.js';
import { fetchGuildMemberIds } from '../lib/membersCache.js';
import { Markdown } from '../lib/markdown.jsx';
import { nameCosmeticClass } from '../lib/cosmetics.js';

const CONNECTION_LABELS = {
  github: 'GitHub',
  steam: 'Steam',
  twitch: 'Twitch',
  youtube: 'YouTube',
  x: 'X',
  twitter: 'Twitter',
  spotify: 'Spotify',
  reddit: 'Reddit',
  tiktok: 'TikTok',
  roblox: 'Roblox',
  epic: 'Epic Games',
  riot: 'Riot Games',
  blizzard: 'Blizzard',
  website: 'Website',
  other: 'Link',
};


export default function ProfilePopout({
  member,
  guild,
  x = 200,
  y = 200,
  onClose,
  onCopyId,
  onMessage,
  onCall,
  myUserId,
  guilds = [],
  friends = [],
  isFriend = false,
  isBlocked = false,
  friendSince = null,
  onViewAvatar = null,
  onAddFriend = null,
  onRemoveFriend = null,
  onBlock = null,
  onUnblock = null,
  onManageMember = null,
  canManageRoles = false,
  canManageNicknames = false,
  onOpenBadges = null,
  onEditProfile = null,
  onEditServerProfile = null,
  accounts = [],
  onSwitchAccount = null,
  onAddAccount = null,
  onManageAccounts = null,
}) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [connections, setConnections] = useState([]);
  const [badges, setBadges] = useState([]);
  const [mutualGuilds, setMutualGuilds] = useState(null);
  const [mutualFriends, setMutualFriends] = useState(null);
  const [serverProfile, setServerProfile] = useState(null);
  const [fullUser, setFullUser] = useState(null);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [bioClamped, setBioClamped] = useState(false);
  const [mutualOpen, setMutualOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const bioRef = useRef(null);
  const moreWrapRef = useRef(null);
  const user = member && member.user ? member.user : null;
  const userId = user && user.id;
  const guildId = guild && guild.id;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 10;
    let left = x;
    let top = y;
    if (left + rect.width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - rect.width - pad);
    if (left < pad) left = pad;
    if (rect.height > window.innerHeight - pad * 2) top = pad;
    else if (top + rect.height > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - rect.height - pad);
    if (top < pad) top = pad;
    setPos({ left, top });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => {
      if (moreWrapRef.current && !moreWrapRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    fetchUser(userId)
      .then((u) => alive && setFullUser(u || null))
      .catch(() => {});
    setConnections([]);
    setBadges([]);
    setMutualFriends(null);
    fetchUserConnections(userId)
      .then((list) => alive && setConnections(Array.isArray(list) ? list : []))
      .catch(() => {});
    fetchUserBadges(userId)
      .then((list) => alive && setBadges(Array.isArray(list) ? list : []))
      .catch(() => {});
    if (myUserId && userId !== myUserId) {
      fetchMutual(userId)
        .then((d) => {
          if (alive) setMutualFriends(Array.isArray(d?.friends) ? d.friends : Array.isArray(d) ? d : []);
        })
        .catch(() => {
          if (alive) setMutualFriends([]);
        });
    }
    return () => {
      alive = false;
    };
  }, [userId, myUserId]);

  // Per-server profile (avatar/banner/bio overrides for this server).
  useEffect(() => {
    if (!userId || !guildId) {
      setServerProfile(null);
      return undefined;
    }
    if (member && member.profile) {
      setServerProfile(member.profile);
      return undefined;
    }
    let alive = true;
    fetchGuildMemberProfile(guildId, userId)
      .then((p) => alive && setServerProfile(p || null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [userId, guildId, member]);

  // Mutual servers: check which of my guilds list this user as a member.
  useEffect(() => {
    if (!userId || !myUserId || userId === myUserId || !guilds.length) {
      setMutualGuilds(null);
      return undefined;
    }
    let alive = true;
    setMutualGuilds(null);
    (async () => {
      const shared = [];
      const batch = guilds.slice(0, 40);
      await Promise.all(
        batch.map(async (g) => {
          try {
            const ids = await fetchGuildMemberIds(g.id);
            if (ids && ids.has(userId)) shared.push(g);
          } catch {
            /* skip guilds we can't read */
          }
        })
      );
      if (alive) setMutualGuilds(shared);
    })();
    return () => {
      alive = false;
    };
  }, [userId, myUserId, guilds]);

  // Friends of mine who share one of those servers (closest thing we can show
  // without a dedicated mutual-friends endpoint).
  const friendsInShared = useMemo(() => {
    if (!mutualGuilds || !mutualGuilds.length || !friends.length) return [];
    // Without per-guild member lists here, fall back to friends already flagged
    // as sharing a guild via `friend.mutualGuilds` when the API provides it.
    return friends.filter((f) => (f.mutualGuilds || f.mutualServers || 0) > 0).slice(0, 6);
  }, [mutualGuilds, friends]);

  if (!user) return null;
  const name = (member.nickname || user.displayName || user.username) || 'User';
  const roleObjs = (guild && guild.roles ? guild.roles : []).filter(
    (r) => Array.isArray(member.roles) && member.roles.includes(r.id) && r.name !== '@everyone'
  );
  const sp = serverProfile || {};
  const cosmetics = { ...user, ...(fullUser || {}) };
  const avatarUser = {
    ...user,
    avatar: sp.avatar || user.avatar,
    displayName: name,
    avatarDecoration: cosmetics.avatarDecoration || null,
  };
  const banner = sp.banner || user.banner ? mediaUrl(sp.banner || user.banner) : null;
  const accent = user.accentColor || colorFor(user.id);
  const custom = user.customStatus;
  const bioHidden = !!(user.bioHidden || (fullUser && fullUser.bioHidden));
  const bio = bioHidden ? '' : sp.bio || (fullUser && fullUser.bio) || user.bio;
  const isSelf = userId && myUserId === userId;
  const pronouns = (fullUser && fullUser.pronouns) || user.pronouns || '';

  useLayoutEffect(() => {
    const el = bioRef.current;
    if (!el || !bio || bioHidden) {
      setBioClamped(false);
      return;
    }
    setBioClamped(!bioExpanded && el.scrollHeight > el.clientHeight + 2);
  }, [bio, bioHidden, bioExpanded, fullUser]);

  const mutualFriendList = mutualFriends && mutualFriends.length ? mutualFriends : friendsInShared;
  const mutualServerCount = mutualGuilds ? mutualGuilds.length : null;
  const mutualSummaryReady = !isSelf && mutualServerCount !== null;
  const mutualTotal = (mutualServerCount || 0) + (mutualFriendList ? mutualFriendList.length : 0);
  const badgeOverflow = badges.length > 5 ? badges.slice(5) : [];

  return (
    <div
      className={`profile-popout ${cosmetics.profileEffect ? `has-effect effect-${cosmetics.profileEffect}` : ''}`}
      data-effect={cosmetics.profileEffect || undefined}
      ref={ref}
      style={{ left: pos.left, top: top }}
      role="dialog"
      aria-label={`${name} profile`}
    >
      {cosmetics.profileEffect ? <span className="profile-effect-layer" aria-hidden="true" /> : null}
      <div
        className="profile-banner"
        style={banner ? { backgroundImage: `url(${banner})` } : { background: `linear-gradient(135deg, ${accent}, #5865f2)` }}
      >
        {!isSelf ? (
          <div className="profile-banner-actions">
            <button
              type="button"
              className="profile-banner-btn"
              aria-label={isBlocked ? 'Unblock user' : 'Block user'}
              title={isBlocked ? 'Unblock' : 'Block'}
              onClick={() => {
                if (isBlocked) onUnblock?.(user);
                else onBlock?.(user);
              }}
            >
              <CloseIcon size={16} />
            </button>
            {isFriend ? (
              <button
                type="button"
                className="profile-banner-btn"
                aria-label="Remove friend"
                title="Remove friend"
                onClick={() => onRemoveFriend?.(user)}
              >
                <CheckIcon size={16} />
              </button>
            ) : (
              <button
                type="button"
                className="profile-banner-btn"
                aria-label="Add friend"
                title="Add friend"
                onClick={() => onAddFriend?.(user)}
              >
                <UserPlusIcon size={16} />
              </button>
            )}
            <div className="profile-more-wrap" ref={moreWrapRef}>
              <button
                type="button"
                className="profile-banner-btn"
                aria-label="More options"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <MoreIcon size={16} />
              </button>
              {menuOpen ? (
                <div className="profile-more-menu" role="menu">
                  {onMessage ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="profile-more-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onMessage(user);
                      }}
                    >
                      Message
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    className="profile-more-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onCopyId?.(user.id);
                    }}
                  >
                    Copy User ID
                  </button>
                  {onManageMember && canManageRoles ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="profile-more-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onManageMember(member);
                      }}
                    >
                      Edit Roles
                    </button>
                  ) : null}
                  {!isFriend && !isBlocked ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="profile-more-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onBlock?.(user);
                      }}
                    >
                      Block User
                    </button>
                  ) : null}
                  {isBlocked ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="profile-more-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onUnblock?.(user);
                      }}
                    >
                      Unblock User
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
      <div className="profile-body">
        <div className="profile-avatar-row">
          {avatarUser.avatar && onViewAvatar ? (
            <button
              type="button"
              className="profile-avatar-btn"
              aria-label="View full-size avatar"
              title="View avatar"
              onClick={() => onViewAvatar(mediaUrl(avatarUser.avatar), name)}
            >
              <Avatar user={avatarUser} size={80} status={member.status || 'offline'} />
            </button>
          ) : (
            <Avatar user={avatarUser} size={80} status={member.status || 'offline'} />
          )}
        </div>
        <div className="profile-names">
          <div className={`profile-display-name ${nameCosmeticClass(cosmetics)}`}>{name}</div>
          <div className="profile-username-line">
            <span className="profile-username">@{user.username}</span>
            {pronouns ? <span className="profile-pronouns">{pronouns}</span> : null}
            {isFriend ? <span className="profile-friend-tag">Friend</span> : null}
            {isBlocked ? <span className="profile-blocked-tag">Blocked</span> : null}
          </div>
          {isFriend && friendSince ? (
            <div className="profile-friend-since">
              Friends since {new Date(friendSince).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
            </div>
          ) : null}
        </div>
        {badges.length ? (
          <div className="profile-badges">
            <div
              className="profile-badge-row"
              role={onOpenBadges ? 'button' : undefined}
              tabIndex={onOpenBadges ? 0 : undefined}
              onClick={() => {
                if (onOpenBadges) onOpenBadges();
              }}
              onKeyDown={(e) => {
                if (onOpenBadges && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onOpenBadges();
                }
              }}
            >
              {badges.slice(0, 5).map((b) => (
                <span key={b.id} className="profile-badge" title={`${b.name}${b.description ? ` — ${b.description}` : ''}`}>
                  <span className="profile-badge-icon">{b.icon || '🏅'}</span>
                  <span className="profile-badge-name">{b.name}</span>
                </span>
              ))}
              {badgeOverflow.length ? (
                <span
                  className="profile-badge profile-badge-more"
                  title={badgeOverflow.map((b) => b.name).join(', ')}
                >
                  +{badgeOverflow.length}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
        {custom && (custom.text || custom.emoji) ? (
          <div className="profile-custom-status">
            {custom.emoji ? <span>{custom.emoji}</span> : null}
            {custom.text ? <span>{custom.text}</span> : null}
          </div>
        ) : null}
        {mutualSummaryReady ? (
          <button
            type="button"
            className="profile-mutual-line"
            data-testid="profile-mutual-line"
            onClick={() => setMutualOpen((v) => !v)}
            aria-expanded={mutualOpen}
          >
            <span className="profile-mutual-icons" aria-hidden="true">
              {(mutualFriendList || []).slice(0, 2).map((f, i) => (
                <span key={f.id || f.user?.id || i} className="profile-mutual-mini">
                  <Avatar user={f.user || f} size={16} />
                </span>
              ))}
              {(mutualGuilds || []).slice(0, 1).map((g) => (
                <span key={g.id} className="profile-mutual-mini">
                  <span className="profile-mutual-icon" style={g.icon ? undefined : { background: colorFor(g.id) }}>
                    {g.icon ? <img src={mediaUrl(g.icon)} alt="" /> : (g.name || '?').slice(0, 2).toUpperCase()}
                  </span>
                </span>
              ))}
            </span>
            <span className="profile-mutual-text">
              {mutualFriendList && mutualFriendList.length ? `${mutualFriendList.length} Mutual Friends` : 'No Mutual Friends'}
              {' • '}
              {mutualServerCount ? `${mutualServerCount} Mutual Servers` : 'No Mutual Servers'}
            </span>
          </button>
        ) : null}
        {mutualOpen ? (
          <div className="profile-mutual-expanded">
            {mutualFriendList && mutualFriendList.length ? (
              <div className="profile-section">
                <div className="profile-section-title">Mutual friends</div>
                <div className="profile-mutual-friends">
                  {mutualFriendList.map((f) => (
                    <span key={f.id || f.user?.id} className="profile-mutual-friend">
                      <Avatar user={f.user || f} size={20} />
                      <span>{(f.user || f).displayName || (f.user || f).username}</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="profile-meta">No mutual friends.</div>
            )}
            {mutualGuilds && mutualGuilds.length ? (
              <div className="profile-section">
                <div className="profile-section-title">Mutual servers</div>
                <div className="profile-mutual-servers">
                  {mutualGuilds.map((g) => (
                    <span key={g.id} className="profile-mutual-server" title={g.name}>
                      <span
                        className="profile-mutual-icon"
                        style={g.icon ? undefined : { background: colorFor(g.id) }}
                      >
                        {g.icon ? <img src={mediaUrl(g.icon)} alt="" /> : (g.name || '?').slice(0, 2).toUpperCase()}
                      </span>
                      <span className="profile-mutual-name">{g.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="profile-meta">No shared servers.</div>
            )}
          </div>
        ) : null}
        {bio ? (
          <>
            <div
              className={`profile-bio profile-bio-rich ${bioExpanded ? 'expanded' : ''}`}
              data-testid="profile-bio-rich"
              ref={bioRef}
            >
              <Markdown
                content={bio}
                ctx={{ usersById: {}, channelsById: {}, rolesById: {}, customEmoji: {}, emojiById: {} }}
              />
            </div>
            {bioClamped || bioExpanded ? (
              <button
                type="button"
                className="profile-view-bio"
                onClick={() => setBioExpanded((v) => !v)}
              >
                {bioExpanded ? 'Show Less' : 'View Full Bio'}
              </button>
            ) : null}
          </>
        ) : bioHidden ? (
          <div className="profile-section">
            <p className="profile-bio profile-bio-hidden">This person keeps their bio private.</p>
          </div>
        ) : null}
        {connections.length ? (
          <div className="profile-section">
            <div className="profile-connections">
              {connections.map((c) => (
                <a
                  key={c.id || `${c.type}-${c.name}`}
                  className="profile-connection"
                  href={c.url || '#'}
                  target="_blank"
                  rel="noreferrer noopener"
                  onClick={(e) => {
                    if (!c.url) e.preventDefault();
                  }}
                >
                  <span className="profile-connection-type">{CONNECTION_LABELS[c.type] || c.type}</span>
                  <span className="profile-connection-name">{c.username || c.name || c.url || '—'}</span>
                </a>
              ))}
            </div>
          </div>
        ) : null}
        <div className="profile-meta-row">
          <span className="profile-meta-label">Member Since</span>
          <span className="profile-meta-value">
            {member.joinedAt ? new Date(member.joinedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—'}
          </span>
        </div>
        {roleObjs.length || (canManageRoles && !isSelf) ? (
          <div className="profile-roles-section">
            {roleObjs.length ? (
              <div className="profile-roles-chips">
                {roleObjs.map((r) => (
                  <span
                    key={r.id}
                    className="profile-role-chip"
                    style={r.color ? { borderColor: `#${r.color.toString(16).padStart(6, '0')}` } : undefined}
                  >
                    {r.name}
                  </span>
                ))}
              </div>
            ) : null}
            {canManageRoles && !isSelf && onManageMember ? (
              <button
                type="button"
                className="profile-add-role"
                onClick={() => onManageMember(member)}
              >
                <span className="profile-add-role-plus">+</span> Add role
              </button>
            ) : null}
          </div>
        ) : null}
        {isSelf && onEditProfile ? (
          <button type="button" className="profile-edit-btn" onClick={() => onEditProfile()}>
            Edit Profile
          </button>
        ) : null}
        {isSelf && onSwitchAccount ? (
          <div className="profile-accounts" data-testid="profile-accounts">
            <button
              type="button"
              className="profile-accounts-toggle"
              aria-expanded={accountsOpen}
              data-testid="profile-accounts-toggle"
              onClick={() => setAccountsOpen((v) => !v)}
            >
              <MembersIcon size={16} /> Switch Accounts
              <span className="profile-accounts-chevron" aria-hidden="true">{accountsOpen ? '▾' : '▸'}</span>
            </button>
            {accountsOpen ? (
              <div className="profile-accounts-list" role="menu" data-testid="profile-accounts-list">
                {(accounts || []).map((a) => {
                  const cur = a.id === (user && user.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      role="menuitem"
                      className={`profile-accounts-row ${cur ? 'active' : ''}`}
                      data-testid={`profile-account-${a.id}`}
                      onClick={() => {
                        if (!cur) onSwitchAccount?.(a.id);
                        setAccountsOpen(false);
                      }}
                    >
                      <Avatar user={{ id: a.id, username: a.username, displayName: a.displayName, avatar: a.avatar }} size={28} status="online" />
                      <span className="profile-accounts-copy">
                        <span className="profile-accounts-name">{a.displayName || a.username || 'Account'}</span>
                        {a.username ? <span className="profile-accounts-tag">@{a.username}</span> : null}
                      </span>
                      {cur ? <CheckIcon size={16} /> : null}
                    </button>
                  );
                })}
                <div className="profile-accounts-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="profile-accounts-row profile-accounts-action"
                  data-testid="profile-accounts-add"
                  onClick={() => {
                    setAccountsOpen(false);
                    onAddAccount?.();
                  }}
                >
                  Add an Account
                </button>
                {onManageAccounts ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="profile-accounts-row profile-accounts-action"
                    data-testid="profile-accounts-manage"
                    onClick={() => {
                      setAccountsOpen(false);
                      onManageAccounts();
                    }}
                  >
                    Manage Accounts
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {onEditServerProfile && guild && (isSelf || canManageNicknames) ? (
          <button
            type="button"
            className="profile-edit-btn profile-edit-server-btn"
            data-testid="profile-edit-server-btn"
            onClick={() => onEditServerProfile(guild)}
          >
            {isSelf ? 'Edit Server Profile' : 'Server Profile'}
          </button>
        ) : null}
        {onMessage && !isSelf ? (
          <form
            className="profile-message-box"
            onSubmit={(e) => {
              e.preventDefault();
              const text = (new FormData(e.currentTarget).get('msg') || '').toString().trim();
              if (!text) return;
              onMessage(user, text);
            }}
          >
            <input
              name="msg"
              className="profile-message-input"
              placeholder={`Message @${name}`}
              aria-label={`Message @${name}`}
              autoComplete="off"
            />
            <button type="submit" className="profile-message-send" aria-label="Send message">
              <SmileIcon size={18} />
            </button>
          </form>
        ) : null}
        <div className="profile-actions">
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => {
              onCopyId?.(user.id);
            }}
          >
            <CopyIcon size={14} /> Copy User ID
          </button>
        </div>
      </div>
    </div>
  );
}
