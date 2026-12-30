import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import AppShell from './AppShell.jsx';
import {
  api,
  API_BASE,
  approveQrLogin,
  confirmEmailVerification,
  confirmPasswordReset,
  createQrLogin,
  denyQrLogin,
  fetchDiscoveryGuild,
  fetchGuild,
  fetchMe,
  fetchInvite,
  getToken,
  googleStatus,
  exchangeGoogleTicket,
  fetchGoogleSignupTicket,
  completeGoogleSignup,
  joinInvite,
  loginUser,
  mediaUrl,
  logoutAllSessions,
  logoutSession,
  pollQrLogin,
  registerUser,
  requestPasswordReset,
  resendEmailVerification,
  setToken,
} from './api.js';
import { signInWithPasskey } from './lib/webauthn.js';
import { applyTheme, loadTheme } from './lib/theme.js';
import { applyAppearancePrefs, loadAppearancePrefs } from './lib/prefs.js';
import { storageGet, storageSet } from './lib/storage.js';
import { listAccounts, saveAccount, removeAccount, touchAccountToken } from './lib/accounts.js';
import { ParallaxMark, PasskeyIcon, QrGlyph, Spinner, GoogleGlyph } from './icons.jsx';
import DiscoveryView from './components/DiscoveryView.jsx';
import VanityPage from './components/VanityPage.jsx';
import LegalPage from './components/LegalPage.jsx';

function usePath() {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const navigate = useCallback((to, { replace = false } = {}) => {
    if (replace) window.history.replaceState(null, '', to);
    else window.history.pushState(null, '', to);
    setPath(window.location.pathname);
  }, []);
  return [path, navigate];
}

function parseRoute(path) {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return { name: 'app', guildId: null, channelId: null, messageId: null };
  const search = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  if (parts[0] === 'login') return { name: 'login' };
  if (parts[0] === 'register') return { name: 'register' };
  if (parts[0] === 'forgot-password') return { name: 'forgot' };
  if (parts[0] === 'reset-password') return { name: 'reset', token: search.get('token') || '' };
  if (parts[0] === 'verify-email') return { name: 'verify-email', token: search.get('token') || '' };
  if (parts[0] === 'finish-signup') return { name: 'finish-signup', ticket: search.get('ticket') || '' };
  if (parts[0] === 'qr' && parts[1]) return { name: 'qr', id: decodeURIComponent(parts[1]), code: search.get('code') || '' };
  if (parts[0] === 'invite' && parts[1]) return { name: 'invite', code: decodeURIComponent(parts[1]) };
  if (parts[0] === 'join' && parts[1]) return { name: 'join', code: decodeURIComponent(parts[1]) };
  if (parts[0] === 'terms') return { name: 'terms' };
  if (parts[0] === 'privacy') return { name: 'privacy' };
  if (parts[0] === 'support') return { name: 'support' };
  if (parts[0] === 'discover') return { name: 'discover' };
  if (parts[0] === 'vanity' && parts[1]) return { name: 'vanity', code: decodeURIComponent(parts[1]) };
  if (parts[0] === 'server' && parts[1]) return { name: 'vanity', code: decodeURIComponent(parts[1]) };
  if (parts[0] === 'friends') {
    return {
      name: 'app',
      view: 'friends',
      friendsTab: parts[1] || null,
      guildId: null,
      channelId: null,
      messageId: null,
    };
  }
  if (parts[0] === 'channels') {
    if (parts[1] === '@me') {
      return {
        name: 'app',
        view: parts[2] ? 'dm' : 'friends',
        dmId: parts[2] || null,
        friendsTab: null,
        guildId: null,
        channelId: null,
        messageId: parts[3] || null,
      };
    }
    return {
      name: 'app',
      guildId: parts[1] || null,
      channelId: parts[2] || null,
      messageId: parts[3] || null,
    };
  }
  return { name: 'notfound' };
}

function Splash() {
  return (
    <div className="splash">
      <Spinner size={40} />
      <span>Connecting to Parallax…</span>
    </div>
  );
}

function AuthArt() {
  return (
    <div className="auth-art" aria-hidden="true">
      <i className="auth-glow" />
      <i className="auth-plane plane-1" />
      <i className="auth-plane plane-2" />
      <i className="auth-grain" />
    </div>
  );
}

