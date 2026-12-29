import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { AppsGlyphIcon, CheckIcon, CopyIcon, PasskeyIcon, QrGlyph, SearchIcon } from '../icons.jsx';
import {
  acceptMessageRequest,
  addAuthorizedApp,
  addConnection,
  changePassword,
  confirmEmailVerification,
  createQrLogin,
  deleteAccount,
  deleteConnection,
  deletePasskey,
  disable2fa,
  disableAccount,
  enable2fa,
  exportAccount,
  fetch2fa,
  fetchAuthorizedApps,
  fetchBlocks,
  fetchConnections,
  fetchMessageRequests,
  fetchPasskeys,
  fetchSessions,
  googleLinkStart,
  googleStatus as googleStatusApi,
  googleUnlink as googleUnlinkApi,
  ignoreMessageRequest,
  patchConnection,
  passkeyRegistrationOptions,
  pollQrLogin,
  regenerateBackupCodes,
  registerPasskey,
  requestEmailVerification,
  revokeAuthorizedApp,
  revokeAllAuthorizedApps,
  revokeOtherSessions,
  revokeSession,
  setup2fa,
  unblockUser,
  updateProfile,
} from '../api.js';
import { mediaUrl } from '../api.js';
import { CONNECTION_TYPES } from '../lib/constants.js';
import { BrandGlyph, brandGlyph } from '../lib/brandGlyphs.jsx';
import { storageGet, storageSet } from '../lib/storage.js';

