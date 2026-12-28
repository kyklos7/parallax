import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Avatar from '../Avatar.jsx';
import { ShieldIcon } from '../voice/voice-ui.jsx';
import {
  BellIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  CrownIcon,
  EditIcon,
  GearIcon,
  GiftIcon,
  LinkIcon,
  MembersIcon,
  SearchIcon,
  SmileIcon,
  Spinner,
  StickerIcon,
  TrashIcon,
  VolumeIcon,
} from '../icons.jsx';
import {
  addBoost,
  banMember,
  createGuildInvite,
  createRole,
  createTemplate,
  deleteGuildEmoji,
  deleteGuildSticker,
  deleteInvite,
  deleteRole,
  deleteSound,
  deleteTemplate,
  fetchAuditLogs,
  fetchBans,
  fetchBoosts,
  fetchGuildEmojis,
  fetchGuildInvites,
  fetchGuildTheme,
  fetchGuildStickers,
  fetchInsights,
  fetchMembers,
  fetchOnboarding,
  fetchRoles,
  fetchSoundboard,
  fetchTemplates,
  kickMember,
  mediaUrl,
  patchGuild,
  patchMember,
  patchOnboarding,
  patchRole,
  removeBoost,
  transferOwnership,
  unbanMember,
  uploadGuildEmoji,
  uploadGuildSticker,
  uploadImage,
  uploadSound,
  updateGuildTheme,
} from '../api.js';
import RoleIcon, { roleIconKind } from '../RoleIcon.jsx';
import AutoModTab from './AutoModTab.jsx';
import IntegrationsTab from './IntegrationsTab.jsx';
import {
  AUDIT_ACTIONS,
  PERMISSION_GROUPS,
  auditActionLabel,
  hasPerm,
  memberPermissions,
  permColor,
  setPerm,
} from '../lib/constants.js';

const ROLE_COLORS = [
  '#1ABC9C', '#2ECC71', '#3498DB', '#9B59B6', '#E91E63', '#F1C40F',
  '#E67E22', '#E74C3C', '#95A5A6', '#607D8B', '#11806A', '#206694',
];
const TIMEOUT_OPTIONS = [
  { label: '60 seconds', ms: 60000 },
  { label: '5 minutes', ms: 300000 },
  { label: '10 minutes', ms: 600000 },
  { label: '1 hour', ms: 3600000 },
  { label: '1 day', ms: 86400000 },
  { label: '1 week', ms: 604800000 },
];

function fmtDate(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return String(ts);
  }
}

function useAsync(loader, deps) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const reload = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: '' }));
    Promise.resolve()
      .then(loader)
      .then((data) => {
        if (!cancelled) setState({ loading: false, error: '', data });
      })
      .catch((err) => {
        if (!cancelled) setState({ loading: false, error: err.message || 'Could not load', data: null });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => reload(), [reload]);
  return [state, reload];
}

