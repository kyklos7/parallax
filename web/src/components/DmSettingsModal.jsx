import React, { useEffect, useMemo, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { CloseIcon, CrownIcon, DoorIcon, PlusIcon, TrashIcon } from '../icons.jsx';
import {
  addGroupDmMember,
  deleteChannel,
  mediaUrl,
  removeGroupDmMember,
  updateChannel,
  uploadImage,
} from '../api.js';

export default function DmSettingsModal({
  channel,
  friendsData,
  user,
  onClose,
  onRefreshDms,
  onLeft,
  onToast,
}) {
  const [local, setLocal] = useState(channel);
  const [name, setName] = useState(channel.name || '');
  const [addId, setAddId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setLocal(channel);
    setName(channel.name || '');
  }, [channel.id]);

  useEffect(() => {
    if (channel && local && channel.id === local.id) {
      // Keep local view in sync when the websocket refreshes parent state.
      if (channel !== local) setLocal(channel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel]);

  const recipients = local.recipients || [];
  const isOwner = local.ownerId === user.id;
  const memberIds = useMemo(() => new Set(recipients.map((u) => u.id)), [recipients]);
  const candidates = useMemo(
    () =>
      (((friendsData && friendsData.friends) || []).filter((f) => f.user && !memberIds.has(f.user.id))),
    [friendsData, memberIds]
  );

  async function refresh() {
    try {
      const list = await onRefreshDms?.();
      const fresh = Array.isArray(list) ? list.find((c) => c.id === local.id) : null;
      if (fresh) setLocal(fresh);
      return fresh;
    } catch {
      return null;
    }
  }

  async function saveName(e) {
    e.preventDefault();
    if (busy || !isOwner) return;
    setBusy(true);
    setError('');
    try {
      const updated = await updateChannel(local.id, { name: name.trim() });
      if (updated) setLocal(updated);
      await refresh();
      onToast?.('Group name updated', 'success');
    } catch (err) {
      setError(err.message || 'Could not rename this group.');
    } finally {
      setBusy(false);
    }
  }

  async function uploadIcon(file) {
    if (!file || busy || !isOwner) return;
    setBusy(true);
    setError('');
    try {
      const att = await uploadImage(file);
      const updated = await updateChannel(local.id, { icon: att.url });
      if (updated) setLocal(updated);
      await refresh();
      onToast?.('Group icon updated', 'success');
    } catch (err) {
      setError(err.message || 'Could not update the group icon.');
    } finally {
      setBusy(false);
    }
  }

  async function clearIcon() {
    if (busy || !isOwner) return;
    setBusy(true);
    setError('');
    try {
      const updated = await updateChannel(local.id, { icon: null });
      if (updated) setLocal(updated);
      await refresh();
      onToast?.('Group icon removed', 'success');
    } catch (err) {
      setError(err.message || 'Could not remove the group icon.');
    } finally {
      setBusy(false);
    }
  }

  async function addMember() {
    if (busy || !addId) return;
    setBusy(true);
    setError('');
    try {
      await addGroupDmMember(local.id, addId);
      setAddId('');
      await refresh();
      onToast?.('Member added', 'success');
    } catch (err) {
      setError(err.message || 'Could not add that member.');
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(userId) {
    if (busy) return;
    if (userId === user.id) {
      await leave();
      return;
    }
    setBusy(true);
    setError('');
    try {
      await removeGroupDmMember(local.id, userId);
      await refresh();
      onToast?.('Member removed', 'success');
    } catch (err) {
      setError(err.message || 'Could not remove that member.');
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await deleteChannel(local.id);
      onLeft?.(local.id);
    } catch (err) {
      setError(err.message || 'Could not leave this group.');
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal dm-settings-modal" role="dialog" aria-modal="true" aria-label="Group DM settings">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Group DM Settings</h2>
        <p className="modal-subtitle">
          {recipients.length} member{recipients.length === 1 ? '' : 's'} ·{' '}
          {isOwner ? 'You own this group' : 'Only the owner can rename or add people'}
        </p>

        <div className="dm-settings-identity">
          <Avatar
            user={{ id: local.id, displayName: local.name || 'Group DM', avatar: local.icon || null }}
            size={56}
          />
          <div className="dm-settings-identity-copy">
            <div className="dm-settings-name">{local.name || 'Unnamed group'}</div>
            <div className="dm-settings-meta">Group icon and name are visible to all members.</div>
            {isOwner ? (
              <div className="dm-settings-icon-actions">
                <label className="btn btn-ghost btn-small">
                  {local.icon ? 'Change Icon' : 'Upload Icon'}
                  <input
                    type="file"
                    hidden
                    aria-label="Upload group icon"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    disabled={busy}
                    onChange={(e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      uploadIcon(f);
                    }}
                  />
                </label>
                {local.icon ? (
                  <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={clearIcon}>
                    Remove
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {isOwner ? (
          <form className="dm-settings-form" onSubmit={saveName}>
            <div className="field">
              <label htmlFor="dm-group-rename">GROUP NAME</label>
              <div className="dm-settings-inline">
                <input
                  id="dm-group-rename"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={100}
                  placeholder="Group name"
                />
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  Save
                </button>
              </div>
            </div>
          </form>
        ) : null}

        <div className="settings-subhead">Members</div>
        <div className="dm-settings-members">
          {recipients.map((u) => (
            <div className="dm-settings-member" key={u.id}>
              <Avatar user={u} size={32} status={u.presence || 'offline'} />
              <span className="dm-settings-member-name">
                {u.displayName || u.username}
                {u.id === user.id ? ' (you)' : ''}
                {u.id === local.ownerId ? <CrownIcon size={12} /> : null}
              </span>
              {u.id === local.ownerId ? <span className="dm-owner-tag">Owner</span> : null}
              {isOwner && u.id !== user.id ? (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Remove ${u.displayName || u.username}`}
                  title="Remove"
                  onClick={() => removeMember(u.id)}
                  disabled={busy}
                >
                  <TrashIcon size={16} />
                </button>
              ) : null}
            </div>
          ))}
        </div>

        {isOwner ? (
          <div className="dm-settings-add">
            {candidates.length ? (
              <>
                <select
                  value={addId}
                  onChange={(e) => setAddId(e.target.value)}
                  aria-label="Choose a friend to add"
                >
                  <option value="">Add a friend…</option>
                  {candidates.map((f) => (
                    <option key={f.user.id} value={f.user.id}>
                      {f.user.displayName || f.user.username} (@{f.user.username})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={addMember}
                  disabled={busy || !addId}
                >
                  <PlusIcon size={16} /> Add
                </button>
              </>
            ) : (
              <p className="settings-muted">All of your friends are already in this group.</p>
            )}
          </div>
        ) : null}

        {error ? <div className="field-error">{error}</div> : null}

        <div className="modal-actions dm-settings-actions">
          <button type="button" className="btn btn-danger" onClick={leave} disabled={busy}>
            <DoorIcon size={16} /> Leave Group
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