function b64urlToBuf(str) {
  if (str && typeof str === 'object') {
    const bytes = str instanceof Uint8Array ? str : new Uint8Array(Object.values(str).map(Number));
    return bytes.buffer;
  }
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(pad);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

function bufToB64url(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function passkeyCredentialToJson(cred) {
  const r = cred.response;
  return {
    id: cred.id,
    rawId: bufToB64url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: bufToB64url(r.clientDataJSON),
      attestationObject: bufToB64url(r.attestationObject),
      transports: typeof r.getTransports === 'function' ? r.getTransports() : undefined,
    },
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
  };
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------------------------------------------------------------------------
// Security / Account
// ---------------------------------------------------------------------------

export function SecuritySection({ user, onLogout, onRefreshUser, toast }) {
  const [twofa, setTwofa] = useState(null);
  const [setup, setSetup] = useState(null);
  const [qrData, setQrData] = useState('');
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState(null);
  const [passkeys, setPasskeys] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [actionPassword, setActionPassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const [qr, setQr] = useState(null);
  const [qrImage, setQrImage] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailInfo, setEmailInfo] = useState(null);
  const [emailToken, setEmailToken] = useState('');
  const [qrStatus, setQrStatus] = useState('');
  const [googleStatus, setGoogleStatus] = useState(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [t, p, s] = await Promise.all([fetch2fa(), fetchPasskeys(), fetchSessions()]);
      setTwofa(t);
      setPasskeys(Array.isArray(p) ? p : []);
      setSessions(Array.isArray(s) ? s : []);
    } catch (err) {
      setError(err.message || 'Could not load account security');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!setup?.otpauthUrl) return;
    QRCode.toDataURL(setup.otpauthUrl, { width: 200, margin: 1 })
      .then(setQrData)
      .catch(() => setQrData(''));
  }, [setup]);

  useEffect(() => {
    if (!qr) return undefined;
    QRCode.toDataURL(qr.qrUrl, { width: 200, margin: 1 })
      .then(setQrImage)
      .catch(() => setQrImage(''));
    const timer = setInterval(async () => {
      try {
        const res = await pollQrLogin(qr.id, qr.code);
        setQrStatus(res.status);
        if (['expired', 'denied', 'consumed'].includes(res.status)) clearInterval(timer);
      } catch {
        /* ignore */
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [qr]);

  async function changePasswordNow(e) {
    e.preventDefault();
    setError('');
    if (pw.next !== pw.confirm) {
      setError('New passwords do not match');
      return;
    }
    setBusy('pw');
    try {
      await changePassword(pw.current, pw.next);
      setPw({ current: '', next: '', confirm: '' });
      toast?.('Password changed. Other sessions were signed out.', 'success');
      load();
    } catch (err) {
      setError(err.message || 'Could not change your password');
    } finally {
      setBusy('');
    }
  }

  async function start2fa() {
    setBusy('2fa');
    setError('');
    try {
      const s = await setup2fa();
      setSetup(s);
      setBackupCodes(null);
      setCode('');
    } catch (err) {
      setError(err.message || 'Could not start 2FA setup');
    } finally {
      setBusy('');
    }
  }

  async function enable2faNow(e) {
    e.preventDefault();
    setBusy('2fa');
    setError('');
    try {
      const res = await enable2fa(code.trim());
      setBackupCodes(res.backupCodes || []);
      setSetup(null);
      setCode('');
      await load();
      toast?.('Two-factor authentication enabled', 'success');
    } catch (err) {
      setError(err.message || 'Could not enable 2FA');
    } finally {
      setBusy('');
    }
  }

  async function disable2faNow() {
    setBusy('2fa');
    setError('');
    try {
      await disable2fa({ password: actionPassword });
      setActionPassword('');
      await load();
      toast?.('Two-factor authentication disabled', 'success');
    } catch (err) {
      setError(err.message || 'Could not disable 2FA');
    } finally {
      setBusy('');
    }
  }

  async function regenBackup() {
    setBusy('2fa');
    setError('');
    try {
      const res = await regenerateBackupCodes({ password: actionPassword });
      setBackupCodes(res.backupCodes || []);
      setActionPassword('');
      await load();
      toast?.('Backup codes regenerated', 'success');
    } catch (err) {
      setError(err.message || 'Could not regenerate backup codes');
    } finally {
      setBusy('');
    }
  }

  async function addPasskeyNow() {
    setBusy('pk');
    setError('');
    try {
      if (!window.PublicKeyCredential) throw new Error('This browser does not support passkeys');
      const options = await passkeyRegistrationOptions();
      const publicKey = {
        ...options,
        challenge: b64urlToBuf(options.challenge),
        user: { ...options.user, id: b64urlToBuf(options.user.id) },
        excludeCredentials: (options.excludeCredentials || []).map((c) => ({ ...c, id: b64urlToBuf(c.id) })),
      };
      delete publicKey.origin;
      delete publicKey.rpID;
      const cred = await navigator.credentials.create({ publicKey });
      await registerPasskey({
        challenge: options.challenge,
        response: passkeyCredentialToJson(cred),
        name: `Passkey ${passkeys.length + 1}`,
      });
      setPasskeys(await fetchPasskeys());
      toast?.('Passkey added', 'success');
    } catch (err) {
      setError(err.message || 'Could not add a passkey');
    } finally {
      setBusy('');
    }
  }

  async function removePasskey(id) {
    if (!window.confirm('Remove this passkey?')) return;
    try {
      await deletePasskey(id);
      setPasskeys(await fetchPasskeys());
      toast?.('Passkey removed', 'success');
    } catch (err) {
      setError(err.message || 'Could not remove the passkey');
    }
  }

  async function revokeOne(id) {
    try {
      await revokeSession(id);
      setSessions(await fetchSessions());
      toast?.('Session revoked', 'success');
    } catch (err) {
      setError(err.message || 'Could not revoke that session');
    }
  }

  async function revokeOthers() {
    try {
      await revokeOtherSessions();
      setSessions(await fetchSessions());
      toast?.('Other sessions revoked', 'success');
    } catch (err) {
      setError(err.message || 'Could not revoke sessions');
    }
  }

  async function sendEmailVerify() {
    setEmailBusy(true);
    setError('');
    try {
      const res = await requestEmailVerification();
      setEmailInfo(res || {});
      setEmailToken('');
      toast?.('Verification email sent', 'success');
      await onRefreshUser?.();
    } catch (err) {
      setError(err.message || 'Could not start email verification');
    } finally {
      setEmailBusy(false);
    }
  }

  async function confirmEmailNow() {
    if (!emailToken.trim()) return;
    setEmailBusy(true);
    setError('');
    try {
      await confirmEmailVerification(emailToken.trim());
      setEmailInfo(null);
      setEmailToken('');
      await onRefreshUser?.();
      toast?.('Email verified', 'success');
    } catch (err) {
      setError(err.message || 'That verification token is invalid or expired');
    } finally {
      setEmailBusy(false);
    }
  }

  async function loadGoogle() {
    try {
      const s = await googleStatusApi();
      setGoogleStatus(s || { configured: false, linked: false });
    } catch {
      setGoogleStatus({ configured: false, linked: false });
    }
  }

  useEffect(() => {
    loadGoogle();
  }, []);

  async function connectGoogle() {
    setGoogleBusy(true);
    setError('');
    try {
      const res = await googleLinkStart('/');
      if (res && res.url) window.location.href = res.url;
      else setError('Could not start Google linking.');
    } catch (err) {
      setError(err.message || 'Could not start Google linking.');
      setGoogleBusy(false);
    }
  }

  async function unlinkGoogle() {
    setGoogleBusy(true);
    setError('');
    try {
      await googleUnlinkApi();
      await loadGoogle();
      await onRefreshUser?.();
      toast?.('Google unlinked', 'success');
    } catch (err) {
      setError(err.message || 'Could not unlink Google.');
    } finally {
      setGoogleBusy(false);
    }
  }

  async function startQr() {
    setBusy('qr');
    setError('');
    try {
      const res = await createQrLogin();
      setQr(res);
      setQrStatus(res.status || 'pending');
    } catch (err) {
      setError(err.message || 'Could not create a QR login code');
    } finally {
      setBusy('');
    }
  }

  async function exportData() {
    setBusy('export');
    setError('');
    try {
      const data = await exportAccount();
      downloadJson('parallax-export.json', data);
      toast?.('Export downloaded', 'success');
    } catch (err) {
      setError(err.message || 'Could not export your data');
    } finally {
      setBusy('');
    }
  }

  async function disableNow() {
    if (!actionPassword) {
      setError('Enter your password to disable the account');
      return;
    }
    if (!window.confirm('Disable your account? You will be signed out until you reactivate it.')) return;
    setBusy('disable');
    try {
      await disableAccount(actionPassword);
      toast?.('Account disabled', 'success');
      onLogout?.();
    } catch (err) {
      setError(err.message || 'Could not disable the account');
      setBusy('');
    }
  }

  async function deleteNow() {
    if (confirmDelete !== 'DELETE') {
      setError('Type DELETE to confirm');
      return;
    }
    if (!actionPassword) {
      setError('Enter your password to delete the account');
      return;
    }
    setBusy('delete');
    try {
      await deleteAccount(actionPassword);
      toast?.('Account deleted', 'success');
      onLogout?.();
    } catch (err) {
      setError(err.message || 'Could not delete the account');
      setBusy('');
    }
  }

  return (
    <div className="settings-section account-security">
      {error ? <div className="auth-error">{error}</div> : null}

      <div className="settings-subhead">Password</div>
      <form className="sec-block" onSubmit={changePasswordNow}>
        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor="sec-pw-current">CURRENT PASSWORD</label>
            <input id="sec-pw-current" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required />
          </div>
          <div className="field">
            <label htmlFor="sec-pw-next">NEW PASSWORD</label>
            <input id="sec-pw-next" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} minLength={8} required />
          </div>
        </div>
        <div className="field">
          <label htmlFor="sec-pw-confirm">CONFIRM NEW PASSWORD</label>
          <input id="sec-pw-confirm" type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required />
        </div>
        <button type="submit" className="btn btn-primary btn-small" disabled={busy === 'pw'}>
          {busy === 'pw' ? 'Saving…' : 'Change Password'}
        </button>
      </form>

      <div className="settings-subhead">Email</div>
      <div className="sec-block">
        <div className="sec-row">
          <span className="sec-row-main">
            <strong>{user.email || 'No email on file'}</strong>
            <span className="settings-muted">{user.emailVerified ? 'Verified' : 'Not verified yet'}</span>
          </span>
          {user.emailVerified ? (
            <span className="gs-role-tag">verified</span>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={emailBusy}
              onClick={sendEmailVerify}
            >
              {emailBusy ? 'Working…' : 'Send Verification Email'}
            </button>
          )}
        </div>
        {emailInfo && !user.emailVerified ? (
          <div className="sec-email-verify">
            <p className="settings-muted">
              {emailInfo.delivery === 'sent'
                ? 'Check your inbox for the verification link, or paste the token here.'
                : "Email delivery is logged on this server only right now. Check the link in the log, or paste the token here."}
            </p>
            <div className="sec-row">
              <input
                aria-label="Email verification token"
                placeholder="Verification token"
                value={emailToken}
                onChange={(e) => setEmailToken(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={emailBusy || !emailToken.trim()}
                onClick={confirmEmailNow}
              >
                Verify Email
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="settings-subhead">Google</div>
      <div className="sec-block" data-testid="google-account">
        {googleStatus && !googleStatus.configured ? (
          <p className="settings-muted">Google sign-in is not enabled on this server.</p>
        ) : googleStatus && googleStatus.linked ? (
          <>
            <div className="sec-row">
              <span className="sec-row-main">
                <strong>{googleStatus.googleEmail || user.email || 'Google account'}</strong>
                <span className="settings-muted">Linked to Google</span>
              </span>
              <span className="gs-role-tag">linked</span>
              <button type="button" className="btn btn-ghost btn-small" disabled={googleBusy} onClick={unlinkGoogle}>
                {googleBusy ? 'Working…' : 'Unlink'}
              </button>
            </div>
          </>
        ) : (
          <div className="sec-row">
            <span className="sec-row-main">
              <strong>Google</strong>
              <span className="settings-muted">Sign in to Parallax with your Google account.</span>
            </span>
            <button type="button" className="btn btn-primary btn-small" disabled={googleBusy} onClick={connectGoogle}>
              {googleBusy ? 'Working…' : 'Connect Google'}
            </button>
          </div>
        )}
      </div>

      <div className="settings-subhead">Two-Factor Authentication</div>
      <div className="sec-block">
        {twofa?.enabled ? (
          <>
            <p className="settings-muted">
              2FA is enabled. {twofa.backupCodesRemaining ?? 0} backup code{(twofa.backupCodesRemaining ?? 0) === 1 ? '' : 's'} remaining.
            </p>
            <div className="sec-row">
              <input
                type="password"
                aria-label="Account password for 2FA actions"
                placeholder="Account password"
                value={actionPassword}
                onChange={(e) => setActionPassword(e.target.value)}
              />
              <button type="button" className="btn btn-ghost btn-small" disabled={busy === '2fa'} onClick={regenBackup}>
                New Backup Codes
              </button>
              <button type="button" className="btn btn-danger btn-small" disabled={busy === '2fa'} onClick={disable2faNow}>
                Disable 2FA
              </button>
            </div>
          </>
        ) : setup ? (
          <form onSubmit={enable2faNow} className="sec-2fa-setup">
            <div className="sec-2fa-grid">
              {qrData ? <img src={qrData} alt="2FA QR code" width={180} height={180} /> : null}
              <div>
                <p className="settings-muted">Scan this QR code with your authenticator app, or enter the setup key manually.</p>
                <div className="sec-secret">
                  <code>{setup.manualEntryKey || setup.secret}</code>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Copy 2FA secret"
                    onClick={() => {
                      try {
                        navigator.clipboard.writeText(setup.manualEntryKey || setup.secret);
                        toast?.('Secret copied', 'success');
                      } catch {
                        /* ignore */
                      }
                    }}
                  >
                    <CopyIcon size={14} />
                  </button>
                </div>
                <div className="gs-inline">
                  <input
                    aria-label="6-digit code"
                    placeholder="6-digit code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    maxLength={8}
                  />
                  <button type="submit" className="btn btn-primary btn-small" disabled={busy === '2fa' || !code.trim()}>
                    Enable 2FA
                  </button>
                </div>
              </div>
            </div>
          </form>
        ) : (
          <button type="button" className="btn btn-primary btn-small" disabled={busy === '2fa'} onClick={start2fa}>
            <QrGlyph size={14} /> Enable 2FA
          </button>
        )}
        {backupCodes && backupCodes.length ? (
          <div className="sec-backup-codes">
            <div className="gs-row-title">Save these backup codes somewhere safe — each works once.</div>
            <pre>{backupCodes.join('\n')}</pre>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                try {
                  navigator.clipboard.writeText(backupCodes.join('\n'));
                  toast?.('Backup codes copied', 'success');
                } catch {
                  /* ignore */
                }
              }}
            >
              <CopyIcon size={14} /> Copy codes
            </button>
          </div>
        ) : null}
      </div>

      <div className="settings-subhead">Passkeys</div>
      <div className="sec-block">
        {passkeys.length === 0 ? <p className="settings-muted">No passkeys yet. Add one to sign in with your device.</p> : null}
        {passkeys.map((p) => (
          <div className="sec-row" key={p.id}>
            <PasskeyIcon size={16} />
            <span className="sec-row-main">
              <strong>{p.name}</strong>
              <span className="settings-muted">Added {new Date(p.createdAt).toLocaleDateString()}</span>
            </span>
            <button type="button" className="btn btn-danger btn-small" onClick={() => removePasskey(p.id)}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-primary btn-small" disabled={busy === 'pk'} onClick={addPasskeyNow}>
          <PasskeyIcon size={14} /> Add Passkey
        </button>
      </div>

      <div className="settings-subhead">QR Code Login</div>
      <div className="sec-block">
        <p className="settings-muted">
          Generate a one-time QR code to sign in on another device, or have a signed-in device approve your sign-in.
        </p>
        {qr ? (
          <div className="sec-qr">
            {qrImage ? <img src={qrImage} alt="QR login code" width={180} height={180} /> : null}
            <div className="sec-qr-copy">
              <strong>Status: {qrStatus}</strong>
              <span className="settings-muted">Expires {new Date(qr.expiresAt).toLocaleTimeString()}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => { setQr(null); setQrStatus(''); }}>
                Hide
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-primary btn-small" disabled={busy === 'qr'} onClick={startQr}>
            <QrGlyph size={14} /> Generate QR Code
          </button>
        )}
      </div>

      <div className="settings-subhead">Sessions & Devices</div>
      <div className="sec-block">
        {sessions.map((s) => (
          <div className="sec-row" key={s.id}>
            <span className="sec-row-main">
              <strong>
                {s.current ? 'This device' : (s.userAgent || 'Unknown device').slice(0, 60)}
              </strong>
              <span className="settings-muted">
                {s.ip || 'unknown IP'} · seen {s.lastSeenAt ? new Date(s.lastSeenAt).toLocaleString() : '—'}
              </span>
            </span>
            {!s.current ? (
              <button type="button" className="btn btn-danger btn-small" onClick={() => revokeOne(s.id)}>
                Revoke
              </button>
            ) : (
              <span className="gs-role-tag">current</span>
            )}
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-small" onClick={revokeOthers}>
          Log Out All Other Sessions
        </button>
      </div>

      <div className="settings-subhead">Your Data</div>
      <div className="sec-block">
        <button type="button" className="btn btn-ghost btn-small" disabled={busy === 'export'} onClick={exportData}>
          {busy === 'export' ? 'Preparing…' : 'Request Data Export'}
        </button>
      </div>

      <div className="settings-subhead">Danger Zone</div>
      <div className="sec-block sec-danger">
        <div className="sec-row">
          <input
            type="password"
            aria-label="Password for account actions"
            placeholder="Account password"
            value={actionPassword}
            onChange={(e) => setActionPassword(e.target.value)}
          />
          <button type="button" className="btn btn-danger btn-small" disabled={busy === 'disable'} onClick={disableNow}>
            Disable Account
          </button>
        </div>
        <div className="sec-row">
          <input
            aria-label="Type DELETE to confirm"
            placeholder="Type DELETE to confirm"
            value={confirmDelete}
            onChange={(e) => setConfirmDelete(e.target.value)}
          />
          <button type="button" className="btn btn-danger btn-small" disabled={busy === 'delete'} onClick={deleteNow}>
            Delete Account
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Privacy & Safety
// ---------------------------------------------------------------------------

export function PrivacySection({ user, toast, onRefreshDms }) {
  const [allowDms, setAllowDms] = useState(user.allowDms || 'everyone');
  const [profileVisibility, setProfileVisibility] = useState(user.profileVisibility || 'everyone');
  const [friendRequestRule, setFriendRequestRule] = useState(user.friendRequestRule || 'everyone');
  const [analyticsOptOut, setAnalyticsOptOut] = useState(!!user.analyticsOptOut);
  const [blocks, setBlocks] = useState([]);
  const [requests, setRequests] = useState({ incoming: [], outgoing: [] });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [b, r] = await Promise.all([fetchBlocks(), fetchMessageRequests().catch(() => ({ incoming: [], outgoing: [] }))]);
      setBlocks(Array.isArray(b) ? b : []);
      setRequests({ incoming: r.incoming || [], outgoing: r.outgoing || [] });
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function saveAllowDms(value) {
    setAllowDms(value);
    try {
      await updateProfile({ allowDms: value });
      toast?.('Direct message privacy updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update that setting');
    }
  }

  async function saveProfileVisibility(value) {
    setProfileVisibility(value);
    try {
      await updateProfile({ profileVisibility: value });
      toast?.('Profile visibility updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update that setting');
    }
  }

  async function saveFriendRequestRule(value) {
    const previous = friendRequestRule;
    setFriendRequestRule(value);
    try {
      const updated = await updateProfile({ friendRequestRule: value });
      if (updated && updated.friendRequestRule) setFriendRequestRule(updated.friendRequestRule);
      toast?.('Friend request privacy updated', 'success');
    } catch (err) {
      setFriendRequestRule(previous);
      toast?.(err.message || 'Could not update that setting');
    }
  }

  async function saveAnalyticsOptOut(value) {
    const previous = analyticsOptOut;
    setAnalyticsOptOut(value);
    try {
      await updateProfile({ analyticsOptOut: value });
      toast?.(value ? 'Analytics turned off' : 'Analytics turned on', 'success');
    } catch (err) {
      setAnalyticsOptOut(previous);
      toast?.(err.message || 'Could not update that setting');
    }
  }

  async function unblock(id) {
    try {
      await unblockUser(id);
      setBlocks((prev) => prev.filter((b) => b.user.id !== id));
      toast?.('User unblocked', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not unblock that user');
    }
  }

  async function accept(req) {
    setBusy(true);
    try {
      await acceptMessageRequest(req.id);
      setRequests((prev) => ({ ...prev, incoming: prev.incoming.filter((r) => r.id !== req.id) }));
      await onRefreshDms?.();
      toast?.('Message request accepted', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not accept that request');
    } finally {
      setBusy(false);
    }
  }

  async function ignore(req) {
    try {
      await ignoreMessageRequest(req.id);
      setRequests((prev) => ({ ...prev, incoming: prev.incoming.filter((r) => r.id !== req.id) }));
      toast?.('Message request ignored', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not ignore that request');
    }
  }

  const [profilePrivacy, setProfilePrivacy] = useState(() => {
    try {
      const stored = storageGet('profile_privacy');
      if (stored) return stored;
      if (user.profileVisibility === 'friends') return 'friends_only';
      if (user.profileVisibility === 'small_servers') return 'friends_small';
      return 'friends_all';
    } catch {
      return 'friends_all';
    }
  });
  const [shareProfileUpdates, setShareProfileUpdates] = useState(() => storageGet('share_profile_updates') !== '0');

  function saveProfilePrivacy(value) {
    setProfilePrivacy(value);
    try {
      storageSet('profile_privacy', value);
    } catch {
      /* ignore */
    }
    const visibility = value === 'friends_only' ? 'friends' : value === 'friends_small' ? 'small_servers' : 'everyone';
    updateProfile({ profileVisibility: visibility }).catch(() => {});
    toast?.('Profile privacy updated', 'success');
  }

  function saveShareProfileUpdates(value) {
    setShareProfileUpdates(value);
    try {
      storageSet('share_profile_updates', value ? '1' : '0');
    } catch {
      /* ignore */
    }
    toast?.(value ? 'Profile update sharing on' : 'Profile update sharing off', 'success');
  }

  const [dataPrefs, setDataPrefs] = useState(() => {
    try {
      return JSON.parse(storageGet('data_privacy_prefs') || '{}') || {};
    } catch {
      return {};
    }
  });

  function setDataPref(key, value) {
    setDataPrefs((prev) => {
      const next = { ...prev, [key]: value };
      try {
        storageSet('data_privacy_prefs', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  const [exportBusy, setExportBusy] = useState(false);
  async function requestData() {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const data = await exportAccount();
      downloadJson('parallax-data-export.json', data);
      toast?.('Your data export was downloaded', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not export your data');
    } finally {
      setExportBusy(false);
    }
  }

  const dataRows = [
    {
      key: 'improve',
      label: 'Use data to improve Parallax',
      hint: 'Allow Parallax to use anonymous usage information to understand and improve features.',
    },
    {
      key: 'personalize',
      label: 'Use data to personalize my experience',
      hint: 'Use information such as who you talk to and what you play to personalize your experience.',
    },
    {
      key: 'discoverWeb',
      label: 'Show my message content from Discoverable channels on web pages',
      hint: 'Messages you write in Discoverable channels can appear on public web pages.',
    },
    {
      key: 'sponsored',
      label: 'Use my activity to personalize Sponsored Content',
      hint: 'Personalize sponsored content using the activity you share. Turning this off does not remove sponsored content.',
    },
  ];

  return (
    <div className="settings-section">
      <div className="settings-subhead">How Parallax Uses My Data</div>
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Share anonymous usage analytics</div>
          <div className="settings-row-hint">
            Helps us understand which features are used. Turning this off stops all analytics collection for your account.
          </div>
        </div>
        <label className="gs-toggle">
          <input
            type="checkbox"
            aria-label="Share anonymous usage analytics"
            data-testid="analytics-opt-out"
            checked={!analyticsOptOut}
            onChange={(e) => saveAnalyticsOptOut(!e.target.checked)}
          />
          <span className="gs-switch">
            <span />
          </span>
        </label>
      </div>
      {dataRows.map((row) => (
        <div className="gs-toggle-line" key={row.key}>
          <div>
            <div className="gs-row-title">{row.label}</div>
            <div className="settings-row-hint">{row.hint}</div>
          </div>
          <label className="gs-toggle">
            <input
              type="checkbox"
              aria-label={row.label}
              data-testid={`data-privacy-${row.key}`}
              checked={dataPrefs[row.key] !== false}
              onChange={(e) => setDataPref(row.key, e.target.checked)}
            />
            <span className="gs-switch">
              <span />
            </span>
          </label>
        </div>
      ))}
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Request your data</div>
          <div className="settings-row-hint">Download a full copy of your Parallax data, including messages and account details.</div>
        </div>
        <button type="button" className="btn btn-ghost btn-small" disabled={exportBusy} onClick={requestData}>
          {exportBusy ? 'Preparing…' : 'Request Data'}
        </button>
      </div>

      <div className="settings-subhead">Profile Privacy</div>
      <p className="settings-muted">
        Control who can see your profile info — like your bio and connected accounts.
      </p>
      <div className="gs-privacy-radio-group" role="radiogroup" aria-label="Profile Privacy" data-testid="profile-privacy-group">
        {[
          ['friends_all', 'Friends & All Servers', 'Your full profile is visible to friends and any server you join.'],
          ['friends_small', 'Friends & Small Servers Only', 'Your full profile is visible to friends and servers with 200 or fewer members. Everyone else sees a limited version.'],
          ['friends_only', 'Friends Only', 'Your full profile is visible to friends. Everyone else sees a limited version.'],
        ].map(([id, label, hint]) => (
          <label className={`gs-privacy-radio ${profilePrivacy === id ? 'active' : ''}`} key={id}>
            <input
              type="radio"
              name="profile-privacy"
              data-testid={`profile-privacy-${id}`}
              checked={profilePrivacy === id}
              onChange={() => saveProfilePrivacy(id)}
            />
            <span>
              <strong>{label}</strong>
              <small>{hint}</small>
            </span>
          </label>
        ))}
      </div>
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Share when I update my profile</div>
          <div className="settings-row-hint">
            Allow friends to receive a push notification when you update your profile.
          </div>
        </div>
        <label className="gs-toggle">
          <input
            type="checkbox"
            aria-label="Share when I update my profile"
            data-testid="share-profile-updates"
            checked={shareProfileUpdates}
            onChange={(e) => saveShareProfileUpdates(e.target.checked)}
          />
          <span className="gs-switch">
            <span />
          </span>
        </label>
      </div>

      <div className="settings-subhead">Voice End-to-end Encryption</div>
      <div className="gs-toggle-line gs-e2e-placeholder" data-testid="voice-e2e-placeholder">
        <div>
          <div className="gs-row-title">Enable persistent verification codes</div>
          <div className="settings-row-hint">
            Gives your current device persistent verification codes. Coming soon — voice calls are encrypted in transit
            today.
          </div>
        </div>
        <label className="gs-toggle disabled">
          <input type="checkbox" aria-label="Enable persistent verification codes" disabled checked={false} readOnly />
          <span className="gs-switch">
            <span />
          </span>
        </label>
      </div>

      <div className="settings-subhead">Safe Direct Messaging</div>
      <div className="field">
        <label htmlFor="privacy-friend-requests">WHO CAN SEND ME FRIEND REQUESTS</label>
        <select
          id="privacy-friend-requests"
          data-testid="friend-request-rule"
          value={friendRequestRule}
          onChange={(e) => saveFriendRequestRule(e.target.value)}
        >
          <option value="everyone">Everyone</option>
          <option value="server_members">Users in my servers</option>
          <option value="friends_of_friends">Friends of friends</option>
        </select>
        <div className="settings-row-hint">
          People outside this rule can't send you friend requests.
        </div>
      </div>

      <div className="field">
        <label htmlFor="privacy-dms">WHO CAN DIRECT MESSAGE YOU</label>
        <select id="privacy-dms" value={allowDms} onChange={(e) => saveAllowDms(e.target.value)}>
          <option value="everyone">Everyone</option>
          <option value="friends">Friends only</option>
          <option value="server_members">Users in my servers</option>
        </select>
        <div className="settings-row-hint">New conversations from people who do not fit this rule arrive as message requests.</div>
      </div>

      <div className="field">
        <label htmlFor="privacy-profile-visibility">WHO CAN SEE MY BIO AND CONNECTIONS</label>
        <select
          id="privacy-profile-visibility"
          value={profileVisibility}
          onChange={(e) => saveProfileVisibility(e.target.value)}
        >
          <option value="everyone">Everyone</option>
          <option value="small_servers">People who share a server with me</option>
          <option value="friends">Friends only</option>
        </select>
      </div>

      <div className="settings-subhead">Message Requests</div>
      {requests.incoming.length === 0 ? (
        <p className="settings-muted">No pending message requests.</p>
      ) : (
        requests.incoming.map((req) => (
          <div className="sec-row" key={req.id}>
            <span className="sec-row-main">
              <strong>{req.from?.displayName || req.from?.username || 'Someone'}</strong>
              <span className="settings-muted">wants to message you</span>
            </span>
            <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => accept(req)}>
              Accept
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => ignore(req)}>
              Ignore
            </button>
          </div>
        ))
      )}

      <div className="settings-subhead">Blocked Users</div>
      {blocks.length === 0 ? (
        <p className="settings-muted">You haven't blocked anyone.</p>
      ) : (
        blocks.map((b) => (
          <div className="sec-row" key={b.user.id}>
            <span className="sec-row-main">
              <strong>{b.user.displayName || b.user.username}</strong>
              <span className="settings-muted">@{b.user.username}</span>
            </span>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => unblock(b.user.id)}>
              Unblock
            </button>
          </div>
        ))
      )}

      <div className="settings-subhead">Friend Requests</div>
      <p className="settings-muted">
        Manage incoming friend requests and your friend list from the Friends view. Report a problem from any message or profile menu.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

// Brand add-grid (Discord: "Add a new connection" tiles). Each tile seeds the
// form below and focuses the Display name field; the existing form remains the
// way to enter the handle/URL (OAuth handshakes are not wired in Parallax).
const CONNECTION_BRANDS = [
  { type: 'github', label: 'GitHub', color: '#24292f' },
  { type: 'twitch', label: 'Twitch', color: '#9146ff' },
  { type: 'youtube', label: 'YouTube', color: '#ff0000' },
  { type: 'spotify', label: 'Spotify', color: '#1db954' },
  { type: 'steam', label: 'Steam', color: '#1b2838' },
  { type: 'x', label: 'X', color: '#111111' },
  { type: 'reddit', label: 'Reddit', color: '#ff4500' },
  { type: 'tiktok', label: 'TikTok', color: '#111111' },
  { type: 'roblox', label: 'Roblox', color: '#e2231a' },
  { type: 'epic', label: 'Epic Games', color: '#2f2d2e' },
  { type: 'riot', label: 'Riot Games', color: '#d32936' },
  { type: 'blizzard', label: 'Blizzard', color: '#0067b3' },
  { type: 'xbox', label: 'Xbox', color: '#107c10' },
  { type: 'playstation', label: 'PlayStation', color: '#003791' },
  { type: 'facebook', label: 'Facebook', color: '#1877f2' },
  { type: 'google', label: 'Google', color: '#1a73e8' },
  { type: 'amazonmusic', label: 'Amazon Music', color: '#1f6f5c' },
  { type: 'bluesky', label: 'Bluesky', color: '#0285ff' },
  { type: 'crunchyroll', label: 'Crunchyroll', color: '#f47521' },
  { type: 'battlenet', label: 'Battle.net', color: '#009ae4' },
  { type: 'bungie', label: 'Bungie', color: '#ffffff' },
  { type: 'letterboxd', label: 'Letterboxd', color: '#00e054' },
  { type: 'paypal', label: 'PayPal', color: '#003087' },
  { type: 'ebay', label: 'eBay', color: '#e53238' },
  { type: 'website', label: 'Website', glyph: 'WWW', color: '#4e5058' },
  { type: 'other', label: 'Other', glyph: '+', color: '#4e5058' },
];
const BRAND_BY_TYPE = Object.fromEntries(CONNECTION_BRANDS.map((b) => [b.type, b]));
function brandMeta(type) {
  const key = String(type || '').toLowerCase();
  const b = BRAND_BY_TYPE[key];
  if (b) return b;
  return { label: String(type || 'Other'), glyph: String(type || '?').slice(0, 2).toUpperCase(), color: '#4e5058' };
}

// Tile inner: real brand logo when we have one, letter glyph otherwise.
function BrandMark({ type, className = '' }) {
  const meta = brandMeta(type);
  if (brandGlyph(type)) {
    return (
      <span className={`conn-brand-glyph ${className}`} style={{ background: meta.color }} aria-hidden="true">
        <BrandGlyph type={type} size={20} />
      </span>
    );
  }
  return (
    <span className={`conn-brand-glyph ${className}`} style={{ background: meta.color }} aria-hidden="true">
      {meta.glyph || meta.label.slice(0, 2).toUpperCase()}
    </span>
  );
}

export function ConnectionsSection({ toast }) {
  const [list, setList] = useState([]);
  const [type, setType] = useState('github');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const nameRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const rows = await fetchConnections();
      setList(Array.isArray(rows) ? rows : []);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  function pickBrand(type) {
    setType(type);
    if (!name) setName(brandMeta(type).label);
    try {
      nameRef.current && nameRef.current.focus();
    } catch {
      /* ignore */
    }
  }

  async function add(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await addConnection({ type, name: name.trim() || type, username: username.trim() || undefined, url: url.trim() || undefined });
      setName('');
      setUsername('');
      setUrl('');
      await load();
      toast?.('Connection added', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not add that connection');
    } finally {
      setBusy(false);
    }
  }

  async function toggleVisibility(conn) {
    try {
      await patchConnection(conn.id, { visibility: conn.visibility ? 0 : 1 });
      await load();
    } catch (err) {
      toast?.(err.message || 'Could not update the connection');
    }
  }

  async function remove(conn) {
    try {
      await deleteConnection(conn.id);
      setList((prev) => prev.filter((c) => c.id !== conn.id));
      toast?.('Connection removed', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not remove the connection');
    }
  }

  const visibleCount = list.filter((c) => c.visibility).length;
  return (
    <div className="settings-section conn-section">
      <p className="settings-muted">
        These are accounts from other platforms. Connecting them lets people find you on other platforms.
        Connections are shown on your profile.
      </p>

      <div className="conn-block">
        <div className="conn-block-title">Add a new connection</div>
        <div className="conn-brand-grid" role="list" aria-label="Add a new connection" data-testid="conn-brand-grid">
          {CONNECTION_BRANDS.map((b) => (
            <button
              key={b.type}
              type="button"
              role="listitem"
              className={`conn-brand-tile ${type === b.type ? 'active' : ''}`}
              aria-label={`Connect ${b.label}`}
              aria-pressed={type === b.type}
              title={b.label}
              data-testid={`conn-brand-${b.type}`}
              onClick={() => pickBrand(b.type)}
            >
              <BrandMark type={b.type} />
              <span className="conn-brand-name">{b.label}</span>
            </button>
          ))}
        </div>
      </div>

      <form className="sec-block conn-form" onSubmit={add} data-testid="conn-add-form">
        <div className="conn-form-head">
          <BrandMark type={type} className="conn-form-glyph" />
          <strong>{brandMeta(type).label}</strong>
          <select aria-label="Connection type" value={type} onChange={(e) => setType(e.target.value)}>
            {CONNECTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {BRAND_BY_TYPE[t] ? BRAND_BY_TYPE[t].label : t}
              </option>
            ))}
          </select>
        </div>
        <div className="conn-form-row">
          <input
            ref={nameRef}
            aria-label="Connection name"
            placeholder="Display name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            aria-label="Connection username"
            placeholder="Username"
            value={username}
            maxLength={80}
            onChange={(e) => setUsername(e.target.value)}
          />
          <input aria-label="Connection URL" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button type="submit" className="btn btn-primary btn-small" disabled={busy}>
            Add Connection
          </button>
        </div>
      </form>

      <div className="conn-count" data-testid="conn-count">
        {list.length === 0 ? 'No connections yet.' : `${list.length} connection${list.length === 1 ? '' : 's'} · ${visibleCount} shown on profile`}
      </div>
      {list.map((c) => {
        const brand = brandMeta(c.type);
        return (
          <div className={`conn-card ${c.visibility ? '' : 'conn-card-hidden'}`} key={c.id} data-testid={`conn-card-${c.type}`}>
            <BrandMark type={c.type} className="conn-card-glyph" />
            <span className="conn-card-main">
              <strong className="conn-card-name">{c.name}</strong>
              <span className="conn-card-sub">
                {brand.label}
                {c.username ? ` · @${c.username}` : ''}
                {c.url ? ` · ${c.url}` : ''}
              </span>
            </span>
            <label className="conn-card-toggle" title={c.visibility ? 'Shown on profile' : 'Hidden from profile'}>
              <input
                type="checkbox"
                aria-label={`Display ${c.name} on profile`}
                checked={!!c.visibility}
                onChange={() => toggleVisibility(c)}
              />
              <span className="conn-card-switch" aria-hidden="true" />
              <span className="conn-card-toggle-label">{c.visibility ? 'Display on profile' : 'Hidden'}</span>
            </label>
            <button
              type="button"
              className="conn-card-remove"
              aria-label={`Remove ${c.name}`}
              title="Remove connection"
              onClick={() => remove(c)}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Authorized apps
// ---------------------------------------------------------------------------

export function AppsSection({ toast }) {
  const [apps, setApps] = useState([]);
  const [appId, setAppId] = useState('');
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await fetchAuthorizedApps();
      setApps(Array.isArray(rows) ? rows : []);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function revoke(a) {
    try {
      await revokeAuthorizedApp(a.id);
      setApps((prev) => prev.filter((x) => x.id !== a.id));
      toast?.('Authorized app revoked', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not revoke the app');
    }
  }

  async function revokeAll() {
    if (!window.confirm('Revoke all authorized apps?')) return;
    try {
      await revokeAllAuthorizedApps();
      setApps([]);
      toast?.('All authorized apps revoked', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not revoke apps');
    }
  }

  async function authorize(e) {
    e.preventDefault();
    const id = appId.trim();
    if (!id) return;
    try {
      await addAuthorizedApp(id, ['identify']);
      setAppId('');
      await load();
      toast?.('App authorized', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not authorize that app');
    }
  }

  const filtered = apps.filter((a) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const hay = `${a.app?.name || ''} ${a.applicationId || ''} ${(a.scopes || []).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
  return (
    <div className="settings-section apps-section">
      <p className="settings-muted">Apps and bots you have authorized can use your account within the scopes you granted.</p>
      <div className="apps-toolbar">
        <div className="apps-search">
          <SearchIcon size={16} />
          <input
            aria-label="Search authorized apps"
            placeholder="Search authorized apps"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="btn btn-primary btn-small"
          data-testid="apps-add-toggle"
          aria-expanded={showAdd}
          onClick={() => setShowAdd((v) => !v)}
        >
          {showAdd ? 'Close' : 'Add Application'}
        </button>
      </div>
      {showAdd ? (
        <form className="sec-block apps-add-form" onSubmit={authorize} data-testid="apps-add-form">
          <div className="apps-add-title">Authorize a new app</div>
          <div className="conn-form-row">
            <input
              aria-label="Application ID"
              placeholder="Application ID"
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-small" disabled={!appId.trim()}>
              Authorize App
            </button>
          </div>
        </form>
      ) : null}
      {apps.length === 0 ? (
        <div className="apps-empty" data-testid="apps-empty">
          <span className="apps-empty-glyph" aria-hidden="true">
            <AppsGlyphIcon size={34} />
          </span>
          <strong>You haven&apos;t authorized any apps yet.</strong>
          <span className="settings-muted">
            When you authorize an app, it will show up here with the permissions you granted.
          </span>
        </div>
      ) : filtered.length === 0 ? (
        <p className="settings-muted">No authorized apps match “{query.trim()}”.</p>
      ) : (
        filtered.map((a) => {
          const scopes = a.scopes && a.scopes.length ? a.scopes : ['identify'];
          return (
            <div className="app-card" key={a.id} data-testid="authorized-app-card">
              <span className="app-card-icon" aria-hidden="true">
                {a.app?.icon ? <img src={mediaUrl(a.app.icon)} alt="" /> : <AppsGlyphIcon size={22} />}
              </span>
              <span className="app-card-main">
                <strong className="app-card-name">{a.app?.name || a.applicationId}</strong>
                <span className="app-card-sub">
                  {a.app?.description || 'Authorized application'}
                  {a.app?.id ? ` · ID ${a.app.id}` : a.applicationId ? ` · ID ${a.applicationId}` : ''}
                </span>
                <span className="app-card-scopes">
                  {scopes.map((sc) => (
                    <span className="app-scope-pill" key={sc}>
                      {sc}
                    </span>
                  ))}
                </span>
                <span className="app-card-meta">
                  Authorized {a.createdAt ? new Date(a.createdAt).toLocaleDateString() : '—'}
                </span>
              </span>
              <button type="button" className="btn btn-danger btn-small" onClick={() => revoke(a)}>
                Deauthorize
              </button>
            </div>
          );
        })
      )}
      {apps.length > 0 ? (
        <button type="button" className="btn btn-ghost btn-small apps-revoke-all" onClick={revokeAll}>
          Revoke All Apps
        </button>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Keybinds
// ---------------------------------------------------------------------------

const KEYBIND_DEFAULTS = [
  { id: 'quick-switcher', label: 'Quick switcher', keys: 'Ctrl+K' },
  { id: 'shortcuts', label: 'Keyboard shortcuts', keys: 'Ctrl+/' },
  { id: 'mute', label: 'Toggle mute', keys: 'M' },
  { id: 'deafen', label: 'Toggle deafen', keys: 'D' },
  { id: 'search', label: 'Search messages', keys: 'Ctrl+F' },
  { id: 'mark-read', label: 'Mark channel as read', keys: 'Shift+Esc' },
  { id: 'camera', label: 'Toggle camera', keys: 'Ctrl+Shift+V' },
  { id: 'priority-speaker', label: 'Toggle priority speaker', keys: 'P' },
];

function keysFromEvent(e) {
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.metaKey) parts.push('Meta');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (!['Control', 'Meta', 'Alt', 'Shift'].includes(k)) parts.push(k);
  return parts.join('+');
}

export function KeybindsSection() {
  const [binding, setBinding] = useState(() => {
    try {
      return { ...Object.fromEntries(KEYBIND_DEFAULTS.map((k) => [k.id, k.keys])), ...JSON.parse(storageGet('keybinds') || '{}') };
    } catch {
      return Object.fromEntries(KEYBIND_DEFAULTS.map((k) => [k.id, k.keys]));
    }
  });
  const [recording, setRecording] = useState(null);

  useEffect(() => {
    if (!recording) return undefined;
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecording(null);
        return;
      }
      const combo = keysFromEvent(e);
      if (!combo) return;
      const next = { ...binding, [recording]: combo };
      setBinding(next);
      try {
        storageSet('keybinds', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      setRecording(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording, binding]);

  return (
    <div className="settings-section">
      <p className="settings-muted">Click Rebind, then press the keys you want to use. Keybinds are saved on this device.</p>
      {KEYBIND_DEFAULTS.map((k) => (
        <div className="sec-row" key={k.id}>
          <span className="sec-row-main">
            <strong>{k.label}</strong>
          </span>
          <kbd className="sec-kbd">{recording === k.id ? 'Press keys…' : binding[k.id] || k.keys}</kbd>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setRecording(recording === k.id ? null : k.id)}>
            {recording === k.id ? 'Cancel' : 'Rebind'}
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Language
// ---------------------------------------------------------------------------

const LANGUAGES = [
  ['en', 'English (US)'],
  ['en-GB', 'English (UK)'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['pt', 'Português'],
  ['ja', '日本語'],
];

export function LanguageSection({ toast }) {
  const [lang, setLang] = useState(() => storageGet('language') || 'en');
  function choose(v) {
    setLang(v);
    try {
      storageSet('language', v);
    } catch {
      /* ignore */
    }
    document.documentElement.lang = v;
    toast?.('Language saved', 'success');
  }
  return (
    <div className="settings-section">
      <p className="settings-muted">
        Choose the language for Parallax. English is the default and the current build ships with English interface text; your choice is remembered for when more translations arrive.
      </p>
      <div className="field">
        <label htmlFor="language-select">LANGUAGE</label>
        <select id="language-select" value={lang} onChange={(e) => choose(e.target.value)}>
          {LANGUAGES.map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
