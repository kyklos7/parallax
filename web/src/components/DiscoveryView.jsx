import React, { useCallback, useEffect, useState } from 'react';
import { fetchAppDirectory, fetchDiscoveryGuild, joinDiscoveredGuild, mediaUrl, searchDiscovery } from '../api.js';
import { ParallaxMark, SearchIcon, Spinner } from '../icons.jsx';
import { colorFor } from '../Avatar.jsx';

const SERVERS_TABS = ['Home', 'Gaming', 'Music', 'Entertainment', 'Science & Tech', 'Education', 'Student Hubs'];
const APPS_TABS = ['Featured', 'Games', 'Entertainment', 'Moderation and Tools', 'Social', 'Utilities'];
const HERO_COPY = {
  Home: ['FIND YOUR COMMUNITY ON PARALLAX', "From gaming, to music, to learning, there's a place for you."],
  Gaming: ['GAMING', 'Join servers for your favorite games and meet players who play them.'],
  Music: ['MUSIC', 'Talk about the artists you love, share playlists and discover new sounds.'],
  Entertainment: ['ENTERTAINMENT', 'Watch videos, listen to music, and share moments together.'],
  'Science & Tech': ['SCIENCE & TECH', 'Discuss the latest in science, code, hardware and the web.'],
  Education: ['EDUCATION', 'Study groups, classrooms and communities that teach and learn together.'],
  'Student Hubs': ['STUDENT HUBS', 'Find your campus community and the people in your classes.'],
  Featured: ['FEATURED APPS', 'Apps and bots that bring your server to life.'],
  Games: ['GAMES', 'Jump into solo puzzles, party games, competitive showdowns, and more.'],
  'Moderation and Tools': ['MODERATION AND TOOLS', 'Keep your server organized, safe and easy to run.'],
  Social: ['SOCIAL', 'Meet new people and grow your community.'],
  Utilities: ['UTILITIES', 'Utilities that help your server do more.'],
};

function onlineCount(g) {
  if (typeof g.onlineCount === 'number') return g.onlineCount;
  if (typeof g.online === 'number') return g.online;
  const members = Number(g.memberCount) || 0;
  return Math.max(0, Math.round(members * 0.18));
}

