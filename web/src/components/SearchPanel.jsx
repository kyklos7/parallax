import React, { useEffect, useMemo, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { CloseIcon, HashIcon, SearchIcon } from '../icons.jsx';
import { fetchGuild, fetchGuildThreads, searchAll, searchChannel, searchGuild } from '../api.js';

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

const HAS_OPTIONS = [
  ['image', 'image'],
  ['video', 'video'],
  ['link', 'link'],
  ['file', 'file'],
  ['embed', 'embed'],
  ['sound', 'sound'],
  ['poll', 'poll'],
  ['sticker', 'sticker'],
  ['forward', 'forward'],
];

const AUTHOR_TYPES = [
  ['', 'Any author type'],
  ['user', 'User'],
  ['bot', 'Bot'],
  ['webhook', 'Webhook'],
];

const HAS_ROWS = [
  { key: 'link', label: 'Link', desc: 'Messages that contain links' },
  { key: 'embed', label: 'Embed', desc: 'Messages that contain embeds' },
  { key: 'file', label: 'File', desc: 'Messages that contain files' },
  { key: 'image', label: 'Image', desc: 'Messages that contain images' },
  { key: 'video', label: 'Video', desc: 'Messages that contain videos' },
  { key: 'sound', label: 'Sound', desc: 'Messages that contain audio' },
  { key: 'poll', label: 'Poll', desc: 'Messages that contain polls' },
  { key: 'sticker', label: 'Sticker', desc: 'Messages that contain stickers' },
  { key: 'forward', label: 'Forward', desc: 'Messages that were forwarded' },
];

function FiltersDropdown({ guild, onPick, onMore, onClose, promo }) {
  const rows = [];
  if (guild) {
    rows.push({ icon: 'user', title: 'From a specific user', sub: 'from: user', action: () => onPick('from: ') });
    rows.push({ icon: 'hash', title: 'Sent in a specific channel', sub: 'in: channel', action: () => onPick('in: ') });
  }
  rows.push({ icon: 'clip', title: 'Includes a specific type of data', sub: 'has: link, embed or file', action: () => onPick('has: ') });
  if (guild) {
    rows.push({ icon: 'at', title: 'Mentions a specific user', sub: 'mentions: user', action: () => onPick('mentions: ') });
  }
  rows.push({ icon: 'sliders', title: 'More filters', sub: 'dates, author type, and more', action: () => onMore() });
  return (
    <div
      className={`search-filters-dropdown ${promo ? 'search-filters-promo' : ''}`}
      data-testid="search-filters-dropdown"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="search-filters-dropdown-title">
        <span>Filters</span>
        <span className="search-filters-dropdown-hint">Narrow your search</span>
      </div>
      {rows.map((r) => (
        <button
          key={r.title}
          type="button"
          className="search-filters-row"
          data-testid={`search-filter-${r.sub.split(':')[0]}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            r.action();
            onClose?.();
          }}
        >
          <span className="search-filters-row-icon" aria-hidden="true">
            {r.icon === 'user' ? <span className="sfa-user" /> : null}
            {r.icon === 'hash' ? <HashIcon size={16} /> : null}
            {r.icon === 'clip' ? <span className="sfa-clip" /> : null}
            {r.icon === 'at' ? <span className="sfa-at">@</span> : null}
            {r.icon === 'sliders' ? <span className="sfa-sliders" /> : null}
          </span>
          <span className="search-filters-row-text">
            <span className="search-filters-row-title">{r.title}</span>
            <span className="search-filters-row-sub">{r.sub}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function FiltersPanel({
  guild,
  members,
  channels,
  threads,
  fromId,
  setFromId,
  inId,
  setInId,
  mentionsId,
  setMentionsId,
  has,
  setHas,
  authorType,
  setAuthorType,
  pinned,
  setPinned,
  after,
  setAfter,
  before,
  setBefore,
  hasDate,
  setHasDate,
  onClear,
  onCancel,
  onApply,
}) {
  const [openMenu, setOpenMenu] = useState(null);
  const [fromQuery, setFromQuery] = useState('');
  const [inQuery, setInQuery] = useState('');
  const [mentionsQuery, setMentionsQuery] = useState('');
  const [authorQuery, setAuthorQuery] = useState('');

  const fromLabel = members.find((m) => m.user && m.user.id === fromId)
    ? (members.find((m) => m.user.id === fromId).nickname || members.find((m) => m.user.id === fromId).user.displayName || members.find((m) => m.user.id === fromId).user.username)
    : '';
  const inLabel = channels.find((c) => c.id === inId)
    ? `#${channels.find((c) => c.id === inId).name}`
    : threads.find((t) => t.id === inId)
      ? `#${threads.find((t) => t.id === inId).name} (thread)`
      : '';
  void inLabel;
  const mentionsLabel = members.find((m) => m.user && m.user.id === mentionsId)
    ? (members.find((m) => m.user.id === mentionsId).nickname || members.find((m) => m.user.id === mentionsId).user.displayName || members.find((m) => m.user.id === mentionsId).user.username)
    : '';
  const hasLabel = (HAS_ROWS.find((r) => r.key === has) || {}).label || '';

  const userRows = (query, value, setValue, setOpen, emptyLabel) => {
    const q = query.trim().toLowerCase();
    const filtered = members.filter((m) => m.user && (!q || String(m.nickname || m.user.displayName || m.user.username || '').toLowerCase().includes(q)));
    return (
      <div className="fp-menu" role="listbox">
        <button type="button" className="fp-menu-row fp-menu-clear" onClick={() => { setValue(''); setOpen(null); }}>
          {emptyLabel}
        </button>
        {filtered.slice(0, 30).map((m) => (
          <button
            type="button"
            key={m.user.id}
            className={`fp-menu-row ${value === m.user.id ? 'active' : ''}`}
            onClick={() => { setValue(m.user.id); setOpen(null); }}
          >
            <Avatar user={m.user} size={20} />
            <span>{m.nickname || m.user.displayName || m.user.username}</span>
          </button>
        ))}
      </div>
    );
  };

  return (
    <div className="filters-panel" role="dialog" aria-label="Filters" data-testid="filters-panel">
      <div className="fp-head">
        <h3>Filters</h3>
        <button type="button" className="icon-btn" aria-label="Close filters" onClick={onCancel}>
          <CloseIcon size={18} />
        </button>
      </div>
      <div className="fp-body">
        <div className="fp-field">
          <div className="fp-label">From</div>
          <div className="fp-desc">Sent by any of the selected users</div>
          <div className="fp-control">
            <input
              aria-label="From user"
              placeholder="ex. kyklos7"
              value={openMenu === 'from' ? fromQuery : fromLabel}
              onFocus={() => { setOpenMenu('from'); setFromQuery(''); }}
              onChange={(e) => { setFromQuery(e.target.value); if (e.target.value && !fromId) setOpenMenu('from'); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && fromQuery.trim()) { const hit = members.find((m) => m.user && String(m.user.username).toLowerCase() === fromQuery.trim().toLowerCase()); if (hit) { setFromId(hit.user.id); setOpenMenu(null); } } }}
            />
            <span className="fp-caret" aria-hidden="true">
              ▾
            </span>
            {openMenu === 'from' ? <div className="fp-menu-wrap">{userRows(fromQuery, fromId, setFromId, setOpenMenu, 'From anyone')}</div> : null}
          </div>
        </div>

        <div className="fp-field">
          <div className="fp-label">In</div>
          <div className="fp-desc">Sent in any of the selected channels</div>
          <div className="fp-control">
            <input
              aria-label="In channel"
              placeholder="ex. general"
              value={openMenu === 'in' ? inQuery : inLabel}
              onFocus={() => { setOpenMenu('in'); setInQuery(''); }}
              onChange={(e) => { setInQuery(e.target.value); setOpenMenu('in'); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && inQuery.trim()) { const hit = channels.find((c) => String(c.name).toLowerCase() === inQuery.trim().toLowerCase()); if (hit) { setInId(hit.id); setOpenMenu(null); } } }}
            />
            <span className="fp-caret" aria-hidden="true">
              ▾
            </span>
            {openMenu === 'in' ? (
              <div className="fp-menu-wrap">
                <div className="fp-menu" role="listbox">
                  <button type="button" className="fp-menu-row fp-menu-clear" onClick={() => { setInId(''); setOpenMenu(null); }}>
                    Any channel
                  </button>
                  {[...channels.filter((c) => !inQuery.trim() || String(c.name).toLowerCase().includes(inQuery.trim().toLowerCase())),
                    ...threads.filter((t) => !inQuery.trim() || String(t.name).toLowerCase().includes(inQuery.trim().toLowerCase())).map((t) => ({ ...t, __thread: true }))]
                    .slice(0, 30)
                    .map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        className={`fp-menu-row ${inId === c.id ? 'active' : ''}`}
                        onClick={() => { setInId(c.id); setOpenMenu(null); }}
                      >
                        <span>#{c.name}{c.__thread ? ' (thread)' : ''}</span>
                      </button>
                    ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="fp-field">
          <div className="fp-label">Has</div>
          <div className="fp-desc">Includes any of the selected types of data</div>
          <div className="fp-control">
            <input
              aria-label="Has"
              placeholder="Any content"
              value={openMenu === 'has' ? has : hasLabel}
              readOnly
              onFocus={() => setOpenMenu('has')}
              onClick={() => setOpenMenu('has')}
            />
            <span className="fp-caret" aria-hidden="true">
              ▾
            </span>
            {openMenu === 'has' ? (
              <div className="fp-menu-wrap">
                <div className="fp-menu" role="listbox">
                  <button type="button" className="fp-menu-row fp-menu-clear" onClick={() => { setHas(''); setOpenMenu(null); }}>
                    Any content
                  </button>
                  {HAS_ROWS.map((r) => (
                    <button
                      type="button"
                      key={r.key}
                      className={`fp-menu-row ${has === r.key ? 'active' : ''}`}
                      onClick={() => { setHas(r.key); setOpenMenu(null); }}
                    >
                      <span className="fp-menu-row-main">
                        <span className="fp-menu-row-label">{r.label}</span>
                        <span className="fp-menu-row-desc">{r.desc}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="fp-field">
          <div className="fp-label">Mentions</div>
          <div className="fp-desc">Mentions any of the selected users</div>
          <div className="fp-control">
            <input
              aria-label="Mentions user"
              placeholder="ex. kyklos7"
              value={openMenu === 'mentions' ? mentionsQuery : mentionsLabel}
              onFocus={() => { setOpenMenu('mentions'); setMentionsQuery(''); }}
              onChange={(e) => { setMentionsQuery(e.target.value); setOpenMenu('mentions'); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && mentionsQuery.trim()) { const hit = members.find((m) => m.user && String(m.user.username).toLowerCase() === mentionsQuery.trim().toLowerCase()); if (hit) { setMentionsId(hit.user.id); setOpenMenu(null); } } }}
            />
            <span className="fp-caret" aria-hidden="true">
              ▾
            </span>
            {openMenu === 'mentions' ? <div className="fp-menu-wrap">{userRows(mentionsQuery, mentionsId, setMentionsId, setOpenMenu, 'Mentions anyone')}</div> : null}
          </div>
        </div>

        <div className="fp-field">
          <div className="fp-label">Date</div>
          <div className="fp-desc">When the message was sent</div>
          {!hasDate ? (
            <button type="button" className="fp-date-add" onClick={() => { setHasDate(true); }}>
              <span aria-hidden="true">+</span> Add date
            </button>
          ) : (
            <>
              <div className="fp-date-row">
                <span>After</span>
                <input type="date" aria-label="After date" value={after} onChange={(e) => setAfter(e.target.value)} />
              </div>
              <div className="fp-date-row">
                <span>Before</span>
                <input type="date" aria-label="Before date" value={before} onChange={(e) => setBefore(e.target.value)} />
              </div>
              <button type="button" className="fp-date-add fp-date-remove" onClick={() => { setHasDate(false); setAfter(''); setBefore(''); }}>
                Remove date
              </button>
            </>
          )}
        </div>

        <div className="fp-field">
          <div className="fp-label">Author Type</div>
          <div className="fp-desc">Sent by any of the selected types of author</div>
          <div className="fp-control">
            <input
              aria-label="Author Type"
              placeholder="ex. Bot"
              value={openMenu === 'author' ? authorQuery : (AUTHOR_TYPES.find((a) => a[0] === authorType) || ['', ''])[1]}
              onFocus={() => { setOpenMenu('author'); setAuthorQuery(''); }}
              onChange={(e) => setAuthorQuery(e.target.value)}
            />
            <span className="fp-caret" aria-hidden="true">
              ▾
            </span>
            {openMenu === 'author' ? (
              <div className="fp-menu-wrap">
                <div className="fp-menu" role="listbox">
                  {AUTHOR_TYPES.filter((a) => !authorQuery.trim() || a[1].toLowerCase().includes(authorQuery.trim().toLowerCase())).map((a) => (
                    <button
                      type="button"
                      key={a[0] || 'any'}
                      className={`fp-menu-row ${authorType === a[0] ? 'active' : ''}`}
                      onClick={() => { setAuthorType(a[0]); setOpenMenu(null); }}
                    >
                      {a[1]}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="fp-field">
          <div className="fp-label">Pinned</div>
          <div className="fp-desc">If the message is pinned or not</div>
          <label className="fp-check">
            <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
            <span>Pinned</span>
          </label>
        </div>
      </div>
      <div className="fp-foot">
        <button type="button" className="fp-clear" onClick={onClear}>
          Clear Filters
        </button>
        <div className="fp-foot-right">
          <button type="button" className="fp-cancel" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="fp-apply" data-testid="filters-apply" onClick={onApply}>
            Apply Filters
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SearchPanel({ guild, channel, guilds, dms, user, onClose, onJump, toast, initialThread }) {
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
  const [hasDate, setHasDate] = useState(false);
  const [authorType, setAuthorType] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [promoDismissed, setPromoDismissed] = useState(false);
  const [filtersPanel, setFiltersPanel] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [state, setState] = useState({ loading: false, error: '', results: [], total: 0, query: '' });
  const [threads, setThreads] = useState([]);
  const [members, setMembers] = useState([]);
  const lastParamsRef = useRef(null);
  const searchWrapRef = useRef(null);
  const inputRef = useRef(null);

  const membersSource = guild?.members || [];
  const channels = (guild?.channels || []).filter((c) => c.type !== 4);

  useEffect(() => {
    if (guild?.members && guild.members.length) {
      setMembers(guild.members);
      return;
    }
    if (!guild?.id) return;
    fetchGuild(guild.id)
      .then((detail) => setMembers(Array.isArray(detail?.members) ? detail.members : []))
      .catch(() => {});
  }, [guild?.id, guild?.members]);

  useEffect(() => {
    if (initialThread) {
      setInId(initialThread.id || '');
      setThreads((prev) => (prev.some((t) => t.id === initialThread.id) ? prev : [...prev, initialThread]));
    }
  }, [initialThread?.id]);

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

  // Close the Filters dropdown when clicking outside the search box.
  useEffect(() => {
    if (!filtersOpen) return undefined;
    const onDown = (e) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) setFiltersOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [filtersOpen]);

  // Esc closes the full Filters modal.
  useEffect(() => {
    if (!filtersPanel) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setFiltersPanel(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [filtersPanel]);

  // Autocomplete tokens typed in the search box: has:, from:, mentions:, in:
  const tokenState = useMemo(() => {
    const raw = String(text || '');
    const m = /(?:^|\s)(has|from|mentions|in):([^\s]*)$/i.exec(raw);
    if (!m) return null;
    const key = m[1].toLowerCase();
    const value = m[2].toLowerCase();
    return { key, value, start: raw.length - (key.length + 1 + value.length) };
  }, [text]);

  const tokenOptions = useMemo(() => {
    if (!tokenState) return [];
    if (tokenState.key === 'has') {
      return HAS_OPTIONS
        .filter(([k]) => !tokenState.value || k.includes(tokenState.value))
        .map(([k, label]) => ({ value: k, label, sub: `Messages with ${label}s` }));
    }
    if (tokenState.key === 'from' || tokenState.key === 'mentions') {
      return members
        .filter((m) => m.user && (!tokenState.value || String(m.nickname || m.user.displayName || m.user.username || '').toLowerCase().includes(tokenState.value)))
        .slice(0, 8)
        .map((m) => ({
          value: m.user.username,
          label: m.nickname || m.user.displayName || m.user.username,
          user: m.user,
          sub: m.user.username,
        }));
    }
    if (tokenState.key === 'in') {
      const chans = channels
        .filter((c) => !tokenState.value || String(c.name || '').toLowerCase().includes(tokenState.value))
        .map((c) => ({ value: c.name, label: `# ${c.name}`, sub: null }));
      const ths = threads
        .filter((t) => !tokenState.value || String(t.name || '').toLowerCase().includes(tokenState.value))
        .map((t) => ({ value: t.name, label: `# ${t.name}`, sub: 'thread' }));
      return [...chans, ...ths].slice(0, 10);
    }
    return [];
  }, [tokenState, members, channels, threads]);

  function pickToken(opt) {
    if (!tokenState) return;
    const before = text.slice(0, tokenState.start);
    const insert = `${tokenState.key}:${opt.value} `;
    setText(`${before}${insert}`);
    setSuggestOpen(false);
    requestAnimationFrame(() => {
      if (inputRef.current) inputRef.current.focus();
    });
  }

  const memberName = (id) => {
    const m = membersSource.find((x) => x.user && x.user.id === id) || members.find((x) => x.user && x.user.id === id);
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
    setFiltersPanel(false);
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
    if (authorType) params.author_type = authorType;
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

  const promoVisible = inputFocused && !String(text || '').trim() && !promoDismissed && !filtersPanel;
  const showFilters = filtersOpen || promoVisible;

  // Results arrive in match order; group them under one header per channel.
  const groupedResults = useMemo(() => {
    const groups = [];
    const index = new Map();
    for (const r of state.results) {
      const m = r.message || r;
      const cid = m.channelId || m.channel?.id || 'unknown';
      if (!index.has(cid)) {
        index.set(cid, { cid, messages: [] });
        groups.push(index.get(cid));
      }
      index.get(cid).messages.push(m);
    }
    return groups;
  }, [state.results]);

  const activeFilterCount = [fromId, inId, mentionsId, has, authorType].filter(Boolean).length + (pinned ? 1 : 0) + (after || before ? 1 : 0);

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
        <div className="search-input-wrap" ref={searchWrapRef}>
          <div className="search-input-row">
            <SearchIcon size={16} className="search-input-icon" />
            <input
              ref={inputRef}
              aria-label="Search messages"
              autoFocus
              placeholder="Search"
              value={text}
              onFocus={() => {
                setSuggestOpen(true);
                setInputFocused(true);
                setPromoDismissed(false);
              }}
              onBlur={() =>
                setTimeout(() => {
                  setSuggestOpen(false);
                  if (searchWrapRef.current && !searchWrapRef.current.contains(document.activeElement)) {
                    setInputFocused(false);
                  }
                }, 150)
              }
              onChange={(e) => {
                setText(e.target.value);
                setSuggestOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSuggestOpen(false);
                  setFiltersOpen(false);
                  setPromoDismissed(true);
                }
              }}
            />
            <button
              type="button"
              className={`search-filters-toggle ${showFilters || filtersPanel ? 'active' : ''}`}
              data-testid="search-filters-toggle"
              aria-label="Filters"
              title="Filters"
              onClick={() => {
                if (filtersOpen) {
                  setFiltersOpen(false);
                  setPromoDismissed(true);
                } else {
                  setFiltersOpen(true);
                }
              }}
            >
              <span className="sfa-sliders" aria-hidden="true" />
              {activeFilterCount ? <span className="search-filters-count">{activeFilterCount}</span> : null}
            </button>
          </div>
          {showFilters ? (
            <FiltersDropdown
              guild={guild}
              promo={promoVisible && !filtersOpen}
              onPick={(token) => {
                setPromoDismissed(true);
                setText((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' ' : ''}${token}`);
                requestAnimationFrame(() => {
                  if (inputRef.current) {
                    inputRef.current.focus();
                    const len = inputRef.current.value.length;
                    try {
                      inputRef.current.setSelectionRange(len, len);
                    } catch (err) {}
                  }
                });
              }}
              onMore={() => {
                setFiltersOpen(false);
                setPromoDismissed(true);
                setFiltersPanel(true);
              }}
              onClose={() => {
                setFiltersOpen(false);
                setPromoDismissed(true);
              }}
            />
          ) : null}
          {tokenState && tokenOptions.length && suggestOpen ? (
            <div className="search-autocomplete" data-testid="search-autocomplete">
              {tokenOptions.map((opt) => (
                <button
                  type="button"
                  key={`${tokenState.key}-${opt.value}`}
                  className="search-ac-row"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pickToken(opt)}
                >
                  {opt.user ? <Avatar user={opt.user} size={20} /> : <HashIcon size={16} />}
                  <span className="search-ac-label">{opt.label}</span>
                  {opt.sub ? <span className="search-ac-sub">{opt.sub}</span> : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="search-form-row">
          <select aria-label="Search scope" className="search-scope" value={scope} onChange={(e) => setScope(e.target.value)}>
            {guild ? <option value="guild">This server</option> : null}
            {guild && channel && channel.type !== 4 ? <option value="channel">This channel</option> : null}
            <option value="all">All messages</option>
          </select>
          <select aria-label="Sort" className="search-sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="">Best match</option>
            <option value="recent">Recent</option>
          </select>
          <button type="submit" className="btn btn-primary btn-small search-submit" disabled={state.loading}>
            {state.loading ? 'Searching…' : 'Search'}
          </button>
        </div>
        {activeFilterCount ? (
          <div className="search-active-filters">
            {fromId ? (
              <span className="search-chip">
                from:{memberName(fromId)}
                <button type="button" aria-label="Remove from filter" onClick={() => setFromId('')}>
                  ×
                </button>
              </span>
            ) : null}
            {inId ? (
              <span className="search-chip">
                in:{channelName(inId)}
                <button type="button" aria-label="Remove in filter" onClick={() => setInId('')}>
                  ×
                </button>
              </span>
            ) : null}
            {mentionsId ? (
              <span className="search-chip">
                mentions:{memberName(mentionsId)}
                <button type="button" aria-label="Remove mentions filter" onClick={() => setMentionsId('')}>
                  ×
                </button>
              </span>
            ) : null}
            {has ? (
              <span className="search-chip">
                has:{has}
                <button type="button" aria-label="Remove has filter" onClick={() => setHas('')}>
                  ×
                </button>
              </span>
            ) : null}
            {authorType ? (
              <span className="search-chip">
                author:{authorType}
                <button type="button" aria-label="Remove author filter" onClick={() => setAuthorType('')}>
                  ×
                </button>
              </span>
            ) : null}
            {pinned ? (
              <span className="search-chip">
                pinned
                <button type="button" aria-label="Remove pinned filter" onClick={() => setPinned(false)}>
                  ×
                </button>
              </span>
            ) : null}
            {after || before ? (
              <span className="search-chip">
                date
                <button type="button" aria-label="Remove date filter" onClick={() => { setAfter(''); setBefore(''); setHasDate(false); }}>
                  ×
                </button>
              </span>
            ) : null}
          </div>
        ) : null}
      </form>

      {filtersPanel ? (
        <div
          className="filters-modal-overlay"
          data-testid="filters-modal-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setFiltersPanel(false);
          }}
        >
        <FiltersPanel
          guild={guild}
          members={members.length ? members : membersSource}
          channels={channels}
          threads={threads}
          fromId={fromId}
          setFromId={setFromId}
          inId={inId}
          setInId={setInId}
          mentionsId={mentionsId}
          setMentionsId={setMentionsId}
          has={has}
          setHas={setHas}
          authorType={authorType}
          setAuthorType={setAuthorType}
          pinned={pinned}
          setPinned={setPinned}
          after={after}
          setAfter={setAfter}
          before={before}
          setBefore={setBefore}
          hasDate={hasDate}
          setHasDate={setHasDate}
          onClear={() => {
            setFromId('');
            setInId('');
            setMentionsId('');
            setHas('');
            setAuthorType('');
            setPinned(false);
            setAfter('');
            setBefore('');
            setHasDate(false);
          }}
          onCancel={() => setFiltersPanel(false)}
          onApply={(e) => run(e)}
        />
        </div>
      ) : null}

      <div className="search-results">
        {state.error ? <div className="auth-error">{state.error}</div> : null}
        {state.loading ? (
          <div className="gs-empty">Searching…</div>
        ) : state.query === '' && state.results.length === 0 ? (
          <div className="gs-empty search-empty">
            <div className="search-empty-title">Search messages</div>
            <div className="search-empty-sub">Start typing, or pick a filter to narrow results by user, channel, content or date.</div>
            <div className="search-empty-rows">
              {[
                ['from:', 'specific user'],
                ['in:', 'specific channel'],
                ['has:', 'link, image or file'],
                ['mentions:', 'user mention'],
                ['before:', 'date'],
                ['after:', 'date'],
                ['pinned:', 'pinned message'],
              ].map(([token, label]) => (
                <button
                  type="button"
                  key={token}
                  className="search-empty-row"
                  onClick={() => {
                    setText((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' ' : ''}${token} `);
                    setPromoDismissed(true);
                    setInputFocused(true);
                    requestAnimationFrame(() => {
                      if (inputRef.current) {
                        inputRef.current.focus();
                        const len = inputRef.current.value.length;
                        try {
                          inputRef.current.setSelectionRange(len, len);
                        } catch (err) {}
                      }
                    });
                  }}
                >
                  <code>{token}</code>
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : state.results.length === 0 && !state.error ? (
          <div className="gs-empty">No messages found. Try a different term or filter.</div>
        ) : (
          <>
            <div className="search-count">
              {state.total || state.results.length} result{(state.total || state.results.length) === 1 ? '' : 's'}
            </div>
            {groupedResults.map((group) => (
              <section key={group.cid} className="search-group" data-testid="search-group">
                <div className="search-group-head">
                  <HashIcon size={14} />
                  <span className="search-group-name">{channelName(group.cid)}</span>
                  <span className="search-group-count">{group.messages.length}</span>
                </div>
                <div className="search-group-list">
                  {group.messages.map((m) => {
                    const cid = m.channelId || group.cid;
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
                </div>
              </section>
            ))}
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