function InvitePeek({ code }) {
  const [inv, setInv] = useState(null);
  useEffect(() => {
    if (!code) return undefined;
    let alive = true;
    fetchInvite(code)
      .then((data) => alive && setInv(data || null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [code]);
  if (!code || !inv) return null;
  return (
    <div className="invite-peek" data-testid="invite-peek">
      <div className="invite-peek-icon">
        {inv.guild && inv.guild.icon ? (
          <img src={mediaUrl(inv.guild.icon)} alt="" />
        ) : (
          <span>{(inv.guild?.name || '?').slice(0, 2).toUpperCase()}</span>
        )}
      </div>
      <div className="invite-peek-body">
        <div className="invite-peek-title">You're invited to {inv.guild?.name || 'a server'}</div>
        <div className="invite-peek-sub">
          {inv.channel ? `#${inv.channel.name}` : 'A new place to hang out'}
          {inv.inviter ? ` · by ${inv.inviter.displayName || inv.inviter.username}` : ''}
        </div>
      </div>
    </div>
  );
}

function AuthPage({ mode, onAuth, navigate, notice, inviteCode }) {
  const isLogin = mode === 'login';
  const [googleReady, setGoogleReady] = useState(false);
  const [values, setValues] = useState({
    email: '',
    displayName: '',
    username: '',
    password: '',
    login: '',
    terms: false,
    remember: true,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [qr, setQr] = useState(null);
  const [qrImage, setQrImage] = useState('');
  const [qrState, setQrState] = useState('loading');
  const [qrNonce, setQrNonce] = useState(0);

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  useEffect(() => {
    let alive = true;
    googleStatus()
      .then((s) => alive && setGoogleReady(!!(s && s.configured)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Surface errors a Google round-trip bounced back with (?google_error=...).
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const e = sp.get('google_error_message') || sp.get('google_error');
    if (e) setError(String(e).replace(/_/g, ' '));
  }, []);

  // Live QR login: create a one-time request, then poll until the signed-in
  // phone approves it (the poll response carries the session token once).
  useEffect(() => {
    if (!isLogin) return undefined;
    let alive = true;
    setQr(null);
    setQrImage('');
    setQrState('loading');
    createQrLogin()
      .then(async (res) => {
        if (!alive) return;
        setQr(res);
        setQrState('pending');
        try {
          const url = await QRCode.toDataURL(res.qrUrl, {
            errorCorrectionLevel: 'M',
            margin: 1,
            width: 360,
            color: { dark: '#111116ff', light: '#ffffffff' },
          });
          if (alive) setQrImage(url);
        } catch {
          /* the QR image is optional; the code can still be approved */
        }
      })
      .catch(() => {
        if (alive) setQrState('unavailable');
      });
    return () => {
      alive = false;
    };
  }, [isLogin, qrNonce]);

  useEffect(() => {
    if (!isLogin || !qr || (qrState !== 'pending' && qrState !== 'approved')) return undefined;
    let alive = true;
    const tick = async () => {
      try {
        const res = await pollQrLogin(qr.id, qr.code);
        if (!alive || !res) return;
        if (res.status === 'consumed' && res.token) {
          onAuth(res.token, res.user);
        } else if (res.status === 'approved') {
          setQrState('approved');
        } else if (res.status === 'denied') {
          setQrState('denied');
        } else if (res.status === 'expired') {
          setQrState('expired');
        }
      } catch (err) {
        if (alive && err && (err.status === 410 || err.status === 404)) setQrState('expired');
      }
    };
    const iv = setInterval(tick, 2000);
    tick();
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [isLogin, qr, qrState, onAuth]);

  async function passkeyLoginNow() {
    if (passkeyBusy) return;
    setError('');
    setPasskeyBusy(true);
    try {
      const res = await signInWithPasskey(values.login.trim() || undefined);
      onAuth(res.token, res.user);
    } catch (err) {
      setError(
        err && (err.name === 'NotAllowedError' || err.name === 'AbortError')
          ? 'Passkey sign-in was cancelled or timed out.'
          : (err && err.message) || 'Passkey sign-in failed.'
      );
      setPasskeyBusy(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      let res;
      let remember = true;
      if (isLogin) {
        res = await loginUser({ login: values.login.trim(), password: values.password });
        remember = !!values.remember;
      } else {
        res = await registerUser({
          email: values.email.trim(),
          displayName: values.displayName.trim(),
          username: values.username.trim(),
          password: values.password,
          ...(values.terms ? { termsAccepted: true } : {}),
        });
      }
      onAuth(res.token, res.user, { remember, account: res });
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  function googleStart() {
    const back = window.location.pathname + window.location.search;
    window.location.href = `${API_BASE}/api/auth/google/start?returnTo=${encodeURIComponent(back || '/')}`;
  }

  return (
    <div className="auth-page">
      <AuthArt />
      <div className="auth-wrap">
        <div className="auth-brand">
          <ParallaxMark size={42} />
          <span className="auth-brand-name">Parallax</span>
        </div>
        <div className={`auth-card ${isLogin ? '' : 'auth-card-single'}`}>
          <div className="auth-main">
            {notice ? <div className="auth-notice">{notice}</div> : null}
            <InvitePeek code={inviteCode} />
            <h1>{isLogin ? 'Welcome back!' : 'Create an account'}</h1>
            <p className="auth-sub">
              {isLogin ? "We're so excited to see you again!" : 'Join Parallax and jump into the conversation.'}
            </p>
            {error ? (
              <div className="auth-error" role="alert">
                {error}
              </div>
            ) : null}
            {googleReady ? (
              <>
                <button type="button" className="btn auth-google" onClick={googleStart}>
                  <GoogleGlyph size={18} />
                  <span>Sign in with Google</span>
                </button>
                <div className="auth-divider" role="separator">
                  <span>OR</span>
                </div>
              </>
            ) : null}
            <form onSubmit={submit} autoComplete="on">
              {isLogin ? (
                <>
                  <label htmlFor="login">
                    EMAIL OR USERNAME <span className="req">*</span>
                  </label>
                  <input
                    id="login"
                    name="username"
                    type="text"
                    value={values.login}
                    onChange={set('login')}
                    autoComplete="username"
                    autoFocus
                    required
                  />
                </>
              ) : (
                <>
                  <label htmlFor="email">
                    EMAIL <span className="req">*</span>
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    value={values.email}
                    onChange={set('email')}
                    autoComplete="email"
                    required
                  />
                  <label htmlFor="displayName">DISPLAY NAME</label>
                  <input
                    id="displayName"
                    name="displayName"
                    type="text"
                    value={values.displayName}
                    onChange={set('displayName')}
                    autoComplete="nickname"
                    maxLength={32}
                    placeholder="How others see you"
                  />
                  <label htmlFor="username">
                    USERNAME <span className="req">*</span>
                  </label>
                  <input
                    id="username"
                    name="username"
                    type="text"
                    value={values.username}
                    onChange={set('username')}
                    autoComplete="username"
                    maxLength={32}
                    required
                  />
                </>
              )}
              <label htmlFor="password">
                PASSWORD <span className="req">*</span>
              </label>
              <input
                id="password"
                name="password"
                type="password"
                value={values.password}
                onChange={set('password')}
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                required
              />
              {isLogin ? (
                <label className="auth-remember" htmlFor="remember">
                  <input
                    id="remember"
                    name="remember"
                    type="checkbox"
                    checked={!!values.remember}
                    onChange={(e) => setValues((v) => ({ ...v, remember: e.target.checked }))}
                  />
                  <span>Remember me on this device</span>
                </label>
              ) : null}
              {isLogin ? (
                <a
                  className="auth-forgot"
                  href="/forgot-password"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/forgot-password');
                  }}
                >
                  Forgot your password?
                </a>
              ) : (
                <>
                  <label className="auth-terms" htmlFor="terms">
                    <input
                      id="terms"
                      name="terms"
                      type="checkbox"
                      checked={!!values.terms}
                      onChange={(e) => setValues((v) => ({ ...v, terms: e.target.checked }))}
                    />
                    <span>
                      I agree to the{' '}
                      <a
                        href="/terms"
                        onClick={(e) => {
                          e.preventDefault();
                          navigate('/terms');
                        }}
                      >
                        Terms of Service
                      </a>{' '}
                      and{' '}
                      <a
                        href="/privacy"
                        onClick={(e) => {
                          e.preventDefault();
                          navigate('/privacy');
                        }}
                      >
                        Privacy Policy
                      </a>
                      .
                    </span>
                  </label>
                </>
              )}
              <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
                {busy ? (isLogin ? 'Logging in…' : 'Creating account…') : isLogin ? 'Log In' : 'Continue'}
              </button>
              <p className="auth-switch">
                {isLogin ? 'Need an account? ' : 'Already have an account? '}
                <a
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(isLogin ? '/register' : '/login');
                  }}
                >
                  {isLogin ? 'Register' : 'Log In'}
                </a>
              </p>
              <p className="auth-legal-links">
                <a href="/terms" onClick={(e) => { e.preventDefault(); navigate('/terms'); }}>
                  Terms
                </a>{' '}
                ·{' '}
                <a href="/privacy" onClick={(e) => { e.preventDefault(); navigate('/privacy'); }}>
                  Privacy
                </a>{' '}
                ·{' '}
                <a href="/support" onClick={(e) => { e.preventDefault(); navigate('/support'); }}>
                  Support
                </a>
              </p>
            </form>
          </div>
          {isLogin ? (
          <aside className="auth-side">
            {(
              <>
                <div className={`qr-box qr-state-${qrState}`}>
                  {qrImage && qrState !== 'expired' && qrState !== 'denied' && qrState !== 'unavailable' ? (
                    <img src={qrImage} alt="QR code for logging in" width="156" height="156" draggable="false" />
                  ) : (
                    <div className="qr-placeholder">
                      <QrGlyph size={44} />
                    </div>
                  )}
                  {qrState === 'approved' ? (
                    <div className="qr-overlay">
                      <Spinner size={28} />
                      <span>Approved — finishing sign-in…</span>
                    </div>
                  ) : null}
                  {qrState === 'expired' || qrState === 'denied' ? (
                    <div className="qr-overlay">
                      <span>{qrState === 'denied' ? 'Sign-in denied' : 'QR code expired'}</span>
                      <button type="button" className="btn btn-primary btn-small" onClick={() => setQrNonce((n) => n + 1)}>
                        Refresh QR
                      </button>
                    </div>
                  ) : null}
                  {qrState === 'unavailable' ? (
                    <div className="qr-overlay">
                      <span>QR login is unavailable right now.</span>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setQrNonce((n) => n + 1)}>
                        Try again
                      </button>
                    </div>
                  ) : null}
                </div>
                <div className="auth-side-title">Log in with QR Code</div>
                <p className="auth-side-sub">
                  {qrState === 'pending' || qrState === 'approved'
                    ? 'Scan with Parallax on your phone to log in instantly.'
                    : qrState === 'expired' || qrState === 'denied'
                      ? 'That code is no longer valid. Refresh it to try again.'
                      : 'Scan with Parallax on your phone to log in instantly.'}
                </p>
                <button type="button" className="auth-passkey" disabled={passkeyBusy} onClick={passkeyLoginNow}>
                  <PasskeyIcon size={18} />
                  <span>{passkeyBusy ? 'Waiting for your passkey…' : 'Sign in with a Passkey'}</span>
                </button>
              </>
            )}
          </aside>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function AuthScaffold({ children, tagline = 'Different angles. Same room.' }) {
  return (
    <div className="auth-page">
      <AuthArt />
      <div className="auth-wrap">
        <div className="auth-brand">
          <ParallaxMark size={42} />
          <span className="auth-brand-name">Parallax</span>
        </div>
        <div className="auth-card auth-card-single">
          <div className="auth-main">{children}</div>
        </div>
        <p className="auth-tagline">{tagline}</p>
      </div>
    </div>
  );
}

function ForgotPasswordPage({ navigate }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      // The server answers identically for known and unknown emails, and the
      // UI copy stays uniform too so this page can't be used to enumerate.
      await requestPasswordReset(email.trim());
      setSent(true);
    } catch (err) {
      if (err && err.status === 429) {
        // Rate-limited: keep the response uniform and just ask them to wait.
        setSent(true);
        setError('Too many attempts — please wait a moment before trying again.');
      } else {
        setError((err && err.message) || 'Something went wrong. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthScaffold>
      <h1>Forgot your password?</h1>
      <p className="auth-sub">Enter the email on your account and we'll send you a link to reset your password.</p>
      {error ? (
        <div className="auth-error" role="alert">
          {error}
        </div>
      ) : null}
      {sent ? (
        <div className="auth-notice auth-sent" role="status">
          If an account exists for <strong>{email.trim()}</strong>, we've sent instructions to reset your password. Check your
          inbox.
        </div>
      ) : (
        <form onSubmit={submit} autoComplete="on">
          <label htmlFor="forgot-email">
            EMAIL <span className="req">*</span>
          </label>
          <input
            id="forgot-email"
            name="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            autoFocus
            required
          />
          <button type="submit" className="btn btn-primary auth-submit" disabled={busy || !email.trim()}>
            {busy ? 'Sending…' : 'Send Reset Link'}
          </button>
        </form>
      )}
      <p className="auth-switch">
        <a
          href="/reset-password"
          onClick={(e) => {
            e.preventDefault();
            navigate('/reset-password');
          }}
        >
          I have a reset token
        </a>
      </p>
      <p className="auth-switch">
        <a
          href="/login"
          onClick={(e) => {
            e.preventDefault();
            navigate('/login');
          }}
        >
          Back to Log In
        </a>
      </p>
    </AuthScaffold>
  );
}

function ResetPasswordPage({ initialToken = '', navigate, setNotice }) {
  const [token, setToken] = useState(initialToken || '');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (!token.trim()) {
      setError('Paste the reset token from your email.');
      return;
    }
    if (pw.length < 8) {
      setError('Your new password needs at least 8 characters.');
      return;
    }
    if (pw !== pw2) {
      setError("Those passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      await confirmPasswordReset(token.trim(), pw);
      setNotice && setNotice('Password updated. Log in with your new password.');
      navigate('/login');
    } catch (err) {
      setError(
        err && err.status === 429
          ? 'That reset token is invalid or expired, or there were too many attempts — wait a moment and try again.'
          : (err && err.message) || 'That reset token is invalid or expired.'
      );
      setBusy(false);
    }
  }

  return (
    <AuthScaffold>
      <h1>Reset your password</h1>
      <p className="auth-sub">Paste the token from your reset email and choose a new password.</p>
      {error ? (
        <div className="auth-error" role="alert">
          {error}
        </div>
      ) : null}
      <form onSubmit={submit} autoComplete="off">
        <label htmlFor="reset-token">
          RESET TOKEN <span className="req">*</span>
        </label>
        <input id="reset-token" value={token} onChange={(e) => setToken(e.target.value)} autoFocus={!initialToken} required />
        <label htmlFor="reset-new-password">
          NEW PASSWORD <span className="req">*</span>
        </label>
        <input
          id="reset-new-password"
          type="password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
        />
        <label htmlFor="reset-confirm-password">
          CONFIRM NEW PASSWORD <span className="req">*</span>
        </label>
        <input
          id="reset-confirm-password"
          type="password"
          value={pw2}
          onChange={(e) => setPw2(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
        />
        <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
          {busy ? 'Saving…' : 'Reset Password'}
        </button>
      </form>
      <p className="auth-switch">
        <a
          href="/login"
          onClick={(e) => {
            e.preventDefault();
            navigate('/login');
          }}
        >
          Back to Log In
        </a>
      </p>
    </AuthScaffold>
  );
}

function FinishSignupPage({ ticket, onAuth, navigate, setNotice }) {
  const [info, setInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatar, setAvatar] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    if (!ticket) {
      setLoadError('Missing sign-up ticket. Please continue with Google again.');
      setLoading(false);
      return undefined;
    }
    fetchGoogleSignupTicket(ticket)
      .then((res) => {
        if (!alive) return;
        setInfo(res);
        setUsername(res.suggestedUsername || '');
        setDisplayName(res.name || '');
        setAvatar(res.picture || '');
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadError((err && err.message) || 'This sign-up link expired. Please continue with Google again.');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ticket]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const e = sp.get('google_error_message') || sp.get('google_error');
    if (e) setError(String(e).replace(/_/g, ' '));
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    const cleanUsername = username.trim();
    if (!/^[a-zA-Z0-9._-]{2,32}$/.test(cleanUsername)) {
      setError('Username must be 2-32 characters: letters, numbers, dots, dashes, underscores');
      return;
    }
    if (displayName.trim().length > 32) {
      setError('Display name must be at most 32 characters');
      return;
    }
    setBusy(true);
    try {
      const res = await completeGoogleSignup({
        signupTicket: ticket,
        username: cleanUsername,
        displayName: displayName.trim() || cleanUsername,
      });
      if (res && res.token && typeof onAuth === 'function') {
        const remember = true;
        onAuth(res.token, res.user, { remember, account: res });
        setNotice && setNotice('Welcome to Parallax!');
        const dest = res.returnTo && res.returnTo !== '/' ? res.returnTo : '/';
        navigate(dest, { replace: true });
      }
    } catch (err) {
      setError((err && err.message) || 'Could not finish signing up. Please try again.');
      setBusy(false);
    }
  }

  return (
    <AuthScaffold>
      <div className="auth-head">
        <h1>Finish signing up</h1>
        <p className="auth-sub">Pick a username and display name for your new Parallax account.</p>
      </div>
      {loading ? (
        <div className="auth-notice"><Spinner size={22} /> Loading…</div>
      ) : loadError ? (
        <>
          <div className="auth-error" role="alert">{loadError}</div>
          <p className="auth-switch">
            <a href="/login" onClick={(e) => { e.preventDefault(); navigate('/login'); }}>
              Back to login
            </a>
          </p>
        </>
      ) : (
        <form className="auth-form" onSubmit={submit} data-testid="finish-signup-form">
          <div className="finish-signup-preview">
            {avatar ? (
              <img className="finish-signup-avatar" src={avatar} alt="" referrerPolicy="no-referrer" />
            ) : (
              <span className="finish-signup-avatar finish-signup-avatar-fallback">
                {(displayName || username || info?.email || '?').slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="finish-signup-meta">
              <div className="finish-signup-name">{displayName.trim() || username.trim() || 'Your name'}</div>
              <div className="finish-signup-email">{info?.email}</div>
            </div>
          </div>
          {error ? (
            <div className="auth-error" role="alert" data-testid="finish-signup-error">
              {error}
            </div>
          ) : null}
          <label className="auth-field">
            <span>Username</span>
            <input
              name="username"
              autoFocus
              aria-label="Username"
              autoComplete="username"
              maxLength={32}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={busy}
            />
          </label>
          <label className="auth-field">
            <span>Display Name</span>
            <input
              name="displayName"
              aria-label="Display name"
              maxLength={32}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={busy}
            />
          </label>
          <button type="submit" className="btn btn-primary auth-submit" disabled={busy} data-testid="finish-signup-submit">
            {busy ? 'Creating your account…' : 'Finish signing up'}
          </button>
          <p className="auth-switch">
            Already have an account?{' '}
            <a href="/login" onClick={(e) => { e.preventDefault(); navigate('/login'); }}>
              Log In
            </a>
          </p>
        </form>
      )}
    </AuthScaffold>
  );
}

function VerifyEmailPage({ initialToken = '', navigate, setNotice, user, onVerified, resend }) {
  const [token, setToken] = useState(initialToken || '');
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');
  const [notice, setLocalNotice] = useState('');

  async function confirm() {
    setError('');
    if (!token.trim()) {
      setError('Enter the verification token from your email.');
      return;
    }
    setState('busy');
    try {
      const res = await confirmEmailVerification(token.trim());
      setState('done');
      setNotice && setNotice('Email verified.');
      // The signed-in account becomes usable immediately.
      if (typeof onVerified === 'function') onVerified(res && res.user);
    } catch (err) {
      setError((err && err.message) || 'That verification token is invalid or expired.');
      setState('idle');
    }
  }

  // Auto-confirm when the page was opened from the emailed link.
  useEffect(() => {
    if (!initialToken) return undefined;
    let alive = true;
    setState('busy');
    confirmEmailVerification(initialToken.trim())
      .then((res) => {
        if (!alive) return;
        setState('done');
        setNotice && setNotice('Email verified.');
        if (typeof onVerified === 'function') onVerified(res && res.user);
      })
      .catch((err) => {
        if (!alive) return;
        setError((err && err.message) || 'That verification token is invalid or expired.');
        setState('idle');
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialToken]);

  async function resendNow() {
    if (!resend) return;
    setError('');
    setLocalNotice('');
    setState('resending');
    try {
      const out = await resend();
      setLocalNotice(
        out && out.delivery === 'sent'
          ? 'Verification email sent. Check your inbox.'
          : 'Verification email sent. Check your inbox (delivery may be logged only on this server).'
      );
      setState('idle');
    } catch (err) {
      setError((err && err.message) || 'Could not send the verification email.');
      setState('idle');
    }
  }

  const pending = user && user.emailVerified === false;

  return (
    <AuthScaffold>
      <h1>Verify your email</h1>
      {state === 'done' ? (
        <>
          <div className="auth-notice auth-sent" role="status">
            Your email is verified. You can head back to Parallax.
          </div>
          <button
            type="button"
            className="btn btn-primary auth-submit"
            onClick={() => navigate(user ? '/' : '/login')}
          >
            Continue
          </button>
        </>
      ) : (
        <>
          {pending ? (
            <p className="auth-sub">
              We sent a verification link to <strong>{user.email}</strong>. Open it to activate your account. The link expires in
              24 hours.
            </p>
          ) : (
            <p className="auth-sub">Paste your verification token to finish verifying your email.</p>
          )}
          {error ? (
            <div className="auth-error" role="alert">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="auth-notice auth-sent" role="status">
              {notice}
            </div>
          ) : null}
          {pending ? (
            <button type="button" className="btn btn-primary auth-submit" disabled={state !== 'idle'} onClick={resendNow}>
              {state === 'resending' ? 'Sending…' : 'Resend Verification Email'}
            </button>
          ) : null}
          <p className="auth-sub">Or paste the token from the email:</p>
          <label htmlFor="verify-token">VERIFICATION TOKEN</label>
          <input id="verify-token" value={token} onChange={(e) => setToken(e.target.value)} autoFocus={!initialToken && !pending} />
          <button type="button" className="btn btn-primary auth-submit" disabled={state !== 'idle' && state !== 'resending'} onClick={confirm}>
            {state === 'busy' ? 'Verifying…' : 'Verify Email'}
          </button>
          <p className="auth-switch">
            <a
              href="/login"
              onClick={(e) => {
                e.preventDefault();
                navigate('/login');
              }}
            >
              Back to Log In
            </a>
          </p>
        </>
      )}
    </AuthScaffold>
  );
}

function QrApprovePage({ id, code, navigate, user }) {
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');

  async function approve() {
    setError('');
    setState('busy');
    try {
      await approveQrLogin(id, code);
      setState('approved');
    } catch (err) {
      setError((err && err.message) || 'Could not approve that sign-in.');
      setState('idle');
    }
  }

  async function deny() {
    setError('');
    setState('busy');
    try {
      await denyQrLogin(id, code);
      setState('denied');
    } catch (err) {
      setError((err && err.message) || 'Could not deny that sign-in.');
      setState('idle');
    }
  }

  return (
    <AuthScaffold>
      {state === 'approved' ? (
        <>
          <h1>Device approved</h1>
          <p className="auth-sub">You can head back to your computer — it will be signed in in a moment.</p>
          <button type="button" className="btn btn-primary auth-submit" onClick={() => navigate('/')}>
            Continue to Parallax
          </button>
        </>
      ) : state === 'denied' ? (
        <>
          <h1>Sign-in denied</h1>
          <p className="auth-sub">No one was signed in. If that wasn't you, your account is still safe.</p>
          <button type="button" className="btn btn-primary auth-submit" onClick={() => navigate('/')}>
            Continue to Parallax
          </button>
        </>
      ) : (
        <>
          <h1>Approve QR sign-in?</h1>
          <p className="auth-sub">
            A device is trying to log in as <strong>{(user && (user.displayName || user.username)) || 'your account'}</strong>.
            Only approve this if it's your device.
          </p>
          {error ? (
            <div className="auth-error" role="alert">
              {error}
            </div>
          ) : null}
          <div className="qr-approve-actions">
            <button type="button" className="btn btn-primary auth-submit" disabled={state === 'busy'} onClick={approve}>
              {state === 'busy' ? 'Working…' : 'Approve Sign-In'}
            </button>
            <button type="button" className="btn btn-danger auth-submit" disabled={state === 'busy'} onClick={deny}>
              Deny
            </button>
          </div>
        </>
      )}
    </AuthScaffold>
  );
}

function NotFound({ navigate }) {
  return (
    <div className="splash notfound">
      <div className="notfound-code">404</div>
      <p>This page drifted away.</p>
      <button className="btn btn-primary" onClick={() => navigate('/')}>
        Back to Parallax
      </button>
    </div>
  );
}

function InviteLandingPage({ code, token, user, navigate }) {
  const [invite, setInvite] = useState(null);
  const [banner, setBanner] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!invite || !invite.guild || !invite.guild.id) return undefined;
    if (invite.guild.banner) {
      setBanner(invite.guild.banner);
      return undefined;
    }
    let alive = true;
    (async () => {
      let found = null;
      try {
        const card = await fetchDiscoveryGuild(invite.guild.id);
        if (card && card.banner) found = card.banner;
      } catch {
        /* not discoverable / no public banner */
      }
      if (!found && token) {
        try {
          const full = await fetchGuild(invite.guild.id);
          if (full && full.banner) found = full.banner;
        } catch {
          /* not a member yet */
        }
      }
      if (alive) setBanner(found);
    })();
    return () => {
      alive = false;
    };
  }, [invite, token]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    fetchInvite(code)
      .then((inv) => {
        if (alive) setInvite(inv || null);
      })
      .catch((err) => {
        if (alive) setError(err.message || "That invite's expired or wrong.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [code]);

  async function join() {
    if (!token || !user) {
      storageSet('pending_invite', code);
      navigate('/login');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const guild = await joinInvite(code);
      const ch = (guild && guild.channels && guild.channels[0]) || null;
      window.location.href = guild ? `/channels/${guild.id}${ch ? `/${ch.id}` : ''}` : '/';
    } catch (err) {
      setError(err.message || "That invite's expired or wrong.");
      setBusy(false);
    }
  }

  return (
    <div className="invite-landing" data-testid="invite-landing">
      <div className="invite-landing-brand">
        <ParallaxMark size={36} />
        <span>Parallax</span>
      </div>
      <div className="invite-landing-card">
        {loading ? (
          <div className="invite-landing-loading">
            <Spinner size={32} />
            <span>Looking up that invite…</span>
          </div>
        ) : error || !invite ? (
          <div className="invite-landing-error">
            <h1>That invite's expired or wrong.</h1>
            <p>Ask for a fresh link, or head back to Parallax.</p>
            <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
              Back to Parallax
            </button>
          </div>
        ) : (
          <>
            {banner ? (
              <div
                className="invite-landing-banner"
                data-testid="invite-landing-banner"
                style={{ backgroundImage: `url(${mediaUrl(banner)})` }}
              />
            ) : null}
            <div className="invite-landing-kicker">You've been invited to join</div>
            <div className="invite-landing-guild">
              <div className="invite-landing-icon">
                {invite.guild && invite.guild.icon ? (
                  <img src={mediaUrl(invite.guild.icon)} alt="" />
                ) : (
                  <span>{(invite.guild?.name || '?').slice(0, 2).toUpperCase()}</span>
                )}
              </div>
              <div>
                <h1>{invite.guild?.name || 'A Parallax server'}</h1>
                <p>
                  {invite.channel ? `#${invite.channel.name}` : 'A new place to hang out'}
                  {invite.inviter ? ` · invited by ${invite.inviter.displayName || invite.inviter.username}` : ''}
                </p>
              </div>
            </div>
            <div className="invite-landing-actions">
              {token && user ? (
                <button type="button" className="btn btn-primary" disabled={busy} onClick={join}>
                  {busy ? 'Joining…' : 'Join Server'}
                </button>
              ) : (
                <>
                  <button type="button" className="btn btn-primary" onClick={join}>
                    Log In to Join
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      storageSet('pending_invite', code);
                      navigate('/register');
                    }}
                  >
                    Create an account
                  </button>
                </>
              )}
            </div>
            {error ? <div className="auth-error">{error}</div> : null}
          </>
        )}
      </div>
      <p className="auth-tagline">Different angles. Same room.</p>
    </div>
  );
}

export default function App() {
  const [path, navigate] = usePath();
  const route = parseRoute(path);
  const [token, setTokenState] = useState(() => getToken());
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(() => !!getToken());
  const [notice, setNotice] = useState('');
  const [inviteCode, setInviteCode] = useState(null);
  const [toast, setToast] = useState(null);
  const [accounts, setAccounts] = useState(() => listAccounts());
  const [theme, setThemeState] = useState(() => loadTheme());
  const toastTimer = React.useRef(null);
  const showToast = useCallback((msg, kind) => {
    if (!msg) return;
    setToast({ msg: String(msg), kind: kind || 'info' });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);
  useEffect(() => () => toastTimer.current && clearTimeout(toastTimer.current), []);
  const toastEl = toast ? (
    <div className={`toast ${toast.kind || 'info'}`} role="status">
      {toast.msg}
    </div>
  ) : null;

  useEffect(() => {
    applyTheme(theme);
    applyAppearancePrefs(loadAppearancePrefs(), theme);
    if (theme !== 'sync') return undefined;
    let mq;
    try {
      mq = window.matchMedia('(prefers-color-scheme: dark)');
    } catch {
      return undefined;
    }
    const onChange = () => applyTheme('sync');
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else if (mq.removeListener) mq.removeListener(onChange);
    };
  }, [theme]);

  const setTheme = useCallback((id) => {
    setThemeState(applyTheme(id));
  }, []);

  useEffect(() => {
    if (!token) {
      setChecking(false);
      return undefined;
    }
    let cancelled = false;
    setChecking(true);
    fetchMe()
      .then((me) => {
        if (!cancelled) setUser(me);
      })
      .catch(() => {
        if (cancelled) return;
        // Expired/invalid session — drop it.
        setToken('');
        setTokenState('');
        setUser(null);
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Silent token renewal: refresh shortly before the JWT expires so long-lived
  // sessions (including tabs that were offline) are not logged out.
  useEffect(() => {
    if (!token || !user) return undefined;
    let timer = null;
    let cancelled = false;
    let expMs = 0;
    try {
      const parts = String(token).split('.');
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
      expMs = Number(payload.exp) * 1000;
    } catch {
      expMs = 0;
    }
    if (!expMs) return undefined;
    const remaining = expMs - Date.now();
    if (remaining <= 0) return undefined;
    const lead = Math.min(remaining / 2, 24 * 60 * 60 * 1000);
    const delay = Math.max(5000, remaining - lead);
    // setTimeout overflows above 2^31-1 ms (~24.8 days) and would fire at once,
    // so long TTLs are chunked until we're inside the refresh window.
    const MAX_TIMEOUT = 2000000000;
    const refresh = async () => {
      const left = expMs - Date.now();
      const leftLead = Math.min(left / 2, 24 * 60 * 60 * 1000);
      const wait = Math.max(5000, left - leftLead);
      if (left > leftLead + 60000 && wait > MAX_TIMEOUT) {
        timer = setTimeout(refresh, MAX_TIMEOUT);
        return;
      }
      try {
        const res = await api('/api/auth/refresh', { method: 'POST', token });
        if (!cancelled && res && res.token) {
          const remember = !!storageGet('token');
          setToken(res.token, { remember });
          setTokenState(res.token);
          if (user && user.id) {
            touchAccountToken(user.id, res.token);
            setAccounts(listAccounts());
          }
        }
      } catch {
        /* keep the session; a real 401 will be handled by the unauthorized listener */
      }
    };
    timer = setTimeout(refresh, Math.min(delay, MAX_TIMEOUT));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token, user]);

  // Keep the account switcher store in step with the loaded session: sessions
  // restored from a stored token still belong in the switcher list.
  useEffect(() => {
    if (!user || !user.id || !token) return;
    const list = listAccounts();
    const cur = list.find((a) => a.id === user.id);
    if (!cur) setAccounts(saveAccount(user, token));
    else if (cur.token !== token) {
      touchAccountToken(user.id, token);
      setAccounts(listAccounts());
    }
  }, [user, token]);

  const onAuth = useCallback(
    (newToken, newUser, opts) => {
      setToken(newToken, opts || {});
      setTokenState(newToken);
      setUser(newUser);
      if (newUser && newUser.id) setAccounts(saveAccount(newUser, newToken));
      setNotice('');
      // Compulsory email verification: land on the verify screen until confirmed.
      if (newUser && newUser.emailVerified === false && !newUser.bot) {
        navigate('/verify-email', { replace: true });
      }
    },
    [navigate]
  );

  const clearSession = useCallback(
    (message) => {
      setToken('');
      setTokenState('');
      setUser(null);
      if (message) setNotice(message);
      navigate('/login', { replace: true });
    },
    [navigate]
  );

  const onLogout = useCallback(
    async (options = {}) => {
      const all = !!(options && options.all);
      const localOnly = !!(options && options.local);
      if (!localOnly && getToken()) {
        try {
          if (all) await logoutAllSessions();
          else await logoutSession();
        } catch {
          /* even if the session was already gone, still clear locally */
        }
      }
      if (user && user.id) setAccounts(removeAccount(user.id));
      clearSession();
    },
    [clearSession]
  );

  const onUnauthorized = useCallback(() => {
    clearSession('Your session expired. Please log in again.');
  }, [clearSession]);

  // Any authenticated REST call that comes back 401 clears the local session.
  useEffect(() => {
    const handler = () => {
      if (getToken()) onUnauthorized();
    };
    window.addEventListener('parallax:unauthorized', handler);
    return () => window.removeEventListener('parallax:unauthorized', handler);
  }, [onUnauthorized]);

  // Invite links: hold the code until the user is authenticated.
  useEffect(() => {
    if (route.name === 'invite') {
      setInviteCode(route.code);
      storageSet('pending_invite', route.code);
      if (!getToken()) {
        setNotice(`Sign in or create an account to accept this invite (code ${route.code}).`);
        navigate('/login', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    } else if (route.name === 'join') {
      setInviteCode(route.code);
      storageSet('pending_invite', route.code);
    }
  }, [route.name, route.code, navigate]);

  // Google OAuth returns to the SPA with a one-time ?google_ticket=...; swap it
  // for a normal session token and drop the parameter from the URL.
  useEffect(() => {
    if (!path) return undefined;
    const sp = new URLSearchParams(window.location.search);
    const ticket = sp.get('google_ticket');
    if (!ticket) return undefined;
    sp.delete('google_ticket');
    const clean = window.location.pathname + (sp.toString() ? `?${sp.toString()}` : '');
    window.history.replaceState(null, '', clean);
    exchangeGoogleTicket(ticket)
      .then((res) => {
        if (res && res.token) {
          onAuth(res.token, res.user);
          if (res.user && res.user.emailVerified === false) navigate('/verify-email', { replace: true });
          else if (res.returnTo && res.returnTo !== '/') navigate(res.returnTo, { replace: true });
        }
      })
      .catch((err) => {
        setNotice((err && err.message) || 'Google sign-in failed. Please try again.');
        navigate('/login', { replace: true });
      });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const onSwitchAccount = useCallback(
    (id) => {
      const entry = listAccounts().find((a) => a.id === id);
      if (!entry || !entry.token) return false;
      setToken(entry.token, { remember: true });
      setTokenState(entry.token);
      setUser(null);
      setNotice('');
      return true;
    },
    []
  );

  const onAddAccount = useCallback(() => {
    // Keep the current session's token in the local account list but detach the
    // active session so the login screen can sign in as someone else.
    if (user && user.id && token) setAccounts(saveAccount(user, token));
    setToken('');
    setTokenState('');
    setUser(null);
    setNotice('');
    navigate('/login', { replace: true });
  }, [user, token, navigate]);

  const onRemoveAccount = useCallback(
    (id) => {
      const next = removeAccount(id);
      setAccounts(next);
      if (user && user.id === id) clearSession();
      return next;
    },
    [user, clearSession]
  );

  if (checking) return <Splash />;

  // Compulsory email verification: an unverified session only sees the gate.
  const unverified = !!(token && user && user.emailVerified === false && !user.bot);
  if (unverified && route.name !== 'verify-email') {
    return (
      <>
        <VerifyEmailPage
          initialToken=""
          navigate={navigate}
          setNotice={setNotice}
          user={user}
          resend={resendEmailVerification}
          onVerified={(updated) => {
            if (updated) setUser(updated);
            else fetchMe().then(setUser).catch(() => {});
          }}
        />
        {toastEl}
      </>
    );
  }

  if (route.name === 'login' || route.name === 'register') {
    if (token && user) {
      // Already signed in.
      navigate(user.emailVerified === false ? '/verify-email' : '/', { replace: true });
      return <Splash />;
    }
    return <AuthPage mode={route.name} onAuth={onAuth} navigate={navigate} notice={notice} inviteCode={inviteCode} />;
  }

  if (route.name === 'forgot') return <ForgotPasswordPage navigate={navigate} />;
  if (route.name === 'terms' || route.name === 'privacy' || route.name === 'support') {
    return <LegalPage page={route.name} navigate={navigate} />;
  }
  if (route.name === 'discover') {
    return (
      <>
        <DiscoveryView navigate={navigate} user={user} toast={showToast} />
        {toastEl}
      </>
    );
  }
  if (route.name === 'vanity') {
    return (
      <>
        <VanityPage code={route.code} user={user} navigate={navigate} toast={showToast} />
        {toastEl}
      </>
    );
  }
  if (route.name === 'join') {
    return <InviteLandingPage code={route.code} token={token} user={user} navigate={navigate} />;
  }
  if (route.name === 'reset')
    return <ResetPasswordPage initialToken={route.token} navigate={navigate} setNotice={setNotice} />;
  if (route.name === 'finish-signup')
    return (
      <FinishSignupPage
        ticket={route.ticket}
        onAuth={onAuth}
        navigate={navigate}
        setNotice={setNotice}
      />
    );
  if (route.name === 'verify-email')
    return (
      <VerifyEmailPage
        initialToken={route.token}
        navigate={navigate}
        setNotice={setNotice}
        user={user}
        resend={token ? resendEmailVerification : null}
        onVerified={(updated) => {
          if (updated) setUser(updated);
          else if (token) fetchMe().then(setUser).catch(() => {});
        }}
      />
    );
  if (route.name === 'qr') {
    if (!token || !user) {
      return (
        <AuthPage
          mode="login"
          onAuth={onAuth}
          navigate={navigate}
          notice="Log in to approve this QR sign-in."
        />
      );
    }
    return <QrApprovePage id={route.id} code={route.code} navigate={navigate} user={user} />;
  }

  if (route.name === 'notfound') return <NotFound navigate={navigate} />;

  if (!token || !user) {
    return <AuthPage mode="login" onAuth={onAuth} navigate={navigate} notice={notice} />;
  }

  return (
    <>
      <AppShell
        token={token}
        user={user}
        onUserUpdate={setUser}
        view={route.view || null}
        friendsTab={route.friendsTab || null}
        dmId={route.dmId || null}
        guildId={route.guildId}
        channelId={route.channelId}
        messageId={route.messageId}
        navigate={navigate}
        onLogout={onLogout}
        onUnauthorized={onUnauthorized}
        accounts={accounts}
        currentToken={token}
        onSwitchAccount={onSwitchAccount}
        onAddAccount={onAddAccount}
        onRemoveAccount={onRemoveAccount}
        pendingInvite={inviteCode}
        onInviteConsumed={() => setInviteCode(null)}
        theme={theme}
        onThemeChange={setTheme}
      />
      {toastEl}
    </>
  );
}
