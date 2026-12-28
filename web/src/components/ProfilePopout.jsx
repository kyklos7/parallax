import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Avatar, { colorFor } from '../Avatar.jsx';
import { CopyIcon, PhoneIcon, ReplyIcon } from '../icons.jsx';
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
import { nameCosmeticClass, normalizeWidgets } from '../lib/cosmetics.js';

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

function activityLine(activity) {
  if (!activity || !activity.name) return null;
  const verbs = { playing: 'Playing', watching: 'Watching', listening: 'Listening to', competing: 'Competing in', streaming: 'Streaming' };
  return {
    verb: verbs[String(activity.type || 'playing').toLowerCase()] || 'Playing',
    name: activity.name,
    details: activity.details || activity.state || '',
  };
}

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
}) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [connections, setConnections] = useState([]);
  const [badges, setBadges] = useState([]);
  const [mutualGuilds, setMutualGuilds] = useState(null);
  const [mutualFriends, setMutualFriends] = useState(null);
  const [serverProfile, setServerProfile] = useState(null);
  const [fullUser, setFullUser] = useState(null);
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
    if (top + rect.height > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - rect.height - pad);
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
  const widgets = normalizeWidgets(cosmetics.profileWidgets);
  const widgetTypes = new Set(widgets.map((w) => w.type));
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
  const act = activityLine(user.activity);
  const isSelf = userId && myUserId === userId;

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
      />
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
          <div className="profile-username">
            @{user.username}
            {isFriend ? <span className="profile-friend-tag">Friend</span> : null}
            {isBlocked ? <span className="profile-blocked-tag">Blocked</span> : null}
          </div>
          {isFriend && friendSince ? (
            <div className="profile-friend-since">
              Friends since {new Date(friendSince).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
            </div>
          ) : null}
        </div>
        {custom && (custom.text || custom.emoji) ? (
          <div className="profile-custom-status">
            {custom.emoji ? <span>{custom.emoji}</span> : null}
            {custom.text ? <span>{custom.text}</span> : null}
          </div>
        ) : null}
        {widgets.length ? (
          <div className="profile-section profile-board" data-testid="profile-board">
            <div className="profile-section-title">Profile Board</div>
            <div className="profile-board-list">
              {widgets.map((w, i) => {
                if (w.type === 'text') {
                  return (
                    <div key={i} className="pb-widget pb-text" data-widget="text">
                      {w.text ? (
                        <Markdown content={w.text} ctx={{ usersById: {}, channelsById: {}, rolesById: {}, customEmoji: {}, emojiById: {} }} />
                      ) : (
                        <span className="profile-meta">Empty note</span>
                      )}
                    </div>
                  );
                }
                if (w.type === 'activity') {
                  return (
                    <div key={i} className="pb-widget pb-activity" data-widget="activity">
                      {act ? (
                        <>
                          <span className="profile-activity-dot" /> {act.verb} <strong>{act.name}</strong>
                        </>
                      ) : (
                        <span className="profile-meta">No activity right now</span>
                      )}
                    </div>
                  );
                }
                if (w.type === 'badges') {
                  return (
                    <div key={i} className="pb-widget pb-badges" data-widget="badges">
                      {badges.length ? (
                        badges.map((b) => (
                          <span key={b.id} className="profile-badge" title={b.description || b.name}>
                            <span className="profile-badge-icon">{b.icon || '🏅'}</span>
                            <span className="profile-badge-name">{b.name}</span>
                          </span>
                        ))
                      ) : (
                        <span className="profile-meta">No badges yet</span>
                      )}
                    </div>
                  );
                }
                if (w.type === 'connections') {
                  return (
                    <div key={i} className="pb-widget pb-connections" data-widget="connections">
                      {connections.length ? (
                        connections.map((c) => (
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
                        ))
                      ) : (
                        <span className="profile-meta">No connections linked</span>
                      )}
                    </div>
                  );
                }
                return null;
              })}
            </div>
          </div>
        ) : null}
        {act && !widgetTypes.has('activity') ? (
          <div className="profile-activity">
            <span className="profile-activity-dot" />
            <span className="profile-activity-text">
              {act.verb} <strong>{act.name}</strong>
              {act.details ? <span className="profile-activity-detail">{act.details}</span> : null}
            </span>
          </div>
        ) : null}
        {badges.length && !widgetTypes.has('badges') ? (
          <div className="profile-section profile-badges">
            <div className="profile-section-title">Badges</div>
            <div className="profile-badge-row">
              {badges.map((b) => (
                <span key={b.id} className="profile-badge" title={`${b.name}${b.description ? ` — ${b.description}` : ''}`}>
                  <span className="profile-badge-icon">{b.icon || '🏅'}</span>
                  <span className="profile-badge-name">{b.name}</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {bio ? (
          <div className="profile-section">
            <div className="profile-section-title">About me</div>
            <div className="profile-bio profile-bio-rich" data-testid="profile-bio-rich">
              <Markdown
                content={bio}
                ctx={{ usersById: {}, channelsById: {}, rolesById: {}, customEmoji: {}, emojiById: {} }}
              />
            </div>
          </div>
        ) : bioHidden ? (
          <div className="profile-section">
            <div className="profile-section-title">About me</div>
            <p className="profile-bio profile-bio-hidden">This person keeps their bio private.</p>
          </div>
        ) : null}
        {connections.length && !widgetTypes.has('connections') ? (
          <div className="profile-section">
            <div className="profile-section-title">Connections</div>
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
        {!isSelf ? (
          <div className="profile-section">
            <div className="profile-section-title">Mutual servers</div>
            {mutualGuilds === null ? (
              <div className="profile-meta">Looking up shared servers…</div>
            ) : mutualGuilds.length ? (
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
            ) : (
              <div className="profile-meta">No shared servers.</div>
            )}
          </div>
        ) : null}
        {!isSelf && ((mutualFriends && mutualFriends.length) || friendsInShared.length) ? (
          <div className="profile-section">
            <div className="profile-section-title">Mutual friends</div>
            <div className="profile-mutual-friends">
              {(mutualFriends && mutualFriends.length ? mutualFriends : friendsInShared).map((f) => (
                <span key={f.id || f.user?.id} className="profile-mutual-friend">
                  <Avatar user={f.user || f} size={20} />
                  <span>{(f.user || f).displayName || (f.user || f).username}</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <div className="profile-section">
          <div className="profile-section-title">Member since</div>
          <div className="profile-meta">
            {member.joinedAt ? new Date(member.joinedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—'}
          </div>
        </div>
        {roleObjs.length ? (
          <div className="profile-section">
            <div className="profile-section-title">Roles</div>
            <div className="profile-roles">
              {roleObjs.map((r) => (
                <span
                  key={r.id}
                  className="profile-role"
                  style={r.color ? { borderColor: `#${r.color.toString(16).padStart(6, '0')}` } : undefined}
                >
                  {r.name}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <div className="profile-actions">
          {onMessage && !isSelf ? (
            <button
              className="btn btn-primary btn-small"
              onClick={() => {
                onMessage(user);
              }}
            >
              <ReplyIcon size={14} /> Message
            </button>
          ) : null}
          {onCall && !isSelf ? (
            <button
              className="btn btn-ghost btn-small"
              onClick={() => {
                onCall(user);
              }}
            >
              <PhoneIcon size={14} /> Call
            </button>
          ) : null}
          <button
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
