import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronIcon, CloseIcon, LockGlyph, SearchIcon, SmileIcon, TrashIcon } from '../icons.jsx';
import Avatar from '../Avatar.jsx';
import {
  deleteOverwrite,
  fetchOverwrites,
  patchChannel,
  putOverwrite,
  removeChannel,
} from '../api.js';
import { PERMISSION_GROUPS, PERMISSION_NAMES, hasPerm, memberPermissions, permColor } from '../lib/constants.js';

const SLOWMODE_OPTIONS = [
  [0, 'Off'],
  [5, '5 seconds'],
  [10, '10 seconds'],
  [15, '15 seconds'],
  [30, '30 seconds'],
  [60, '1 minute'],
  [300, '5 minutes'],
  [600, '10 minutes'],
  [1800, '30 minutes'],
  [3600, '1 hour'],
];

const HIDE_INACTIVITY_OPTIONS = [
  [0, 'Off'],
  [3600, '1 Hour'],
  [86400, '1 Day'],
  [259200, '3 Days'],
  [604800, '1 Week'],
];

const TYPE_LABELS = {
  0: 'Text Channel',
  2: 'Voice Channel',
  4: 'Category',
  5: 'Announcement Channel',
  13: 'Stage Channel',
  15: 'Forum Channel',
  16: 'Media Channel',
};

// Discord's permission copy shown under each row in Advanced permissions.
const PERM_DESCRIPTIONS = {
  10: 'Allows members to view this channel by default. Disabling this for @everyone will make this channel private.',
  4: "Allows members to change this channel's name, description, and text settings. They can also delete the channel.",
  28: "Allows members to change this channel's permissions.",
  29: "Allows members to create, edit, or delete webhooks in this channel, which can post messages from other apps or sites.",
  0: 'Allows members to invite new people to this server via a direct invite link to this channel.',
  11: 'Allows members to send messages in this channel.',
  38: 'Allows members to send messages in threads in this channel.',
  35: 'Allows members to create public threads in this channel.',
  36: 'Allows members to create private threads in this channel.',
  14: 'Allows members to embed links in messages.',
  15: 'Allows members to attach files to messages.',
  6: 'Allows members to add reactions to messages.',
  18: 'Allows members to use emoji from other servers.',
  37: 'Allows members to use stickers from other servers.',
  17: 'Allows members to mention @everyone and @here.',
  13: 'Allows members to delete and pin messages from other members.',
  16: 'Allows members to read the message history of this channel.',
  12: 'Allows members to send TTS messages.',
  34: 'Allows members to create, edit, and delete threads.',
  31: 'Allows members to use application commands in this channel.',
  39: 'Allows members to use activities in this channel.',
  20: 'Allows members to connect to this voice channel.',
  21: 'Allows members to speak in this voice channel.',
  9: 'Allows members to share their video or screen in this voice channel.',
  22: 'Allows members to mute other members in this voice channel.',
  23: 'Allows members to deafen other members in this voice channel.',
  24: 'Allows members to move other members between voice channels.',
  25: 'Allows members to use voice activity while speaking.',
  8: 'Allows members to be prioritized speakers in this voice channel.',
  32: 'Allows members to request to speak in this stage channel.',
  3: 'Allows members to perform all actions in this channel.',
};

function bitState(allow, deny, bit) {
  if (hasPerm(deny, bit)) return 'deny';
  if (hasPerm(allow, bit)) return 'allow';
  return 'inherit';
}

function setBit(perms, bit, on) {
  let v = 0n;
  try {
    v = BigInt(perms || '0');
  } catch {
    v = 0n;
  }
  const mask = 1n << BigInt(bit);
  return (on ? v | mask : v & ~mask).toString();
}

