import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CloseIcon } from '../icons.jsx';
import { deleteFollower, fetchFollowers, followAnnouncement, unfollowAnnouncement } from '../api.js';

export default function AnnouncementPanel({ guildId, channel, guilds = [], onClose, onToast }) {
  const [followers, setFollowers] = useState([]);
  const [targetId, setTargetId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchFollowers(channel.id);
      setFollowers(Array.isArray(list) ? list : []);
    } catch (err) {
      onToast?.(err.message || 'Could not load followers');
    } finally {
      setLoading(false);
    }
  }, [channel.id, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const targets = useMemo(() => {
    const out = [];
    for (const g of guilds || []) {
      for (const c of g.channels || []) {
        if ((c.type === 0 || c.type === 5) && String(c.id) !== String(channel.id)) {
          out.push({ id: c.id, label: `#${c.name} · ${g.name}` });
        }
      }
    }
    return out;
  }, [guilds, channel.id]);

  async function follow(e) {
    e.preventDefault();
    if (!targetId || busy) return;
    setBusy(true);
    try {
      await followAnnouncement(guildId, channel.id, targetId);
      setTargetId('');
      await load();
      onToast?.('Announcement channel followed', 'success');
    } catch (err) {
      onToast?.(err.message || 'Could not follow that channel');
    } finally {
      setBusy(false);
    }
  }

  async function unfollow(follower) {
    try {
      if (follower.sourceChannelId && String(follower.sourceChannelId) !== String(channel.id)) {
        await unfollowAnnouncement(follower.guildId || guildId, follower.sourceChannelId, channel.id);
      } else if (follower.id) {
        await deleteFollower(channel.id, follower.id);
      }
      await load();
      onToast?.('Unfollowed', 'success');
    } catch (err) {
      onToast?.(err.message || 'Could not unfollow');
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal announcement-modal" role="dialog" aria-modal="true" aria-label="Announcement followers" data-testid="announcement-panel">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">#{channel.name} · Announcements</h2>
        <p className="modal-subtitle">
          Follow this channel to forward its posts into another channel. Followers receive published messages.
        </p>
        <form className="announcement-follow-form" onSubmit={follow}>
          <div className="field">
            <label htmlFor="announcement-target">FOLLOW INTO</label>
            <select id="announcement-target" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              <option value="">Pick a channel…</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-primary btn-small" disabled={!targetId || busy}>
            {busy ? 'Following…' : 'Follow'}
          </button>
        </form>
        <div className="announcement-followers-head">Followers — {followers.length}</div>
        <div className="announcement-followers-list">
          {loading ? (
            <div className="gs-empty">Loading followers…</div>
          ) : followers.length === 0 ? (
            <div className="gs-empty">No one follows this announcement channel yet.</div>
          ) : (
            followers.map((f) => (
              <div className="saved-row" key={f.id}>
                <div className="saved-row-main saved-row-static">
                  <span className="saved-row-meta">
                    <strong>
                      {f.targetGuild?.name || 'Server'} · #{f.targetChannel?.name || f.targetChannelId}
                    </strong>
                    <span>{f.targetGuildId && f.targetGuildId !== guildId ? 'another server' : 'this server'}</span>
                  </span>
                </div>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => unfollow(f)}>
                  Unfollow
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
