import React, { useEffect, useMemo, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { fetchUser, fetchMutual, fetchUserBadges, fetchUserConnections, mediaUrl } from '../api.js';
import { fetchGuildMemberIds } from '../lib/membersCache.js';
import { Markdown } from '../lib/markdown.jsx';
import { nameCosmeticClass } from '../lib/cosmetics.js';
import { presenceLabel } from '../lib/dms.js';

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

/**
 * Discord-style right-hand profile panel inside a DM conversation.
 * Shows the other participant's card (banner, avatar, names, mutuals, bio,
 * connections, member-since, badges). No activity/game widgets.
 */
export default function DmProfilePanel({
  user,
  me,
  guilds = [],
  friends = [],
  friendIds = [],
  isFriend = false,
  isBlocked = false,
  onClose,
  onMessage,
  onCopyId,
  onBlock,
  onUnblock,
  onAddFriend,
  onRemoveFriend,
}) {
  const [full, setFull] = useState(null);
  const [connections, setConnections] = useState([]);
  const [badges, setBadges] = useState([]);
  const [mutualFriends, setMutualFriends] = useState([]);
  const [mutualGuilds, setMutualGuilds] = useState(null);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [mutualOpen, setMutualOpen] = useState(false);

  const userId = user && user.id;
  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    setFull(null);
    setConnections([]);
    setBadges([]);
    setMutualFriends([]);
    setMutualGuilds(null);
    setBioExpanded(false);
    setMutualOpen(false);
    fetchUser(userId)
      .then((u) => alive && setFull(u || null))
      .catch(() => {});
    fetchUserConnections(userId)
      .then((list) => alive && setConnections(Array.isArray(list) ? list : []))
      .catch(() => {});
    fetchUserBadges(userId)
      .then((list) => alive && setBadges(Array.isArray(list) ? list : []))
      .catch(() => {});
    fetchMutual(userId)
      .then((d) => {
        if (alive) setMutualFriends(Array.isArray(d?.friends) ? d.friends : Array.isArray(d) ? d : []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [userId]);

  useEffect(() => {
    if (!userId || !me || !guilds.length) return undefined;
    let alive = true;
    (async () => {
      const shared = [];
      await Promise.all(
        guilds.slice(0, 40).map(async (g) => {
          try {
            const ids = await fetchGuildMemberIds(g.id);
            if (ids && ids.has(userId)) shared.push(g);
          } catch {
            /* skip unreadable guilds */
          }
        })
      );
      if (alive) setMutualGuilds(shared);
    })();
    return () => {
      alive = false;
    };
  }, [userId, me, guilds]);

  const friendCount = useMemo(() => {
    if (!friendIds || !friends.length) return mutualFriends.length;
    const set = new Set(friendIds);
    const common = mutualFriends.filter((f) => set.has(f.id || (f.user && f.user.id)));
    return common.length || mutualFriends.length;
  }, [friendIds, friends, mutualFriends]);

  if (!user) return null;
  const cosmetics = { ...user, ...(full || {}) };
  const name = cosmetics.displayName || cosmetics.username || 'User';
  const status = cosmetics.presence || user.presence || 'offline';
  const bannerSrc = cosmetics.banner ? mediaUrl(cosmetics.banner) : null;
  const accent = cosmetics.accentColor || '#5865f2';
  const bio = cosmetics.bioHidden ? '' : cosmetics.bio || '';
  const memberSince = cosmetics.createdAt ? new Date(cosmetics.createdAt) : null;

  return (
    <aside className="dm-profile-panel" data-testid="dm-profile-panel" aria-label={`${name} profile`}>
      <div
        className="dm-profile-banner"
        style={bannerSrc ? { backgroundImage: `url(${bannerSrc})` } : { background: `linear-gradient(135deg, ${accent}, #5865f2)` }}
      >
        <div className="dm-profile-banner-actions">
          {onBlock && !isSelf ? (
            <button
              type="button"
              className="dm-profile-banner-btn"
              aria-label={isBlocked ? 'Unblock user' : 'Block user'}
              title={isBlocked ? 'Unblock' : 'Block'}
              onClick={() => (isBlocked ? onUnblock?.(user) : onBlock?.(user))}
            >
              ⊘
            </button>
          ) : null}
          <button type="button" className="dm-profile-banner-btn" aria-label="Close profile" title="Close" onClick={() => onClose?.()}>
            ×
          </button>
        </div>
      </div>
      <div className="dm-profile-body">
        <div className="dm-profile-avatar-row">
          <Avatar user={{ ...cosmetics, displayName: name }} size={80} status={status} />
        </div>
        <div className="dm-profile-names">
          <div className={`dm-profile-display-name ${nameCosmeticClass(cosmetics)}`}>{name}</div>
          <div className="dm-profile-username-line">
            <span className="dm-profile-username">@{cosmetics.username || 'user'}</span>
            {isFriend ? <span className="profile-friend-tag">Friend</span> : null}
            {isBlocked ? <span className="profile-blocked-tag">Blocked</span> : null}
          </div>
          <div className="dm-profile-presence">{presenceLabel(status, cosmetics)}</div>
        </div>

        {badges.length ? (
          <div className="profile-badges">
            {badges.slice(0, 5).map((b) => (
              <span key={b.id} className="profile-badge" title={b.name}>
                <span className="profile-badge-icon">{b.icon || '🏅'}</span>
                <span className="profile-badge-name">{b.name}</span>
              </span>
            ))}
          </div>
        ) : null}

        {mutualFriends.length || mutualGuilds ? (
          <button type="button" className="profile-mutual-line" onClick={() => setMutualOpen((v) => !v)} aria-expanded={mutualOpen}>
            <span className="profile-mutual-text">
              {friendCount || 0} Mutual Friends • {mutualGuilds ? mutualGuilds.length : 0} Mutual Servers
            </span>
          </button>
        ) : null}
        {mutualOpen ? (
          <div className="dm-profile-mutual-expanded">
            {mutualGuilds && mutualGuilds.length ? (
              <div className="dm-profile-section">
                <div className="dm-profile-section-title">Mutual servers</div>
                <div className="profile-mutual-servers">
                  {mutualGuilds.map((g) => (
                    <span key={g.id} className="profile-mutual-server" title={g.name}>
                      <span className="profile-mutual-icon" style={g.icon ? undefined : { background: colorForName(g.name) }}>
                        {g.icon ? <img src={mediaUrl(g.icon)} alt="" /> : (g.name || '?').slice(0, 2).toUpperCase()}
                      </span>
                      <span className="profile-mutual-name">{g.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
            {mutualFriends.length ? (
              <div className="dm-profile-section">
                <div className="dm-profile-section-title">Mutual friends</div>
                <div className="profile-mutual-friends">
                  {mutualFriends.slice(0, 24).map((f) => (
                    <span key={f.id} className="profile-mutual-friend">
                      <Avatar user={f} size={20} />
                      <span>{f.displayName || f.username}</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {bio ? (
          <>
            <div className={`dm-profile-bio ${bioExpanded ? 'expanded' : ''}`}>
              <Markdown
                content={bio}
                ctx={{ usersById: {}, channelsById: {}, rolesById: {}, customEmoji: {}, emojiById: {} }}
              />
            </div>
            {bio.length > 140 ? (
              <button type="button" className="profile-view-bio" onClick={() => setBioExpanded((v) => !v)}>
                {bioExpanded ? 'Show Less' : 'View Full Bio'}
              </button>
            ) : null}
          </>
        ) : null}

        {connections.length ? (
          <div className="dm-profile-section">
            <div className="dm-profile-section-title">Connections</div>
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
            {memberSince ? memberSince.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—'}
          </span>
        </div>

        {onMessage ? (
          <form
            className="profile-message-box"
            onSubmit={(e) => {
              e.preventDefault();
              const text = (new FormData(e.currentTarget).get('msg') || '').toString().trim();
              if (!text) return;
              onMessage(user, text);
              e.currentTarget.reset();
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
              Send
            </button>
          </form>
        ) : null}

        <div className="profile-actions">
          {!isFriend && !isBlocked && onAddFriend ? (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => onAddFriend(user)}>
              Add Friend
            </button>
          ) : null}
          {isFriend && onRemoveFriend ? (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => onRemoveFriend(user)}>
              Remove Friend
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost btn-small" onClick={() => onCopyId?.(user.id)}>
            Copy User ID
          </button>
        </div>
      </div>
    </aside>
  );
}

function colorForName(name) {
  let h = 0;
  for (let i = 0; i < String(name || '').length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return `hsl(${hue} 45% 42%)`;
}