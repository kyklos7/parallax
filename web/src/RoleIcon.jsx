import React from 'react';
import { mediaUrl } from './api.js';

// Role.icon is either an uploaded image URL (/uploads/...) or an emoji / short string.
export function roleIconKind(icon) {
  if (typeof icon !== 'string') return null;
  const v = icon.trim();
  if (!v) return null;
  if (/^\/uploads\//i.test(v)) return 'image';
  return 'emoji';
}

export default function RoleIcon({ role, icon, size = 16, className = '' }) {
  const raw = icon !== undefined ? icon : role && role.icon;
  const kind = roleIconKind(raw);
  if (!kind) return null;
  if (kind === 'image') {
    return (
      <img
        className={`role-icon role-icon-img ${className}`.trim()}
        style={{ width: size, height: size }}
        src={mediaUrl(raw)}
        alt=""
        aria-hidden="true"
      />
    );
  }
  return (
    <span
      className={`role-icon role-icon-emoji ${className}`.trim()}
      style={{ fontSize: Math.round(size * 0.92), lineHeight: `${size}px`, height: size }}
      aria-hidden="true"
    >
      {raw}
    </span>
  );
}
