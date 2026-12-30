import React, { useEffect, useState } from 'react';
import Avatar from '../Avatar.jsx';
import {
  ChevronIcon,
  CloseIcon,
  CopyIcon,
  EditIcon,
  GearIcon,
  HashIcon,
  MembersIcon,
  ParallaxMark,
} from '../icons.jsx';
import { mediaUrl } from '../api.js';

const MOBILE_QUERY = '(max-width: 767px)';

export function useIsMobile() {
  const [mobile, setMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches
  );
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setMobile(mq.matches);
    onChange();
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else mq.removeListener(onChange);
    };
  }, []);
  return mobile;
}

/**
 * Keeps the mobile shell sized to the visual viewport so the composer stays
 * above the on-screen keyboard. Returns whether the keyboard appears open.
 */
export function useVisualViewport(mobile) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    const apply = () => {
      if (!mobile) {
        root.style.removeProperty('--app-height');
        root.style.removeProperty('--app-top');
        setKeyboardOpen(false);
        return;
      }
      const height = vv ? Math.round(vv.height) : window.innerHeight;
      const top = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
      root.style.setProperty('--app-height', `${height}px`);
      root.style.setProperty('--app-top', `${top}px`);
      const open = !!vv && window.innerHeight - vv.height > 150;
      setKeyboardOpen(open);
    };
    apply();
    vv?.addEventListener('resize', apply);
    vv?.addEventListener('scroll', apply);
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', apply);
    return () => {
      vv?.removeEventListener('resize', apply);
      vv?.removeEventListener('scroll', apply);
      window.removeEventListener('resize', apply);
      window.removeEventListener('orientationchange', apply);
      root.style.removeProperty('--app-height');
      root.style.removeProperty('--app-top');
    };
  }, [mobile]);
  return keyboardOpen;
}

export function MobileTopBar({ title, subtitle, onMenu, onBack, right, showMenu = true, avatar = null }) {
  return (
    <header className="mobile-topbar" data-testid="mobile-topbar">
      {onBack ? (
        <button type="button" className="mobile-topbar-btn" aria-label="Back" onClick={onBack}>
          <ChevronIcon size={22} className="mobile-back-chevron" />
        </button>
      ) : showMenu ? (
        <button type="button" className="mobile-topbar-btn" aria-label="Open navigation" onClick={onMenu}>
          <span className="mobile-hamburger" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </button>
      ) : (
        <span className="mobile-topbar-spacer" />
      )}
      {avatar ? <span className="mobile-topbar-avatar">{avatar}</span> : null}
      <div className="mobile-topbar-titles">
        <span className="mobile-topbar-title">{title}</span>
        {subtitle ? <span className="mobile-topbar-sub">{subtitle}</span> : null}
      </div>
      <div className="mobile-topbar-right">{right}</div>
    </header>
  );
}

