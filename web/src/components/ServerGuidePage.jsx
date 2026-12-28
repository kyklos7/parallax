import React, { useEffect, useState } from 'react';
import { ParallaxMark, Spinner } from '../icons.jsx';
import { fetchGuild, fetchOnboarding, mediaUrl } from '../api.js';

function channelName(guild, c) {
  const id = typeof c === 'string' ? c : c && (c.channelId || c.id);
  const ch = (guild.channels || []).find((x) => String(x.id) === String(id));
  return ch ? `# ${ch.name}` : 'channel';
}

export default function ServerGuidePage({ guildId, token, navigate, toast }) {
  const [state, setState] = useState({ loading: true, guild: null, onboarding: null, error: '' });

  useEffect(() => {
    if (!token) {
      navigate('/login');
      return undefined;
    }
    let alive = true;
    setState({ loading: true, guild: null, onboarding: null, error: '' });
    Promise.all([fetchGuild(guildId), fetchOnboarding(guildId).catch(() => null)])
      .then(([guild, onboarding]) => {
        if (alive) setState({ loading: false, guild, onboarding, error: '' });
      })
      .catch((err) => {
        if (alive) setState({ loading: false, guild: null, onboarding: null, error: err.message || 'Could not load this server guide' });
      });
    return () => {
      alive = false;
    };
  }, [guildId, token, navigate]);

  const guild = state.guild;
  const onb = state.onboarding;
  const roles = (guild && guild.roles) || [];
  const prompts = (onb && Array.isArray(onb.prompts) ? onb.prompts : []).filter(
    (p) => p && Array.isArray(p.options) && p.options.some((o) => (o.roleIds || []).length || (o.channelIds || []).length)
  );
  const rules = (onb && onb.rules && Array.isArray(onb.rules.items) ? onb.rules.items : []).map((r) =>
    typeof r === 'string' ? r : r && (r.text || r.title)
  ).filter(Boolean);
  const welcomeChannels = onb && onb.welcome && Array.isArray(onb.welcome.channels) ? onb.welcome.channels : [];
  const defaultChannels = onb && Array.isArray(onb.defaultChannels) ? onb.defaultChannels : [];

  return (
    <div className="public-preview-page guide-page" data-testid="server-guide-page">
      <header className="discover-head">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => navigate(guild ? `/channels/${guild.id}` : '/')}>
          ← {guild ? 'Back to server' : 'Back'}
        </button>
        <div className="discover-brand">
          <ParallaxMark size={28} />
          <span>Server Guide</span>
        </div>
        <span className="discover-head-spacer" />
      </header>
      <main className="public-preview-card guide-card">
        {state.loading ? (
          <div className="discover-loading">
            <Spinner size={30} />
          </div>
        ) : !guild ? (
          <div className="discover-empty">
            <h2>Server guide unavailable</h2>
            <p>{state.error || 'Join this server to read its guide.'}</p>
            <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
              Back to Parallax
            </button>
          </div>
        ) : (
          <>
            <div className="guide-hero">
              <span
                className="guide-icon"
                style={guild.icon ? { backgroundImage: `url(${mediaUrl(guild.icon)})` } : undefined}
              >
                {guild.icon ? null : (guild.name || 'S').slice(0, 2).toUpperCase()}
              </span>
              <div>
                <div className="legal-kicker">Welcome to</div>
                <h1>{guild.name}</h1>
                <p>{guild.description || 'A place to hang out, chat and call with friends.'}</p>
                <div className="discover-card-meta">
                  {(guild.members || []).length} member{(guild.members || []).length === 1 ? '' : 's'}
                </div>
              </div>
            </div>

            {onb && onb.welcome && onb.welcome.description ? (
              <section className="legal-section">
                <h2>Welcome</h2>
                <p>{onb.welcome.description}</p>
                {welcomeChannels.length ? (
                  <div className="guide-channels">
                    {welcomeChannels.map((c, i) => (
                      <span className="guide-channel" key={i}>
                        {channelName(guild, c)}
                      </span>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {defaultChannels.length ? (
              <section className="legal-section">
                <h2>Start here</h2>
                <p>These channels are highlighted for new members:</p>
                <div className="guide-channels">
                  {defaultChannels.map((c, i) => (
                    <span className="guide-channel" key={i}>
                      {channelName(guild, c)}
                    </span>
                  ))}
                </div>
              </section>
            ) : null}

            {prompts.length ? (
              <section className="legal-section">
                <h2>Pick your roles</h2>
                {prompts.map((p, pi) => (
                  <div key={pi} className="guide-prompt">
                    <h3>{p.title || `Step ${pi + 1}`}</h3>
                    {p.description ? <p>{p.description}</p> : null}
                    <div className="guide-options">
                      {(p.options || []).map((opt, oi) => (
                        <div className="guide-option" key={oi}>
                          <strong>{opt.label || `Option ${oi + 1}`}</strong>
                          {opt.description ? <span>{opt.description}</span> : null}
                          <div className="guide-option-tags">
                            {(opt.roleIds || []).map((rid) => {
                              const r = roles.find((x) => String(x.id) === String(rid));
                              return (
                                <span className="guide-tag guide-role-tag" key={`r-${rid}`}>
                                  @{r ? r.name : 'role'}
                                </span>
                              );
                            })}
                            {(opt.channelIds || []).map((cid) => (
                              <span className="guide-tag" key={`c-${cid}`}>
                                {channelName(guild, cid)}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            ) : null}

            {rules.length ? (
              <section className="legal-section">
                <h2>Server rules</h2>
                <ol className="guide-rules">
                  {rules.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ol>
              </section>
            ) : null}

            {!prompts.length && !rules.length && !(onb && onb.welcome && onb.welcome.description) ? (
              <p className="settings-muted">This server hasn&apos;t set up an onboarding guide yet.</p>
            ) : null}

            <div className="modal-actions">
              <button type="button" className="btn btn-primary" onClick={() => navigate(`/channels/${guild.id}`)}>
                Go to server
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
