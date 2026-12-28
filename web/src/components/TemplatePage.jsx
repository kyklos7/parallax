import React, { useEffect, useState } from 'react';
import { applyTemplate, fetchTemplate, mediaUrl } from '../api.js';
import { ParallaxMark, Spinner } from '../icons.jsx';

export default function TemplatePage({ code, user, navigate, toast }) {
  const [state, setState] = useState({ loading: true, tpl: null, error: '' });
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setState({ loading: true, tpl: null, error: '' });
    fetchTemplate(code)
      .then((tpl) => {
        if (!alive) return;
        setState({ loading: false, tpl, error: '' });
        if (tpl) setName(tpl.name || 'New Server');
      })
      .catch((err) => alive && setState({ loading: false, tpl: null, error: err.message || 'Template not found' }));
    return () => {
      alive = false;
    };
  }, [code]);

  async function useTemplate() {
    if (!user) {
      navigate('/login');
      return;
    }
    if (busy || !name.trim()) return;
    setBusy(true);
    try {
      const guild = await applyTemplate(code, name.trim());
      toast?.(`Created ${guild.name}`, 'success');
      navigate(guild && guild.id ? `/channels/${guild.id}` : '/');
    } catch (err) {
      toast?.(err.message || 'Could not use that template');
    } finally {
      setBusy(false);
    }
  }

  const tpl = state.tpl;
  const snapshot = tpl?.snapshot || {};
  return (
    <div className="public-preview-page" data-testid="template-page">
      <header className="discover-head">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => navigate(user ? '/' : '/login')}>
          ← Back
        </button>
        <div className="discover-brand">
          <ParallaxMark size={28} />
          <span>Server Template</span>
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
            <h2>That template isn't available.</h2>
            <p>{state.error}</p>
          </div>
        ) : (
          <>
            <div className="public-preview-head">
              <span className="discover-icon" style={{ width: 72, height: 72 }}>
                {snapshot.icon ? <img src={mediaUrl(snapshot.icon)} alt="" /> : (snapshot.name || '?').slice(0, 2).toUpperCase()}
              </span>
              <div>
                <h1>{tpl.name || snapshot.name || 'Server template'}</h1>
                <p>{tpl.description || snapshot.description || 'A ready-made server layout.'}</p>
                <span className="discover-card-meta">
                  Used {tpl.uses || 0} time{tpl.uses === 1 ? '' : 's'}
                </span>
              </div>
            </div>
            <div className="public-preview-stats">
              <div><strong>{(snapshot.roles || []).length}</strong><span>Roles</span></div>
              <div><strong>{(snapshot.channels || []).length}</strong><span>Channels</span></div>
              <div><strong>{(snapshot.channels || []).filter((c) => c.type === 4).length}</strong><span>Categories</span></div>
            </div>
            {(snapshot.channels || []).length ? (
              <>
                <div className="settings-subhead">Channels</div>
                <div className="discover-channels">
                  {snapshot.channels.slice(0, 20).map((c, i) => (
                    <span key={i} className="discover-channel">
                      {c.type === 4 ? '▾' : c.type === 2 || c.type === 13 ? '🔊' : '#'} {c.name}
                    </span>
                  ))}
                </div>
              </>
            ) : null}
            <div className="field public-preview-field">
              <label htmlFor="template-server-name">SERVER NAME</label>
              <input
                id="template-server-name"
                value={name}
                maxLength={100}
                onChange={(e) => setName(e.target.value)}
                placeholder="New Server"
              />
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={useTemplate}>
                {busy ? 'Creating…' : user ? 'Use Template' : 'Log in to Use Template'}
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
