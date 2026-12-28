import React, { useEffect, useMemo, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { CloseIcon, SearchIcon } from '../icons.jsx';
import { fetchGuildThreads, searchAll, searchChannel, searchGuild } from '../api.js';

function toEpoch(value, endOfDay) {
  if (!value) return undefined;
  if (/^\d+$/.test(String(value))) return String(value);
  const d = new Date(`${value}${endOfDay ? 'T23:59:59' : 'T00:00:00'}Z`);
  return Number.isNaN(d.getTime()) ? undefined : d.getTime();
}

function parseQuery(text) {
  const out = { q: '', from: [], in: [], mentions: [], has: [], before: '', after: '', pinned: false, links: false, files: false };
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const plain = [];
  for (const w of words) {
    const m = /^(from|in|mentions|has|before|after|pinned|links|files):(.+)$/i.exec(w);
    if (!m) {
      plain.push(w);
      continue;
    }
    const key = m[1].toLowerCase();
    const val = m[2];
    if (key === 'from') out.from.push(val.replace(/^@/, ''));
    else if (key === 'in') out.in.push(val.replace(/^#/, ''));
    else if (key === 'mentions') out.mentions.push(val.replace(/^@/, ''));
    else if (key === 'has') out.has.push(val.toLowerCase());
    else if (key === 'before') out.before = val;
    else if (key === 'after') out.after = val;
    else if (key === 'pinned') out.pinned = val !== 'false';
    else if (key === 'links') out.links = val !== 'false';
    else if (key === 'files') out.files = val !== 'false';
  }
  out.q = plain.join(' ');
  return out;
}

export default function SearchPanel({ guild, channel, guilds, dms, user, onClose, onJump, toast }) {
  const [text, setText] = useState('');
  const [scope, setScope] = useState(guild ? 'guild' : 'all');
  const [fromId, setFromId] = useState('');
  const [inId, setInId] = useState('');
  const [mentionsId, setMentionsId] = useState('');
  const [has, setHas] = useState('');
  const [pinned, setPinned] = useState(false);
  const [sort, setSort] = useState('');
  const [after, setAfter] = useState('');
  const [before, setBefore] = useState('');
  const [state, setState] = useState({ loading: false, error: '', results: [], total: 0, query: '' });
  const [threads, setThreads] = useState([]);
  const lastParamsRef = useRef(null);

  const members = guild?.members || [];
  const channels = (guild?.channels || []).filter((c) => c.type !== 4);

  useEffect(() => {
    if (!guild?.id) {
      setThreads([]);
      return undefined;
    }
    let cancelled = false;
    fetchGuildThreads(guild.id, { filter: 'active' })
      .then((list) => {
        if (!cancelled) setThreads(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [guild?.id]);
  const memberName = (id) => {
    const m = members.find((x) => x.user && x.user.id === id);
    if (m) return m.nickname || m.user.displayName || m.user.username;
    const dmUser = dms.flatMap((d) => d.recipients || []).find((u) => u.id === id);
    return dmUser ? dmUser.displayName || dmUser.username : id;
  };
  const channelName = (id) => {
    const ch = channels.find((c) => c.id === id);
    if (ch) return `#${ch.name}`;
    const th = threads.find((t) => t.id === id);
    if (th) return `#${th.name} (thread)`;
    const dm = dms.find((d) => d.id === id);
    if (dm) return dm.name || 'Direct Message';
    return `#${id}`;
  };

  function resolveMember(val) {
    const lower = String(val).toLowerCase();
    const m = members.find(
      (x) =>
        x.user &&
        (x.user.id === val ||
          String(x.user.username).toLowerCase() === lower ||
          String(x.user.displayName || '').toLowerCase() === lower ||
          String(x.nickname || '').toLowerCase() === lower)
    );
    return m ? m.user.id : undefined;
  }
  function resolveChannel(val) {
    const lower = String(val).toLowerCase();
    const c = channels.find((x) => x.id === val || String(x.name).toLowerCase() === lower);
    return c ? c.id : undefined;
  }
  function resolveThread(val) {
    const lower = String(val).toLowerCase();
    const t = threads.find((x) => x.id === val || String(x.name).toLowerCase() === lower);
    return t ? t.id : undefined;
  }

  async function run(e) {
    e?.preventDefault?.();
    const parsed = parseQuery(text);
    const params = {};
    if (parsed.q) params.q = parsed.q;
    const from = fromId || parsed.from.map(resolveMember).filter(Boolean)[0];
    if (from) params.from = from;
    const mentions = mentionsId || parsed.mentions.map(resolveMember).filter(Boolean)[0];
    if (mentions) params.mentions = mentions;
    const inChannel =
      inId ||
      parsed.in.map((v) => resolveChannel(v) || resolveThread(v)).filter(Boolean)[0];
    if (inChannel && scope !== 'channel') params.in = inChannel;
    const hasVal = has || parsed.has[0];
    if (hasVal) params.has = hasVal;
    if (pinned || parsed.pinned) params.pinned = 'true';
    if (parsed.links) params.links = 'true';
    if (parsed.files) params.files = 'true';
    const beforeV = toEpoch(before || parsed.before, false);
    if (beforeV) params.before = beforeV;
    const afterV = toEpoch(after || parsed.after, false);
    if (afterV) params.after = afterV;
    if (sort) params.sort = sort;
    params.limit = 25;
    params.context = 'false';

    if (!params.q && Object.keys(params).length <= 3) {
      toast?.('Enter a search term or pick a filter');
      return;
    }
    setState({ loading: true, error: '', results: [], total: 0, query: text });
    lastParamsRef.current = params;
    try {
      let res;
      if (scope === 'guild' && guild) res = await searchGuild(guild.id, params);
      else if (scope === 'channel' && channel) res = await searchChannel(channel.id, params);
      else res = await searchAll({ ...params, scope: 'all' });
      setState({
        loading: false,
        error: '',
        results: Array.isArray(res?.results) ? res.results : [],
        total: res?.total || 0,
        query: text,
      });
    } catch (err) {
      setState({ loading: false, error: err.message || 'Search failed', results: [], total: 0, query: text });
    }
  }

  async function nextPage() {
    const base = lastParamsRef.current;
    if (!base || state.loading) return;
    const params = { ...base, offset: state.results.length };
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      let res;
      if (scope === 'guild' && guild) res = await searchGuild(guild.id, params);
      else if (scope === 'channel' && channel) res = await searchChannel(channel.id, params);
      else res = await searchAll({ ...params, scope: 'all' });
      const rows = Array.isArray(res?.results) ? res.results : [];
      setState((prev) => ({
        ...prev,
        loading: false,
        results: [...prev.results, ...rows],
        total: res?.total || prev.total,
      }));
    } catch (err) {
      setState((prev) => ({ ...prev, loading: false, error: err.message || 'Search failed' }));
    }
  }

  function jump(message, channelId) {
    const gid = message.guildId || guild?.id || null;
    if (gid) onJump?.(`/channels/${gid}/${channelId || message.channelId}/${message.id}`);
    else onJump?.(`/channels/@me/${channelId || message.channelId}/${message.id}`);
  }

  return (
    <aside className="search-panel" aria-label="Search">
      <div className="search-panel-head">
        <div>
          <div className="search-panel-title">
            <SearchIcon size={16} /> Search
          </div>
          <div className="search-panel-sub">
            {guild ? guild.name : 'Direct Messages'}
          </div>
        </div>
        <button type="button" className="icon-btn" aria-label="Close search" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
      </div>
      <form className="search-form" onSubmit={run}>
        <input
          aria-label="Search messages"
          autoFocus
          placeholder="Search messages — try from:alice in:general has:link (in: matches threads too)"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="search-filters">
          <select aria-label="Search scope" value={scope} onChange={(e) => setScope(e.target.value)}>
            {guild ? <option value="guild">This server</option> : null}
            {guild && channel && channel.type !== 4 ? <option value="channel">This channel</option> : null}
            <option value="all">All messages</option>
          </select>
          {guild ? (
            <>
              <select aria-label="From user" value={fromId} onChange={(e) => setFromId(e.target.value)}>
                <option value="">From anyone</option>
                {members.map((m) => m.user && (
                  <option key={m.user.id} value={m.user.id}>
                    from {m.nickname || m.user.displayName || m.user.username}
                  </option>
                ))}
              </select>
              <select aria-label="In channel" value={inId} onChange={(e) => setInId(e.target.value)}>
                <option value="">In any channel</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    in #{c.name}
                  </option>
                ))}
                {threads.map((t) => (
                  <option key={t.id} value={t.id}>
                    in #{t.name} (thread)
                  </option>
                ))}
              </select>
              <select aria-label="Mentions user" value={mentionsId} onChange={(e) => setMentionsId(e.target.value)}>
                <option value="">Mentions anyone</option>
                {members.map((m) => m.user && (
                  <option key={m.user.id} value={m.user.id}>
                    mentions {m.nickname || m.user.displayName || m.user.username}
                  </option>
                ))}
              </select>
              <select aria-label="Has" value={has} onChange={(e) => setHas(e.target.value)}>
                <option value="">Has anything</option>
                <option value="link">link</option>
                <option value="file">file</option>
                <option value="image">image</option>
                <option value="video">video</option>
                <option value="sound">sound</option>
                <option value="embed">embed</option>
                <option value="mention">mention</option>
              </select>
              <label className="search-check">
                <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> Pinned
              </label>
              <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="">Best match</option>
                <option value="recent">Recent</option>
              </select>
              <label className="search-date">
                After
                <input type="date" aria-label="After date" value={after} onChange={(e) => setAfter(e.target.value)} />
              </label>
              <label className="search-date">
                Before
                <input type="date" aria-label="Before date" value={before} onChange={(e) => setBefore(e.target.value)} />
              </label>
            </>
          ) : null}
        </div>
        <button type="submit" className="btn btn-primary btn-small" disabled={state.loading}>
          {state.loading ? 'Searching…' : 'Search'}
        </button>
      </form>

      <div className="search-results">
        {state.error ? <div className="auth-error">{state.error}</div> : null}
        {state.loading ? (
          <div className="gs-empty">Searching…</div>
        ) : state.query === '' && state.results.length === 0 ? (
          <div className="gs-empty">Use filters like from:, in:, mentions:, has:, before:, after:, pinned:, links:, files:.</div>
        ) : state.results.length === 0 && !state.error ? (
          <div className="gs-empty">No messages found. Try a different term or filter.</div>
        ) : (
          <>
            <div className="search-count">
              {state.total || state.results.length} result{(state.total || state.results.length) === 1 ? '' : 's'}
            </div>
            {state.results.map((r) => {
              const m = r.message || r;
              const cid = m.channelId;
              const author = m.author || {};
              return (
                <button
                  type="button"
                  key={m.id}
                  className="search-result"
                  onClick={() => jump(m, cid)}
                  title="Jump to message"
                >
                  <Avatar user={author} size={26} />
                  <span className="search-result-body">
                    <span className="search-result-head">
                      <strong>{author.displayName || author.username || 'Unknown'}</strong>
                      <span className="search-result-channel">{channelName(cid)}</span>
                      <span className="search-result-time">{new Date(m.createdAt).toLocaleString()}</span>
                    </span>
                    <span className="search-result-text">{String(m.content || '').slice(0, 240)}</span>
                  </span>
                </button>
              );
            })}
          </>
        )}
      </div>
      {state.query !== '' && !state.loading ? (
        <div className="search-paging">
          <span className="search-results-range">
            {state.results.length} of {state.total || state.results.length}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            data-testid="search-next-page"
            disabled={state.results.length >= (state.total || state.results.length)}
            onClick={nextPage}
          >
            Next Page
          </button>
        </div>
      ) : null}
    </aside>
  );
}
