import React, { useState } from 'react';
import { acceptRules, mediaUrl } from '../api.js';
import { Spinner } from '../icons.jsx';

export default function RulesGate({ guild, welcome, rules, onAccepted, toast }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const items = Array.isArray(rules?.items) ? rules.items : [];
  const welcomeChannels = Array.isArray(welcome?.channels) ? welcome.channels : [];
  const channelName = (id) => {
    const c = (guild.channels || []).find((x) => x.id === id || (x.channelId && x.channelId === id));
    return c ? c.name : null;
  };

  async function accept() {
    if (busy) return;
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
        {welcome?.description ? <p className="rules-gate-welcome">{welcome.description}</p> : null}
        {welcomeChannels.length ? (
          <div className="rules-gate-channels">
            <div className="settings-subhead">Start here</div>
            {welcomeChannels.map((wc) => {
              const id = typeof wc === 'string' ? wc : wc.channelId || wc.id;
              const name = channelName(id);
              return (
                <span key={id} className="rules-gate-channel">
                  # {name || 'channel'}
                </span>
              );
            })}
          </div>
        ) : null}
        {items.length ? (
          <>
            <div className="settings-subhead">Server Rules</div>
            <ol className="rules-gate-list">
              {items.map((r, i) => (
                <li key={i}>{typeof r === 'string' ? r : r.text || r.title || ''}</li>
              ))}
            </ol>
          </>
        ) : null}
        {error ? <div className="auth-error">{error}</div> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={accept} data-testid="rules-accept">
            {busy ? <Spinner size={16} /> : null} {rules?.enabled ? 'Agree & Continue' : 'Continue'}
          </button>
        </div>
        {rules?.enabled ? (
          <p className="rules-gate-note">
            You can read the rules again in Server Settings. You need to accept them before posting.
          </p>
        ) : null}
      </div>
    </div>
  );
}
