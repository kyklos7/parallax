import React, { useEffect, useMemo, useState } from 'react';
import { addMyBadge, fetchBadgeCatalog, fetchMyBadges, removeMyBadge } from '../api.js';
import { Spinner } from '../icons.jsx';

const BADGE_RARITY = {
  early_supporter: 'Legendary',
  bug_hunter: 'Rare',
  developer: 'Epic',
  artist: 'Rare',
  helper: 'Common',
  booster: 'Epic',
};

function rarityOf(id) {
  return BADGE_RARITY[id] || 'Common';
}

export default function BadgesSection({ toast }) {
  const [catalog, setCatalog] = useState([]);
  const [mine, setMine] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [hidden, setHidden] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('parallax_hidden_badges') || '[]');
    } catch {
      return [];
    }
  });

  useEffect(() => {
    let alive = true;
    Promise.all([fetchBadgeCatalog(), fetchMyBadges()])
      .then(([cat, own]) => {
        if (!alive) return;
        setCatalog(Array.isArray(cat) ? cat : cat?.badges || []);
        setMine(Array.isArray(own) ? own.map((b) => b.id || b.badgeId).filter(Boolean) : []);
      })
      .catch((err) => toast?.(err.message || 'Could not load badges', 'error'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [toast]);

  function persistHidden(next) {
    setHidden(next);
    try {
      localStorage.setItem('parallax_hidden_badges', JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  async function toggle(badge) {
    if (busyId) return;
    setBusyId(badge.id);
    const has = mine.includes(badge.id);
    try {
      if (has) await removeMyBadge(badge.id);
      else await addMyBadge(badge.id);
      setMine((prev) => (has ? prev.filter((x) => x !== badge.id) : [...prev, badge.id]));
      toast?.(has ? `Removed ${badge.name}` : `Added ${badge.name} to your profile`, 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update badges', 'error');
    } finally {
      setBusyId(null);
    }
  }

  const shown = catalog.filter((b) => !hidden.includes(b.id));
  const hiddenList = useMemo(() => catalog.filter((b) => hidden.includes(b.id)), [catalog, hidden]);

  return (
    <div className="settings-section">
      <div className="settings-subhead">Badge Directory</div>
      <p className="settings-muted">
        Pick up to 5 badges to show on your profile. Hide any badge from this directory if you'd rather not see it.
      </p>
      <div className="badge-progress" data-testid="badge-progress">
        <div className="badge-progress-bar" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (mine.length / 5) * 100)}%` }} />
        </div>
        <span className="settings-muted">
          {mine.length}/5 badge slots used · {Math.max(0, 5 - mine.length)} remaining
        </span>
      </div>
      {loading ? (
        <Spinner size={22} />
      ) : catalog.length === 0 ? (
        <div className="gs-empty">No badges available yet.</div>
      ) : (
        <>
          <div className="badge-directory">
            {shown.map((b) => {
              const has = mine.includes(b.id);
              return (
                <div className="badge-dir-row" key={b.id}>
                  <span className="badge-dir-icon">{b.icon || '🏅'}</span>
                  <span className="badge-dir-body">
                    <strong>
                      {b.name}{' '}
                      <span className={`badge-rarity rarity-${rarityOf(b.id).toLowerCase()}`} data-testid="badge-rarity">
                        {rarityOf(b.id)}
                      </span>
                      <span className={`badge-state ${has ? 'earned' : 'not-earned'}`} data-testid="badge-state">
                        {has ? '✓ On profile' : 'Not on profile'}
                      </span>
                    </strong>
                    <span className="settings-muted">{b.description || 'Profile badge'}</span>
                  </span>
                  <button
                    type="button"
                    className={`btn btn-small ${has ? 'btn-ghost' : 'btn-primary'}`}
                    disabled={busyId === b.id}
                    onClick={() => toggle(b)}
                  >
                    {has ? 'Remove' : 'Add to Profile'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    title="Hide from directory"
                    aria-label={`Hide ${b.name}`}
                    onClick={() => persistHidden([...hidden, b.id])}
                  >
                    Hide
                  </button>
                </div>
              );
            })}
          </div>
          {hiddenList.length ? (
            <>
              <div className="settings-subhead">Hidden badges</div>
              <div className="badge-directory">
                {hiddenList.map((b) => (
                  <div className="badge-dir-row hidden" key={b.id}>
                    <span className="badge-dir-icon">{b.icon || '🏅'}</span>
                    <span className="badge-dir-body">
                      <strong>{b.name}</strong>
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={() => persistHidden(hidden.filter((id) => id !== b.id))}
                    >
                      Show
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
