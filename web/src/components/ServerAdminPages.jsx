import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createChannel,
  fetchInsights,
  mediaUrl,
  patchGuild,
} from '../api.js';
import {
  CheckIcon,
  CloseIcon,
  HashIcon,
  MembersIcon,
  PlusIcon,
  Spinner,
  VolumeIcon,
} from '../icons.jsx';
import { hasPerm } from '../lib/constants.js';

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

/* ------------------------------------------------------------------------- */
/* Access page                                                               */
/* ------------------------------------------------------------------------- */

const EXAMPLE_RULES = [
  'Be civil and respectful',
  'No spam or self-promotion',
  'No obscene or abusive content',
  'Help keep things safe',
];

export function AccessPage({ guild, myPerms, toast, reloadGuild }) {
  const canManage = hasPerm(myPerms, 5) || guild.ownerId;
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState({
    enabled: !!guild.rulesEnabled,
    items: Array.isArray(guild.rules) ? guild.rules : [],
  });
  const [newRule, setNewRule] = useState('');
  const initial = useMemo(
    () => ({
      enabled: !!guild.rulesEnabled,
      items: Array.isArray(guild.rules) ? guild.rules : [],
    }),
    [guild.id, guild.rulesEnabled, guild.rules]
  );
  // Onboarding/welcome/join-mode UI was removed: Access shows Server Rules only.
  useEffect(() => {
    setData(initial);
  }, [initial]);

  const dirty = JSON.stringify(data) !== JSON.stringify(initial);

  async function save() {
    if (!canManage || busy) return;
    setBusy(true);
    try {
      await patchGuild(guild.id, { rules: { enabled: !!data.enabled, items: data.items } });
      toast('Access settings saved', 'success');
      await reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not save access settings');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gs-pane access-page">
      <div className="sa-section">
        <div className="sa-rules-head">
          <div>
            <div className="sa-row-title">Server Rules</div>
            <div className="sa-sub">Members must agree to rules before they can chat or interact in the server.</div>
          </div>
          <Toggle
            label="Server Rules"
            checked={!!data.enabled}
            disabled={!canManage}
            onChange={(v) => setData((d) => ({ ...d, enabled: v }))}
          />
        </div>
        <div className="sa-rules-editor">
          <div className="sa-label sa-label-muted">Rules</div>
          {data.items.length ? (
            <div className="sa-rules-list">
              {data.items.map((r, i) => (
                <div className="sa-rule-row" key={`${i}-${r.slice(0, 12)}`}>
                  <span className="sa-rule-grip" aria-hidden="true">⋮⋮</span>
                  <input
                    className="sa-rule-input"
                    aria-label={`Rule ${i + 1}`}
                    value={r}
                    disabled={!canManage}
                    onChange={(e) =>
                      setData((d) => ({ ...d, items: d.items.map((x, j) => (j === i ? e.target.value : x)) }))
                    }
                  />
                  {canManage ? (
                    <button
                      type="button"
                      className="sa-rule-del"
                      aria-label={`Remove rule ${i + 1}`}
                      onClick={() => setData((d) => ({ ...d, items: d.items.filter((_, j) => j !== i) }))}
                    >
                      <CloseIcon size={14} />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="sa-rule-single">
              <input
                className="sa-rule-input"
                aria-label="Rule 1"
                placeholder="Enter a rule"
                value={newRule}
                disabled={!canManage}
                onChange={(e) => setNewRule(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newRule.trim()) {
                    e.preventDefault();
                    setData((d) => ({ ...d, items: [newRule.trim()] }));
                    setNewRule('');
                  }
                }}
              />
            </div>
          )}
          <button
            type="button"
            className="sa-dashed-add"
            disabled={!canManage}
            onClick={() => {
              const text = newRule.trim() || 'Enter a rule';
              setData((d) => ({ ...d, items: [...d.items, text] }));
              setNewRule('');
            }}
          >
            <PlusIcon size={14} /> Add a rule
          </button>
          <div className="sa-label sa-label-muted">Example rules</div>
          <div className="sa-chips">
            {EXAMPLE_RULES.map((r) => (
              <button
                type="button"
                key={r}
                className="sa-chip"
                disabled={!canManage}
                onClick={() => setData((d) => ({ ...d, items: [...d.items, r] }))}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      {dirty ? (
        <div className="sa-unsaved-bar" role="status">
          <span>Careful — you have unsaved changes!</span>
          <div className="sa-unsaved-actions">
            <button
              type="button"
              className="sa-reset"
              disabled={!canManage}
              onClick={() => {
                setData(initial);
                setNewRule('');
              }}
            >
              Reset
            </button>
            <button type="button" className="btn btn-primary btn-small" disabled={!canManage || busy} onClick={save}>
              {busy ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function useAsyncSafe(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    fn()
      .then((d) => alive && setState({ loading: false, data: d, error: '' }))
      .catch((e) => alive && setState({ loading: false, data: null, error: e.message || 'Error' }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return [state, () => setTick((t) => t + 1)];
}

/* ------------------------------------------------------------------------- */
/* Server Web Page                                                           */
/* ------------------------------------------------------------------------- */

const PAGE_CATEGORIES = [
  'Gaming',
  'Music',
  'Technology',
  'Education',
  'Science & Tech',
  'Entertainment',
  'Anime & Manga',
  'Movies & TV',
  'Art',
  'Community',
  'Sports',
  'Other',
];

export function ServerWebPage({ guild, myPerms, toast, reloadGuild }) {
  const canManage = hasPerm(myPerms, 5) || guild.ownerId;
  const [category, setCategory] = useState(guild.category || '');
  const [subcategory, setSubcategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setChecking(false), 600);
    return () => clearTimeout(t);
  }, [guild.id]);
  const discoverable = !!guild.discoverable;
  const ageWeeks = Math.floor((Date.now() - (guild.createdAt || Date.now())) / (7 * 86400000));

  async function save() {
    setBusy(true);
    try {
      await patchGuild(guild.id, { category: category || null });
      toast('Server web page saved', 'success');
      await reloadGuild?.();
    } catch (err) {
      toast(err.message || 'Could not save the server web page');
    } finally {
      setBusy(false);
    }
  }

  const improv = [
    ['Upload a cover image', !!guild.banner],
    ['Short description', (guild.description || '').trim().length > 0],
    ['About your server', (guild.description || '').length > 40],
    ['Reasons to join', (guild.tags || []).length > 0],
  ];

  return (
    <div className="gs-pane web-page-tab">
      <div className="wp-layout">
        <div className="wp-main">
          <h3 className="sa-h3">Server Web Page</h3>
          <p className="sa-sub">
            When your server is Discoverable, it gets a page that people can find through web search. You can edit the
            page here now. <span className="sa-link">Learn more.</span>
          </p>
          {checking ? (
            <div className="wp-checking">
              <div className="wp-checking-title">Checking if your server passes requirements...</div>
              <div className="wp-checking-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            </div>
          ) : discoverable ? (
            <div className="wp-ok">
              <CheckIcon size={18} /> Your server is Discoverable. Your web page is live.
            </div>
          ) : (
            <div className="wp-not-discoverable">
              <div className="wp-nd-head">
                <span className="wp-nd-icon" aria-hidden="true">🗒️</span>
                <div>
                  <strong>Your server is not Discoverable, so it has no page yet</strong>
                  <p>
                    When your server meets these requirements, make it Discoverable in{' '}
                    <span className="sa-link">Access</span> to publish this page. You can edit the page now.
                  </p>
                </div>
              </div>
              <div className="wp-req-list">
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-ok" aria-hidden="true"><CheckIcon size={13} /></span>
                  <div>
                    <strong>Safe Environment</strong>
                    <small>Thanks for abiding by our Community Guidelines and keeping your server safe!</small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-bad" aria-hidden="true"><CloseIcon size={13} /></span>
                  <div>
                    <strong>&lt;1000 Members</strong>
                    <small>Your server must have at least 1,000 members to be eligible.</small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-bad" aria-hidden="true"><CloseIcon size={13} /></span>
                  <div>
                    <strong>Server Too Young</strong>
                    <small>
                      Servers in Discovery need to be at least 8 weeks old.{' '}
                      {ageWeeks < 8 ? `Please check back on ${new Date((guild.createdAt || Date.now()) + 8 * 7 * 86400000).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}.` : ''}
                    </small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-warn" aria-hidden="true">!</span>
                  <div>
                    <strong>Waiting on Server Activity Metrics</strong>
                    <small>We&apos;re unable to calculate your server&apos;s activity metrics until your server has at least 200 members.</small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-ok" aria-hidden="true"><CheckIcon size={13} /></span>
                  <div>
                    <strong>No Bad Content</strong>
                    <small>Your server assets look appropriate for Discovery!</small>
                  </div>
                </div>
                <div className="wp-req">
                  <span className="wp-req-icon wp-req-bad" aria-hidden="true"><CloseIcon size={13} /></span>
                  <div>
                    <strong>Please Enable the [2FA Requirement For Moderation] Setting</strong>
                    <small>
                      This setting will require all members with moderation powers to have 2FA enabled before they can
                      perform moderation actions. This can help protect against compromised admin or mod accounts.{' '}
                      <span className="sa-link">Enable at the bottom of the Safety Setup tab.</span>
                    </small>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="sa-section-title">Category</div>
          <p className="sa-sub">
            Categories help users discover communities that interest them. If you&apos;ve already set one that you&apos;re
            happy with, there&apos;s no need to change it.
          </p>
          <select
            aria-label="Category"
            className="wp-select"
            value={category}
            disabled={!canManage}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">Select</option>
            {PAGE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <div className="sa-section-title">Subcategories</div>
          <select
            aria-label="Subcategories"
            className="wp-select"
            value={subcategory}
            disabled={!canManage}
            onChange={(e) => setSubcategory(e.target.value)}
          >
            <option value="">Select...</option>
            {['General', 'LFG', 'Clans & Guilds', 'Creators', 'Art', 'Discussion'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <div className="wp-cover-block">
            <div>
              <div className="sa-row-title">Discovery listing cover image</div>
              <p className="sa-sub">
                This image will be displayed on both your Discovery Listing and Server Web Page. The recommended minimum
                size is 1920x1080 and recommended aspect ratio is 16:9.
              </p>
            </div>
            <div className="wp-cover-preview">
              {guild.banner ? <img src={mediaUrl(guild.banner)} alt="" /> : <span aria-hidden="true">🎨</span>}
            </div>
          </div>
          <div className="gs-save-row">
            <button type="button" className="btn btn-primary btn-small" disabled={!canManage || busy} onClick={save}>
              {busy ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
        <aside className="wp-side">
          <div className="wp-side-title">Ways to improve your page</div>
          {improv.map(([label, ok]) => (
            <div className="wp-side-row" key={label}>
              <span className={ok ? 'sa-link' : 'sa-link sa-link-muted'}>{label}</span>
              <span className={`wp-side-dot ${ok ? 'done' : ''}`} aria-hidden="true" />
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Server Insights                                                           */
/* ------------------------------------------------------------------------- */

export function ServerInsightsPage({ guild, myPerms, toast }) {
  const canInsights = hasPerm(myPerms, 19);
  const [state] = useAsyncSafe(() => (canInsights ? fetchInsights(guild.id) : Promise.resolve(null)), [guild.id, canInsights]);
  const data = state.data;
  return (
    <div className="gs-pane insights-tab">
      <h3 className="sa-h3">Server Insights</h3>
      <p className="sa-sub">
        We&apos;ve put together a bunch of helpful data to help you better run your community. Learn how active your
        community is, where new members are coming from, and much more. Use what you learn to make decisions to improve
        your server&apos;s engagement!
      </p>
      <p className="sa-sub">Analytics about Announcement Channels, Server Discovery, and Welcome Screen also live here.</p>
      <div className="wp-info-note" role="note">
        <span aria-hidden="true">ℹ</span>
        <span>
          Looks like your server isn&apos;t quite ready to see full insights. You will only have access to Announcement
          Channels and Welcome Screen analytics.
        </span>
      </div>
      {data ? (
        <div className="ins-stats">
          {[
            ['Members', data.memberCount ?? 0],
            ['Online', data.onlineCount ?? 0],
            ['Messages (7d)', data.messagesLast7Days ?? 0],
            ['Joins (7d)', data.joinsLast7Days ?? 0],
          ].map(([label, value]) => (
            <div className="ins-stat" key={label}>
              <div className="ins-stat-value">{value}</div>
              <div className="ins-stat-label">{label}</div>
            </div>
          ))}
        </div>
      ) : null}
      <div className="ins-hosted">
        <p>Server Insights is hosted on a separate website so that it&apos;s easier to share links and browse cross platform.</p>
        <button
          type="button"
          className="btn btn-primary btn-small ins-open-btn"
          data-testid="insights-open"
          onClick={() => toast?.('Server Insights opens on the hosted analytics site — this build shows the summary above.', 'info')}
        >
          Go to Server Insights
        </button>
      </div>
    </div>
  );
}
