import React from 'react';
import { mediaUrl } from './api.js';

const PALETTE = ['#5865f2', '#3ba55c', '#faa81a', '#ed4245', '#eb459e', '#7289da', '#00a8fc', '#9b59b6', '#1abc9c'];

export function colorFor(id = '') {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function initials(name = '?') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export default function Avatar({ user, size = 40, status = null, className = '' }) {
  const name = (user && (user.displayName || user.username)) || '?';
  const bg = colorFor((user && user.id) || name);
  const style = { width: size, height: size, background: bg, fontSize: Math.round(size * 0.42) };
  return (
    <div className={`avatar-wrap ${className}`} style={{ width: size, height: size }}>
      <div className="avatar" style={style} title={name}>
        {user && user.avatar ? (
          <img src={mediaUrl(user.avatar)} alt="" />
        ) : (
          <span>{initials(name)}</span>
        )}
      </div>
      {status ? <span className={`status-dot status-${status}`} style={{ width: Math.max(10, Math.round(size / 3.2)), height: Math.max(10, Math.round(size / 3.2)) }} /> : null}
    </div>
  );
}
