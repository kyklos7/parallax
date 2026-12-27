import React, { useEffect, useState } from 'react';
import Avatar from '../Avatar.jsx';
import {
  BellIcon,
  ChevronIcon,
  CloseIcon,
  CopyIcon,
  GearIcon,
  HashIcon,
  MembersIcon,
  ParallaxMark,
} from '../icons.jsx';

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

export function MobileTopBar({ title, subtitle, onMenu, onBack, right, showMenu = true }) {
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
      <div className="mobile-topbar-titles">
        <span className="mobile-topbar-title">{title}</span>
        {subtitle ? <span className="mobile-topbar-sub">{subtitle}</span> : null}
      </div>
      <div className="mobile-topbar-right">{right}</div>
    </header>
  );
}

export function MobileTabBar({ tab, onChange, unread = 0, mentions = 0 }) {
  const items = [
    { id: 'messages', label: 'Messages', icon: <HashIcon size={23} />, badge: unread },
    { id: 'notifications', label: 'Notifications', icon: <BellIcon size={23} />, badge: mentions },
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

export function MobileYouPanel({ user, onStatus, onSettings, onLogout, onLogoutAll, onCopyId }) {
  const [openStatus, setOpenStatus] = useState(false);
  const name = user.displayName || user.username;
  return (
    <div className="mobile-you" data-testid="mobile-you">
      <div className="mobile-you-hero">
        <Avatar user={user} size={88} status="online" />
        <h2>{name}</h2>
        <p className="mobile-you-handle">@{user.username}</p>
        {user.customStatus && (user.customStatus.text || user.customStatus.emoji) ? (
          <p className="mobile-you-status">
            {user.customStatus.emoji ? `${user.customStatus.emoji} ` : ''}
            {user.customStatus.text || ''}
          </p>
        ) : null}
        {user.bio ? <p className="mobile-you-bio">{user.bio}</p> : null}
      </div>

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
          <span>Edit Profile &amp; Settings</span>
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

