import React, { useEffect, useMemo, useState } from 'react';
import Avatar, { colorFor } from '../Avatar.jsx';
import { CloseIcon, Spinner } from '../icons.jsx';
import { fetchBadgeCatalog, fetchUserBadges } from '../api.js';

function rarityOf(badge) {
  const r = (badge && badge.rarity) || 'common';
  return r.charAt(0).toUpperCase() + r.slice(1);
}

// Discord's badges sheet: left rail of badge tiles + footer action, right
// detail pane with Badge art, rarity pill and unlock state. Only real badge
// catalog + real grant data are shown (no invented tier ladders).
export default function BadgesModal({ user, member = null, myUserId = null, onClose, onOpenMyBadges, toast }) {
  const [catalog, setCatalog] = useState([]);
  const [earned, setEarned] = useState([]);
  const [earnedAt, setEarnedAt] = useState({});
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const userId = user && user.id;
  const isSelf = !!(userId && myUserId && userId === myUserId);
  const displayName = (member && member.nickname) || (user && (user.displayName || user.username)) || 'User';
  const avatarUser = { ...(user || {}), displayName };

  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    setLoading(true);
    Promise.all([fetchBadgeCatalog(), fetchUserBadges(userId)])
      .then(([cat, own]) => {
        if (!alive) return;
        const list = Array.isArray(cat) ? cat : cat?.badges || [];
        setCatalog(list);
        const grants = Array.isArray(own) ? own : own?.badges || [];
        const dates = {};
        for (const g of grants) {
          if (g && typeof g === 'object' && g.id && g.grantedAt) dates[g.id] = g.grantedAt;
        }
        setEarnedAt(dates);
        setEarned(grants.map((b) => (typeof b === 'string' ? b : b.id || b.badgeId)).filter(Boolean));
        setSelectedId((cur) => {
          if (cur && list.some((b) => b.id === cur)) return cur;
          const firstGrant = grants.find((b) => typeof b === 'string' || b.id || b.badgeId);
          const firstId = firstGrant && (typeof firstGrant === 'string' ? firstGrant : firstGrant.id || firstGrant.badgeId);
          return firstId || (list[0] && list[0].id) || null;
        });
      })
      .catch((err) => toast?.(err.message || 'Could not load badges', 'error'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [userId, toast]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const earnedSet = useMemo(() => new Set(earned), [earned]);
  const selected = catalog.find((b) => b.id === selectedId) || null;
  const earnedList = catalog.filter((b) => earnedSet.has(b.id));
  const lockedList = catalog.filter((b) => !earnedSet.has(b.id));
  return (
    <div className="modal-overlay badges-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="badges-sheet" role="dialog" aria-modal="true" aria-label={`${displayName}'s badges`}>
        <aside className="badges-rail">
          <div className="badges-rail-head">
            <span className="badges-rail-avatar">
              <Avatar user={avatarUser} size={32} />
            </span>
            <div className="badges-rail-title">{displayName}&apos;s badges</div>
          </div>
          <p className="badges-rail-sub">
            Explore {isSelf ? 'your' : `${displayName}'s`} badges and see what you can unlock next.
          </p>
          {loading ? (
            <div className="badges-loading">
              <Spinner size={22} />
            </div>
          ) : (
            <>
              <div className="badges-grid" role="listbox" aria-label="Badges">
                {catalog.map((b) => {
                  const has = earnedSet.has(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      role="option"
                      aria-selected={selectedId === b.id}
                      className={`badges-tile ${selectedId === b.id ? 'active' : ''} ${has ? 'earned' : 'locked'}`}
                      title={b.name}
                      onClick={() => setSelectedId(b.id)}
                    >
                      <span className="badges-tile-icon">{b.icon || '🏅'}</span>
                    </button>
                  );
                })}
              </div>
              <div className="badges-rail-section">
                <div className="badges-rail-section-title">Available to unlock</div>
                {lockedList.length ? (
                  <div className="badges-available-list">
                    {lockedList.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        className="badges-available-row"
                        onClick={() => setSelectedId(b.id)}
                      >
                        <span className="badges-available-icon">{b.icon || '🏅'}</span>
                        <span className="badges-available-body">
                          <strong>{b.name}</strong>
                          <span>{b.unlockedBy || b.description || 'Profile badge'}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="badges-rail-empty">Every badge is already unlocked.</div>
                )}
              </div>
            </>
          )}
          <button
            type="button"
            className="badges-rail-btn"
            onClick={() => {
              onClose?.();
              onOpenMyBadges?.();
            }}
          >
            {isSelf ? 'Customize Your Badges' : 'View Your Badges'}
          </button>
        </aside>
        <section className="badges-pane">
          <div className="badges-pane-top">
            <span className="badges-beta">BETA</span>
            <button type="button" className="badges-close" aria-label="Close" onClick={() => onClose?.()}>
              <CloseIcon size={18} />
            </button>
          </div>
          {selected ? (
            <div className="badges-detail">
              <div
                className="badges-detail-art"
                style={{ background: `radial-gradient(circle at 50% 45%, ${colorFor(selected.id)}55, transparent 70%)` }}
              >
                <span className="badges-detail-glyph">{selected.icon || '🏅'}</span>
              </div>
              <div className="badges-detail-rarity">
                <span className={`badge-rarity rarity-${rarityOf(selected).toLowerCase()}`}>
                  {rarityOf(selected)}
                </span>
              </div>
              <div className="badges-detail-name">{selected.name}</div>
              <div className="badges-detail-sub">
                {earnedSet.has(selected.id)
                  ? `Unlocked by ${isSelf ? 'you' : displayName}`
                  : `Not unlocked yet${isSelf ? '' : ` by ${displayName}`}`}
              </div>
              <div className="badges-detail-cards">
                <div className="badges-detail-card">
                  <span className="badges-detail-card-icon">{selected.icon || '🏅'}</span>
                  <strong>{selected.name}</strong>
                  <span className="badges-detail-card-who">
                    {isSelf ? 'You' : displayName} · {earnedSet.has(selected.id) ? 'Unlocked' : 'Locked'}
                  </span>
                </div>
                <div className="badges-detail-card">
                  <span className="badges-detail-card-icon">
                    {earnedList.length ? earnedList[0].icon || '🏅' : '🏅'}
                  </span>
                  <strong>{earnedList.length ? `${earnedList.length} of ${catalog.length}` : 'None yet'}</strong>
                  <span className="badges-detail-card-who">Badges unlocked</span>
                </div>
              </div>
              <div className="badges-detail-desc">{selected.description || 'Profile badge'}</div>
              <div className="badges-detail-progress">
                <div className="badges-detail-progress-title">
                  {isSelf ? 'Your' : `${displayName}'s`} Progress
                </div>
                {earnedSet.has(selected.id) ? (
                  <div className="badges-detail-earned" data-testid="badge-unlocked">
                    ✓ Unlocked
                    {earnedAt[selected.id] ? ` · ${new Date(earnedAt[selected.id]).toLocaleDateString()}` : ''}
                  </div>
                ) : (
                  <div className="badges-detail-locked" data-testid="badge-criteria">
                    <strong>{selected.unlockedBy || selected.description || 'Keep using Parallax to unlock this badge.'}</strong>
                    <span>
                      {isSelf
                        ? 'Earn this badge by meeting the criteria above — badges are not self-assigned.'
                        : `${displayName} hasn't unlocked this badge yet.`}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="badges-empty">
              {loading ? 'Loading badges…' : 'No badge selected.'}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}