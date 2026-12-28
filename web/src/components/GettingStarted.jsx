import React, { useEffect, useState } from 'react';
import { storageGet, storageSet } from '../lib/storage.js';
import { CheckIcon, CloseIcon } from '../icons.jsx';

const STEPS = [
  { id: 'server', label: 'Create or join a server' },
  { id: 'profile', label: 'Set your display name and avatar', hint: 'User Settings → My Account' },
  { id: 'message', label: 'Send your first message', hint: 'Type below and press Enter' },
  { id: 'voice', label: 'Join a voice channel', hint: 'Click a voice channel in the sidebar' },
];

/** Lightweight "Get started" checklist shown in empty server channels. */
export default function GettingStarted({ hasServer = true, onDismiss }) {
  const [done, setDone] = useState(() => {
    try {
      return JSON.parse(storageGet('onboarding_steps') || '{}') || {};
    } catch {
      return {};
    }
  });
  const [visible, setVisible] = useState(() => storageGet('onboarding_done') !== '1');

  useEffect(() => {
    if (hasServer && !done.server) {
      const next = { ...done, server: true };
      setDone(next);
      storageSet('onboarding_steps', JSON.stringify(next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasServer]);

  if (!visible) return null;

  function toggle(id) {
    const next = { ...done, [id]: !done[id] };
    setDone(next);
    storageSet('onboarding_steps', JSON.stringify(next));
  }

  function dismiss() {
    setVisible(false);
    storageSet('onboarding_done', '1');
    onDismiss?.();
  }

  const completed = STEPS.filter((s) => done[s.id]).length;

  return (
    <div className="getting-started" data-testid="getting-started">
      <div className="getting-started-head">
        <strong>Get started</strong>
        <span className="getting-started-count">
          {completed}/{STEPS.length}
        </span>
        <button type="button" className="icon-btn" aria-label="Dismiss get started" onClick={dismiss}>
          <CloseIcon size={16} />
        </button>
      </div>
      <ul className="getting-started-list">
        {STEPS.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              className={`getting-started-step ${done[s.id] ? 'done' : ''}`}
              onClick={() => toggle(s.id)}
            >
              <span className="getting-started-check">{done[s.id] ? <CheckIcon size={13} /> : null}</span>
              <span className="getting-started-label">
                {s.label}
                {s.hint ? <small>{s.hint}</small> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