export function MobileTabBar({ tab, onChange, unread = 0 }) {
  const items = [
    { id: 'messages', label: 'Messages', icon: <HashIcon size={23} />, badge: unread },
    { id: 'friends', label: 'Friends', icon: <MembersIcon size={23} /> },
    { id: 'you', label: 'You', icon: null },
  ];
  return (
    <nav className="mobile-nav" aria-label="Mobile navigation" data-testid="mobile-nav">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`mobile-nav-item ${tab === item.id ? 'active' : ''}`}
          data-tab={item.id}
          aria-label={item.label}
          aria-current={tab === item.id ? 'page' : undefined}
          onClick={() => onChange(item.id)}
        >
          <span className="mobile-nav-icon">
            {item.icon || <ParallaxMark size={24} />}
            {item.badge ? (
              <span className="mobile-nav-badge" aria-label={`${item.badge} unread`}>
                {item.badge > 99 ? '99+' : item.badge}
              </span>
            ) : null}
          </span>
          <span className="mobile-nav-label">{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

const STATUS_OPTIONS = [
  { id: 'online', label: 'Online' },
  { id: 'idle', label: 'Idle' },
  { id: 'dnd', label: 'Do Not Disturb' },
  { id: 'invisible', label: 'Invisible' },
];

export function MobileYouPanel({ user, onStatus, onSettings, onEditProfile, onLogout, onLogoutAll, onCopyId }) {
  const [openStatus, setOpenStatus] = useState(false);
  const name = user.displayName || user.username;
  const banner = user.banner ? mediaUrl(user.banner) : null;
  const accent = user.accentColor || '#5865f2';
  const custom = user.customStatus && (user.customStatus.text || user.customStatus.emoji) ? user.customStatus : null;
  const badges = Array.isArray(user.badges) ? user.badges : [];
  return (
    <div className="mobile-you" data-testid="mobile-you">
      <div className="mobile-you-header">
        <div
          className="mobile-you-banner"
          style={banner ? { backgroundImage: `url(${banner})` } : { background: `linear-gradient(135deg, ${accent}, #5865f2)` }}
        />
        <div className="mobile-you-avatar-row">
          <div className="mobile-you-avatar">
            <Avatar user={user} size={88} status={user.presence || 'online'} />
          </div>
          {custom ? (
            <span className="mobile-you-custom">
              {custom.emoji ? <span>{custom.emoji}</span> : null}
              {custom.text ? <span>{custom.text}</span> : null}
            </span>
          ) : null}
        </div>
        <div className="mobile-you-ident">
          <h2>{name}</h2>
          <div className="mobile-you-tags">
            <span className="mobile-you-handle">@{user.username}</span>
            {user.pronouns ? <span className="mobile-you-pronouns">{user.pronouns}</span> : null}
          </div>
        </div>
        <button type="button" className="mobile-you-edit" onClick={onEditProfile || onSettings}>
          <EditIcon size={16} />
          <span>Edit Profile</span>
        </button>
      </div>

      {badges.length ? (
        <div className="mobile-you-badges">
          {badges.slice(0, 6).map((b, i) => (
            <span key={b.id || b.name || i} className="mobile-badge-chip">
              {b.name}
            </span>
          ))}
        </div>
      ) : null}

      {user.bio ? <p className="mobile-you-bio">{user.bio}</p> : null}

      <div className="mobile-you-section">
        <button
          type="button"
          className="mobile-you-row"
          onClick={() => setOpenStatus((v) => !v)}
          aria-expanded={openStatus}
        >
          <span>Status</span>
          <span className="mobile-you-row-value">
            {STATUS_OPTIONS.find((s) => s.id === (user.presence || 'online'))?.label || 'Online'}
            <ChevronIcon size={16} />
          </span>
        </button>
        {openStatus ? (
          <div className="mobile-you-statuses">
            {STATUS_OPTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className="mobile-status-btn"
                onClick={() => {
                  setOpenStatus(false);
                  onStatus?.(s.id);
                }}
              >
                <span className={`status-menu-dot status-${s.id === 'invisible' ? 'offline' : s.id}`} />
                {s.label}
              </button>
            ))}
          </div>
        ) : null}
        <button type="button" className="mobile-you-row" onClick={onSettings}>
          <span>Settings</span>
          <GearIcon size={18} />
        </button>
        <button type="button" className="mobile-you-row" onClick={() => onCopyId?.(user.id)}>
          <span>Copy User ID</span>
          <CopyIcon size={18} />
        </button>
      </div>

      <div className="mobile-you-section">
        <button type="button" className="mobile-you-row danger" onClick={onLogoutAll}>
          <span>Log Out All Devices</span>
          <CloseIcon size={18} />
        </button>
        <button type="button" className="mobile-you-row danger" onClick={onLogout}>
          <span>Log Out</span>
          <CloseIcon size={18} />
        </button>
      </div>
      <p className="mobile-you-version">Parallax · Different angles. Same room.</p>
    </div>
  );
}

