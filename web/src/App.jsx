import React, { useCallback, useEffect, useState } from 'react';
import AppShell from './AppShell.jsx';
import { fetchMe, getToken, loginUser, registerUser, setToken } from './api.js';
import { DiscordMark, Spinner } from './icons.jsx';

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
  if (parts.length === 0) return { name: 'app', guildId: null, channelId: null };
  if (parts[0] === 'login') return { name: 'login' };
  if (parts[0] === 'register') return { name: 'register' };
  if (parts[0] === 'invite' && parts[1]) return { name: 'invite', code: decodeURIComponent(parts[1]) };
  if (parts[0] === 'channels') return { name: 'app', guildId: parts[1] || null, channelId: parts[2] || null };
  return { name: 'notfound' };
}

function Splash() {
  return (
    <div className="splash">
      <Spinner size={40} />
      <span>Connecting to PARALLAX…</span>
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

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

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
      <div className="auth-wrap">
        <div className="auth-brand">
          <DiscordMark size={42} />
          <span className="auth-brand-name">PARALLAX</span>
        </div>
        <div className="auth-card">
          {notice ? <div className="auth-notice">{notice}</div> : null}
          <h1>{isLogin ? 'Welcome back!' : 'Create an account'}</h1>
          <p className="auth-sub">
            {isLogin ? "We're so excited to see you again!" : 'Join PARALLAX and jump into the conversation.'}
          </p>
          {error ? <div className="auth-error" role="alert">{error}</div> : null}
          <form onSubmit={submit} autoComplete="on">
            {isLogin ? (
              <>
                <label htmlFor="login">EMAIL OR USERNAME <span className="req">*</span></label>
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
                <label htmlFor="email">EMAIL <span className="req">*</span></label>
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
                <label htmlFor="username">USERNAME <span className="req">*</span></label>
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
            <label htmlFor="password">PASSWORD <span className="req">*</span></label>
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
        Back to PARALLAX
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

  useEffect(() => {
    if (!token) {
      setChecking(false);
      return;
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

  const onLogout = useCallback(() => {
    setToken('');
    setTokenState('');
    setUser(null);
    navigate('/login', { replace: true });
  }, [navigate]);

  // Invite links: hold the code until the user is authenticated.
  useEffect(() => {
    if (route.name === 'invite') {
      setInviteCode(route.code);
      try {
        localStorage.setItem('parallax_pending_invite', route.code);
      } catch {
        /* ignore */
      }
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
      if (inviteCode) {
        navigate('/', { replace: true });
        return <Splash />;
      }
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
      guildId={route.guildId}
      channelId={route.channelId}
      navigate={navigate}
      onLogout={onLogout}
      pendingInvite={inviteCode}
      onInviteConsumed={() => setInviteCode(null)}
    />
  );
}