function PermissionsTab({ channel, guild, toast, privateChannel, onPrivateChange }) {
  const [overwrites, setOverwrites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null); // { type, id, name, color, user }
  const [draft, setDraft] = useState({ allow: '0', deny: '0' });
  const [previewMemberId, setPreviewMemberId] = useState('');
  const [busy, setBusy] = useState(false);
  const [addValue, setAddValue] = useState('');
  const [advanced, setAdvanced] = useState(true);
  const [permQuery, setPermQuery] = useState('');

  const load = useCallback(async () => {
    try {
      const list = await fetchOverwrites(channel.id);
      setOverwrites(Array.isArray(list) ? list : []);
    } catch (err) {
      toast(err.message || 'Could not load permissions');
    } finally {
      setLoading(false);
    }
  }, [channel.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const roles = guild.roles || [];
  const members = guild.members || [];
  const targets = useMemo(() => {
    const list = [];
    roles
      .slice()
      .sort((a, b) => (a.id === guild.id ? 1 : b.id === guild.id ? -1 : (b.position || 0) - (a.position || 0)))
      .forEach((r) => list.push({ key: `role:${r.id}`, type: 'role', id: r.id, name: r.name, color: permColor(r.color) }));
    members.forEach((m) => {
      if (!m.user) return;
      list.push({
        key: `member:${m.user.id}`,
        type: 'member',
        id: m.user.id,
        name: m.nickname || m.user.displayName || m.user.username,
        color: permColor(0),
        user: m.user,
      });
    });
    return list;
  }, [roles, members, guild.id]);

  // Discord's advanced matrix opens on @everyone.
  useEffect(() => {
    if (selected || !targets.length) return;
    const everyone = targets.find((t) => t.type === 'role' && String(t.id) === String(guild.id));
    setSelected(everyone || targets[0]);
  }, [targets, selected, guild.id]);

  useEffect(() => {
    if (!selected) return;
    const ow = overwrites.find((o) => String(o.targetId) === String(selected.id) && o.type === selected.type);
    setDraft({ allow: String((ow && ow.allow) || '0'), deny: String((ow && ow.deny) || '0') });
  }, [selected?.key, overwrites]);

  const overwriteFor = (t) => overwrites.find((o) => String(o.targetId) === String(t.id) && o.type === t.type);

  const everyoneRow = overwrites.find((o) => o.type === 'role' && String(o.targetId) === String(guild.id));
  const everyoneDeniesView = !!(everyoneRow && hasPerm(everyoneRow.deny, 10));
  const priv = privateChannel ?? everyoneDeniesView;

  async function togglePrivate(next) {
    if (busy) return;
    setBusy(true);
    try {
      const base = everyoneRow || { allow: '0', deny: '0' };
      const allow = setBit(base.allow, 10, !next);
      const deny = setBit(base.deny, 10, next);
      const result = await putOverwrite(channel.id, guild.id, { type: 'role', allow, deny });
      setOverwrites((prev) => {
        const rest = prev.filter((o) => !(o.type === 'role' && String(o.targetId) === String(guild.id)));
        return [...rest, result || { targetId: guild.id, type: 'role', allow, deny }];
      });
      onPrivateChange && onPrivateChange(next);
      toast(next ? 'Channel is now private' : 'Channel is now visible to everyone with access', 'success');
    } catch (err) {
      toast(err.message || 'Could not update the channel privacy');
    } finally {
      setBusy(false);
    }
  }

  const previewMember = members.find((m) => m.user && String(m.user.id) === String(previewMemberId)) || null;
  const effectivePreview = useMemo(() => {
    if (!previewMember) return null;
    let base = 0n;
    try {
      base = BigInt(memberPermissions(guild, previewMember) || '0');
    } catch {
      base = 0n;
    }
    if ((base & (1n << 3n)) !== 0n) return { all: true, perms: base.toString(), bits: [] };
    let allow = 0n;
    let deny = 0n;
    const apply = (ow) => {
      if (!ow) return;
      try {
        allow |= BigInt(ow.allow || '0');
        deny |= BigInt(ow.deny || '0');
      } catch {
        /* ignore */
      }
    };
    apply(overwrites.find((o) => o.type === 'role' && String(o.targetId) === String(guild.id)));
    for (const rid of previewMember.roles || []) {
      apply(overwrites.find((o) => o.type === 'role' && String(o.targetId) === String(rid)));
    }
    apply(overwrites.find((o) => o.type === 'member' && String(o.targetId) === String(previewMember.user.id)));
    const res = (base & ~deny) | allow;
    if ((res & (1n << 3n)) !== 0n) return { all: true, perms: res.toString(), bits: [] };
    const bits = [];
    for (const group of PERMISSION_GROUPS) {
      for (const [bit] of group.perms) {
        if ((res & (1n << BigInt(bit))) !== 0n) bits.push({ bit, name: PERMISSION_NAMES[bit] || `Permission ${bit}` });
      }
    }
    return { all: false, perms: res.toString(), bits };
  }, [previewMember, overwrites, guild]);

  function choose(key) {
    const t = targets.find((x) => x.key === key);
    setSelected(t || null);
  }

  function setPermState(bit, state) {
    setDraft((d) => {
      let allow = d.allow;
      let deny = d.deny;
      allow = setBit(allow, bit, false);
      deny = setBit(deny, bit, false);
      if (state === 'allow') allow = setBit(allow, bit, true);
      if (state === 'deny') deny = setBit(deny, bit, true);
      return { allow, deny };
    });
  }

  async function save() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const result = await putOverwrite(channel.id, selected.id, {
        type: selected.type,
        allow: draft.allow,
        deny: draft.deny,
      });
      setOverwrites((prev) => {
        const rest = prev.filter((o) => !(String(o.targetId) === String(selected.id) && o.type === selected.type));
        return [...rest, result || { targetId: selected.id, type: selected.type, allow: draft.allow, deny: draft.deny }];
      });
      toast('Permissions updated', 'success');
    } catch (err) {
      toast(err.message || 'Could not save permissions');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await deleteOverwrite(channel.id, selected.id, selected.type);
      setOverwrites((prev) =>
        prev.filter((o) => !(String(o.targetId) === String(selected.id) && o.type === selected.type))
      );
      toast('Permission overwrite removed', 'success');
      load();
    } catch (err) {
      toast(err.message || 'Could not remove the overwrite');
    } finally {
      setBusy(false);
    }
  }

  const parentCategory = (guild.channels || []).find((c) => c.type === 4 && String(c.id) === String(channel.parentId));
  const q = permQuery.trim().toLowerCase();

  return (
    <div className="cs-perm-page">
      <div className="cs-perm-head-row">
        <div>
          <h3 className="cs-page-title">Channel Permissions</h3>
          <div className="cs-page-sub">Use permissions to customize who can do what in this channel.</div>
        </div>
      </div>

      <div className="cs-sync-banner">
        <span className="cs-sync-icon" aria-hidden="true">
          ⇄
        </span>
        <span>
          Permissions synced with category: <strong>{parentCategory ? parentCategory.name : 'Text Channels'}</strong>
        </span>
      </div>

      <div className="cs-private-card">
        <div className="cs-private-row">
          <span className="cs-private-copy">
            <span className="cs-private-title">
              <LockGlyph size={16} />
              Private Channel
            </span>
            <span className="cs-helper">
              By making a channel private, only select members and roles will be able to view this channel.
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={!!priv}
            aria-label="Private Channel"
            className={`cc-switch ${priv ? 'on' : ''}`}
            disabled={busy}
            onClick={() => togglePrivate(!priv)}
          >
            <span className="cc-switch-knob" />
          </button>
        </div>
      </div>

      <button
        type="button"
        className="cs-advanced-toggle"
        aria-expanded={advanced}
        onClick={() => setAdvanced((v) => !v)}
      >
        <span>Advanced permissions</span>
        <ChevronIcon size={16} className={advanced ? 'cs-chev-open' : ''} />
      </button>

      {advanced ? (
        loading ? (
          <div className="cs-pane">Loading permissions…</div>
        ) : (
          <div className="cs-perms-layout">
            <div className="cs-target-list">
              <div className="cs-target-section">Roles/Members</div>
              {targets.map((t) => {
                const ow = overwriteFor(t);
                return (
                  <button
                    type="button"
                    key={t.key}
                    className={`cs-target-row ${selected && selected.key === t.key ? 'active' : ''}`}
                    onClick={() => choose(t.key)}
                  >
                    {t.user ? (
                      <Avatar user={t.user} size={22} />
                    ) : (
                      <span className="gs-role-dot" style={{ background: t.color }} />
                    )}
                    <span className="cs-target-name">{t.name}</span>
                    {ow ? <span className="gs-role-tag">set</span> : null}
                  </button>
                );
              })}
              <div className="cs-add-row">
                <label htmlFor="cs-add-target" className="cs-target-section">
                  Add overwrite
                </label>
                <select
                  id="cs-add-target"
                  aria-label="Add role or member overwrite"
                  value={addValue}
                  onChange={(e) => {
                    setAddValue(e.target.value);
                    choose(e.target.value);
                  }}
                >
                  <option value="">Select role or member…</option>
                  {targets.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.type === 'role' ? `Role: ${t.name}` : `Member: ${t.name}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="cs-perm-editor">
              <div className="cs-perm-search">
                <SearchIcon size={16} />
                <input
                  aria-label="Search permissions"
                  placeholder="Search permissions"
                  value={permQuery}
                  onChange={(e) => setPermQuery(e.target.value)}
                />
              </div>
              {!selected ? (
                <div className="gs-empty">Select a role or member to edit their channel permissions.</div>
              ) : (
                <>
                  {PERMISSION_GROUPS.map((group) => {
                    const perms = group.perms.filter(([, label]) => !q || label.toLowerCase().includes(q));
                    if (!perms.length) return null;
                    return (
                      <div className="cs-perm-group" key={group.name}>
                        <div className="cs-perm-group-title">{group.name}</div>
                        {perms.map(([bit, label]) => {
                          const state = bitState(draft.allow, draft.deny, bit);
                          return (
                            <div className="cs-perm-row" key={bit}>
                              <div className="cs-perm-copy">
                                <span className="cs-perm-name">{label}</span>
                                <span className="cs-perm-desc">{PERM_DESCRIPTIONS[bit] || ''}</span>
                              </div>
                              <div className="cs-tristate" role="group" aria-label={`${label} override`}>
                                <button
                                  type="button"
                                  aria-label={`Deny ${label}`}
                                  aria-pressed={state === 'deny'}
                                  className={`cs-tristate-btn deny ${state === 'deny' ? 'active' : ''}`}
                                  onClick={() => setPermState(bit, state === 'deny' ? 'inherit' : 'deny')}
                                >
                                  ✕
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Inherit ${label}`}
                                  aria-pressed={state === 'inherit'}
                                  className={`cs-tristate-btn inherit ${state === 'inherit' ? 'active' : ''}`}
                                  onClick={() => setPermState(bit, 'inherit')}
                                >
                                  /
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Allow ${label}`}
                                  aria-pressed={state === 'allow'}
                                  className={`cs-tristate-btn allow ${state === 'allow' ? 'active' : ''}`}
                                  onClick={() => setPermState(bit, state === 'allow' ? 'inherit' : 'allow')}
                                >
                                  ✓
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                  <div className="gs-save-row gs-save-split">
                    <button type="button" className="btn btn-danger btn-small" disabled={busy} onClick={remove}>
                      Remove Overwrite
                    </button>
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
                      {busy ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                </>
              )}
              <div className="cs-perm-calc" data-testid="perm-calculator">
                <div className="settings-subhead">Permission Calculator Preview</div>
                <p className="settings-muted">
                  Preview the effective permissions a member ends up with after @everyone, role and member overwrites.
                </p>
                <div className="gs-inline">
                  <select
                    aria-label="Preview permissions for member"
                    value={previewMemberId}
                    onChange={(e) => setPreviewMemberId(e.target.value)}
                  >
                    <option value="">Select a member…</option>
                    {members.map((m) => (
                      <option key={m.user.id} value={m.user.id}>
                        {m.nickname || m.user.displayName || m.user.username}
                      </option>
                    ))}
                  </select>
                </div>
                {effectivePreview ? (
                  <div className="cs-perm-result">
                    {effectivePreview.all ? (
                      <div className="cs-perm-all">Administrator — all permissions granted</div>
                    ) : effectivePreview.bits.length ? (
                      <div className="cs-perm-chips">
                        {effectivePreview.bits.map((b) => (
                          <span className="cs-perm-chip" key={b.bit}>
                            {b.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="settings-muted">No permissions granted in this channel.</div>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}

export default function ChannelSettingsModal({ channel, guild, myPerms, onClose, onSaved, onDeleted, toast }) {
  const [tab, setTab] = useState('overview');
  const [name, setName] = useState(channel.name || '');
  const [topic, setTopic] = useState(channel.topic || '');
  const [slowmode, setSlowmode] = useState(String(channel.slowmode || 0));
  const [nsfw, setNsfw] = useState(!!channel.nsfw);
  const [accent, setAccent] = useState(channel.accent || '');
  const [parentId, setParentId] = useState(channel.parentId || '');
  const [hideAfter, setHideAfter] = useState(String(channel.hideAfterInactivity || 259200));
  const [privateChannel, setPrivateChannel] = useState(!!channel.private);
  const [topicEmojiOpen, setTopicEmojiOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const canManage = hasPerm(myPerms, 4);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const categories = (guild.channels || []).filter((c) => c.type === 4 && c.id !== channel.id);
  const parentCategory = categories.find((c) => String(c.id) === String(channel.parentId));
  const typeLabel = TYPE_LABELS[channel.type] || 'Channel';

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      const updated = await patchChannel(channel.id, {
        name: name.trim(),
        topic,
        slowmode: Number(slowmode) || 0,
        nsfw,
        parentId: parentId || null,
        accent: accent || null,
      });
      toast('Channel updated', 'success');
      await onSaved?.(updated);
    } catch (err) {
      toast(err.message || 'Could not save the channel');
    } finally {
      setBusy(false);
    }
  }

  async function removeChannelNow() {
    if (!canManage) return;
    const ok = window.confirm(`Delete #${channel.name}? All messages inside it will be permanently removed.`);
    if (!ok) return;
    setBusy(true);
    try {
      await removeChannel(channel.id);
      toast('Channel deleted', 'success');
      await onDeleted?.(channel);
    } catch (err) {
      toast(err.message || 'Could not delete the channel');
      setBusy(false);
    }
  }

  function wrapTopic(before, after = before) {
    setTopic((v) => {
      const el = document.getElementById('cs-topic');
      const start = el ? el.selectionStart : v.length;
      const end = el ? el.selectionEnd : v.length;
      const sel = v.slice(start, end) || 'text';
      const next = `${v.slice(0, start)}${before}${sel}${after}${v.slice(end)}`;
      return next.slice(0, 1024);
    });
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal cs-modal-full" role="dialog" aria-modal="true" aria-label={`Edit #${channel.name}`}>
        <nav className="cs-rail" aria-label="Channel settings">
          <div className="cs-rail-head">
            <span className="cs-rail-chan"># {channel.name}</span>
            <span className="cs-rail-cat">{typeLabel}</span>
          </div>
          <button
            type="button"
            className={`cs-rail-item ${tab === 'overview' ? 'active' : ''}`}
            aria-current={tab === 'overview' ? 'page' : undefined}
            onClick={() => setTab('overview')}
          >
            <span className="cs-rail-dot cs-rail-dot-info" aria-hidden="true">
              i
            </span>
            Overview
          </button>
          <button
            type="button"
            className={`cs-rail-item ${tab === 'permissions' ? 'active' : ''}`}
            aria-current={tab === 'permissions' ? 'page' : undefined}
            onClick={() => setTab('permissions')}
          >
            <span className="cs-rail-dot" aria-hidden="true">
              #
            </span>
            Permissions
          </button>
          <button type="button" className="cs-rail-item" onClick={() => toast('Invites are managed from the channel invite flow.')}>
            <span className="cs-rail-dot" aria-hidden="true">
              +
            </span>
            Invites
          </button>
          <button type="button" className="cs-rail-item" onClick={() => toast('Channel integrations use the server Integrations page.')}>
            <span className="cs-rail-dot" aria-hidden="true">
              ⌸
            </span>
            Integrations
          </button>
          <div className="cs-rail-sep" />
          <button
            type="button"
            className="cs-rail-item danger"
            disabled={!canManage || busy}
            onClick={removeChannelNow}
          >
            <TrashIcon size={15} />
            Delete Channel
          </button>
        </nav>

        <div className="cs-main">
          <button className="cs-close" aria-label="Close" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
          {tab === 'overview' ? (
            <div className="cs-pane">
              <h3 className="cs-page-title">Overview</h3>
              <div className="field">
                <label htmlFor="cs-name">Channel Name</label>
                <div className="cc-name-wrap">
                  <span className="cc-name-icon">
                    {channel.type === 2 ? '🔊' : '#'}
                  </span>
                  <input
                    id="cs-name"
                    className="cc-name-input"
                    value={name}
                    disabled={!canManage}
                    maxLength={100}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <button type="button" className="cc-name-emoji" aria-label="Insert emoji">
                    <SmileIcon size={18} />
                  </button>
                </div>
              </div>
              <div className="field">
                <label htmlFor="cs-topic">Channel Topic</label>
                <div className="cs-topic-box">
                  <div className="cs-topic-toolbar" role="toolbar" aria-label="Topic formatting">
                    <button type="button" aria-label="Bold" onClick={() => wrapTopic('**')}>
                      <strong>B</strong>
                    </button>
                    <button type="button" aria-label="Italic" onClick={() => wrapTopic('*')}>
                      <em>I</em>
                    </button>
                    <button type="button" aria-label="Underline" onClick={() => wrapTopic('__')}>
                      <u>U</u>
                    </button>
                    <button type="button" aria-label="Strikethrough" onClick={() => wrapTopic('~~')}>
                      <s>S</s>
                    </button>
                    <button type="button" aria-label="Code" onClick={() => wrapTopic('`')}>
                      {'<>'}
                    </button>
                    <button type="button" aria-label="Spoiler" onClick={() => wrapTopic('||')}>
                      👁
                    </button>
                    <span className="cs-topic-toolbar-spacer" />
                    <button type="button" aria-label="Insert emoji" onClick={() => setTopicEmojiOpen((v) => !v)}>
                      <SmileIcon size={16} />
                    </button>
                  </div>
                  {topicEmojiOpen ? (
                    <div className="cs-topic-emoji">
                      {['😀', '😂', '🎉', '🔥', '❤️', '👍', '👀', '⭐'].map((e) => (
                        <button
                          type="button"
                          key={e}
                          onClick={() => {
                            setTopic((v) => (v + e).slice(0, 1024));
                            setTopicEmojiOpen(false);
                          }}
                        >
                          {e}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <textarea
                    id="cs-topic"
                    rows={6}
                    maxLength={1024}
                    disabled={!canManage}
                    value={topic}
                    placeholder="Let everyone know how to use this channel!"
                    onChange={(e) => setTopic(e.target.value)}
                  />
                  <div className="cs-topic-count">{topic.length}</div>
                </div>
              </div>
              <div className="field">
                <label htmlFor="cs-slowmode">Slowmode</label>
                <select id="cs-slowmode" value={slowmode} disabled={!canManage} onChange={(e) => setSlowmode(e.target.value)}>
                  {SLOWMODE_OPTIONS.map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
                <div className="settings-row-hint">
                  Members will be restricted to sending one message and creating one thread per this interval, unless they
                  have the Bypass Slowmode permission.
                </div>
              </div>
              <div className="cs-subhead">Content Visibility</div>
              <div className="cs-radio-list" role="radiogroup" aria-label="Content Visibility">
                <label className={`cs-radio-row ${!nsfw ? 'active' : ''}`}>
                  <input type="radio" name="cs-content-visibility" checked={!nsfw} onChange={() => setNsfw(false)} />
                  <span className={`cc-radio ${!nsfw ? 'on' : ''}`} aria-hidden="true" />
                  <span className="cs-radio-copy">
                    <span className="cs-radio-title">Default</span>
                    <span className="cc-helper">Channel content is always visible.</span>
                  </span>
                </label>
                <label className={`cs-radio-row ${nsfw ? 'active' : ''}`}>
                  <input type="radio" name="cs-content-visibility" checked={nsfw} onChange={() => setNsfw(true)} />
                  <span className={`cc-radio ${nsfw ? 'on' : ''}`} aria-hidden="true" />
                  <span className="cs-radio-copy">
                    <span className="cs-radio-title">Spoiler Channel</span>
                    <span className="cc-helper">
                      Mark this channel as containing spoilers, so that plot twists, heavy topics, or other sensitive
                      discussions are hidden until users choose to view.
                    </span>
                  </span>
                </label>
              </div>
              <div className="field">
                <label htmlFor="cs-hide-after">Hide After Inactivity</label>
                <select
                  id="cs-hide-after"
                  value={hideAfter}
                  disabled={!canManage}
                  onChange={(e) => setHideAfter(e.target.value)}
                >
                  {HIDE_INACTIVITY_OPTIONS.map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
                <div className="settings-row-hint">
                  New threads will not show in the channel list after being inactive for the specified duration.
                </div>
              </div>
              <div className="field">
                <label htmlFor="cs-category">Category</label>
                <select id="cs-category" value={parentId} disabled={!canManage} onChange={(e) => setParentId(e.target.value)}>
                  <option value="">No category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cs-accent">Channel Accent</label>
                <div className="cs-accent-row">
                  <input
                    id="cs-accent"
                    type="color"
                    data-testid="cs-accent"
                    value={accent || '#5865f2'}
                    disabled={!canManage}
                    onChange={(e) => setAccent(e.target.value)}
                  />
                  <span className="cs-accent-hex">{accent ? accent.toUpperCase() : 'No accent'}</span>
                  {accent ? (
                    <button type="button" className="btn btn-ghost btn-small" disabled={!canManage} onClick={() => setAccent('')}>
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="gs-save-row gs-save-split">
                <button type="button" className="btn btn-danger btn-small" disabled={!canManage || busy} onClick={removeChannelNow}>
                  <TrashIcon size={14} /> Delete Channel
                </button>
                <button type="button" className="btn btn-primary" disabled={!canManage || busy || !name.trim()} onClick={save}>
                  {busy ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </div>
          ) : (
            <PermissionsTab
              channel={channel}
              guild={guild}
              toast={toast}
              privateChannel={privateChannel}
              onPrivateChange={setPrivateChannel}
            />
          )}
        </div>
      </div>
    </div>
  );
}
