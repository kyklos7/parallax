import React, { useState } from 'react';
import { ParallaxMark, Spinner } from '../icons.jsx';
import { createGuild } from '../api.js';
import { STARTER_TEMPLATES, applyStarterTemplate } from '../lib/serverTemplates.js';

export default function StarterTemplatesPage({ user, navigate, toast }) {
  const [busyId, setBusyId] = useState(null);

  async function useTemplate(tpl) {
    if (!user) {
      navigate('/login');
      return;
    }
    if (busyId) return;
    setBusyId(tpl.id);
    try {
      const guild = await createGuild(`${tpl.name} Server`);
      const full = await applyStarterTemplate(guild, tpl.id);
      toast?.(`Created ${full.name || guild.name}`, 'success');
      const first = (full.channels || []).find((c) => c.name === 'general') || (full.channels || [])[0];
      navigate(first ? `/channels/${full.id}/${first.id}` : `/channels/${full.id}`);
    } catch (err) {
      toast?.(err.message || 'Could not create that server');
      setBusyId(null);
    }
  }

  return (
    <div className="public-preview-page templates-gallery-page" data-testid="templates-gallery">
      <header className="discover-head">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => navigate(user ? '/' : '/login')}>
          ← Back
        </button>
        <div className="discover-brand">
          <ParallaxMark size={28} />
          <span>Server Templates</span>
        </div>
        <span className="discover-head-spacer" />
      </header>
      <main className="templates-gallery">
        <div className="templates-gallery-head">
          <h1>Start a server in one click</h1>
          <p>
            Pick a starter layout — channels, categories and voice rooms are created for you. Every server can be
            customised afterwards, and you can also snapshot any existing server from Server Settings → Templates.
          </p>
        </div>
        <div className="templates-grid" data-testid="templates-grid">
          {STARTER_TEMPLATES.map((tpl) => (
            <article className="template-card" key={tpl.id} data-template-id={tpl.id}>
              <div className="template-card-emoji" aria-hidden="true">
                {tpl.emoji}
              </div>
              <h2>{tpl.name}</h2>
              <div className="template-card-tagline">{tpl.tagline}</div>
              <p className="template-card-desc">{tpl.description}</p>
              <ul className="template-card-channels">
                {tpl.channels.map((c) => (
                  <li key={c.name}>
                    {c.type === 2 || c.type === 13 ? '🔊' : '# '}
                    {c.name}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyId === tpl.id}
                data-testid={`use-template-${tpl.id}`}
                onClick={() => useTemplate(tpl)}
              >
                {busyId === tpl.id ? (
                  <>
                    <Spinner size={16} /> Creating…
                  </>
                ) : (
                  `Use ${tpl.name}`
                )}
              </button>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
