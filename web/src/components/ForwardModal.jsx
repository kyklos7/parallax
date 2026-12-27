import React, { useState } from 'react';
import { CloseIcon, HashIcon, ReplyIcon } from '../icons.jsx';
import { forwardMessage } from '../api.js';
import { dmChannelName } from '../lib/dms.js';

export default function ForwardModal({ message, guilds, dms, user, onClose, onForwarded, toast }) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const q = query.trim().toLowerCase();

  async function send(targetChannelId) {
    if (busy || !targetChannelId) return;
    setBusy(true);
    try {
      const res = await forwardMessage(message.id, targetChannelId);
      toast?.('Message forwarded', 'success');
      onForwarded?.(res, targetChannelId);
      onClose?.();
    } catch (err) {
      toast?.(err.message || 'Could not forward the message');
    } finally {
      setBusy(false);
    }
  }

  const guildMatches = [];
  for (const g of guilds || []) {
    const chs = (g.channels || []).filter(
      (c) => [0, 5, 15, 16].includes(c.type) && (!q || String(c.name).toLowerCase().includes(q))
    );
    if (chs.length && (!q || String(g.name).toLowerCase().includes(q) || chs.length)) guildMatches.push({ g, chs });
  }
  const dmMatches = (dms || []).filter((c) => {
    if (!q) return true;
    const name = dmChannelName(c, user).toLowerCase();
    return name.includes(q);
  });

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal forward-modal" role="dialog" aria-modal="true" aria-label="Forward message">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Forward Message</h2>
        <p className="modal-subtitle">Send a copy of this message to another channel or DM.</p>
        <div className="forward-preview">
          <span className="forward-preview-author">
            {message.author?.displayName || message.author?.username || 'Unknown'}
          </span>
          <span className="forward-preview-text">{String(message.content || '').slice(0, 200)}</span>
        </div>
        <div className="field">
          <label htmlFor="forward-search">FIND A CHANNEL OR DM</label>
          <input
            id="forward-search"
            autoFocus
            placeholder="Search channels and DMs"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="forward-list">
          {guildMatches.map(({ g, chs }) => (
            <div key={g.id} className="forward-group">
              <div className="forward-group-title">{g.name}</div>
              {chs.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  className="forward-row"
                  disabled={busy}
                  onClick={() => send(c.id)}
                >
                  <HashIcon size={16} />
                  <span>{c.name}</span>
                </button>
              ))}
            </div>
          ))}
          {dmMatches.length ? (
            <div className="forward-group">
              <div className="forward-group-title">Direct Messages</div>
              {dmMatches.map((c) => (
                <button type="button" key={c.id} className="forward-row" disabled={busy} onClick={() => send(c.id)}>
                  <ReplyIcon size={16} />
                  <span>{dmChannelName(c, user)}</span>
                </button>
              ))}
            </div>
          ) : null}
          {guildMatches.length === 0 && dmMatches.length === 0 ? (
            <div className="gs-empty">No channels match that search.</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
