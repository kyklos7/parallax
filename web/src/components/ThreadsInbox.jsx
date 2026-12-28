import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchGuildThreads, fetchThreadMembers } from '../api.js';
import { CloseIcon, Spinner } from '../icons.jsx';

function fmt(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

/**
 * Global Threads inbox (J2): every active thread across the user's servers,
 * with a Joined filter and per-thread membership badge.
 */
export default function ThreadsInbox({ guilds = [], user, onOpenThread, onClose }) {
  const [state, setState] = useState({ loading: true, rows: [] });
  const [tab, setTab] = useState('all');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    setError('');
    const list = (guilds || []).filter((g) => g && g.id);
    const perGuild = await Promise.all(
      list.map(async (g) => {
        try {
          const threads = await fetchGuildThreads(g.id, { filter: 'active', sort: 'latest_activity' });
          return (Array.isArray(threads) ? threads : []).map((t) => ({
            ...t,
            _guild: g,
          }));
        } catch {
          return [];
        }
      })
    );
    let rows = perGuild.flat().sort(
      (a, b) =>
        ((b.threadMetadata && b.threadMetadata.lastActivityAt) || b.createdAt || 0) -
        ((a.threadMetadata && a.threadMetadata.lastActivityAt) || a.createdAt || 0)
    );
    // Resolve membership for the most recent threads (capped to keep requests sane).
    const check = rows.slice(0, 40);
    await Promise.all(
      check.map(async (t) => {
        try {
          const res = await fetchThreadMembers(t.parentId, t.id);
          const members = (res && res.members) || [];
          t._joined = members.some((m) => m.userId === user.id);
          t._memberCount = members.length;
        } catch {
          t._joined = false;
        }
      })
    );
    rows = rows.map((t) => ({
      ...t,
      _joined: t._joined !== undefined ? t._joined : !!t.threadMetadata && t.threadMetadata.ownerId === user.id,
    }));
    setState({ loading: false, rows });
  }, [guilds, user.id]);

  useEffect(() => {
    load().catch((err) => {
      setError(err.message || 'Could not load threads');
      setState({ loading: false, rows: [] });
    });
  }, [load]);

  const shown = useMemo(
    () => (tab === 'joined' ? state.rows.filter((t) => t._joined) : state.rows),
    [state.rows, tab]
  );

  const joinedCount = state.rows.filter((t) => t._joined).length;

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal threads-inbox-modal" role="dialog" aria-modal="true" aria-label="Threads inbox" data-testid="threads-inbox">
        <div className="threads-inbox-head">
          <h2 className="modal-title">Threads</h2>
          <button type="button" className="icon-btn" aria-label="Close threads inbox" onClick={onClose}>
            <CloseIcon size={20} />
          </button>
        </div>
        <div className="threads-inbox-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={`friends-tab ${tab === 'all' ? 'active' : ''}`}
            onClick={() => setTab('all')}
          >
            All threads <span className="friends-tab-count">{state.rows.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'joined'}
            className={`friends-tab ${tab === 'joined' ? 'active' : ''}`}
            onClick={() => setTab('joined')}
          >
            Joined <span className="friends-tab-count">{joinedCount}</span>
          </button>
          <button type="button" className="btn btn-ghost btn-small threads-inbox-refresh" onClick={load}>
            Refresh
          </button>
        </div>
        <div className="threads-inbox-list">
          {state.loading ? (
            <div className="discover-loading">
              <Spinner size={26} />
            </div>
          ) : error ? (
            <div className="auth-error">{error}</div>
          ) : shown.length === 0 ? (
            <div className="gs-empty">
              {tab === 'joined' ? 'You have not joined any threads yet.' : 'No active threads in your servers.'}
            </div>
          ) : (
            shown.map((t) => (
              <button
                key={`${t._guild.id}-${t.id}`}
                type="button"
                className="thread-inbox-row"
                data-testid="thread-inbox-row"
                onClick={() =>
                  onOpenThread &&
                  onOpenThread(t._guild.id, { channelId: t.parentId, thread: t, guildId: t._guild.id })
                }
              >
                <span className="thread-inbox-main">
                  <span className="thread-inbox-name">
                    {t.name}
                    {t._joined ? (
                      <span className="thread-joined-badge" data-testid="thread-inbox-joined">
                        Joined
                      </span>
                    ) : null}
                  </span>
                  <span className="thread-inbox-sub">
                    {t._guild.name}
                    {(() => {
                      const parent = (t._guild.channels || []).find((c) => String(c.id) === String(t.parentId));
                      return parent ? ` · #${parent.name}` : '';
                    })()}
                    {t.threadMetadata ? ` · ${t.threadMetadata.messageCount || 0} message${t.threadMetadata.messageCount === 1 ? '' : 's'}` : ''}
                  </span>
                </span>
                <span className="thread-inbox-time">
                  {fmt((t.threadMetadata && t.threadMetadata.lastActivityAt) || t.createdAt)}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
