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
/* Server Insights                                                           */
/* ------------------------------------------------------------------------- */

export function ServerInsightsPage({ guild, myPerms }) {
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
    </div>
  );
}
