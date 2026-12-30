import React, { useEffect, useRef, useState } from 'react';
import { acceptRules, mediaUrl } from '../api.js';
import { Spinner } from '../icons.jsx';

export default function RulesGate({ guild, rules, onAccepted, toast }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scrolledToBottom, setScrolledToBottom] = useState(false);
  const [needsScroll, setNeedsScroll] = useState(false);
  const listRef = useRef(null);
  const items = Array.isArray(rules?.items) ? rules.items : [];

  // Force reading: the accept button stays disabled until the rule list has
  // been scrolled to the bottom — unless the rules fit without scrolling.
  useEffect(() => {
    const el = listRef.current;
    if (!el) {
      setScrolledToBottom(true);
      setNeedsScroll(false);
      return;
    }
    const check = () => {
      const overflow = el.scrollHeight > el.clientHeight + 4;
      setNeedsScroll(overflow);
      if (!overflow) setScrolledToBottom(true);
      else setScrolledToBottom(el.scrollTop + el.clientHeight >= el.scrollHeight - 8);
    };
    check();
    el.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      el.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [items.length, rules?.enabled]);

  // Re-arm if the rules change while the gate is open.
  useEffect(() => {
    const el = listRef.current;
    setScrolledToBottom(!el || el.scrollHeight <= el.clientHeight + 4);
    setNeedsScroll(!!el && el.scrollHeight > el.clientHeight + 4);
  }, [items.join('\n')]);

  async function accept() {
    if (busy || (rules?.enabled && needsScroll && !scrolledToBottom)) return;
    setBusy(true);
    setError('');
    try {
      if (rules?.enabled) await acceptRules(guild.id);
      onAccepted?.();
    } catch (err) {
      setError(err.message || 'Could not save that — try again.');
    } finally {
      setBusy(false);
    }
  }

  const acceptDisabled = busy || (rules?.enabled && needsScroll && !scrolledToBottom);

  return (
    <div className="modal-overlay rules-gate-overlay" data-testid="rules-gate">
      <div className="modal rules-gate" role="dialog" aria-modal="true" aria-label={`Welcome to ${guild.name}`}>
        <div className="rules-gate-head">
          <div className="rules-gate-icon">
            {guild.icon ? <img src={mediaUrl(guild.icon)} alt="" /> : (guild.name || '?').slice(0, 2).toUpperCase()}
          </div>
          <div>
            <div className="rules-gate-kicker">Welcome to</div>
            <h2 className="modal-title">{guild.name}</h2>
          </div>
        </div>
        {items.length ? (
          <>
            <div className="settings-subhead">Server Rules</div>
            <div
              className="rules-gate-scroll"
              data-testid="rules-scroll"
              ref={listRef}
              tabIndex={0}
              aria-label="Server rules — scroll to read all"
            >
              <ol className="rules-gate-list">
                {items.map((r, i) => (
                  <li key={i}>{typeof r === 'string' ? r : r.text || r.title || ''}</li>
                ))}
              </ol>
            </div>
          </>
        ) : null}
        {error ? <div className="auth-error">{error}</div> : null}
        <div className="modal-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={acceptDisabled}
            onClick={accept}
            data-testid="rules-accept"
            aria-disabled={acceptDisabled ? 'true' : 'false'}
          >
            {busy ? <Spinner size={16} /> : null} {rules?.enabled ? 'Agree & Continue' : 'Continue'}
          </button>
        </div>
        {rules?.enabled ? (
          <p className="rules-gate-note" data-testid="rules-scroll-hint">
            {needsScroll && !scrolledToBottom
              ? 'Scroll to read all the rules'
              : 'You can read the rules again in Server Settings. You need to accept them before posting.'}
          </p>
        ) : null}
      </div>
    </div>
  );
}
