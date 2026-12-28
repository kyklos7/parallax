import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Generic Discord-style context menu.
 * items: [{ label, icon?, hint?, onClick, danger?, disabled? } | { divider: true }]
 */
export default function ContextMenu({ x, y, items, onClose, header = null }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });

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

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  const visible = items.filter(Boolean);
  if (!visible.length) return null;

  return (
    <div className="context-menu" ref={ref} role="menu" style={{ left: pos.left, top: pos.top }}>
      {header ? <div className="context-menu-header">{header}</div> : null}
      {visible.map((item, i) => {
        if (item.divider) return <div className="context-menu-divider" key={`d${i}`} />;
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
        return (
          <button
            key={item.label || i}
            role="menuitem"
            className={`context-menu-item ${item.danger ? 'danger' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              onClose?.();
              item.onClick?.();
            }}
          >
            {item.icon ? <span className="context-menu-icon">{item.icon}</span> : null}
            <span className="context-menu-label">{item.label}</span>
            {item.hint ? <span className="context-menu-hint">{item.hint}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