function Toggle({ checked, onChange, disabled, label }) {
  return (
    <label className={`gs-toggle ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={!!checked} disabled={disabled} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
      <span className="gs-switch">
        <span />
      </span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

function OverviewTab({ guild, myPerms, onGuildSaved, toast, reloadGuild, mode = 'all' }) {
  const canManage = hasPerm(myPerms, 5);
  const canInsights = hasPerm(myPerms, 19);
  // Discord keeps the Overview to Server Profile fields only; tags, discovery,
  // vanity, safety and theme live in their own tabs.
  const showProfile = mode === 'all' || mode === 'profile';
  const showDiscovery = mode === 'discovery';
  const showBoosts = mode === 'boosts';
  const showTags = mode === 'tags';
  const showVanity = mode === 'vanity';
  const showSafety = mode === 'safety';
  const showTheme = mode === 'profile';
  const [name, setName] = useState(guild.name || '');
  const [description, setDescription] = useState(guild.description || '');
  const [tags, setTags] = useState((guild.tags || []).join(', '));
  const [category, setCategory] = useState(guild.category || '');
  const [vanity, setVanity] = useState(guild.vanityCode || '');
  const [discoverable, setDiscoverable] = useState(!!guild.discoverable);
  const [verificationLevel, setVerificationLevel] = useState(guild.verificationLevel ?? 0);
  const [explicitContentFilter, setExplicitContentFilter] = useState(guild.explicitContentFilter ?? 0);
  const [mfaModeration, setMfaModeration] = useState(!!guild.mfaModeration);
  const [voiceRegion, setVoiceRegion] = useState(guild.voiceRegion || 'auto');
  const [banner, setBanner] = useState(guild.banner || null);
  const [splash, setSplash] = useState(guild.splash || null);
  const [accent, setAccent] = useState('#5865F2');
  const [gradient, setGradient] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setName(guild.name || '');
    setDescription(guild.description || '');
    setTags((guild.tags || []).join(', '));
    setCategory(guild.category || '');
    setVanity(guild.vanityCode || '');
    setDiscoverable(!!guild.discoverable);
    setVerificationLevel(guild.verificationLevel ?? 0);
    setExplicitContentFilter(guild.explicitContentFilter ?? 0);
    setMfaModeration(!!guild.mfaModeration);
    setVoiceRegion(guild.voiceRegion || 'auto');
    setBanner(guild.banner || null);
    setSplash(guild.splash || null);
  }, [guild.id]);

  useEffect(() => {
    setBanner(guild.banner || null);
    setSplash(guild.splash || null);
  }, [guild.banner, guild.splash]);

  useEffect(() => {
    fetchGuildTheme(guild.id)
      .then((t) => {
        if (!t) return;
        if (t.accent) setAccent(t.accent);
        if (t.gradient) setGradient(t.gradient);
      })
      .catch(() => {});
  }, [guild.id]);

  const [boostState, reloadBoosts] = useAsync(() => fetchBoosts(guild.id), [guild.id]);
  const [insightsState, reloadInsights] = useAsync(
    () => (canInsights ? fetchInsights(guild.id) : Promise.resolve(null)),
    [guild.id, canInsights]
  );

  async function save(e) {
    e?.preventDefault?.();
    if (!canManage || busy) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        name: name.trim(),
        description,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        category: category.trim() || null,
        discoverable,
        verificationLevel: Number(verificationLevel) || 0,
        explicitContentFilter: Number(explicitContentFilter) || 0,
        mfaModeration: !!mfaModeration,
        voiceRegion,
      };
      const v = vanity.trim().toLowerCase();
      if (v !== (guild.vanityCode || '')) payload.vanityCode = v || null;
      await patchGuild(guild.id, payload);
      await updateGuildTheme(guild.id, { accent: accent || null, gradient: gradient || null });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      toast('Server updated', 'success');
      await reloadGuild();
      onGuildSaved?.();
    } catch (err) {
      setError(err.message || 'Could not save the server');
    } finally {
      setBusy(false);
    }
  }

  async function uploadIcon(file) {
    if (!file) return;
    setError('');
    try {
      const att = await uploadImage(file);
      await patchGuild(guild.id, { icon: att.url });
      await reloadGuild();
      toast('Server icon updated', 'success');
    } catch (err) {
      setError(err.message || 'Could not upload the icon');
    }
  }

  async function uploadBrandImage(kind, file) {
    if (!file || !canManage) return;
    setError('');
    try {
      const att = await uploadImage(file);
      await patchGuild(guild.id, { [kind]: att.url });
      if (kind === 'banner') setBanner(att.url);
      else setSplash(att.url);
      await reloadGuild();
      toast(kind === 'banner' ? 'Server banner updated' : 'Server splash updated', 'success');
    } catch (err) {
      setError(err.message || `Could not upload the ${kind}`);
    }
  }

  async function clearBrandImage(kind) {
    if (!canManage) return;
    setError('');
    try {
      await patchGuild(guild.id, { [kind]: null });
      if (kind === 'banner') setBanner(null);
      else setSplash(null);
      await reloadGuild();
      toast(kind === 'banner' ? 'Server banner removed' : 'Server splash removed', 'success');
    } catch (err) {
      setError(err.message || `Could not remove the ${kind}`);
    }
  }

  const boost = boostState.data;
  const insights = insightsState.data;

  return (
    <form className="gs-pane" onSubmit={save}>
      {showProfile && mode === 'profile' ? (
        <>
      <div className="gs-profile-preview" data-testid="server-profile-preview">
        <div
          className="gs-profile-banner"
          style={banner ? { backgroundImage: `url(${mediaUrl(banner)})` } : undefined}
        >
          <span className="gs-profile-icon" style={guild.icon ? { backgroundImage: `url(${mediaUrl(guild.icon)})` } : undefined}>
            {guild.icon ? null : (guild.name || 'S').slice(0, 2).toUpperCase()}
          </span>
        </div>
        <div className="gs-profile-body">
          <div className="gs-profile-kicker">SERVER PROFILE PREVIEW</div>
          <div className="gs-profile-name">{name || guild.name}</div>
          <div className="gs-profile-desc">{description || 'No description yet.'}</div>
          <div className="gs-profile-meta">
            {(guild.members || []).length || insights?.memberCount || 0} member{((guild.members || []).length || insights?.memberCount || 0) === 1 ? '' : 's'}
            {splash ? ' · splash set' : ''}
            {banner ? ' · banner set' : ''}
          </div>
        </div>
      </div>
      <div className="gs-overview-top">
        <div className="gs-icon-preview" style={guild.icon ? { backgroundImage: `url(${mediaUrl(guild.icon)})` } : undefined}>
          {guild.icon ? null : <span>{(guild.name || 'S').slice(0, 2).toUpperCase()}</span>}
        </div>
        <div className="gs-icon-actions">
          <label className={`btn btn-ghost btn-small ${!canManage ? 'disabled' : ''}`}>
            Change Icon
            <input
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={!canManage}
              aria-label="Upload server icon"
              onChange={(e) => {
                const f = e.target.files && e.target.files[0];
                e.target.value = '';
                uploadIcon(f);
              }}
            />
          </label>
          <span className="settings-muted">PNG, JPG, GIF or WebP. Recommended 512×512.</span>
        </div>
      </div>

      <div className="gs-brand-row">
        <div className="gs-brand-field">
          <span className="gs-brand-label">SERVER BANNER</span>
          <div
            className="gs-banner-preview"
            data-testid="gs-banner-preview"
            style={banner ? { backgroundImage: `url(${mediaUrl(banner)})` } : undefined}
          >
            {banner ? null : <span className="gs-brand-empty">No banner</span>}
          </div>
          <div className="gs-icon-actions">
            <label className={`btn btn-ghost btn-small ${!canManage ? 'disabled' : ''}`}>
              {banner ? 'Change Banner' : 'Upload Banner'}
              <input
                type="file"
                hidden
                accept="image/png,image/jpeg,image/webp,image/gif"
                disabled={!canManage}
                aria-label="Upload server banner"
                onChange={(e) => {
                  const f = e.target.files && e.target.files[0];
                  e.target.value = '';
                  uploadBrandImage('banner', f);
                }}
              />
            </label>
            {banner ? (
              <button type="button" className="btn btn-ghost btn-small" disabled={!canManage} onClick={() => clearBrandImage('banner')}>
                Remove
              </button>
            ) : null}
          </div>
        </div>
        <div className="gs-brand-field">
          <span className="gs-brand-label">SERVER SPLASH</span>
          <div
            className="gs-banner-preview gs-splash-preview"
            data-testid="gs-splash-preview"
            style={splash ? { backgroundImage: `url(${mediaUrl(splash)})` } : undefined}
          >
            {splash ? null : <span className="gs-brand-empty">No splash</span>}
          </div>
          <div className="gs-icon-actions">
            <label className={`btn btn-ghost btn-small ${!canManage ? 'disabled' : ''}`}>
              {splash ? 'Change Splash' : 'Upload Splash'}
              <input
                type="file"
                hidden
                accept="image/png,image/jpeg,image/webp,image/gif"
                disabled={!canManage}
                aria-label="Upload server splash"
                onChange={(e) => {
                  const f = e.target.files && e.target.files[0];
                  e.target.value = '';
                  uploadBrandImage('splash', f);
                }}
              />
            </label>
            {splash ? (
              <button type="button" className="btn btn-ghost btn-small" disabled={!canManage} onClick={() => clearBrandImage('splash')}>
                Remove
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? <div className="auth-error">{error}</div> : null}

      <div className="field">
        <label htmlFor="gs-name">SERVER NAME</label>
        <input id="gs-name" value={name} maxLength={100} disabled={!canManage} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="gs-desc">SERVER DESCRIPTION</label>
        <textarea
          id="gs-desc"
          rows={3}
          maxLength={300}
          disabled={!canManage}
          value={description}
          placeholder="What is this server about?"
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
        </>
      ) : null}
      {showTags ? (
        <div className="field">
          <label htmlFor="gs-tags">SERVER TAGS</label>
          <input
            id="gs-tags"
            value={tags}
            disabled={!canManage}
            placeholder="gaming, friends, dev"
            onChange={(e) => setTags(e.target.value)}
          />
        </div>
      ) : null}
      {showDiscovery ? (
        <>
          <div className="gs-grid-2">
            <div className="field">
              <label htmlFor="gs-category">DISCOVERY CATEGORY</label>
              <input
                id="gs-category"
                value={category}
                disabled={!canManage}
                placeholder="Community"
                onChange={(e) => setCategory(e.target.value)}
              />
            </div>
            <div className="gs-toggle-line">
              <div>
                <div className="gs-row-title">Server Discovery</div>
                <div className="settings-row-hint">List this server publicly so anyone can find and join it.</div>
              </div>
              <Toggle label="Server discovery" checked={discoverable} disabled={!canManage} onChange={setDiscoverable} />
            </div>
          </div>
        </>
      ) : null}
      {showVanity ? (
        <div className="field">
          <label htmlFor="gs-vanity">VANITY URL</label>
          <div className="gs-prefix-input">
            <span>parallax.kyklos.dev/invite/</span>
            <input
              id="gs-vanity"
              value={vanity}
              disabled={!canManage}
              placeholder="my-server"
              maxLength={32}
              onChange={(e) => setVanity(e.target.value)}
            />
          </div>
        </div>
      ) : null}

      {showTheme ? (
        <>
      <div className="settings-subhead">Server Theme</div>
      <div className="gs-grid-2">
        <div className="field">
          <label htmlFor="gs-accent">ACCENT COLOR</label>
          <div className="gs-color-row">
            <input id="gs-accent" type="color" value={accent} disabled={!canManage} onChange={(e) => setAccent(e.target.value)} />
            <span>{accent}</span>
          </div>
        </div>
        <div className="field">
          <label htmlFor="gs-gradient">GRADIENT (CSS)</label>
          <input
            id="gs-gradient"
            value={gradient}
            disabled={!canManage}
            placeholder="linear-gradient(90deg, #5865F2, #EB459E)"
            onChange={(e) => setGradient(e.target.value)}
          />
        </div>
      </div>
        </>
      ) : null}

      {showSafety ? (
        <>
      <div className="gs-grid-2">
        <div className="field">
          <label htmlFor="gs-voice-region">VOICE REGION</label>
          <select
            id="gs-voice-region"
            data-testid="gs-voice-region"
            value={voiceRegion}
            disabled={!canManage}
            onChange={(e) => setVoiceRegion(e.target.value)}
          >
            <option value="auto">Automatic (closest to the server)</option>
            <option value="us-east">US East</option>
            <option value="us-west">US West</option>
            <option value="europe">Europe</option>
            <option value="asia">Asia</option>
            <option value="india">India</option>
            <option value="brazil">Brazil</option>
            <option value="sydney">Sydney</option>
          </select>
          <div className="settings-row-hint">Preferred region for voice calls in this server.</div>
        </div>
      </div>
      <div className="settings-subhead">Safety Setup</div>
      <div className="gs-grid-2">
        <div className="field">
          <label htmlFor="gs-verification">VERIFICATION LEVEL</label>
          <select
            id="gs-verification"
            value={verificationLevel}
            disabled={!canManage}
            onChange={(e) => setVerificationLevel(Number(e.target.value))}
          >
            <option value={0}>None — no restrictions</option>
            <option value={1}>Low — verified email</option>
            <option value={2}>Medium — registered for 5+ minutes</option>
            <option value={3}>High — member for 10+ minutes</option>
            <option value={4}>Highest — verified phone</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="gs-explicit">EXPLICIT CONTENT FILTER</label>
          <select
            id="gs-explicit"
            value={explicitContentFilter}
            disabled={!canManage}
            onChange={(e) => setExplicitContentFilter(Number(e.target.value))}
          >
            <option value={0}>Don't scan any media content</option>
            <option value={1}>Scan media content from members without a role</option>
            <option value={2}>Scan all media content</option>
          </select>
        </div>
      </div>
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Require 2FA for moderation</div>
          <div className="settings-row-hint">
            Warn moderators who act without two-factor authentication. Advisory in Parallax.
          </div>
        </div>
        <Toggle label="MFA moderation" checked={mfaModeration} disabled={!canManage} onChange={setMfaModeration} />
      </div>
        </>
      ) : null}

      {showBoosts ? (
        <>
      <div className="gs-grid-2">
        <div className="gs-card">
          <div className="gs-card-head">
            <GiftIcon size={18} /> Server Boosts
          </div>
          {boostState.loading ? (
            <Spinner size={20} />
          ) : boost ? (
            <>
              <div className="gs-boost-level">
                Level {boost.level}
                <span className="gs-boost-count">
                  {boost.count} boost{boost.count === 1 ? '' : 's'}
                </span>
              </div>
              {boost.nextLevelAt ? (
                <div className="settings-row-hint">{Math.max(0, boost.nextLevelAt - boost.count)} more to level up</div>
              ) : (
                <div className="settings-row-hint">Max level reached</div>
              )}
              {Array.isArray(boost.perks) ? (
                <ul className="gs-perks">
                  {boost.perks.map((p, i) => (
                    <li key={i}>{typeof p === 'string' ? p : p?.label || p?.name || JSON.stringify(p)}</li>
                  ))}
                </ul>
              ) : boost.perks && typeof boost.perks === 'object' ? (
                <ul className="gs-perks">
                  {Object.entries(boost.perks).map(([k, v]) => (
                    <li key={k}>
                      {k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}: {String(v)}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="gs-row-actions">
                <button type="button" className="btn btn-primary btn-small" onClick={() => addBoost(guild.id).then(reloadBoosts).then(() => toast('Boost added', 'success')).catch((e) => toast(e.message))}>
                  Boost Server
                </button>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => removeBoost(guild.id).then(reloadBoosts).then(() => toast('Boost removed', 'success')).catch((e) => toast(e.message))}>
                  Remove My Boost
                </button>
              </div>
            </>
          ) : (
            <p className="settings-muted">Boost info unavailable.</p>
          )}
        </div>

        <div className="gs-card">
          <div className="gs-card-head">
            <MembersIcon size={18} /> Server Insights
          </div>
          {!canInsights ? (
            <p className="settings-muted">You need the View Server Insights permission.</p>
          ) : insightsState.loading ? (
            <Spinner size={20} />
          ) : insights ? (
            <div className="gs-stats">
              <div><strong>{insights.memberCount ?? '—'}</strong><span>Members</span></div>
              <div><strong>{insights.onlineCount ?? '—'}</strong><span>Online</span></div>
              <div><strong>{insights.messagesTotal ?? '—'}</strong><span>Messages</span></div>
              <div><strong>{insights.messagesLast7Days ?? '—'}</strong><span>Last 7 days</span></div>
              <div><strong>{insights.joinsLast7Days ?? '—'}</strong><span>New joins</span></div>
              <div>
                <strong>{Array.isArray(insights.activeChannels) ? insights.activeChannels.length : insights.activeChannels ?? '—'}</strong>
                <span>Active channels</span>
              </div>
            </div>
          ) : (
            <p className="settings-muted">No insights available.</p>
          )}
        </div>
      </div>
        </>
      ) : null}

      {mode !== 'boosts' ? (
      <div className="gs-save-row">
        <button type="submit" className="btn btn-primary" disabled={!canManage || busy || !name.trim()}>
          {busy ? 'Saving…' : saved ? (<><CheckIcon size={16} /> Saved</>) : 'Save Changes'}
        </button>
      </div>
      ) : null}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

function RolesTab({ guild, myPerms, toast, reloadGuild }) {
  const canManage = hasPerm(myPerms, 28);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [permQuery, setPermQuery] = useState('');
  const [dragRoleId, setDragRoleId] = useState(null);

  const load = useCallback(async () => {
    try {
      const list = await fetchRoles(guild.id);
      setRoles(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err.message || 'Could not load roles');
    } finally {
      setLoading(false);
    }
  }, [guild.id]);

  useEffect(() => {
    load();
  }, [load]);

  const ordered = useMemo(() => {
    const arr = [...roles].sort((a, b) => (b.position || 0) - (a.position || 0));
    const everyone = arr.filter((r) => r.id === guild.id);
    const rest = arr.filter((r) => r.id !== guild.id);
    return [...rest, ...everyone];
  }, [roles, guild.id]);

  const selected = roles.find((r) => r.id === selectedId) || null;

  useEffect(() => {
    if (!selected) {
      setDraft(null);
      return;
    }
    setDraft({
      name: selected.name,
      color: permColor(selected.color),
      icon: selected.icon || null,
      iconDraft: selected.icon && roleIconKind(selected.icon) === 'emoji' ? selected.icon : '',
      hoist: !!selected.hoist,
      mentionable: !!selected.mentionable,
      permissions: String(selected.permissions || '0'),
    });
    setError('');
  }, [selectedId, selected?.id]);

  async function addRole() {
    if (!canManage) return;
    try {
      const role = await createRole(guild.id, { name: 'new role', color: 0, hoist: false, mentionable: false });
      setRoles((prev) => [...prev, role]);
      setSelectedId(role.id);
      toast('Role created', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not create role');
    }
  }

  async function saveRole() {
    if (!selected || !draft || busy || !canManage) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        name: draft.name.trim() || selected.name,
        color: parseInt(String(draft.color).replace('#', ''), 16) || 0,
        icon: draft.icon || null,
        hoist: !!draft.hoist,
        mentionable: !!draft.mentionable,
        permissions: draft.permissions,
      };
      const updated = await patchRole(guild.id, selected.id, payload);
      setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      toast('Role updated', 'success');
      reloadGuild?.();
    } catch (err) {
      setError(err.message || 'Could not save role');
    } finally {
      setBusy(false);
    }
  }

  async function removeRole() {
    if (!selected || selected.id === guild.id || !canManage) return;
    if (!window.confirm(`Delete the role "${selected.name}"? This cannot be undone.`)) return;
    try {
      await deleteRole(guild.id, selected.id);
      setRoles((prev) => prev.filter((r) => r.id !== selected.id));
      setSelectedId(null);
      toast('Role deleted', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not delete role');
    }
  }

  async function duplicateRole(role) {
    if (!canManage) return;
    try {
      const copy = await createRole(guild.id, {
        name: `${role.name} copy`.slice(0, 100),
        color: role.color || 0,
        icon: role.icon || null,
        hoist: !!role.hoist,
        mentionable: !!role.mentionable,
        permissions: String(role.permissions || '0'),
        position: role.position,
      });
      await load();
      setSelectedId(copy.id);
      toast('Role duplicated', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not duplicate role');
    }
  }

  async function reorderRole(dragId, targetId) {
    if (!canManage || !dragId || dragId === targetId) return;
    const base = ordered.filter((r) => r.id !== guild.id);
    const from = base.findIndex((r) => r.id === dragId);
    const to = base.findIndex((r) => r.id === targetId);
    if (from < 0 || to < 0) return;
    const next = base.slice();
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    try {
      await Promise.all(
        next.map((r, i) => {
          const pos = next.length - i;
          return r.position === pos ? null : patchRole(guild.id, r.id, { position: pos });
        })
      );
      await load();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not reorder roles');
      await load();
    }
  }

  async function moveRole(role, dir) {
    if (!canManage) return;
    const list = ordered.filter((r) => r.id !== guild.id);
    const idx = list.findIndex((r) => r.id === role.id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
    const other = list[swapIdx];
    let aPos = role.position ?? 0;
    let bPos = other.position ?? 0;
    if (aPos === bPos) {
      // Duplicate positions: normalise the whole list top-down first.
      aPos = list.length - idx;
      bPos = list.length - swapIdx;
    }
    try {
      await patchRole(guild.id, role.id, { position: bPos });
      await patchRole(guild.id, other.id, { position: aPos });
      await load();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not reorder roles');
      await load();
    }
  }

  async function createAndUpload() {
    await load();
  }

  if (loading) return <div className="gs-pane"><Spinner /></div>;

  return (
    <div className="gs-roles-layout">
      <div className="gs-roles-list">
        <div className="gs-roles-list-head">
          <span>Roles</span>
          <button type="button" className="btn btn-primary btn-small" disabled={!canManage} onClick={addRole}>
            Create Role
          </button>
        </div>
        {ordered.map((r) => {
          const isEveryone = r.id === guild.id;
          const idx = ordered.filter((x) => x.id !== guild.id).findIndex((x) => x.id === r.id);
          return (
            <div
              key={r.id}
              className={`gs-role-row ${r.id === selectedId ? 'active' : ''} ${dragRoleId === r.id ? 'dragging' : ''}`}
              draggable={!isEveryone && canManage}
              onDragStart={(e) => {
                if (isEveryone || !canManage) return;
                setDragRoleId(r.id);
                try {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', r.id);
                } catch {
                  /* ignore */
                }
              }}
              onDragEnd={() => setDragRoleId(null)}
              onDragOver={(e) => {
                if (dragRoleId && dragRoleId !== r.id && !isEveryone) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragRoleId && !isEveryone) reorderRole(dragRoleId, r.id);
                setDragRoleId(null);
              }}
            >
              <button type="button" className="gs-role-main" onClick={() => setSelectedId(r.id)}>
                <RoleIcon role={r} size={16} />
                <span className="gs-role-dot" style={{ background: permColor(r.color) }} />
                <span className="gs-role-name">{r.name}</span>
                {isEveryone ? <span className="gs-role-tag">default</span> : null}
              </button>
              {!isEveryone && canManage ? (
                <span className="gs-role-order">
                  <button type="button" aria-label={`Move ${r.name} up`} title="Move up" disabled={idx <= 0} onClick={() => moveRole(r, -1)}>
                    ↑
                  </button>
                  <button type="button" aria-label={`Move ${r.name} down`} title="Move down" disabled={idx >= ordered.length - 2} onClick={() => moveRole(r, 1)}>
                    ↓
                  </button>
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="gs-role-editor">
        {!selected || !draft ? (
          <div className="gs-empty">Select a role to edit its settings and permissions.</div>
        ) : (
          <>
            {error ? <div className="auth-error">{error}</div> : null}
            <div className="field">
              <label htmlFor="gs-role-name">ROLE NAME</label>
              <input
                id="gs-role-name"
                value={draft.name}
                disabled={!canManage || selected.id === guild.id}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="field">
              <label>ROLE ICON</label>
              <div className="gs-role-icon-row">
                <span className="gs-role-icon-preview" data-testid="role-icon-preview">
                  {draft.icon ? <RoleIcon icon={draft.icon} size={22} /> : <span className="gs-role-icon-none">—</span>}
                </span>
                <label className={`btn btn-ghost btn-small ${!canManage ? 'disabled' : ''}`}>
                  Upload Image
                  <input
                    type="file"
                    hidden
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    disabled={!canManage}
                    aria-label="Upload role icon"
                    onChange={async (e) => {
                      const f = e.target.files && e.target.files[0];
                      e.target.value = '';
                      if (!f) return;
                      try {
                        const att = await uploadImage(f);
                        setDraft((d) => ({ ...d, icon: att.url, iconDraft: '' }));
                      } catch (err) {
                        setError(err.message || 'Could not upload the role icon');
                      }
                    }}
                  />
                </label>
                <input
                  className="gs-role-icon-input"
                  aria-label="Role icon emoji"
                  placeholder="Emoji or text"
                  maxLength={32}
                  disabled={!canManage}
                  value={draft.iconDraft || ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.includes(':') || v.includes('/')) return;
                    setDraft((d) => ({ ...d, iconDraft: v, icon: v.trim() ? v.trim() : null }));
                  }}
                />
                {draft.icon ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={!canManage}
                    onClick={() => setDraft((d) => ({ ...d, icon: null, iconDraft: '' }))}
                  >
                    Clear
                  </button>
                ) : null}
              </div>
              <div className="settings-row-hint">Upload a PNG/JPG/GIF/WebP, or use an emoji (up to 32 characters).</div>
            </div>
            <div className="field">
              <label>ROLE COLOR</label>
              <div className="gs-swatches">
                {ROLE_COLORS.map((c) => (
                  <button
                    type="button"
                    key={c}
                    aria-label={`Color ${c}`}
                    className={`gs-swatch ${draft.color.toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
                    style={{ background: c }}
                    disabled={!canManage}
                    onClick={() => setDraft({ ...draft, color: c })}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom role color"
                  value={draft.color}
                  disabled={!canManage}
                  onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                />
              </div>
            </div>
            <div className="gs-toggle-line">
              <div>
                <div className="gs-row-title">Display role members separately</div>
                <div className="settings-row-hint">Show this role as its own group in the member list.</div>
              </div>
              <Toggle label="Hoist role" checked={draft.hoist} disabled={!canManage} onChange={(v) => setDraft({ ...draft, hoist: v })} />
            </div>
            <div className="gs-toggle-line">
              <div>
                <div className="gs-row-title">Allow anyone to @mention this role</div>
              </div>
              <Toggle label="Mentionable" checked={draft.mentionable} disabled={!canManage} onChange={(v) => setDraft({ ...draft, mentionable: v })} />
            </div>

            <div className="settings-subhead">Permissions</div>
            <input
              className="gs-perm-search"
              aria-label="Search permissions"
              placeholder="Search permissions…"
              value={permQuery}
              onChange={(e) => setPermQuery(e.target.value)}
            />
            <div className="gs-perms">
              {PERMISSION_GROUPS.map((group) => {
                const q = permQuery.trim().toLowerCase();
                const perms = group.perms.filter(([, label]) => !q || label.toLowerCase().includes(q));
                if (!perms.length) return null;
                return (
                  <div key={group.name} className="gs-perm-group">
                    <div className="gs-perm-group-title">{group.name}</div>
                    {perms.map(([bit, label]) => (
                      <div className="gs-perm-row" key={bit}>
                        <span>{label}</span>
                        <Toggle
                          label={label}
                          checked={hasPerm(draft.permissions, bit)}
                          disabled={!canManage}
                          onChange={(v) => setDraft({ ...draft, permissions: setPerm(draft.permissions, bit, v) })}
                        />
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>

            <div className="gs-save-row gs-save-split">
              <button type="button" className="btn btn-danger btn-small" disabled={!canManage || selected.id === guild.id} onClick={removeRole}>
                Delete Role
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={!canManage || selected.id === guild.id}
                onClick={() => duplicateRole(selected)}
              >
                Duplicate Role
              </button>
              <button type="button" className="btn btn-primary" disabled={!canManage || busy} onClick={saveRole}>
                {busy ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

function MembersTab({ guild, user, myPerms, toast, reloadGuild }) {
  const canManageRoles = hasPerm(myPerms, 28);
  const canNick = hasPerm(myPerms, 27);
  const canKick = hasPerm(myPerms, 1);
  const canBan = hasPerm(myPerms, 2);
  const canTimeout = hasPerm(myPerms, 40);
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState(guild.members || []);
  const [roles, setRoles] = useState(guild.roles || []);
  const [selectedId, setSelectedId] = useState(null);
  const [nick, setNick] = useState('');
  const [timeoutMs, setTimeoutMs] = useState('');
  const [busy, setBusy] = useState(false);
  const [transferConfirm, setTransferConfirm] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchMembers(guild.id).catch(() => null), fetchRoles(guild.id).catch(() => null)]).then(([ms, rs]) => {
      if (cancelled) return;
      if (Array.isArray(ms)) setMembers(ms);
      if (Array.isArray(rs)) setRoles(rs);
    });
    return () => {
      cancelled = true;
    };
  }, [guild.id]);

  const selected = members.find((m) => m.user?.id === selectedId) || null;
  useEffect(() => {
    setNick(selected ? selected.nickname || '' : '');
    setTimeoutMs('');
  }, [selectedId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((m) => {
      if (!m.user) return false;
      if (!q) return true;
      return (
        String(m.user.username || '').toLowerCase().includes(q) ||
        String(m.user.displayName || '').toLowerCase().includes(q) ||
        String(m.nickname || '').toLowerCase().includes(q)
      );
    });
  }, [members, query]);

  function applyMember(updated) {
    if (!updated) return;
    setMembers((prev) => prev.map((m) => (m.user?.id === updated.user?.id ? { ...m, ...updated } : m)));
    reloadGuild?.();
  }

  async function saveNick() {
    if (!selected || !canNick) return;
    setBusy(true);
    try {
      const updated = await patchMember(guild.id, selected.user.id, { nickname: nick.trim() || null });
      applyMember(updated);
      toast('Nickname updated', 'success');
    } catch (err) {
      toast(err.message || 'Could not change the nickname');
    } finally {
      setBusy(false);
    }
  }

  async function toggleRole(roleId) {
    if (!selected || !canManageRoles) return;
    const uid = selected.user.id;
    const current = selected.roles || [];
    const next = current.includes(roleId) ? current.filter((r) => r !== roleId) : [...current, roleId];
    setMembers((prev) => prev.map((m) => (m.user?.id === uid ? { ...m, roles: next } : m)));
    try {
      const updated = await patchMember(guild.id, uid, { roles: next });
      applyMember(updated);
    } catch (err) {
      setMembers((prev) => prev.map((m) => (m.user?.id === uid ? { ...m, roles: current } : m)));
      toast(err.message || 'Could not update roles');
    }
  }

  async function applyTimeout() {
    if (!selected || !canTimeout) return;
    try {
      const ms = Number(timeoutMs);
      const updated = await patchMember(guild.id, selected.user.id, {
        timeoutUntil: ms ? Date.now() + ms : null,
      });
      applyMember(updated);
      toast(ms ? 'Member timed out' : 'Timeout removed', 'success');
    } catch (err) {
      toast(err.message || 'Could not update the timeout');
    }
  }

  async function transferOwnershipToSelected() {
    if (!selected || guild.ownerId !== user.id) return;
    setBusy(true);
    try {
      await transferOwnership(guild.id, selected.user.id);
      toast(`${selected.user.displayName || selected.user.username} is now the server owner`, 'success');
      setTransferConfirm(false);
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not transfer ownership');
    } finally {
      setBusy(false);
    }
  }

  async function kick() {
    if (!selected || !canKick) return;
    const reason = window.prompt(`Kick ${selected.user.displayName || selected.user.username}? Optional reason:`);
    if (reason === null) return;
    try {
      await kickMember(guild.id, selected.user.id, reason || undefined);
      setMembers((prev) => prev.filter((m) => m.user?.id !== selected.user.id));
      setSelectedId(null);
      toast('Member kicked', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not kick that member');
    }
  }

  async function ban() {
    if (!selected || !canBan) return;
    const reason = window.prompt(`Ban ${selected.user.displayName || selected.user.username}? Optional reason:`);
    if (reason === null) return;
    try {
      await banMember(guild.id, selected.user.id, { reason: reason || undefined });
      setMembers((prev) => prev.filter((m) => m.user?.id !== selected.user.id));
      setSelectedId(null);
      toast('Member banned', 'success');
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not ban that member');
    }
  }

  return (
    <div className="gs-roles-layout">
      <div className="gs-roles-list">
        <div className="gs-member-search">
          <SearchIcon size={16} />
          <input
            aria-label="Search members"
            placeholder={`Search ${members.length} members`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="gs-member-list">
          {filtered.map((m) => (
            <button
              type="button"
              key={m.user.id}
              className={`gs-member-row ${m.user.id === selectedId ? 'active' : ''}`}
              onClick={() => setSelectedId(m.user.id)}
            >
              <Avatar user={m.user} size={28} status={m.status || 'offline'} />
              <span className="gs-member-names">
                <span className="gs-member-display">{m.nickname || m.user.displayName || m.user.username}</span>
                <span className="gs-member-username">@{m.user.username}</span>
              </span>
              {m.timeoutUntil && m.timeoutUntil > Date.now() ? <span className="gs-role-tag">timed out</span> : null}
            </button>
          ))}
          {filtered.length === 0 ? <div className="gs-empty">No members match that search.</div> : null}
        </div>
      </div>
      <div className="gs-role-editor">
        {!selected ? (
          <div className="gs-empty">Select a member to manage their roles, nickname and moderation.</div>
        ) : (
          <>
            <div className="gs-member-head">
              <Avatar user={selected.user} size={56} status={selected.status || 'offline'} />
              <div>
                <div className="gs-member-display">{selected.nickname || selected.user.displayName || selected.user.username}</div>
                <div className="gs-member-username">@{selected.user.username}</div>
              </div>
            </div>

            <div className="field">
              <label htmlFor="gs-nick">NICKNAME</label>
              <div className="gs-inline">
                <input
                  id="gs-nick"
                  value={nick}
                  disabled={!canNick || selected.user.id === user.id && !hasPerm(myPerms, 26)}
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
              {roles
                .filter((r) => r.id !== guild.id)
                .sort((a, b) => (b.position || 0) - (a.position || 0))
                .map((r) => {
                  const on = (selected.roles || []).includes(r.id);
                  return (
                    <label key={r.id} className="gs-role-toggle">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={!canManageRoles}
                        onChange={() => toggleRole(r.id)}
                      />
                      <RoleIcon role={r} size={16} />
                      <span className="gs-role-dot" style={{ background: permColor(r.color) }} />
                      <span>{r.name}</span>
                    </label>
                  );
                })}
            </div>

            <div className="settings-subhead">Moderation</div>
            <div className="gs-inline">
              <select
                aria-label="Timeout duration"
                value={timeoutMs}
                disabled={!canTimeout}
                onChange={(e) => setTimeoutMs(e.target.value)}
              >
                <option value="">No timeout</option>
                {TIMEOUT_OPTIONS.map((o) => (
                  <option key={o.ms} value={o.ms}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-ghost btn-small" disabled={!canTimeout} onClick={applyTimeout}>
                {timeoutMs ? 'Apply Timeout' : 'Clear Timeout'}
              </button>
            </div>
            {selected.timeoutUntil && selected.timeoutUntil > Date.now() ? (
              <p className="settings-muted">Timed out until {fmtDate(selected.timeoutUntil)}</p>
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
            </div>
            {guild.ownerId === user.id && selected.user.id !== user.id ? (
              <div className="gs-transfer-zone">
                <div className="settings-subhead">Ownership Transfer</div>
                <p className="settings-muted">
                  Make {selected.user.displayName || selected.user.username} the owner of this server. This cannot be undone
                  unless they transfer it back.
                </p>
                {transferConfirm ? (
                  <div className="gs-inline" data-testid="transfer-confirm">
                    <button
                      type="button"
                      className="btn btn-danger btn-small"
                      disabled={busy}
                      onClick={transferOwnershipToSelected}
                    >
                      {busy ? 'Transferring…' : 'Confirm Transfer'}
                    </button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setTransferConfirm(false)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-danger btn-small"
                    data-testid="transfer-ownership-btn"
                    onClick={() => setTransferConfirm(true)}
                  >
                    <CrownIcon size={14} /> Transfer Ownership
                  </button>
                )}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bans
// ---------------------------------------------------------------------------

function BansTab({ guild, toast, reloadGuild }) {
  const [state, reload] = useAsync(() => fetchBans(guild.id), [guild.id]);
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');

  async function unban(b) {
    try {
      await unbanMember(guild.id, b.user.id);
      toast('User unbanned', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not unban that user');
    }
  }

  async function banById() {
    const id = userId.trim();
    if (!id) return;
    try {
      await banMember(guild.id, id, { reason: reason.trim() || undefined });
      setUserId('');
      setReason('');
      toast('User banned', 'success');
      reload();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not ban that user');
    }
  }

  const list = Array.isArray(state.data) ? state.data : [];
  return (
    <div className="gs-pane">
      <div className="settings-subhead">Ban a user</div>
      <div className="gs-inline">
        <input aria-label="User ID to ban" placeholder="User ID" value={userId} onChange={(e) => setUserId(e.target.value)} />
        <input aria-label="Ban reason" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <button type="button" className="btn btn-danger btn-small" onClick={banById} disabled={!userId.trim()}>
          Ban
        </button>
      </div>
      <div className="settings-subhead">Banned users</div>
      {state.loading ? (
        <Spinner size={22} />
      ) : list.length === 0 ? (
        <div className="gs-empty">No banned users. Nice and peaceful.</div>
      ) : (
        <div className="gs-table">
          {list.map((b) => (
            <div className="gs-table-row" key={b.user.id}>
              <Avatar user={b.user} size={28} />
              <span className="gs-table-main">
                <strong>{b.user.displayName || b.user.username}</strong>
                <span className="settings-muted">@{b.user.username}</span>
              </span>
              <span className="gs-table-reason">{b.reason || 'No reason given'}</span>
              <span className="settings-muted">{fmtDate(b.createdAt)}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => unban(b)}>
                Unban
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

function InvitesTab({ guild, toast }) {
  const [state, reload] = useAsync(() => fetchGuildInvites(guild.id), [guild.id]);
  const textChannels = (guild.channels || []).filter((c) => [0, 2, 5, 13, 15, 16].includes(c.type));
  const [channelId, setChannelId] = useState(textChannels[0]?.id || '');
  const [maxUses, setMaxUses] = useState('0');
  const [expiry, setExpiry] = useState('0');
  const [temporary, setTemporary] = useState(false);
  const [busy, setBusy] = useState(false);

  async function create() {
    if (busy) return;
    setBusy(true);
    try {
      const payload = {
        channelId: channelId || undefined,
        maxUses: Number(maxUses) || 0,
        temporary: !!temporary,
      };
      const hours = Number(expiry);
      if (hours > 0) payload.expiresAt = Date.now() + hours * 3600 * 1000;
      await createGuildInvite(guild.id, payload);
      toast('Invite created', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not create an invite');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(inv) {
    try {
      await deleteInvite(inv.code);
      toast('Invite revoked', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not revoke the invite');
    }
  }

  function copy(code) {
    const url = `${window.location.origin}/invite/${code}`;
    try {
      navigator.clipboard.writeText(url);
      toast('Invite link copied', 'success');
    } catch {
      toast('Clipboard unavailable');
    }
  }

  const list = Array.isArray(state.data) ? state.data : [];
  return (
    <div className="gs-pane">
      <div className="settings-subhead">Create an invite</div>
      <div className="gs-inline gs-inline-wrap">
        <select aria-label="Invite channel" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
          {textChannels.map((c) => (
            <option key={c.id} value={c.id}>
              #{c.name}
            </option>
          ))}
        </select>
        <select aria-label="Max uses" value={maxUses} onChange={(e) => setMaxUses(e.target.value)}>
          <option value="0">No limit</option>
          <option value="1">1 use</option>
          <option value="5">5 uses</option>
          <option value="10">10 uses</option>
          <option value="25">25 uses</option>
        </select>
        <select aria-label="Expiry" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
          <option value="0">Never expires</option>
          <option value="1">1 hour</option>
          <option value="24">1 day</option>
          <option value="168">7 days</option>
          <option value="720">30 days</option>
        </select>
        <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={create}>
          Create Invite
        </button>
        <label className="gs-invite-temp">
          <Toggle label="Temporary membership" checked={temporary} onChange={setTemporary} />
          <span>Temporary</span>
        </label>
      </div>
      <div className="settings-row-hint">
        Temporary members are removed when they go offline, unless they were given a role.
      </div>
      <div className="settings-subhead">Active invites</div>
      {state.loading ? (
        <Spinner size={22} />
      ) : list.length === 0 ? (
        <div className="gs-empty">No active invites.</div>
      ) : (
        <div className="gs-table">
          {list.map((inv) => (
            <div className="gs-table-row" key={inv.code}>
              <span className="gs-invite-code">{inv.code}</span>
              <span className="gs-table-main">
                <strong>{inv.channel ? `#${inv.channel.name}` : '—'}</strong>
                <span className="settings-muted">
                  {inv.uses || 0} / {inv.maxUses ? inv.maxUses : '∞'} uses ·{' '}
                  {inv.expiresAt ? `expires ${fmtDate(inv.expiresAt)}` : 'never expires'}
                  {inv.temporary ? ' · temporary' : ''}
                </span>
              </span>
              <span className="settings-muted">{inv.inviter ? inv.inviter.username : ''}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => copy(inv.code)}>
                <CopyIcon size={14} /> Copy
              </button>
              <button type="button" className="btn btn-danger btn-small" onClick={() => revoke(inv)}>
                Revoke
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

function AuditTab({ guild, toast }) {
  const [action, setAction] = useState('');
  const [userId, setUserId] = useState('');
  const [range, setRange] = useState('');
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(
    async (before) => {
      if (before) setLoadingMore(true);
      else setLoading(true);
      setError('');
      try {
        const page = await fetchAuditLogs(guild.id, {
          limit: 50,
          before: before || undefined,
          actionType: action || undefined,
          userId: userId.trim() || undefined,
          from: range === '24h' ? Date.now() - 86400000 : range === '7d' ? Date.now() - 7 * 86400000 : undefined,
        });
        const rows = Array.isArray(page) ? page : [];
        setList((prev) => (before ? [...prev, ...rows] : rows));
        setHasMore(rows.length === 50);
      } catch (err) {
        setError(err.message || 'Could not load the audit log');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [guild.id, action, range, userId]
  );

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="gs-pane">
      <div className="gs-inline gs-inline-wrap">
        <input className="gs-filter-input" aria-label="Filter by action" placeholder="Action e.g. MESSAGE_DELETE" list="gs-audit-actions" value={action} onChange={(e) => setAction(e.target.value.toUpperCase())} />
        <datalist id="gs-audit-actions">
          {AUDIT_ACTIONS.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        <input aria-label="Filter by user ID" placeholder="User ID" value={userId} onChange={(e) => setUserId(e.target.value)} />
        <select aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value)}>
          <option value="">All time</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
        </select>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => load()}>
          Refresh
        </button>
      </div>
      <div className="settings-subhead">Audit Log</div>
      {loading ? (
        <Spinner size={22} />
      ) : error ? (
        <div className="auth-error">{error}</div>
      ) : list.length === 0 ? (
        <div className="gs-empty">No audit entries match those filters.</div>
      ) : (
        <>
          <div className="gs-audit-list">
            {list.map((e) => {
              const changes = e.changes || {};
              const keys = Object.keys(changes);
              return (
                <div className="gs-audit-row" key={e.id}>
                  <div className="gs-audit-head">
                    <strong>{auditActionLabel(e.actionType)}</strong>
                    <span className="settings-muted">by {e.actorId || 'system'}</span>
                    <span className="settings-muted">{fmtDate(e.createdAt)}</span>
                  </div>
                  <div className="gs-audit-meta">
                    {e.targetType ? `${e.targetType} ${e.targetId || ''}` : e.targetId || ''}
                    {e.reason ? ` · reason: ${e.reason}` : ''}
                  </div>
                  {keys.length ? (
                    <div className="gs-audit-changes">
                      {keys.slice(0, 4).map((k) => (
                        <code key={k}>
                          {k}: {JSON.stringify(changes[k])}
                        </code>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          {hasMore ? (
            <div className="gs-load-more">
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={loadingMore}
                onClick={() => load(list[list.length - 1]?.id)}
              >
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Expressions: emojis / stickers / soundboard
// ---------------------------------------------------------------------------

function ExpressionsTab({ guild, myPerms, toast, initialKind = 'emojis' }) {
  const canManage = hasPerm(myPerms, 30);
  const [kind, setKind] = useState(initialKind);
  const [emojis, setEmojis] = useState([]);
  const [stickers, setStickers] = useState([]);
  const [sounds, setSounds] = useState([]);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [volume, setVolume] = useState('100');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [e, s, sb] = await Promise.all([
        fetchGuildEmojis(guild.id).catch(() => []),
        fetchGuildStickers(guild.id).catch(() => []),
        fetchSoundboard(guild.id).catch(() => []),
      ]);
      setEmojis(Array.isArray(e) ? e : []);
      setStickers(Array.isArray(s) ? s : []);
      setSounds(Array.isArray(sb) ? sb : []);
    } catch {
      /* handled per call */
    }
  }, [guild.id]);
  useEffect(() => {
    load();
  }, [load]);

  async function upload(kindNow, file) {
    if (!file) return;
    if (!name.trim()) {
      toast('Give it a name first');
      return;
    }
    setBusy(true);
    try {
      if (kindNow === 'emojis') await uploadGuildEmoji(guild.id, name.trim(), file);
      else if (kindNow === 'stickers') await uploadGuildSticker(guild.id, name.trim(), desc.trim(), file);
      else await uploadSound(guild.id, name.trim(), Number(volume) || 100, file);
      setName('');
      setDesc('');
      toast('Uploaded', 'success');
      load();
    } catch (err) {
      toast(err.message || 'Could not upload that file');
    } finally {
      setBusy(false);
    }
  }

  async function remove(kindNow, id) {
    try {
      if (kindNow === 'emojis') await deleteGuildEmoji(guild.id, id);
      else if (kindNow === 'stickers') await deleteGuildSticker(guild.id, id);
      else await deleteSound(guild.id, id);
      toast('Deleted', 'success');
      load();
    } catch (err) {
      toast(err.message || 'Could not delete that item');
    }
  }

  return (
    <div className="gs-pane">
      <div className="gs-segment" role="tablist">
        <button type="button" role="tab" aria-selected={kind === 'emojis'} className={kind === 'emojis' ? 'active' : ''} onClick={() => setKind('emojis')}>
          Emoji ({emojis.length})
        </button>
        <button type="button" role="tab" aria-selected={kind === 'stickers'} className={kind === 'stickers' ? 'active' : ''} onClick={() => setKind('stickers')}>
          Stickers ({stickers.length})
        </button>
        <button type="button" role="tab" aria-selected={kind === 'soundboard'} className={kind === 'soundboard' ? 'active' : ''} onClick={() => setKind('soundboard')}>
          Soundboard ({sounds.length})
        </button>
      </div>

      {!canManage ? <p className="settings-muted">You need Manage Emojis and Stickers to change these.</p> : null}

      <div className="gs-inline gs-inline-wrap">
        <input aria-label="Name" placeholder="Name" value={name} disabled={!canManage} onChange={(e) => setName(e.target.value)} maxLength={32} />
        {kind === 'stickers' ? (
          <input aria-label="Description" placeholder="Description (optional)" value={desc} disabled={!canManage} onChange={(e) => setDesc(e.target.value)} />
        ) : null}
        {kind === 'soundboard' ? (
          <input aria-label="Volume" type="number" min="0" max="200" value={volume} disabled={!canManage} onChange={(e) => setVolume(e.target.value)} style={{ width: 80 }} />
        ) : null}
        <label className={`btn btn-primary btn-small ${!canManage || busy ? 'disabled' : ''}`}>
          Upload
          <input
            type="file"
            hidden
            disabled={!canManage || busy}
            aria-label="Upload file"
            accept={kind === 'emojis' ? 'image/png,image/jpeg,image/gif,image/webp' : kind === 'stickers' ? 'image/png,image/webp,image/gif' : 'audio/*'}
            onChange={(e) => {
              const f = e.target.files && e.target.files[0];
              e.target.value = '';
              upload(kind, f);
            }}
          />
        </label>
      </div>

      {kind === 'emojis' ? (
        <div className="gs-emoji-grid">
          {emojis.map((e) => (
            <div className="gs-emoji-card" key={e.id}>
              <img src={mediaUrl(e.url)} alt={e.name} />
              <span>:{e.name}:</span>
              <button type="button" aria-label={`Delete ${e.name}`} disabled={!canManage} onClick={() => remove('emojis', e.id)}>
                <TrashIcon size={14} />
              </button>
            </div>
          ))}
          {emojis.length === 0 ? <div className="gs-empty">No custom emoji yet.</div> : null}
        </div>
      ) : null}

      {kind === 'stickers' ? (
        <div className="gs-emoji-grid">
          {stickers.map((s) => (
            <div className="gs-emoji-card" key={s.id}>
              <img src={mediaUrl(s.url)} alt={s.name} />
              <span>{s.name}</span>
              <button type="button" aria-label={`Delete ${s.name}`} disabled={!canManage} onClick={() => remove('stickers', s.id)}>
                <TrashIcon size={14} />
              </button>
            </div>
          ))}
          {stickers.length === 0 ? <div className="gs-empty">No stickers yet.</div> : null}
        </div>
      ) : null}

      {kind === 'soundboard' ? (
        <div className="gs-sound-list">
          {sounds.map((s) => (
            <div className="gs-sound-row" key={s.id}>
              <VolumeIcon size={18} />
              <span className="gs-sound-name">{s.name}</span>
              <span className="settings-muted">{s.volume}%</span>
              <audio controls preload="none" src={mediaUrl(s.url)} />
              <button type="button" aria-label={`Delete ${s.name}`} disabled={!canManage} onClick={() => remove('soundboard', s.id)}>
                <TrashIcon size={14} />
              </button>
            </div>
          ))}
          {sounds.length === 0 ? <div className="gs-empty">No sounds yet. Upload MP3, OGG or WAV clips.</div> : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Onboarding / welcome / rules
// ---------------------------------------------------------------------------

function OnboardingTab({ guild, toast, reloadGuild }) {
  const [state, reload] = useAsync(() => fetchOnboarding(guild.id), [guild.id]);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state.data) setData(state.data);
  }, [state.data]);

  if (state.loading && !data) return <div className="gs-pane"><Spinner /></div>;
  if (!data) return <div className="gs-pane"><div className="auth-error">{state.error || 'Could not load onboarding'}</div></div>;

  const channels = (guild.channels || []).filter((c) => [0, 5, 15, 2, 13].includes(c.type));
  const guildRoles = (guild.roles || []).filter((r) => r && r.id !== guild.id);
  const prompts = Array.isArray(data.prompts) ? data.prompts : [];
  const rolePrompt = prompts.find((p) => (p.options || []).some((o) => (o.roleIds || []).length)) || null;
  const pickedRoleIds = new Set();
  (rolePrompt?.options || []).forEach((o) => (o.roleIds || []).forEach((id) => pickedRoleIds.add(String(id))));
  const rolePromptTitle = rolePrompt?.title || 'Pick your roles';

  function setRolePrompt(title, ids) {
    const others = prompts.filter((p) => p !== rolePrompt);
    if (!ids.length) {
      setData({ ...data, prompts: others });
      return;
    }
    const prompt = {
      title: (title || 'Pick your roles').slice(0, 100),
      description: 'Choose the roles that fit you',
      required: false,
      singleSelect: false,
      options: ids.map((id) => {
        const r = guildRoles.find((x) => String(x.id) === String(id));
        return { label: (r ? r.name : 'Role').slice(0, 50), description: '', channelIds: [], roleIds: [String(id)] };
      }),
    };
    setData({ ...data, prompts: [...others, prompt] });
  }

  function toggleRolePrompt(id) {
    const next = new Set(pickedRoleIds);
    if (next.has(String(id))) next.delete(String(id));
    else next.add(String(id));
    setRolePrompt(rolePromptTitle, [...next]);
  }

  const toggleDefault = (cid) => {
    const cur = Array.isArray(data.defaultChannels) ? data.defaultChannels : [];
    const ids = cur.map((c) => (typeof c === 'string' ? c : c.channelId || c.id));
    const next = ids.includes(cid) ? cur.filter((c) => (typeof c === 'string' ? c : c.channelId || c.id) !== cid) : [...cur, { channelId: cid }];
    setData({ ...data, defaultChannels: next });
  };
  const rulesText = (data.rules?.items || []).map((r) => (typeof r === 'string' ? r : r.text || r.title || '')).join('\n');

  async function save() {
    setBusy(true);
    try {
      await patchOnboarding(guild.id, {
        enabled: !!data.enabled,
        mode: data.mode || 'onboarding',
        defaultChannels: data.defaultChannels || [],
        prompts: data.prompts || [],
        welcome: { enabled: !!data.welcome?.enabled, description: data.welcome?.description || '', channels: data.welcome?.channels || [] },
        rules: { enabled: !!data.rules?.enabled, items: (data.rules?.items || []).map((r) => (typeof r === 'string' ? r : r.text || r.title || '')) },
      });
      toast('Onboarding saved', 'success');
      reload();
      reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not save onboarding');
    } finally {
      setBusy(false);
    }
  }

  const updateRules = (text) =>
    setData({ ...data, rules: { ...(data.rules || {}), items: text.split('\n').map((l) => l.trim()).filter(Boolean) } });

  return (
    <div className="gs-pane">
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Onboarding</div>
          <div className="settings-row-hint">Show new members a short welcome flow and let them pick channels and roles.</div>
        </div>
        <Toggle label="Enable onboarding" checked={data.enabled} onChange={(v) => setData({ ...data, enabled: v })} />
      </div>
      <div className="field">
        <label>DEFAULT CHANNELS</label>
        <div className="gs-check-grid">
          {channels.map((c) => {
            const ids = (data.defaultChannels || []).map((x) => (typeof x === 'string' ? x : x.channelId || x.id));
            return (
              <label key={c.id} className="gs-role-toggle">
                <input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggleDefault(c.id)} />
                <span>#{c.name}</span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="settings-subhead">Role Picker</div>
      <div className="field">
        <label htmlFor="gs-role-prompt-title">PROMPT TITLE</label>
        <input
          id="gs-role-prompt-title"
          value={rolePromptTitle}
          maxLength={100}
          data-testid="onboarding-role-prompt-title"
          onChange={(e) => setRolePrompt(e.target.value, [...pickedRoleIds])}
        />
        <div className="settings-row-hint">New members pick from the roles selected below during onboarding.</div>
      </div>
      <div className="field">
        <label>ROLES TO OFFER</label>
        {guildRoles.length ? (
          <div className="gs-check-grid" data-testid="onboarding-role-picker">
            {guildRoles.map((r) => (
              <label key={r.id} className="gs-role-toggle">
                <input
                  type="checkbox"
                  checked={pickedRoleIds.has(String(r.id))}
                  onChange={() => toggleRolePrompt(r.id)}
                />
                <RoleIcon role={r} size={15} />
                <span>{r.name}</span>
              </label>
            ))}
          </div>
        ) : (
          <div className="settings-muted">Create a role first to offer it during onboarding.</div>
        )}
      </div>
      <div className="gs-save-row">
        <a className="btn btn-ghost btn-small" href={`/guide/${guild.id}`} target="_blank" rel="noreferrer">
          Open Server Guide
        </a>
      </div>

      <div className="settings-subhead">Welcome Screen</div>
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Welcome screen</div>
          <div className="settings-row-hint">Shown to members who have not sent a message yet.</div>
        </div>
        <Toggle
          label="Enable welcome screen"
          checked={!!data.welcome?.enabled}
          onChange={(v) => setData({ ...data, welcome: { ...(data.welcome || {}), enabled: v } })}
        />
      </div>
      <div className="field">
        <label htmlFor="gs-welcome-desc">WELCOME DESCRIPTION</label>
        <textarea
          id="gs-welcome-desc"
          rows={2}
          value={data.welcome?.description || ''}
          onChange={(e) => setData({ ...data, welcome: { ...(data.welcome || {}), description: e.target.value } })}
        />
      </div>

      <div className="settings-subhead">Membership Screening</div>
      <div className="gs-toggle-line">
        <div>
          <div className="gs-row-title">Rules screening</div>
          <div className="settings-row-hint">New members must accept these rules before they can post.</div>
        </div>
        <Toggle label="Require rules acceptance" checked={!!data.rules?.enabled} onChange={(v) => setData({ ...data, rules: { ...(data.rules || {}), enabled: v } })} />
      </div>
      <div className="field">
        <label htmlFor="gs-rules">RULES (ONE PER LINE)</label>
        <textarea id="gs-rules" rows={5} value={rulesText} placeholder={'Be kind\nNo spam'} onChange={(e) => updateRules(e.target.value)} />
      </div>
      <div className="gs-save-row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
          {busy ? 'Saving…' : 'Save Changes'}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

function TemplatesTab({ guild, toast, onApplied }) {
  const [state, reload] = useAsync(() => fetchTemplates(guild.id), [guild.id]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const list = Array.isArray(state.data) ? state.data : [];

  async function create() {
    setBusy(true);
    try {
      await createTemplate(guild.id, { name: name.trim() || undefined, description: description.trim() || undefined });
      setName('');
      setDescription('');
      toast('Template created', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not create the template');
    } finally {
      setBusy(false);
    }
  }

  async function remove(t) {
    try {
      await deleteTemplate(t.code);
      toast('Template deleted', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Could not delete the template');
    }
  }

  function copy(t) {
    try {
      navigator.clipboard.writeText(`${window.location.origin}/template/${t.code}`);
      toast('Template link copied', 'success');
    } catch {
      toast('Clipboard unavailable');
    }
  }

  return (
    <div className="gs-pane">
      <div className="settings-subhead">Create a template</div>
      <div className="gs-inline gs-inline-wrap">
        <input aria-label="Template name" placeholder="Template name" value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Template description" placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
        <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={create}>
          Create Template
        </button>
      </div>
      <div className="settings-subhead">Server templates</div>
      {state.loading ? (
        <Spinner size={22} />
      ) : list.length === 0 ? (
        <div className="gs-empty">No templates yet. Templates snapshot your channels, roles and permissions.</div>
      ) : (
        <div className="gs-table">
          {list.map((t) => (
            <div className="gs-table-row" key={t.code}>
              <span className="gs-table-main">
                <strong>{t.name || 'Unnamed template'}</strong>
                <span className="settings-muted">{t.description || 'No description'} · {t.uses || 0} uses</span>
              </span>
              <span className="gs-invite-code">{t.code}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => copy(t)}>
                Copy Link
              </button>
              {onApplied ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => {
                    onApplied(t.code);
                  }}
                >
                  Use
                </button>
              ) : null}
              <button type="button" className="btn btn-danger btn-small" onClick={() => remove(t)}>
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

export default function GuildSettingsModal({ guild, user, onClose, reloadGuild, onGuildUpdate, onToast, onLeave, onApplyTemplate }) {
  const [section, setSection] = useState('overview');
  const [detail, setDetail] = useState(guild);
  const toast = useCallback((text, kind = 'error') => onToast?.(text, kind), [onToast]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const reload = useCallback(async () => {
    try {
      const full = await reloadGuild?.();
      if (full) setDetail(full);
      return full;
    } catch {
      return null;
    }
  }, [reloadGuild]);

  useEffect(() => {
    setDetail(guild);
  }, [guild]);

  const g = detail || guild;
  const me = useMemo(() => (g.members || []).find((m) => m.user?.id === user.id), [g, user.id]);
  const myPerms = useMemo(() => memberPermissions(g, me), [g, me]);
  const isOwner = g.ownerId === user.id;
  const canManage = isOwner || hasPerm(myPerms, 5);

  const tabs = [
    { id: 'overview', label: 'Overview', icon: <GearIcon size={18} />, show: canManage },
    { id: 'safety', label: 'Safety Setup', icon: <ShieldIcon size={18} />, show: canManage },
    { id: 'roles', label: 'Roles', icon: <MembersIcon size={18} />, show: hasPerm(myPerms, 28) },
    { id: 'emoji', label: 'Emoji', icon: <SmileIcon size={18} />, show: hasPerm(myPerms, 30) },
    { id: 'stickers', label: 'Stickers', icon: <StickerIcon size={18} />, show: hasPerm(myPerms, 30) },
    { id: 'soundboard', label: 'Soundboard', icon: <VolumeIcon size={18} />, show: hasPerm(myPerms, 30) },
    { id: 'members', label: 'Members', icon: <MembersIcon size={18} />, show: true },
    { id: 'invites', label: 'Invites', icon: <LinkIcon size={18} />, show: hasPerm(myPerms, 0) || hasPerm(myPerms, 5) },
    { id: 'integrations', label: 'Integrations', icon: <LinkIcon size={18} />, show: true },
    { id: 'appdirectory', label: 'App Directory', icon: <SearchIcon size={18} />, show: true },
    { id: 'discovery', label: 'Discovery', icon: <SearchIcon size={18} />, show: canManage },
    { id: 'tags', label: 'Server Tags', icon: <EditIcon size={18} />, show: canManage },
    { id: 'profile', label: 'Server Profile', icon: <EditIcon size={18} />, show: canManage },
    { id: 'onboarding', label: 'Onboarding', icon: <CheckIcon size={18} />, show: canManage },
    { id: 'automod', label: 'AutoMod', icon: <CheckIcon size={18} />, show: canManage },
    { id: 'audit', label: 'Audit Log', icon: <EditIcon size={18} />, show: hasPerm(myPerms, 7) },
    { id: 'bans', label: 'Bans', icon: <CloseIcon size={18} />, show: hasPerm(myPerms, 2) },
    { id: 'vanity', label: 'Vanity URL', icon: <LinkIcon size={18} />, show: canManage },
    { id: 'templates', label: 'Templates', icon: <CopyIcon size={18} />, show: canManage },
    { id: 'boosts', label: 'Boosts', icon: <GiftIcon size={18} />, show: true },
  ].filter((t) => t.show);

  useEffect(() => {
    if (!tabs.some((t) => t.id === section)) setSection(tabs[0]?.id || 'members');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs.length]);

  const current = tabs.find((t) => t.id === section);

  let content = null;
  if (current) {
    if (section === 'overview') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} />;
    } else if (section === 'profile') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="profile" />;
    } else if (section === 'boosts') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="boosts" />;
    } else if (section === 'safety') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="safety" />;
    } else if (section === 'discovery') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="discovery" />;
    } else if (section === 'roles') {
      content = <RolesTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} />;
    } else if (section === 'members') {
      content = <MembersTab guild={g} user={user} myPerms={myPerms} toast={toast} reloadGuild={reload} />;
    } else if (section === 'bans') {
      content = <BansTab guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'invites') {
      content = <InvitesTab guild={g} toast={toast} />;
    } else if (section === 'audit') {
      content = <AuditTab guild={g} toast={toast} />;
    } else if (section === 'automod') {
      content = <AutoModTab guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'integrations') {
      content = <IntegrationsTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} />;
    } else if (section === 'expressions' || section === 'emoji') {
      content = <ExpressionsTab guild={g} myPerms={myPerms} toast={toast} initialKind="emojis" />;
    } else if (section === 'stickers') {
      content = <ExpressionsTab guild={g} myPerms={myPerms} toast={toast} initialKind="stickers" />;
    } else if (section === 'soundboard') {
      content = <ExpressionsTab guild={g} myPerms={myPerms} toast={toast} initialKind="soundboard" />;
    } else if (section === 'tags') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="tags" />;
    } else if (section === 'vanity') {
      content = <OverviewTab guild={g} myPerms={myPerms} toast={toast} reloadGuild={reload} onGuildSaved={() => onGuildUpdate?.()} mode="vanity" />;
    } else if (section === 'appdirectory') {
      content = (
        <div className="gs-pane">
          <p className="settings-muted">No apps are available in the directory yet.</p>
        </div>
      );
    } else if (section === 'onboarding') {
      content = <OnboardingTab guild={g} toast={toast} reloadGuild={reload} />;
    } else if (section === 'templates') {
      content = <TemplatesTab guild={g} toast={toast} onApplied={onApplyTemplate} />;
    }
  }

  return (
    <div className="settings-overlay gs-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="settings-card gs-card" role="dialog" aria-modal="true" aria-label="Server settings">
        <nav className="settings-nav" aria-label="Server settings sections">
          <div className="settings-nav-scroll">
            {tabs.map((t) => (
              <button
                key={t.id}
                className={`settings-nav-item ${section === t.id ? 'active' : ''}`}
                onClick={() => setSection(t.id)}
              >
                <span className="settings-nav-icon">{t.icon}</span>
                <span>{t.label}</span>
              </button>
            ))}
          </div>
          {onLeave ? (
            <div className="settings-nav-foot">
              <button className="btn btn-ghost btn-small gs-leave" onClick={onLeave}>
                Leave Server
              </button>
            </div>
          ) : null}
        </nav>
        <div className="settings-content" tabIndex={0}>
          <h2 className="settings-title">{current ? current.label : 'Server Settings'}</h2>
          {current ? (
            content
          ) : (
            <div className="gs-empty">You do not have permission to view any server settings here.</div>
          )}
        </div>
        <button className="settings-close" aria-label="Close server settings" title="Close (ESC)" onClick={onClose}>
          <CloseIcon size={20} />
          <span className="settings-close-esc">ESC</span>
        </button>
      </div>
    </div>
  );
}
