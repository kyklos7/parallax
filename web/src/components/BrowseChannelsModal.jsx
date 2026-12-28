import React, { useEffect, useMemo, useState } from 'react';
import { fetchNotificationSettings } from '../api.js';
import { CloseIcon, HashIcon, VolumeIcon } from '../icons.jsx';

function channelMuted(channelId, guildId, settings) {
  if (!settings) return false;
  const now = Date.now();
  const isMuted = (s) => !!s && ((s.mutedUntil && s.mutedUntil > now) || s.level === 'none');
  const ch = (settings.channels || []).find((s) => String(s.id) === String(channelId));
  if (ch && isMuted(ch)) return true;
  const g = (settings.guilds || []).find((s) => String(s.id) === String(guildId));
  return g ? isMuted(g) : false;
}

export default function BrowseChannelsModal({ guild, channels, activeChannelId, onSelect, onClose }) {
  const [query, setQuery] = useState('');
  const [hideMuted, setHideMuted] = useState(false);
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    let alive = true;
    fetchNotificationSettings()
      .then((s) => alive && setSettings(s || null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cats = (channels || []).filter((c) => c.type === 4).sort((a, b) => (a.position || 0) - (b.position || 0));
    const rest = (channels || [])
      .filter((c) => c.type !== 4 && c.type !== 11 && c.type !== 12)
      .filter((c) => !q || c.name.toLowerCase().includes(q))
      .filter((c) => !hideMuted || !channelMuted(c.id, guild?.id, settings))
      .sort((a, b) => (a.position || 0) - (b.position || 0));
    const out = [];
    for (const cat of cats) {
      const children = rest.filter((c) => c.parentId === cat.id);
      if (children.length) out.push({ id: cat.id, name: cat.name, channels: children });
    }
    const loose = rest.filter((c) => !c.parentId || !cats.some((cat) => cat.id === c.parentId));
    if (loose.length) out.push({ id: '__uncat', name: 'Other Channels', channels: loose });
    return out;
  }, [channels, query, hideMuted, guild?.id, settings]);

  const total = groups.reduce((n, g) => n + g.channels.length, 0);

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal browse-channels" role="dialog" aria-modal="true" aria-label="Browse channels">
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Browse Channels</h2>
        <p className="modal-subtitle">Everything you can see in {guild?.name || 'this server'}.</p>
        <div className="browse-controls">
          <input
            aria-label="Search channels"
            placeholder="Search channels"
            value={query}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className="browse-hide-muted">
            <input type="checkbox" checked={hideMuted} onChange={(e) => setHideMuted(e.target.checked)} />
            Hide muted
          </label>
        </div>
        <div className="browse-list">
          {total === 0 ? (
            <div className="gs-empty">No channels match.</div>
          ) : (
            groups.map((g) => (
              <div key={g.id} className="browse-group">
                <div className="browse-group-title">{g.name}</div>
                {g.channels.map((c) => {
                  const voice = c.type === 2 || c.type === 13;
                  const muted = channelMuted(c.id, guild?.id, settings);
                  return (
                    <button
                      type="button"
                      key={c.id}
                      className={`browse-channel ${c.id === activeChannelId ? 'active' : ''} ${muted ? 'muted' : ''}`}
                      data-testid={`browse-channel-${c.id}`}
                      onClick={() => {
                        onSelect(c);
                        onClose?.();
                      }}
                    >
                      {voice ? <VolumeIcon size={18} /> : <HashIcon size={18} />}
                      <span className="browse-channel-name">{c.name}</span>
                      {c.topic ? <span className="browse-channel-topic">{c.topic}</span> : null}
                      {muted ? <span className="browse-muted-tag">Muted</span> : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
