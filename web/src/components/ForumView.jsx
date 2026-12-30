import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { CloseIcon, HashIcon, PinIcon, PlusIcon, SearchIcon, ThreadIcon } from '../icons.jsx';
import { createThread, fetchChannelThreads, fetchForumTags } from '../api.js';
import { storageGet, storageSet } from '../lib/storage.js';

function fmt(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function ForumView({ channel, guild, user, onOpenPost, onToast, canCreate = true }) {
  const [threads, setThreads] = useState([]);
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState('latest_activity');
  const [tagFilter, setTagFilter] = useState('');
  const [view, setView] = useState(() => storageGet('forum-view') || 'list');
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState({ name: '', content: '', tags: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { sort };
      if (tagFilter) params.tag = tagFilter;
      const [list, tagList] = await Promise.all([
        fetchChannelThreads(channel.id, params).catch(() => []),
        fetchForumTags(channel.id).catch(() => []),
      ]);
      setThreads(Array.isArray(list) ? list.filter((t) => !t.threadMetadata?.archived) : []);
      setTags(Array.isArray(tagList) ? tagList : []);
    } finally {
      setLoading(false);
    }
  }, [channel.id, sort, tagFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setCreateOpen(false);
    setDraft({ name: '', content: '', tags: [] });
    setTagFilter('');
    setQuery('');
  }, [channel.id]);

  const tagById = useMemo(() => {
    const map = {};
    for (const t of tags) map[String(t.id)] = t;
    return map;
  }, [tags]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => String(t.name || '').toLowerCase().includes(q));
  }, [threads, query]);

  function changeView(next) {
    setView(next);
    storageSet('forum-view', next);
  }

  async function submitPost(e) {
    e.preventDefault();
    if (busy) return;
    const name = draft.name.trim();
    const content = draft.content.trim();
    if (!name) {
      setError('Give your post a title.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const thread = await createThread(channel.id, {
        name,
        content,
        type: 11,
        appliedTags: draft.tags,
      });
      setCreateOpen(false);
      setDraft({ name: '', content: '', tags: [] });
      await load();
      if (thread) onOpenPost?.(thread);
      onToast?.('Post created', 'success');
    } catch (err) {
      setError(err.message || 'Could not create that post');
    } finally {
      setBusy(false);
    }
  }

  function toggleDraftTag(id) {
    setDraft((prev) => ({
      ...prev,
      tags: prev.tags.includes(id) ? prev.tags.filter((x) => x !== id) : [...prev.tags, id],
    }));
  }

  return (
    <div className="forum-view" data-testid="forum-view" data-forum-channel={channel.id}>
      <div className="forum-head">
        <div className="forum-head-main">
          <div className="forum-icon">
            <ThreadIcon size={22} />
          </div>
          <div>
            <h2 className="forum-title">#{channel.name}</h2>
            <p className="forum-guidelines">
              {channel.topic
                ? channel.topic
                : 'This is a forum channel. Create a post to start a new conversation — each post is a thread.'}
            </p>
          </div>
        </div>
        <div className="forum-head-actions">
          {canCreate ? (
            <button
              type="button"
              className="btn btn-primary btn-small"
              data-testid="forum-new-post"
              onClick={() => setCreateOpen(true)}
            >
              <PlusIcon size={15} /> New Post
            </button>
          ) : null}
        </div>
      </div>

      <div className="forum-toolbar">
        <div className="forum-tags" role="tablist" aria-label="Forum tags">
          <button
            type="button"
            role="tab"
            aria-selected={!tagFilter}
            className={`forum-tag ${!tagFilter ? 'active' : ''}`}
            onClick={() => setTagFilter('')}
          >
            All posts
          </button>
          {tags.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tagFilter === t.id}
              className={`forum-tag ${tagFilter === t.id ? 'active' : ''}`}
              onClick={() => setTagFilter(t.id)}
            >
              {t.emoji ? `${t.emoji} ` : ''}
              {t.name}
            </button>
          ))}
        </div>
        <div className="forum-tools">
          <div className="forum-search">
            <SearchIcon size={14} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search posts"
              aria-label="Search posts"
            />
          </div>
          <select
            className="voice-select"
            aria-label="Sort posts"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="latest_activity">Latest activity</option>
            <option value="creation_date">Newest</option>
            <option value="pinned">Pinned first</option>
          </select>
          <div className="forum-view-toggle" role="group" aria-label="Post layout">
            <button
              type="button"
              className={view === 'list' ? 'active' : ''}
              aria-pressed={view === 'list'}
              onClick={() => changeView('list')}
              title="List view"
            >
              ☰
            </button>
            <button
              type="button"
              className={view === 'grid' ? 'active' : ''}
              aria-pressed={view === 'grid'}
              onClick={() => changeView('grid')}
              title="Grid view"
            >
              ▦
            </button>
          </div>
        </div>
      </div>

      {createOpen ? (
        <form className="forum-create" data-testid="forum-create-form" onSubmit={submitPost}>
          <div className="forum-create-head">
            <strong>Create a post</strong>
            <button type="button" className="icon-btn" aria-label="Close create post" onClick={() => setCreateOpen(false)}>
              <CloseIcon size={16} />
            </button>
          </div>
          <div className="field">
            <label htmlFor="forum-post-title">TITLE</label>
            <input
              id="forum-post-title"
              value={draft.name}
              onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
              placeholder="What's this about?"
              maxLength={100}
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor="forum-post-body">MESSAGE</label>
            <textarea
              id="forum-post-body"
              rows={3}
              value={draft.content}
              onChange={(e) => setDraft((p) => ({ ...p, content: e.target.value }))}
              placeholder="Give people some context…"
              maxLength={2000}
            />
          </div>
          {tags.length ? (
            <div className="field">
              <label>Tags</label>
              <div className="forum-tags">
                {tags.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`forum-tag ${draft.tags.includes(t.id) ? 'active' : ''}`}
                    aria-pressed={draft.tags.includes(t.id)}
                    onClick={() => toggleDraftTag(t.id)}
                  >
                    {t.emoji ? `${t.emoji} ` : ''}
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {error ? <div className="field-error">{error}</div> : null}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !draft.name.trim()}>
              {busy ? 'Posting…' : 'Create Post'}
            </button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <div className="forum-empty">Loading posts…</div>
      ) : visible.length === 0 ? (
        <div className="forum-empty">
          <ThreadIcon size={36} />
          <h3>{tagFilter || query ? 'No posts match those filters' : 'No posts yet'}</h3>
          <p>Start the first conversation with New Post.</p>
        </div>
      ) : (
        <div className={`forum-posts forum-posts-${view}`}>
          {visible.map((t) => {
            const meta = t.threadMetadata || {};
            const applied = (meta.appliedTags || []).map((id) => tagById[String(id)]).filter(Boolean);
            return (
              <button
                type="button"
                key={t.id}
                className="forum-post-card"
                data-forum-post={t.id}
                onClick={() => onOpenPost?.(t)}
              >
                <span className="forum-post-avatar">
                  <Avatar
                    user={{ id: t.id, displayName: t.name, username: t.name }}
                    size={40}
                  />
                </span>
                <span className="forum-post-body">
                  <span className="forum-post-title-row">
                    <span className="forum-post-title">{t.name}</span>
                    {meta.pinned ? (
                      <span className="forum-post-pinned" title="Pinned">
                        <PinIcon size={12} />
                      </span>
                    ) : null}
                  </span>
                  <span className="forum-post-tags">
                    {applied.map((tg) => (
                      <span key={tg.id} className="forum-post-tag">
                        {tg.emoji ? `${tg.emoji} ` : ''}
                        {tg.name}
                      </span>
                    ))}
                  </span>
                  <span className="forum-post-meta">
                    <span>{meta.messageCount != null ? `${meta.messageCount} message${meta.messageCount === 1 ? '' : 's'}` : '0 messages'}</span>
                    <span>{fmt(meta.lastActivityAt || t.createdAt)}</span>
                  </span>
                </span>
                <span className="forum-post-open">
                  <HashIcon size={16} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
