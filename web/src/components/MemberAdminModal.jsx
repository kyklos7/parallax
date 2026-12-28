import React, { useEffect, useState } from 'react';
import Avatar from '../Avatar.jsx';
import RoleIcon from '../RoleIcon.jsx';
import { CloseIcon } from '../icons.jsx';
import { banMember, kickMember, patchMember } from '../api.js';
import { hasPerm, memberPermissions, permColor } from '../lib/constants.js';

const TIMEOUT_OPTIONS = [
  [60000, '60 seconds'],
  [300000, '5 minutes'],
  [600000, '10 minutes'],
  [3600000, '1 hour'],
  [86400000, '1 day'],
  [604800000, '1 week'],
];

export default function MemberAdminModal({ guild, member, currentUser, onClose, onChanged, toast }) {
  const me = (guild.members || []).find((m) => m.user?.id === currentUser.id);
  const myPerms = memberPermissions(guild, me);
  const canRoles = hasPerm(myPerms, 28);
  const canNick = hasPerm(myPerms, 27) || (member.user.id === currentUser.id && hasPerm(myPerms, 26));
  const canKick = hasPerm(myPerms, 1);
  const canBan = hasPerm(myPerms, 2);
  const canTimeout = hasPerm(myPerms, 40);

  const [local, setLocal] = useState(member);
  const [nick, setNick] = useState(member.nickname || '');
  const [timeoutMs, setTimeoutMs] = useState('');
  const [customValue, setCustomValue] = useState('30');
  const [customUnit, setCustomUnit] = useState('minutes');
  const [busy, setBusy] = useState(false);

  const customEffectiveMs = (() => {
    if (timeoutMs !== 'custom') return null;
    const n = Number(customValue);
    if (!Number.isFinite(n) || n <= 0) return 0;
    const mult = customUnit === 'hours' ? 3600000 : customUnit === 'days' ? 86400000 : 60000;
    return Math.min(2419200000, Math.round(n * mult));
  })();

  useEffect(() => {
    setLocal(member);
    setNick(member.nickname || '');
  }, [member]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function apply(updated) {
    if (!updated) return;
    setLocal((prev) => ({ ...prev, ...updated }));
    onChanged?.(updated);
  }

  async function saveNick() {
    setBusy(true);
    try {
      const updated = await patchMember(guild.id, local.user.id, { nickname: nick.trim() || null });
      apply(updated);
      toast?.('Nickname updated', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not change the nickname');
    } finally {
      setBusy(false);
    }
  }

  async function toggleRole(roleId) {
    if (!canRoles) return;
    const current = local.roles || [];
    const next = current.includes(roleId) ? current.filter((r) => r !== roleId) : [...current, roleId];
    setLocal((prev) => ({ ...prev, roles: next }));
    try {
      const updated = await patchMember(guild.id, local.user.id, { roles: next });
      apply(updated);
    } catch (err) {
      setLocal((prev) => ({ ...prev, roles: current }));
      toast?.(err.message || 'Could not update roles');
    }
  }

  async function applyTimeout() {
    if (timeoutMs === 'custom' && !customEffectiveMs) {
      toast?.('Enter a custom timeout amount greater than zero');
      return;
    }
    setBusy(true);
    try {
      const ms = timeoutMs === 'custom' ? customEffectiveMs || 0 : Number(timeoutMs) || 0;
      const updated = await patchMember(guild.id, local.user.id, { timeoutUntil: ms ? Date.now() + ms : null });
      apply(updated);
      toast?.(ms ? 'Member timed out' : 'Timeout cleared', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not update the timeout');
    } finally {
      setBusy(false);
    }
  }

  async function kick() {
    const reason = window.prompt(`Kick ${local.user.displayName || local.user.username}? Optional reason:`);
    if (reason === null) return;
    try {
      await kickMember(guild.id, local.user.id, reason || undefined);
      toast?.('Member kicked', 'success');
      onChanged?.(null, 'remove');
      onClose?.();
    } catch (err) {
      toast?.(err.message || 'Could not kick that member');
    }
  }

  async function ban() {
    const reason = window.prompt(`Ban ${local.user.displayName || local.user.username}? Optional reason:`);
    if (reason === null) return;
    try {
      await banMember(guild.id, local.user.id, { reason: reason || undefined });
      toast?.('Member banned', 'success');
      onChanged?.(null, 'remove');
      onClose?.();
    } catch (err) {
      toast?.(err.message || 'Could not ban that member');
    }
  }

  const roles = (guild.roles || []).filter((r) => r.id !== guild.id).sort((a, b) => (b.position || 0) - (a.position || 0));

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal cs-modal" role="dialog" aria-modal="true" aria-label="Manage member">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <div className="gs-member-head">
          <Avatar user={local.user} size={56} status={local.status || 'offline'} />
          <div>
            <div className="gs-member-display">{local.nickname || local.user.displayName || local.user.username}</div>
            <div className="gs-member-username">@{local.user.username}</div>
          </div>
        </div>

        <div className="field">
          <label htmlFor="ma-nick">NICKNAME</label>
          <div className="gs-inline">
            <input
              id="ma-nick"
              value={nick}
              disabled={!canNick}
              placeholder="Set a server nickname"
              onChange={(e) => setNick(e.target.value)}
            />
            <button type="button" className="btn btn-ghost btn-small" disabled={!canNick || busy} onClick={saveNick}>
              Save
            </button>
          </div>
        </div>

        <div className="settings-subhead">Roles</div>
        <div className="gs-member-roles">
          {roles.map((r) => (
            <label key={r.id} className="gs-role-toggle">
              <input
                type="checkbox"
                aria-label={`Role ${r.name}`}
                checked={(local.roles || []).includes(r.id)}
                disabled={!canRoles}
                onChange={() => toggleRole(r.id)}
              />
              <RoleIcon role={r} size={16} />
              <span className="gs-role-dot" style={{ background: permColor(r.color) }} />
              <span>{r.name}</span>
            </label>
          ))}
          {roles.length === 0 ? <span className="settings-muted">No roles to assign.</span> : null}
        </div>

        <div className="settings-subhead">Moderation</div>
        <div className="gs-inline">
          <select aria-label="Timeout duration" value={timeoutMs} disabled={!canTimeout} onChange={(e) => setTimeoutMs(e.target.value)}>
            <option value="">No timeout</option>
            {TIMEOUT_OPTIONS.map(([ms, label]) => (
              <option key={ms} value={ms}>
                {label}
              </option>
            ))}
            <option value="custom">Custom…</option>
          </select>
          <button type="button" className="btn btn-ghost btn-small" disabled={!canTimeout || busy} onClick={applyTimeout}>
            {timeoutMs ? 'Apply Timeout' : 'Clear Timeout'}
          </button>
        </div>
        {timeoutMs === 'custom' ? (
          <div className="gs-inline ma-custom-timeout" data-testid="custom-timeout-row">
            <input
              type="number"
              min="1"
              aria-label="Custom timeout amount"
              data-testid="custom-timeout-value"
              value={customValue}
              disabled={!canTimeout}
              onChange={(e) => setCustomValue(e.target.value)}
              style={{ maxWidth: 100 }}
            />
            <select
              aria-label="Custom timeout unit"
              data-testid="custom-timeout-unit"
              value={customUnit}
              disabled={!canTimeout}
              onChange={(e) => setCustomUnit(e.target.value)}
            >
              <option value="minutes">Minutes</option>
              <option value="hours">Hours</option>
              <option value="days">Days</option>
            </select>
            <span className="settings-muted">Max 28 days</span>
          </div>
        ) : null}
        <div className="gs-save-row gs-save-split">
          <div className="gs-inline">
            <button type="button" className="btn btn-danger btn-small" disabled={!canKick} onClick={kick}>
              Kick
            </button>
            <button type="button" className="btn btn-danger btn-small" disabled={!canBan} onClick={ban}>
              Ban
            </button>
          </div>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
