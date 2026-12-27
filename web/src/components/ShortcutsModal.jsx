import React, { useEffect } from 'react';
import { CloseIcon, KeyboardIcon } from '../icons.jsx';

export const SHORTCUTS = [
  { keys: ['Ctrl', 'K'], label: 'Quick switcher — jump to any channel' },
  { keys: ['Ctrl', '/'], label: 'Open this keyboard shortcuts sheet' },
  { keys: ['Enter'], label: 'Send message' },
  { keys: ['Shift', 'Enter'], label: 'New line in message' },
  { keys: ['Ctrl', 'B'], label: 'Bold selected text' },
  { keys: ['Ctrl', 'I'], label: 'Italicize selected text' },
  { keys: ['Ctrl', 'U'], label: 'Underline selected text' },
  { keys: ['↑', '↓'], label: 'Navigate menus, emoji suggestions and quick switcher' },
  { keys: ['Tab'], label: 'Accept the highlighted emoji suggestion' },
  { keys: ['Esc'], label: 'Close modals, menus and popouts' },
  { keys: ['Right-click'], label: 'Open a context menu on messages, channels, users or servers' },
];

export default function ShortcutsModal({ onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal shortcuts-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">
          <KeyboardIcon size={22} /> Keyboard shortcuts
        </h2>
        <div className="shortcut-list">
          {SHORTCUTS.map((s) => (
            <div className="shortcut-row" key={s.label}>
              <span className="shortcut-keys">
                {s.keys.map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
              <span className="shortcut-label">{s.label}</span>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn btn-primary" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
