import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Avatar, { colorFor } from '../Avatar.jsx';
import { CopyIcon, ReplyIcon } from '../icons.jsx';
import { mediaUrl } from '../api.js';

export default function ProfilePopout({ member, guild, x = 200, y = 200, onClose, onCopyId, onMessage }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const user = member && member.user ? member.user : null;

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

  if (!user) return null;
  const name = (member.nickname || user.displayName || user.username) || 'User';
  const roleObjs = (guild && guild.roles ? guild.roles : []).filter(
    (r) => Array.isArray(member.roles) && member.roles.includes(r.id) && r.name !== '@everyone'
  );
  const banner = user.banner ? mediaUrl(user.banner) : null;
  const accent = user.accentColor || colorFor(user.id);
  const custom = user.customStatus;

  return (
    <div className="profile-popout" ref={ref} style={{ left: pos.left, top: pos.top }} role="dialog" aria-label={`${name} profile`}>
      <div
        className="profile-banner"
        style={banner ? { backgroundImage: `url(${banner})` } : { background: `linear-gradient(135deg, ${accent}, #5865f2)` }}
      />
      <div className="profile-body">
        <div className="profile-avatar-row">
          <Avatar user={{ ...user, displayName: name }} size={80} status={member.status || 'offline'} />
        </div>
        <div className="profile-names">
          <div className="profile-display-name">{name}</div>
          <div className="profile-username">@{user.username}</div>
        </div>
        {custom && (custom.text || custom.emoji) ? (
          <div className="profile-custom-status">
            {custom.emoji ? <span>{custom.emoji}</span> : null}
            {custom.text ? <span>{custom.text}</span> : null}
          </div>
        ) : null}
        {user.bio ? (
          <div className="profile-section">
            <div className="profile-section-title">About me</div>
            <p className="profile-bio">{user.bio}</p>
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
          {onMessage ? (
            <button
              className="btn btn-primary btn-small"
              onClick={() => {
                onMessage(user);
              }}
            >
              <ReplyIcon size={14} /> Message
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
