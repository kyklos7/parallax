import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CloseIcon, TrashIcon } from '../icons.jsx';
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

const TYPE_LABELS = {
  0: 'Text Channel',
  2: 'Voice Channel',
  4: 'Category',
  5: 'Announcement Channel',
  13: 'Stage Channel',
  15: 'Forum Channel',
  16: 'Media Channel',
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

function PermissionsTab({ channel, guild, toast }) {
  const [overwrites, setOverwrites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null); // { type, id, name, color, user }
  const [draft, setDraft] = useState({ allow: '0', deny: '0' });
  const [previewMemberId, setPreviewMemberId] = useState('');
  const [busy, setBusy] = useState(false);
  const [addValue, setAddValue] = useState('');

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
    // @everyone first, then roles by position desc, then members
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

  useEffect(() => {
    if (!selected) return;
    const ow = overwrites.find((o) => o.targetId === selected.id && o.type === selected.type);
    setDraft({ allow: String((ow && ow.allow) || '0'), deny: String((ow && ow.deny) || '0') });
  }, [selected?.key, overwrites]);

  const overwriteFor = (t) => overwrites.find((o) => o.targetId === t.id && o.type === t.type);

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
      // clear both bits first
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
        const rest = prev.filter((o) => !(o.targetId === selected.id && o.type === selected.type));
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
      setOverwrites((prev) => prev.filter((o) => !(o.targetId === selected.id && o.type === selected.type)));
      toast('Permission overwrite removed', 'success');
      load();
    } catch (err) {
      toast(err.message || 'Could not remove the overwrite');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="cs-pane">Loading permissions…</div>;

  return (
    <div className="cs-perms-layout">
      <div className="cs-target-list">
        <div className="cs-target-section">Roles / Members</div>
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
        {!selected ? (
          <div className="gs-empty">Select a role or member to edit their channel permissions.</div>
        ) : (
          <>
            <div className="cs-perm-head">
              <strong>{selected.name}</strong>
              <span className="settings-muted">
                {selected.type === 'role' ? 'Role overwrite' : 'Member overwrite'}
              </span>
            </div>
            {PERMISSION_GROUPS.map((group) => (
              <div className="cs-perm-group" key={group.name}>
                <div className="gs-perm-group-title">{group.name}</div>
                {group.perms.map(([bit, label]) => (
                  <div className="cs-perm-row" key={bit}>
                    <span>{label}</span>
                    <select
                      aria-label={`${label} override`}
                      value={bitState(draft.allow, draft.deny, bit)}
                      onChange={(e) => setPermState(bit, e.target.value)}
                    >
                      <option value="inherit">Inherit</option>
                      <option value="allow">Allow</option>
                      <option value="deny">Deny</option>
                    </select>
                  </div>
                ))}
              </div>
            ))}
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
      </div>
      <div className="cs-perm-calc" data-testid="perm-calculator">
        <div className="settings-subhead">Permission Calculator Preview</div>
        <p className="settings-muted">Preview the effective permissions a member ends up with after @everyone, role and member overwrites.</p>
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
    const ok = window.confirm(
      `Delete #${channel.name}? All messages inside it will be permanently removed.`
    );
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

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal modal-wide cs-modal" role="dialog" aria-modal="true" aria-label={`Edit #${channel.name}`}>
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Edit #{channel.name}</h2>
        <div className="gs-segment cs-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>
            Overview
          </button>
          <button type="button" role="tab" aria-selected={tab === 'permissions'} className={tab === 'permissions' ? 'active' : ''} onClick={() => setTab('permissions')}>
            Permissions
          </button>
        </div>
        {tab === 'overview' ? (
          <div className="cs-pane">
            <div className="field">
              <label htmlFor="cs-name">CHANNEL NAME</label>
              <input id="cs-name" value={name} disabled={!canManage} maxLength={100} onChange={(e) => setName(e.target.value)} />
              <div className="settings-row-hint">{TYPE_LABELS[channel.type] || 'Channel'}</div>
            </div>
            <div className="field">
              <label htmlFor="cs-topic">CHANNEL TOPIC</label>
              <textarea
                id="cs-topic"
                rows={3}
                maxLength={1024}
                disabled={!canManage}
                value={topic}
                placeholder="Let everyone know how to use this channel"
                onChange={(e) => setTopic(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="cs-accent">CHANNEL ACCENT</label>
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
              <div className="settings-row-hint">Tints the channel header and its active row in the sidebar.</div>
            </div>
            <div className="gs-grid-2">
              <div className="field">
                <label htmlFor="cs-slowmode">SLOWMODE</label>
                <select id="cs-slowmode" value={slowmode} disabled={!canManage} onChange={(e) => setSlowmode(e.target.value)}>
                  {SLOWMODE_OPTIONS.map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cs-category">CATEGORY</label>
                <select id="cs-category" value={parentId} disabled={!canManage} onChange={(e) => setParentId(e.target.value)}>
                  <option value="">No category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="gs-toggle-line">
              <div>
                <div className="gs-row-title">Age-Restricted Channel (NSFW)</div>
                <div className="settings-row-hint">Members must confirm they are 18+ to view this channel.</div>
              </div>
              <label className="gs-toggle">
                <input type="checkbox" aria-label="Age-restricted" checked={nsfw} disabled={!canManage} onChange={(e) => setNsfw(e.target.checked)} />
                <span className="gs-switch">
                  <span />
                </span>
              </label>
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
          <PermissionsTab channel={channel} guild={guild} toast={toast} />
        )}
      </div>
    </div>
  );
}