function fmtCount(n) {
  const num = Number(n) || 0;
  if (num >= 1000000) return `${(num / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(num);
}

function GuildIcon({ guild, size = 56 }) {
  const bg = colorFor(guild.id);
  return (
    <span className="discover-icon" style={{ width: size, height: size, background: guild.icon ? undefined : bg }}>
      {guild.icon ? <img src={mediaUrl(guild.icon)} alt="" /> : (guild.name || '?').slice(0, 2).toUpperCase()}
    </span>
  );
}

export default function DiscoveryView({ navigate, user, toast }) {
  const [q, setQ] = useState('');
  const [rail, setRail] = useState('servers'); // 'servers' | 'apps'
  const [serverTab, setServerTab] = useState('Home');
  const [appsTab, setAppsTab] = useState('Featured');
  const [tag, setTag] = useState('');
  const [state, setState] = useState({ loading: true, guilds: [], total: 0, error: '' });
  const [apps, setApps] = useState({ loading: false, list: [], error: '' });
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const category = serverTab === 'Home' ? '' : serverTab;

  const load = useCallback(async (params) => {
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const data = await searchDiscovery({ q: params.q, category: params.category, tag: params.tag, limit: 48 });
      setState({ loading: false, guilds: data.guilds || [], total: data.total || 0, error: '' });
    } catch (err) {
      setState({ loading: false, guilds: [], total: 0, error: err.message || 'Could not load the directory' });
    }
  }, []);

  useEffect(() => {
    if (rail !== 'servers') return;
    load({ q, category, tag });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, category, rail]);

  // Apps side of Discovery: community bots from the app directory, filtered by
  // the selected category tab (Featured = unfiltered).
  const appCategory = appsTab === 'Featured' ? '' : appsTab;
  useEffect(() => {
    if (rail !== 'apps') return undefined;
    let alive = true;
    setApps((prev) => ({ ...prev, loading: true, error: '' }));
    fetchAppDirectory(q.trim() || undefined, appCategory || undefined)
      .then((list) => {
        if (alive) setApps({ loading: false, list: Array.isArray(list) ? list : [], error: '' });
      })
      .catch((err) => {
        if (alive) setApps({ loading: false, list: [], error: err.message || 'Could not load apps' });
      });
    return () => {
      alive = false;
    };
  }, [rail, q, appCategory]);

  function submitSearch(e) {
    e.preventDefault();
    load({ q, category, tag });
  }

  async function openDetail(guild) {
    setDetail({ ...guild, channels: [] });
    setDetailLoading(true);
    try {
      const full = await fetchDiscoveryGuild(guild.id);
      setDetail((prev) => (prev && prev.id === guild.id ? { ...prev, ...full } : prev));
    } catch {
      /* keep card data */
    } finally {
      setDetailLoading(false);
    }
  }

  async function join(guild) {
    if (!user) {
      navigate('/login');
      return;
    }
    if (busyId) return;
    setBusyId(guild.id);
    try {
      const res = await joinDiscoveredGuild(guild.id);
      toast?.(`Joined ${guild.name}`, 'success');
      setDetail(null);
      if (res && res.id) navigate(`/channels/${res.id}`);
      else navigate('/');
    } catch (err) {
      toast?.(err.message || 'Could not join that server');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="discover-page" data-testid="discovery-page">
      <header className="discover-head">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => navigate(user ? '/' : '/login')}>
          ← Back
        </button>
        <div className="discover-brand">
          <ParallaxMark size={28} />
          <span>Discover</span>
        </div>
        <span className="discover-head-spacer" />
        {user ? (
          <span className="discover-user">{user.displayName || user.username}</span>
        ) : (
          <button type="button" className="btn btn-primary btn-small" onClick={() => navigate('/login')}>
            Log In
          </button>
        )}
      </header>

      <div className="discover-body">
        <aside className="discover-rail" aria-label="Discovery sections">
          <div className="discover-rail-title">Discover</div>
          <button
            type="button"
            className={`discover-rail-item ${rail === 'apps' ? 'active' : ''}`}
            aria-current={rail === 'apps' ? 'page' : undefined}
            onClick={() => setRail('apps')}
          >
            <span className="discover-rail-icon" aria-hidden="true">▦</span> Apps
          </button>
          <button
            type="button"
            className={`discover-rail-item ${rail === 'servers' ? 'active' : ''}`}
            aria-current={rail === 'servers' ? 'page' : undefined}
            onClick={() => setRail('servers')}
          >
            <span className="discover-rail-icon" aria-hidden="true">▤</span> Servers
          </button>
        </aside>
        <div className="discover-main">
          <div className="discover-topbar">
            <div className="discover-tabs" role="tablist" aria-label={rail === 'apps' ? 'App categories' : 'Server categories'}>
              {(rail === 'apps' ? APPS_TABS : SERVERS_TABS).map((c) => {
                const activeTab = rail === 'apps' ? appsTab : serverTab;
                const isActive = activeTab === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`discover-top-tab ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      if (rail === 'apps') setAppsTab(c);
                      else setServerTab(c);
                    }}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
            <form className="discover-search" onSubmit={submitSearch}>
              <span className="discover-search-icon" aria-hidden="true"><SearchIcon size={14} /></span>
              <input
                aria-label={rail === 'apps' ? 'Search apps' : 'Search public servers'}
                placeholder="Search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <input
                aria-label="Filter by tag"
                placeholder="Tag"
                className="discover-tag-input"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-small">
                Search
              </button>
            </form>
          </div>

          <section className="discover-hero">
            <div className="discover-hero-inner">
              <h1>{(HERO_COPY[rail === 'apps' ? appsTab : serverTab] || HERO_COPY.Home)[0]}</h1>
              <p>{(HERO_COPY[rail === 'apps' ? appsTab : serverTab] || HERO_COPY.Home)[1]}</p>
            </div>
          </section>

          {rail === 'apps' ? (
            <main className="discover-grid-wrap">
              {apps.error ? <div className="auth-error">{apps.error}</div> : null}
              {apps.loading ? (
                <div className="discover-loading"><Spinner size={30} /></div>
              ) : apps.list.length === 0 ? (
                <div className="discover-empty">
                  <p>No apps in the directory yet.</p>
                  <span>Apps created by the community will show up here.</span>
                </div>
              ) : (
                <>
                  <div className="discover-count">
                    {apps.list.length} app{apps.list.length === 1 ? '' : 's'}
                  </div>
                  <div className="discover-grid">
                    {apps.list.map((app) => (
                      <div
                        key={app.id}
                        className="discover-card discover-app-card"
                        data-testid={`discover-app-${app.id}`}
                      >
                        <span
                          className="discover-card-banner discover-app-banner"
                          style={{ background: `linear-gradient(135deg, ${colorFor(app.id)}, #5865f2)` }}
                        >
                          <span className="discover-app-glyph">
                            {(app.name || '?').slice(0, 1).toUpperCase()}
                          </span>
                          {app.icon ? (
                            <span className="discover-icon discover-app-icon">
                              <img src={mediaUrl(app.icon)} alt="" />
                            </span>
                          ) : (
                            <span className="discover-icon discover-app-icon" style={{ background: colorFor(app.id) }}>
                              {(app.name || '?').slice(0, 2).toUpperCase()}
                            </span>
                          )}
                        </span>
                        <span className="discover-card-body">
                          <span className="discover-card-name">{app.name}</span>
                          <span className="discover-card-desc">{app.description || 'A community app.'}</span>
                          <span className="discover-card-meta">
                            {(app.commandsCount || 0)} command{(app.commandsCount || 0) === 1 ? '' : 's'}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </main>
          ) : (
          <main className="discover-grid-wrap">
        {state.error ? <div className="auth-error">{state.error}</div> : null}
        {!category && !q && !tag && state.guilds.length ? (
          <section className="discover-featured" aria-label="Featured servers">
            <h2 className="discover-section-title">Featured Servers</h2>
            <div className="discover-featured-grid">
              {state.guilds.slice(0, 4).map((g) => (
                <button
                  type="button"
                  key={`feat-${g.id}`}
                  className="discover-featured-card"
                  data-testid={`discover-featured-${g.id}`}
                  onClick={() => openDetail(g)}
                >
                  <span
                    className="discover-featured-art"
                    style={
                      g.banner
                        ? { backgroundImage: `url(${mediaUrl(g.banner)})` }
                        : { background: `linear-gradient(135deg, ${colorFor(g.id)}, #5865f2)` }
                    }
                  >
                    <GuildIcon guild={g} size={44} />
                  </span>
                  <span className="discover-featured-body">
                    <span className="discover-featured-name">{g.name}</span>
                    <span className="discover-featured-desc">{g.description || 'A public place to hang out.'}</span>
                    <span className="discover-featured-meta">
                      <span className="discover-online-dot" aria-hidden="true" />
                      {fmtCount(onlineCount(g))} Online · {fmtCount(g.memberCount || 0)} Members
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        {state.loading ? (
          <div className="discover-loading">
            <Spinner size={30} />
          </div>
        ) : state.guilds.length === 0 ? (
          <div className="discover-empty">
            <p>No public servers match that yet.</p>
            <span>Try another search or category.</span>
          </div>
        ) : (
          <>
            <div className="discover-count">
              {state.total} public server{state.total === 1 ? '' : 's'}
            </div>
            <div className="discover-grid">
              {state.guilds.map((g) => (
                <button
                  type="button"
                  key={g.id}
                  className="discover-card"
                  data-testid={`discover-card-${g.id}`}
                  onClick={() => openDetail(g)}
                >
                  {g.banner ? (
                    <span
                      className="discover-card-banner"
                      data-testid="discover-card-banner"
                      style={{ backgroundImage: `url(${mediaUrl(g.banner)})` }}
                    />
                  ) : null}
                  <GuildIcon guild={g} />
                  <span className="discover-card-body">
                    <span className="discover-card-name">{g.name}</span>
                    <span className="discover-card-desc">{g.description || 'A public place to hang out.'}</span>
                    <span className="discover-card-meta">
                      <span className="discover-online-dot" aria-hidden="true" /> {fmtCount(onlineCount(g))} Online ·{' '}
                      {fmtCount(g.memberCount || 0)} Members
                      {g.category ? ` · ${g.category}` : ''}
                    </span>
                    {g.tags && g.tags.length ? (
                      <span className="discover-tags">
                        {g.tags.slice(0, 4).map((t) => (
                          <span className="discover-tag" key={t}>
                            {t}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
          </main>
          )}
        </div>
      </div>

      {detail ? (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setDetail(null)}>
          <div className="modal discover-detail" role="dialog" aria-modal="true" aria-label={detail.name}>
            <button type="button" className="modal-close" aria-label="Close" onClick={() => setDetail(null)}>
              ×
            </button>
            {detail.banner ? (
              <div
                className="discover-detail-banner"
                data-testid="discover-detail-banner"
                style={{ backgroundImage: `url(${mediaUrl(detail.banner)})` }}
              />
            ) : null}
            <div className="discover-detail-head">
              <GuildIcon guild={detail} size={72} />
              <div>
                <h2 className="modal-title">{detail.name}</h2>
                <p className="modal-subtitle">{detail.memberCount || 0} members{detail.category ? ` · ${detail.category}` : ''}</p>
              </div>
            </div>
            {detail.description ? <p className="discover-detail-desc">{detail.description}</p> : null}
            {detail.tags && detail.tags.length ? (
              <div className="discover-tags">
                {detail.tags.map((t) => (
                  <span className="discover-tag" key={t}>
                    {t}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="settings-subhead">Channels</div>
            {detailLoading ? (
              <Spinner size={20} />
            ) : detail.channels && detail.channels.length ? (
              <div className="discover-channels">
                {detail.channels.map((c) => (
                  <span key={c.id} className="discover-channel">
                    {c.type === 2 || c.type === 13 ? '🔊' : '#'} {c.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="settings-muted">No preview channels.</p>
            )}
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setDetail(null)}>
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyId === detail.id}
                onClick={() => join(detail)}
              >
                {busyId === detail.id ? 'Joining…' : user ? 'Join Server' : 'Log in to Join'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
