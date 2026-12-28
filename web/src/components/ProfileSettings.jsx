import React, { useEffect, useState } from 'react';
import Avatar, { colorFor } from '../Avatar.jsx';
import {
  addMyBadge,
  fetchBadgeCatalog,
  fetchGuildMemberProfile,
  fetchMyBadges,
  mediaUrl,
  patchGuildMemberProfile,
  removeMyBadge,
  updateProfile,
  uploadImage,
} from '../api.js';

const ACTIVITY_TYPES = [
  { id: 0, label: 'Playing' },
  { id: 1, label: 'Streaming' },
  { id: 2, label: 'Listening to' },
  { id: 3, label: 'Watching' },
  { id: 5, label: 'Competing in' },
];

export function ProfilesSection({ user, guilds = [], toast, onRefreshUser }) {
  // --- badges ---------------------------------------------------------
  const [catalog, setCatalog] = useState([]);
  const [mine, setMine] = useState([]);
  const [badgeBusy, setBadgeBusy] = useState('');
  useEffect(() => {
    fetchBadgeCatalog()
      .then((list) => setCatalog(Array.isArray(list) ? list : []))
      .catch(() => {});
    fetchMyBadges()
      .then((list) => setMine((Array.isArray(list) ? list : []).map((b) => b.id)))
      .catch(() => {});
  }, []);

  async function toggleBadge(id) {
    if (badgeBusy) return;
    setBadgeBusy(id);
    try {
      if (mine.includes(id)) {
        await removeMyBadge(id);
        setMine((prev) => prev.filter((x) => x !== id));
      } else {
        await addMyBadge(id);
        setMine((prev) => [...prev, id]);
      }
      await onRefreshUser?.();
    } catch (err) {
      toast?.(err.message || 'Could not update your badges');
    } finally {
      setBadgeBusy('');
    }
  }

  // --- activity status (rich presence) --------------------------------
  const initialActivity = user.activity || {};
  const [actType, setActType] = useState(initialActivity.type ?? 0);
  const [actName, setActName] = useState(initialActivity.name || '');
  const [actDetails, setActDetails] = useState(initialActivity.details || '');
  const [actState, setActState] = useState(initialActivity.state || '');
  const [actUrl, setActUrl] = useState(initialActivity.url || '');
  const [actBusy, setActBusy] = useState(false);

  async function saveActivity(e) {
    e.preventDefault();
    if (actBusy) return;
    setActBusy(true);
    try {
      await updateProfile({
        activity: actName.trim()
          ? {
              type: Number(actType),
              name: actName.trim(),
              details: actDetails.trim() || undefined,
              state: actState.trim() || undefined,
              url: actUrl.trim() || undefined,
            }
          : null,
      });
      await onRefreshUser?.();
      toast?.(actName.trim() ? 'Activity status updated' : 'Activity status cleared', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not save your activity status');
    } finally {
      setActBusy(false);
    }
  }

  // --- per-server profile ---------------------------------------------
  const [guildId, setGuildId] = useState(() => (guilds[0] && guilds[0].id) || '');
  const [sp, setSp] = useState({ avatar: null, banner: null, bio: '' });
  const [spBusy, setSpBusy] = useState(false);
  const [spLoaded, setSpLoaded] = useState(false);

  useEffect(() => {
    if (!guildId) return undefined;
    let alive = true;
    setSpLoaded(false);
    fetchGuildMemberProfile(guildId, user.id)
      .then((p) => {
        if (!alive) return;
        setSp({ avatar: (p && p.avatar) || null, banner: (p && p.banner) || null, bio: (p && p.bio) || '' });
        setSpLoaded(true);
      })
      .catch(() => {
        if (alive) setSpLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [guildId, user.id]);

  async function uploadSpImage(kind, file) {
    if (!file || spBusy) return;
    setSpBusy(true);
    try {
      const uploaded = await uploadImage(file);
      setSp((prev) => ({ ...prev, [kind]: uploaded.url || uploaded.id }));
      toast?.(`${kind === 'avatar' ? 'Server avatar' : 'Server banner'} uploaded — save to apply`, 'success');
    } catch (err) {
      toast?.(err.message || 'Could not upload that image');
    } finally {
      setSpBusy(false);
    }
  }

  async function saveServerProfile(e) {
    e.preventDefault();
    if (!guildId || spBusy) return;
    setSpBusy(true);
    try {
      const saved = await patchGuildMemberProfile(guildId, user.id, {
        avatar: sp.avatar || null,
        banner: sp.banner || null,
        bio: sp.bio || '',
      });
      setSp({ avatar: (saved && saved.avatar) || null, banner: (saved && saved.banner) || null, bio: (saved && saved.bio) || '' });
      toast?.('Server profile saved', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not save your server profile');
    } finally {
      setSpBusy(false);
    }
  }

  const currentGuild = guilds.find((g) => g.id === guildId);

  return (
    <div className="settings-section">
      <div className="settings-subhead">Activity Status</div>
      <form className="sec-block" onSubmit={saveActivity}>
        <p className="settings-muted">Show a rich presence line on your profile. Leave the name empty to clear it.</p>
        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor="act-type">ACTIVITY TYPE</label>
            <select id="act-type" value={actType} onChange={(e) => setActType(Number(e.target.value))}>
              {ACTIVITY_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="act-name">NAME</label>
            <input
              id="act-name"
              value={actName}
              onChange={(e) => setActName(e.target.value)}
              maxLength={128}
              placeholder="e.g. Parallax, Stardew Valley"
            />
          </div>
        </div>
        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor="act-details">DETAILS</label>
            <input id="act-details" value={actDetails} onChange={(e) => setActDetails(e.target.value)} maxLength={128} placeholder="Optional" />
          </div>
          <div className="field">
            <label htmlFor="act-state">STATE</label>
            <input id="act-state" value={actState} onChange={(e) => setActState(e.target.value)} maxLength={128} placeholder="Optional" />
          </div>
        </div>
        {Number(actType) === 1 ? (
          <div className="field">
            <label htmlFor="act-url">STREAM URL</label>
            <input id="act-url" value={actUrl} onChange={(e) => setActUrl(e.target.value)} maxLength={512} placeholder="https://" />
          </div>
        ) : null}
        <button type="submit" className="btn btn-primary btn-small" disabled={actBusy}>
          {actBusy ? 'Saving…' : 'Save Activity Status'}
        </button>
      </form>

      <div className="settings-subhead">Badges</div>
      <div className="sec-block">
        <p className="settings-muted">
          Pick up to 5 badges to show on your profile. {mine.length}/5 selected.
        </p>
        <div className="badge-grid">
          {catalog.map((b) => {
            const active = mine.includes(b.id);
            return (
              <button
                type="button"
                key={b.id}
                className={`badge-card ${active ? 'active' : ''}`}
                aria-pressed={active}
                disabled={badgeBusy === b.id || (!active && mine.length >= 5)}
                onClick={() => toggleBadge(b.id)}
                title={b.description}
              >
                <span className="badge-card-icon">{b.icon || '🏅'}</span>
                <span className="badge-card-copy">
                  <span className="badge-card-name">{b.name}</span>
                  <span className="badge-card-desc">{b.description}</span>
                </span>
                <span className={`badge-card-check ${active ? 'on' : ''}`}>{active ? '✓' : '+'}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-subhead">Server Profiles</div>
      <div className="sec-block">
        <p className="settings-muted">
          Give one server its own avatar, banner and bio. Other servers keep your global profile.
        </p>
        {guilds.length === 0 ? (
          <p className="settings-muted">Join a server to set up a per-server profile.</p>
        ) : (
          <form onSubmit={saveServerProfile}>
            <div className="field">
              <label htmlFor="sp-guild">SERVER</label>
              <select id="sp-guild" value={guildId} onChange={(e) => setGuildId(e.target.value)}>
                {guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            {currentGuild ? (
              <div className="sp-preview">
                <div
                  className="sp-preview-banner"
                  style={
                    sp.banner
                      ? { backgroundImage: `url(${mediaUrl(sp.banner)})` }
                      : { background: `linear-gradient(135deg, ${colorFor(currentGuild.id)}, #5865f2)` }
                  }
                />
                <div className="sp-preview-body">
                  <Avatar
                    user={{ id: user.id, displayName: user.displayName || user.username, avatar: sp.avatar || user.avatar }}
                    size={64}
                  />
                  <div>
                    <div className="sp-preview-name">{currentGuild.name}</div>
                    <div className="settings-muted">
                      {sp.bio ? sp.bio.slice(0, 90) : 'No server bio yet.'}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
            <div className="settings-upload-grid">
              <div className="settings-upload-card">
                <div className="settings-upload-label">SERVER AVATAR</div>
                <div className="settings-upload-actions">
                  <label className="btn btn-ghost btn-small">
                    Upload
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      aria-label="Upload server avatar"
                      hidden
                      disabled={spBusy || !spLoaded}
                      onChange={(e) => {
                        const f = e.target.files && e.target.files[0];
                        e.target.value = '';
                        uploadSpImage('avatar', f);
                      }}
                    />
                  </label>
                  {sp.avatar ? (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setSp((p) => ({ ...p, avatar: null }))}>
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="settings-upload-card">
                <div className="settings-upload-label">SERVER BANNER</div>
                <div className="settings-upload-actions">
                  <label className="btn btn-ghost btn-small">
                    Upload
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      aria-label="Upload server banner"
                      hidden
                      disabled={spBusy || !spLoaded}
                      onChange={(e) => {
                        const f = e.target.files && e.target.files[0];
                        e.target.value = '';
                        uploadSpImage('banner', f);
                      }}
                    />
                  </label>
                  {sp.banner ? (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setSp((p) => ({ ...p, banner: null }))}>
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="field">
              <label htmlFor="sp-bio">SERVER BIO</label>
              <textarea
                id="sp-bio"
                rows={3}
                maxLength={190}
                value={sp.bio}
                onChange={(e) => setSp((p) => ({ ...p, bio: e.target.value }))}
                placeholder="Say something for this server"
              />
            </div>
            <button type="submit" className="btn btn-primary btn-small" disabled={spBusy || !guildId}>
              {spBusy ? 'Saving…' : 'Save Server Profile'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
