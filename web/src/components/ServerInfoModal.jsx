import React, { useEffect, useState } from 'react';
import { CloseIcon } from '../icons.jsx';
import { fetchVanity, joinDiscoveredGuild, mediaUrl } from '../api.js';

export default function ServerInfoModal({ info, guilds = [], onClose, onOpenGuild, toast }) {
  const code = info && info.code ? String(info.code) : '';
  const local =
    (guilds || []).find(
      (g) =>
        (info && info.guildId && String(g.id) === String(info.guildId)) ||
        (code && (String(g.vanityCode || '').toLowerCase() === code.toLowerCase() || (g.tags || []).some((t) => String(t).toLowerCase() === code.toLowerCase())))
    ) || null;
  const [state, setState] = useState({ loading: !local, guild: local, error: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (local || !code) return undefined;
    let alive = true;
    setState({ loading: true, guild: null, error: '' });
    fetchVanity(code)
      .then((g) => {
        if (alive) setState({ loading: false, guild: g, error: '' });
      })
      .catch((err) => {
        if (alive) setState({ loading: false, guild: null, error: err.message || 'Server not found' });
      });
    return () => {
      alive = false;
    };
  }, [code, local]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const guild = local || state.guild;
  const isMember = !!(guild && (guild.members || (guilds || []).some((g) => String(g.id) === String(guild.id))));
  const discoverable = !!(guild && (guild.discoverable || guild.discovery));

  async function join() {
    if (!guild || busy) return;
    setBusy(true);
    try {
      await joinDiscoveredGuild(guild.id);
      toast?.('Joined server', 'success');
      onClose?.();
      onOpenGuild?.(guild.id);
    } catch (err) {
      toast?.(err.message || 'Could not join that server');
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal server-info-modal" role="dialog" aria-modal="true" aria-label="Server info" data-testid="server-info-modal">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        {state.loading ? (
          <div className="gs-empty">Loading server info…</div>
        ) : !guild ? (
          <div className="gs-empty">
            <h2 className="modal-title">{info?.name || 'Server'}</h2>
            <p className="modal-subtitle">
              {state.error || 'This server is not publicly listed. Ask a member for an invite to join.'}
            </p>
          </div>
        ) : (
          <>
            <div className="server-info-banner" style={guild.banner ? { backgroundImage: `url(${mediaUrl(guild.banner)})` } : undefined} />
            <div className="server-info-head">
              <span className="server-info-icon" style={guild.icon ? { backgroundImage: `url(${mediaUrl(guild.icon)})` } : undefined}>
                {guild.icon ? null : (guild.name || 'S').slice(0, 2).toUpperCase()}
              </span>
              <div>
                <h2 className="modal-title">{guild.name}</h2>
                <div className="server-info-meta">
                  {guild.memberCount != null ? `${guild.memberCount} member${guild.memberCount === 1 ? '' : 's'}` : ''}
                  {guild.onlineCount != null ? ` · ${guild.onlineCount} online` : ''}
                  {guild.vanityCode ? ` · /${guild.vanityCode}` : ''}
                </div>
              </div>
            </div>
            {guild.description ? <p className="server-info-desc">{guild.description}</p> : null}
            {Array.isArray(guild.channels) && guild.channels.length ? (
              <div className="server-info-channels">
                {guild.channels.slice(0, 8).map((c) => (
                  <span key={c.id} className="server-info-channel">
                    {c.type === 2 || c.type === 13 ? '🔊' : '#'} {c.name}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="modal-actions">
              {isMember ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    onClose?.();
                    onOpenGuild?.(guild.id);
                  }}
                >
                  Open Server
                </button>
              ) : discoverable ? (
                <button type="button" className="btn btn-primary" disabled={busy} onClick={join}>
                  {busy ? 'Joining…' : 'Join Server'}
                </button>
              ) : (
                <span className="settings-muted">Not publicly joinable — ask a member for an invite.</span>
              )}
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
