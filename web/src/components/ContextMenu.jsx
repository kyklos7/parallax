import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Generic Discord-style context menu with keyboard navigation.
 * items: [{ label, icon?, hint?, onClick, danger?, disabled? } | { divider: true }]
 */
export default function ContextMenu({ x, y, items, onClose, header = null }) {
  const ref = useRef(null);
  const subRef = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [openSub, setOpenSub] = useState(null);
  const [subFlip, setSubFlip] = useState({ left: false, up: false });

  useLayoutEffect(() => {
    if (openSub == null || !subRef.current) {
      setSubFlip({ left: false, up: false });
      return;
    }
    const r = subRef.current.getBoundingClientRect();
    const pad = 8;
    const left = r.right > window.innerWidth - pad;
    const up = r.bottom > window.innerHeight - pad;
    if (left || up) setSubFlip({ left, up });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSub]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    let left = x;
    let top = y;
    if (left + rect.width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - rect.width - pad);
    if (top + rect.height > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - rect.height - pad);
    setPos({ left, top });
  }, [x, y]);

  // Focus the first enabled item so the menu is immediately keyboard-operable.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = el.querySelector('.context-menu-item:not(:disabled)');
    if (first) {
      try {
        first.focus({ preventScroll: true });
      } catch {
        first.focus();
      }
    }
  }, []);

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (openSub != null) {
          setOpenSub(null);
          return;
        }
        onClose?.();
        return;
      }
      if (!ref.current) return;
      const active = document.activeElement;
      const subWrap = active && active.closest ? active.closest('.context-menu-sub-wrap') : null;
      if (e.key === 'ArrowRight' && subWrap && subWrap.parentElement === ref.current) {
        const idx = Number(subWrap.dataset.subIndex);
        if (Number.isInteger(idx) && !Number.isNaN(idx)) {
          e.preventDefault();
          setOpenSub(idx);
          requestAnimationFrame(() => {
            const el = subRef.current;
            const first = el && el.querySelector('.context-menu-item:not(:disabled)');
            if (first) {
              try {
                first.focus({ preventScroll: true });
              } catch {
                first.focus();
              }
            }
          });
        }
        return;
      }
      if (e.key === 'ArrowLeft' && subWrap && subWrap.parentElement !== ref.current) {
        e.preventDefault();
        const parentWrap = subWrap.parentElement.closest('.context-menu-sub-wrap');
        setOpenSub(null);
        if (parentWrap) {
          const btn = parentWrap.querySelector(':scope > .context-menu-item');
          if (btn) btn.focus();
        }
        return;
      }
      const nodes = Array.from(ref.current.querySelectorAll('.context-menu-item:not(:disabled)'));
      if (!nodes.length) return;
      const idx = nodes.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        nodes[(idx + 1 + nodes.length) % nodes.length].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        nodes[(idx - 1 + nodes.length) % nodes.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        nodes[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        nodes[nodes.length - 1].focus();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const dir = e.shiftKey ? -1 : 1;
        nodes[(idx + dir + nodes.length) % nodes.length].focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose, openSub]);

  const visible = items.filter(Boolean);
  if (!visible.length) return null;

  const renderSubItem = (item, key) => {
    if (item.divider) return <div className="context-menu-divider" key={key} />;
    if (item.kind === 'radio') {
      return (
        <button
          key={key}
          type="button"
          role="menuitemradio"
          aria-checked={!!item.checked}
          className={`context-menu-item context-menu-radio-item ${item.checked ? 'is-checked' : ''}`}
          disabled={item.disabled}
          onClick={() => {
            if (item.disabled) return;
            item.onClick?.();
            if (!item.keepOpen) onClose?.();
          }}
        >
          <span className="context-menu-label">
            <span className="context-menu-radio-label">{item.label}</span>
            {item.subtext ? <span className="context-menu-radio-sub">{item.subtext}</span> : null}
          </span>
          <span className={`context-menu-radio-dot ${item.checked ? 'on' : ''}`} aria-hidden="true" />
        </button>
      );
    }
    if (item.kind === 'quickreact') {
      return (
        <div className="context-menu-quickreact" key={key} role="group" aria-label="Quick reactions">
          {item.emojis.map((em) => (
            <button
              key={em}
              type="button"
              className="context-menu-quickreact-btn"
              aria-label={`React with ${em}`}
              title={`React with ${em}`}
              onClick={() => {
                onClose?.();
                item.onPick?.(em);
              }}
            >
              {em}
            </button>
          ))}
        </div>
      );
    }
    return (
      <button
        key={key}
        role="menuitem"
        className={`context-menu-item ${item.danger ? 'danger' : ''} ${item.subtext ? 'has-subtext' : ''}`}
        disabled={item.disabled}
        onClick={() => {
          if (item.disabled) return;
          onClose?.();
          item.onClick?.();
        }}
      >
        {item.icon ? <span className="context-menu-icon">{item.icon}</span> : null}
        <span className="context-menu-label">
          <span>{item.label}</span>
          {item.subtext ? <span className="context-menu-subtext">{item.subtext}</span> : null}
        </span>
        {item.checked ? <span className="context-menu-checkbox on" aria-hidden="true">✓</span> : null}
        {item.hint ? <span className="context-menu-hint">{item.hint}</span> : null}
      </button>
    );
  };

  return (
    <div className="context-menu" ref={ref} role="menu" style={{ left: pos.left, top: pos.top }}>
      {header ? <div className="context-menu-header">{header}</div> : null}
      {visible.map((item, i) => {
        if (item.divider) return <div className="context-menu-divider" key={`d${i}`} />;
        if (item.kind === 'quickreact') {
          return (
            <div className="context-menu-quickreact" key={`q${i}`} role="group" aria-label="Quick reactions">
              {item.emojis.map((em) => (
                <button
                  key={em}
                  type="button"
                  className="context-menu-quickreact-btn"
                  aria-label={`React with ${em}`}
                  title={`React with ${em}`}
                  onClick={() => {
                    onClose?.();
                    item.onPick?.(em);
                  }}
                >
                  {em}
                </button>
              ))}
            </div>
          );
        }
        if (item.kind === 'volume') {
          return (
            <div className="context-menu-volume" key={`v${i}`} onMouseDown={(e) => e.stopPropagation()}>
              <div className="context-menu-volume-head">
                <span>{item.label}</span>
                <span className="context-menu-volume-value">{Math.round(item.value ?? 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="200"
                step="5"
                value={item.value ?? 100}
                aria-label={item.label}
                onChange={(e) => item.onChange && item.onChange(Number(e.target.value))}
              />
            </div>
          );
        }
        if (Array.isArray(item.children)) {
          const open = openSub === i;
          return (
            <div
              className="context-menu-sub-wrap"
              data-sub-index={i}
              key={item.label || i}
              onMouseEnter={() => setOpenSub(i)}
              onMouseLeave={() => setOpenSub((v) => (v === i ? null : v))}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={open}
                className={`context-menu-item ${item.hint && !item.checked ? 'has-subtext' : ''}`}
                disabled={item.disabled || !item.children.length}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenSub(open ? null : i);
                }}
              >
                {item.icon ? <span className="context-menu-icon">{item.icon}</span> : null}
                <span className="context-menu-label">
                  <span>{item.label}</span>
                  {item.hint ? <span className="context-menu-subtext">{item.hint}</span> : null}
                </span>
                <span className="context-menu-hint">›</span>
              </button>
              {open && item.children.length ? (
                <div
                  className={`context-menu-submenu-panel${subFlip.left ? ' flip-left' : ''}${subFlip.up ? ' flip-up' : ''}`}
                >
                  <div
                    ref={subRef}
                    className={`context-menu context-submenu${subFlip.left ? ' flip-left' : ''}${subFlip.up ? ' flip-up' : ''}`}
                    role="menu"
                  >
                    {item.children.map((child, j) => renderSubItem(child, `${item.label}-${j}`))}
                  </div>
                </div>
              ) : null}
            </div>
          );
        }
        return (
          <button
            type="button"
            key={item.label || i}
            role={item.checkbox ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={item.checkbox ? !!item.checked : undefined}
            className={`context-menu-item ${item.danger ? 'danger' : ''} ${item.checkbox ? 'context-menu-check-item' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              if (item.keepOpen) {
                item.onClick?.();
                return;
              }
              onClose?.();
              item.onClick?.();
            }}
          >
            {item.icon ? <span className="context-menu-icon">{item.icon}</span> : null}
            <span className="context-menu-label">{item.label}</span>
            {item.checkbox ? (
              <span className={`context-menu-checkbox ${item.checked ? 'on' : ''}`} aria-hidden="true">
                {item.checked ? '✓' : ''}
              </span>
            ) : null}
            {item.hint ? <span className="context-menu-hint">{item.hint}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
