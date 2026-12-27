import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import AppShell from './AppShell.jsx';
import {
  fetchMe,
  getToken,
  loginUser,
  logoutAllSessions,
  logoutSession,
  registerUser,
  setToken,
} from './api.js';
import { applyTheme, loadTheme } from './lib/theme.js';
import { storageSet } from './lib/storage.js';
import { ParallaxMark, PasskeyIcon, QrGlyph, Spinner } from './icons.jsx';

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
  if (parts[0] === 'login') return { name: 'login' };
  if (parts[0] === 'register') return { name: 'register' };
  if (parts[0] === 'invite' && parts[1]) return { name: 'invite', code: decodeURIComponent(parts[1]) };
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

function AuthPage({ mode, onAuth, navigate, notice }) {
  const isLogin = mode === 'login';
  const [values, setValues] = useState({
    email: '',
    displayName: '',
    username: '',
    password: '',
    login: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState('');

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  useEffect(() => {
    if (!isLogin) return undefined;
    let alive = true;
    QRCode.toDataURL('https://parallax.kyklos.dev/', {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 320,
      color: { dark: '#ffffffff', light: '#00000000' },
    })
      .then((url) => alive && setQr(url))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isLogin]);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      let res;
      if (isLogin) {
        res = await loginUser({ login: values.login.trim(), password: values.password });
      } else {
        res = await registerUser({
          email: values.email.trim(),
          displayName: values.displayName.trim(),
          username: values.username.trim(),
          password: values.password,
        });
      }
      onAuth(res.token, res.user);
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <AuthArt />
      <div className="auth-wrap">
        <div className="auth-brand">
          <ParallaxMark size={42} />
          <span className="auth-brand-name">Parallax</span>
        </div>
        <div className="auth-card">
          <div className="auth-main">
            {notice ? <div className="auth-notice">{notice}</div> : null}
            <h1>{isLogin ? 'Welcome back!' : 'Create an account'}</h1>
            <p className="auth-sub">
              {isLogin ? "We're so excited to see you again!" : 'Join Parallax and jump into the conversation.'}
            </p>
            {error ? (
              <div className="auth-error" role="alert">
                {error}
              </div>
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
                <a
                  className="auth-forgot"
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    setError('Password reset is coming in a later milestone. For now, ask the server owner to create a new account.');
                  }}
                >
                  Forgot your password?
                </a>
              ) : null}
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
            </form>
          </div>
          <aside className="auth-side">
            {isLogin ? (
              <>
                <div className="qr-box">
                  {qr ? (
                    <img src={qr} alt="QR code" width="156" height="156" draggable="false" />
                  ) : (
                    <div className="qr-placeholder">
                      <QrGlyph size={44} />
                    </div>
                  )}
                </div>
                <div className="auth-side-title">Log in with QR Code</div>
                <p className="auth-side-sub">Scan with Parallax on your phone to log in instantly.</p>
                <button
                  type="button"
                  className="auth-passkey"
                  onClick={() => setError('Passkey sign-in is coming in a later milestone. Use your password for now.')}
                >
                  <PasskeyIcon size={18} />
                  <span>Sign in with a Passkey</span>
                </button>
              </>
            ) : (
              <>
                <ParallaxMark size={64} />
                <div className="auth-side-title">Welcome to Parallax</div>
                <p className="auth-side-sub">A fast, free place to talk, hang out, and share your screen with your people.</p>
                <ul className="auth-side-list">
                  <li>Servers, channels &amp; DMs</li>
                  <li>Realtime chat with reactions</li>
                  <li>Voice, video &amp; screen share</li>
                  <li>All features free — no paywall</li>
                </ul>
              </>
            )}
          </aside>
        </div>
        <p className="auth-tagline">Different angles. Same room.</p>
        <div className="auth-legal">
          <span>Need help?</span>
          <i>·</i>
          <a href="#" onClick={(e) => e.preventDefault()}>
            Terms
          </a>
          <i>·</i>
          <a href="#" onClick={(e) => e.preventDefault()}>
            Privacy
          </a>
        </div>
      </div>
    </div>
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

export default function App() {
  const [path, navigate] = usePath();
  const route = parseRoute(path);
  const [token, setTokenState] = useState(() => getToken());
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(() => !!getToken());
  const [notice, setNotice] = useState('');
  const [inviteCode, setInviteCode] = useState(null);
  const [theme, setThemeState] = useState(() => loadTheme());

  useEffect(() => {
    applyTheme(theme);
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

  const onAuth = useCallback((newToken, newUser) => {
    setToken(newToken);
    setTokenState(newToken);
    setUser(newUser);
    setNotice('');
  }, []);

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
    }
  }, [route.name, route.code, navigate]);

  if (checking) return <Splash />;

  if (route.name === 'login' || route.name === 'register') {
    if (token && user) {
      // Already signed in.
      navigate('/', { replace: true });
      return <Splash />;
    }
    return <AuthPage mode={route.name} onAuth={onAuth} navigate={navigate} notice={notice} />;
  }

  if (route.name === 'notfound') return <NotFound navigate={navigate} />;

  if (!token || !user) {
    return <AuthPage mode="login" onAuth={onAuth} navigate={navigate} notice={notice} />;
  }

  return (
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
      pendingInvite={inviteCode}
      onInviteConsumed={() => setInviteCode(null)}
      theme={theme}
      onThemeChange={setTheme}
    />
  );
}
