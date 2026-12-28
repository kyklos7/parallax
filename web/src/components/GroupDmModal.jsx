import React, { useMemo, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { CheckIcon, CloseIcon, SearchIcon } from '../icons.jsx';
import { createGroupDm } from '../api.js';

export default function GroupDmModal({ friendsData, user, onClose, onCreated, onToast }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const friends = (friendsData && friendsData.friends) || [];
  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return friends.filter((f) => {
      if (!f.user || f.user.id === user.id) return false;
      if (!q) return true;
      const u = f.user;
      return (
        String(u.username || '').toLowerCase().includes(q) ||
        String(u.displayName || '').toLowerCase().includes(q)
      );
    });
  }, [friends, query, user.id]);

  function toggle(id) {
    setError('');
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 24) {
        setError('Group DMs can include up to 25 people (you + 24 others).');
        return prev;
      }
      return [...prev, id];
    });
  }

  async function submit(e) {
    e.preventDefault();
    if (busy || selected.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const channel = await createGroupDm(selected, name.trim() || undefined);
      onCreated?.(channel);
    } catch (err) {
      setError(err.message || 'Could not create the group DM.');
      onToast?.(err.message || 'Could not create the group DM.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal group-dm-modal" role="dialog" aria-modal="true" aria-label="Create group DM">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Create Group DM</h2>
        <p className="modal-subtitle">Pick people from your friends list. You can add more later.</p>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="group-dm-name">GROUP NAME (OPTIONAL)</label>
            <input
              id="group-dm-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              placeholder="e.g. Movie night"
            />
          </div>
          <div className="friends-search group-pick-search">
            <SearchIcon size={16} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search friends"
              aria-label="Search friends to add"
            />
          </div>
          <div className="group-pick-list" role="group" aria-label="Friends">
            {candidates.length === 0 ? (
              <div className="group-pick-empty">
                {friends.length === 0
                  ? 'Add some friends first, then start a group DM.'
                  : 'No friends match that search.'}
              </div>
            ) : (
              candidates.map((f) => {
                const on = selected.includes(f.user.id);
                const u = f.user;
                return (
                  <button
                    type="button"
                    key={u.id}
                    className={`group-pick-row ${on ? 'selected' : ''}`}
                    aria-pressed={on}
                    onClick={() => toggle(u.id)}
                  >
                    <Avatar user={u} size={32} status={f.status || u.presence || 'offline'} />
                    <span className="group-pick-text">
                      <span className="group-pick-name">{u.displayName || u.username}</span>
                      <span className="group-pick-handle">@{u.username}</span>
                    </span>
                    <span className="group-pick-check">{on ? <CheckIcon size={16} /> : null}</span>
                  </button>
                );
              })
            )}
          </div>
          {error ? <div className="field-error">{error}</div> : null}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || selected.length === 0}
            >
              {busy ? 'Creating…' : `Create Group DM${selected.length ? ` (${selected.length})` : ''}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
