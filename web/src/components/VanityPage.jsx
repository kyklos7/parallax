import React, { useEffect, useState } from 'react';
import { fetchVanity, joinDiscoveredGuild, mediaUrl } from '../api.js';
import { ParallaxMark, Spinner } from '../icons.jsx';

export default function VanityPage({ code, user, navigate, toast }) {
  const [state, setState] = useState({ loading: true, guild: null, error: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setState({ loading: true, guild: null, error: '' });
    fetchVanity(code)
      .then((g) => alive && setState({ loading: false, guild: g, error: '' }))
      .catch((err) => alive && setState({ loading: false, guild: null, error: err.message || 'Unknown Vanity URL' }));
    return () => {
      alive = false;
    };
  }, [code]);

  async function join() {
    if (!user) {
      navigate('/login');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const res = await joinDiscoveredGuild(state.guild.id);
      toast?.(`Joined ${state.guild.name}`, 'success');
      navigate(res && res.id ? `/channels/${res.id}` : '/');
    } catch (err) {
      toast?.(err.message || 'Could not join that server');
    } finally {
      setBusy(false);
    }
  }

  const g = state.guild;
  return (
    <div className="public-preview-page" data-testid="vanity-page">
      <header className="discover-head">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => navigate(user ? '/' : '/login')}>
          ← Back
        </button>
        <div className="discover-brand">
          <ParallaxMark size={28} />
          <span>parallax.kyklos.dev/{code}</span>
        </div>
        <span className="discover-head-spacer" />
      </header>
      <main className="public-preview-card">
        {state.loading ? (
          <div className="discover-loading">
            <Spinner size={30} />
          </div>
        ) : state.error ? (
          <div className="discover-empty">
            <h2>That link doesn't point anywhere.</h2>
            <p>Check the spelling, or ask for a fresh invite.</p>
          </div>
        ) : (
          <>
            {g.banner ? (
              <div
                className="public-preview-banner"
                data-testid="public-preview-banner"
                style={{ backgroundImage: `url(${mediaUrl(g.banner)})` }}
              />
            ) : null}
            <div className="public-preview-head">
              <span className="discover-icon" style={{ width: 80, height: 80 }}>
                {g.icon ? <img src={mediaUrl(g.icon)} alt="" /> : (g.name || '?').slice(0, 2).toUpperCase()}
              </span>
              <div>
                <h1>{g.name}</h1>
                <p>{g.description || 'A public place to hang out.'}</p>
                <span className="discover-card-meta">
                  {g.memberCount || 0} member{g.memberCount === 1 ? '' : 's'}
                  {g.category ? ` · ${g.category}` : ''}
                </span>
              </div>
            </div>
            {g.tags && g.tags.length ? (
              <div className="discover-tags">
                {g.tags.map((t) => (
                  <span className="discover-tag" key={t}>
                    {t}
                  </span>
                ))}
              </div>
            ) : null}
            {g.channels && g.channels.length ? (
              <>
                <div className="settings-subhead">Channels</div>
                <div className="discover-channels">
                  {g.channels.map((c) => (
                    <span key={c.id} className="discover-channel">
                      {c.type === 2 || c.type === 13 ? '🔊' : '#'} {c.name}
                    </span>
                  ))}
                </div>
              </>
            ) : null}
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={join}>
                {busy ? 'Joining…' : user ? 'Join Server' : 'Log in to Join'}
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
