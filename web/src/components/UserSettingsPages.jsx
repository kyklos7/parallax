import React, { useEffect, useState } from 'react';
import { confirmEmailVerification, requestEmailVerification } from '../api.js';
import { updateProfile, deleteAccount } from '../api.js';

function Toggle({ label, hint, hintExtra, checked, onChange, testId }) {
  return (
    <label className="settings-toggle-row app-toggle-row" data-testid={testId}>
      <span className="settings-toggle-copy">
        <span className="settings-row-label">{label}</span>
        {hint ? (
          <span className="settings-row-hint">
            {hint}
            {hintExtra ? <> {hintExtra}</> : null}
          </span>
        ) : null}
      </span>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="settings-switch">
        <span />
      </span>
    </label>
  );
}

function Subnav({ tabs, active, onSelect, label }) {
  return (
    <div className="app-subnav" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          className={`app-subnav-item ${active === t.id ? 'active' : ''}`}
          data-testid={`subnav-${t.id}`}
          onClick={() => onSelect(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Account page (Account Info / Password & Security / Account Status / Family Center)
// ---------------------------------------------------------------------------

export function AccountInfoRows({ user, onChangeField, toast, onRefreshUser }) {
  const [revealed, setRevealed] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyInfo, setVerifyInfo] = useState(null);
  const [verifyToken, setVerifyToken] = useState('');
  const [verifyOpen, setVerifyOpen] = useState(false);

  async function sendVerify() {
    if (verifyBusy) return;
    setVerifyBusy(true);
    setVerifyOpen(true);
    try {
      const res = await requestEmailVerification();
      setVerifyInfo(res || {});
      setVerifyToken('');
      toast?.('Verification email sent', 'success');
      await onRefreshUser?.();
    } catch (err) {
      toast?.(err.message || 'Could not start email verification', 'error');
    } finally {
      setVerifyBusy(false);
    }
  }

  async function confirmVerify() {
    if (!verifyToken.trim() || verifyBusy) return;
    setVerifyBusy(true);
    try {
      await confirmEmailVerification(verifyToken.trim());
      setVerifyInfo(null);
      setVerifyToken('');
      setVerifyOpen(false);
      await onRefreshUser?.();
      toast?.('Email verified', 'success');
    } catch (err) {
      toast?.(err.message || 'That verification token is invalid or expired', 'error');
    } finally {
      setVerifyBusy(false);
    }
  }

  return (
    <div className="us-account-info">
      <h3 className="app-h1">Account Info</h3>
      <div className="us-info-row">
        <span className="us-info-label">Username</span>
        <span className="us-info-value">{user.username}</span>
        <button type="button" className="btn btn-secondary btn-small">
          Edit
        </button>
      </div>
      <div className="us-info-row us-email-row">
        <span className="us-info-label">Email</span>
        <span className="us-info-value">
          <span className="us-email-value" data-testid="account-email-value">
            {user.email
              ? revealed
                ? user.email
                : `••••••••${String(user.email).slice(-10)}`
              : 'No email set'}
          </span>
          {user.email ? (
            <button
              type="button"
              className="link-btn us-reveal"
              aria-expanded={revealed}
              aria-label={revealed ? 'Hide email address' : 'Reveal email address'}
              onClick={() => setRevealed((v) => !v)}
            >
              {revealed ? 'Hide' : 'Reveal'}
            </button>
          ) : null}
          {user.email ? (
            <span className="us-email-state">{user.emailVerified ? 'Verified' : 'Not verified'}</span>
          ) : null}
          {user.email && !user.emailVerified ? (
            <button
              type="button"
              className="btn btn-secondary btn-small us-verify-email"
              disabled={verifyBusy}
              onClick={sendVerify}
            >
              {verifyBusy ? 'Working…' : 'Verify email'}
            </button>
          ) : null}
        </span>
      </div>
      {user.email && !user.emailVerified && verifyOpen ? (
        <div className="sec-email-verify us-email-verify">
          <p className="settings-muted">
            {verifyInfo?.delivery === 'sent'
              ? 'Check your inbox for the verification link, or paste the token here.'
              : 'Email delivery is logged on this server only right now. Check the link in the log, or paste the token here.'}
          </p>
          <div className="us-info-row">
            <input
              aria-label="Email verification token"
              placeholder="Verification token"
              value={verifyToken}
              onChange={(e) => setVerifyToken(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={verifyBusy || !verifyToken.trim()}
              onClick={confirmVerify}
            >
              Verify Email
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function DeleteAccountRows({ toast, onLogout }) {
  async function remove() {
    if (!window.confirm('Permanently close your account? This cannot be undone.')) return;
    const pw = window.prompt('Enter your password to permanently close your account');
    if (!pw) return;
    try {
      await deleteAccount(pw);
      if (toast) toast('Account closed', 'success');
      onLogout?.();
    } catch (err) {
      if (toast) toast(err.message || 'Could not close your account', 'error');
      else window.alert(err.message || 'Could not close your account');
    }
  }
  return (
    <div className="us-danger-row">
      <span className="us-status-copy">
        <span className="us-status-title">Close your account</span>
        <span className="us-status-sub">Permanently close your account.</span>
      </span>
      <button type="button" className="btn btn-danger" onClick={remove}>
        Delete Account
      </button>
    </div>
  );
}

export function AccountPage({ user, toast, children, onLogout, onRefreshUser }) {
  const [tab, setTab] = useState('account-info');
  const TABS = [
    { id: 'account-info', label: 'Account Info' },
    { id: 'security', label: 'Password & Security' },
  ];
  return (
    <div className="appearance-settings">
      <Subnav tabs={TABS} active={tab} onSelect={setTab} label="Account sections" />
      {tab === 'account-info' ? (
        <div className="settings-section">
          <AccountInfoRows user={user} toast={toast} onRefreshUser={onRefreshUser} />
          <div className="settings-subhead">Password &amp; Security</div>
          {children}
          <div className="settings-subhead">Delete Account</div>
          <DeleteAccountRows toast={toast} onLogout={onLogout} />
        </div>
      ) : null}
      {tab === 'security' ? (
        <div className="settings-section">
          <h3 className="app-h1">Password &amp; Security</h3>
          {children}
        </div>
      ) : null}
    </div>
  );
}
