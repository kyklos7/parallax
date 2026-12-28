import React, { useMemo, useState } from 'react';
import { invokeComponent, mediaUrl } from '../api.js';
import { resolveApplicationId } from '../lib/bots.js';

const BTN_STYLES = { 1: 'primary', 2: 'secondary', 3: 'success', 4: 'danger', 5: 'link' };
const SELECT_TYPES = [3, 5, 6, 7, 8];

function ComponentEmoji({ emoji, ctx }) {
  if (!emoji) return null;
  if (typeof emoji === 'string') return <span className="mc-emoji">{emoji}</span>;
  const name = emoji.name || '';
  const found = emoji.id && ctx && ctx.emojiById ? ctx.emojiById[emoji.id] : null;
  const url = found && found.url ? mediaUrl(found.url) : null;
  if (url) return <img className="mc-emoji-img" src={url} alt={name} title={name} />;
  return name ? <span className="mc-emoji">:{name}:</span> : null;
}

function SelectOptions({ comp, ctx }) {
  if (Array.isArray(comp.options) && comp.options.length) {
    return comp.options.map((o, i) => (
      <option key={`${o.value || i}`} value={o.value === undefined ? String(o.label || '') : String(o.value)}>
        {o.label || o.value || ''}
      </option>
    ));
  }
  // User/role/mentionable/channel selects can omit options — fill from the guild.
  const list = [];
  if (comp.type === 5 || comp.type === 7) {
    Object.values((ctx && ctx.usersById) || {}).forEach((u) => {
      if (u && u.id) list.push({ value: u.id, label: u.displayName || u.username || u.id });
    });
  }
  if (comp.type === 6 || comp.type === 7) {
    Object.values((ctx && ctx.rolesById) || {}).forEach((r) => {
      if (r && r.id) list.push({ value: r.id, label: `@${r.name || r.id}` });
    });
  }
  if (comp.type === 8) {
    Object.values((ctx && ctx.channelsById) || {}).forEach((c) => {
      if (c && c.id) list.push({ value: c.id, label: `#${c.name || c.id}` });
    });
  }
  return list.map((o) => (
    <option key={o.value} value={o.value}>
      {o.label}
    </option>
  ));
}

export default function MessageComponents({ message, components, ctx }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const rows = useMemo(() => {
    if (!Array.isArray(components)) return [];
    return components.slice(0, 5).filter((row) => row && typeof row === 'object');
  }, [components]);

  if (!rows.length) return null;

  async function fire(comp, values) {
    if (busy) return;
    const customId = comp.custom_id || comp.customId;
    if (!customId) return;
    setError('');
    setBusy(customId);
    try {
      const applicationId = await resolveApplicationId(message.author && message.author.id);
      if (!applicationId) {
        setError('This app is not available to invoke.');
        return;
      }
      await invokeComponent({
        applicationId,
        customId,
        componentType: comp.type || 2,
        values: values || [],
        guildId: (ctx && ctx.guildId) || undefined,
        channelId: (ctx && ctx.channelId) || undefined,
        messageId: message.id,
      });
    } catch (err) {
      setError(err.message || 'That interaction failed — the app did not respond.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="msg-components" data-testid="message-components">
      {rows.map((row, rowIdx) => {
        const items = row.type === 1 ? row.components || [] : [row];
        return (
          <div className="mc-row" key={rowIdx}>
            {items.map((comp, idx) => {
              if (!comp || typeof comp !== 'object') return null;
              const key = comp.custom_id || comp.id || `${rowIdx}-${idx}`;
              if (comp.type === 2) {
                const label = comp.label || '';
                const style = BTN_STYLES[comp.style] || 'secondary';
                const inner = (
                  <>
                    {busy === comp.custom_id ? <span className="mc-spinner" aria-hidden="true" /> : null}
                    <ComponentEmoji emoji={comp.emoji} ctx={ctx} />
                    {label ? <span>{label}</span> : null}
                  </>
                );
                if (comp.url && (style === 'link' || /^https?:\/\//i.test(comp.url))) {
                  return (
                    <a
                      key={key}
                      className="mc-btn mc-link"
                      href={comp.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      data-custom-id={comp.custom_id || ''}
                    >
                      {inner}
                    </a>
                  );
                }
                return (
                  <button
                    key={key}
                    type="button"
                    className={`mc-btn mc-${style}`}
                    data-custom-id={comp.custom_id || ''}
                    disabled={!!comp.disabled || busy === comp.custom_id}
                    onClick={() => fire(comp, [])}
                  >
                    {inner}
                  </button>
                );
              }
              if (SELECT_TYPES.includes(comp.type)) {
                const placeholder = comp.placeholder || 'Select an option…';
                return (
                  <select
                    key={key}
                    className="mc-select"
                    aria-label={placeholder}
                    data-custom-id={comp.custom_id || ''}
                    defaultValue=""
                    disabled={!!comp.disabled || busy === comp.custom_id}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      fire(comp, [e.target.value]);
                    }}
                  >
                    <option value="" disabled>
                      {placeholder}
                    </option>
                    <SelectOptions comp={comp} ctx={ctx} />
                  </select>
                );
              }
              if (comp.type === 10) {
                return (
                  <span key={key} className="mc-text">
                    {comp.content || ''}
                  </span>
                );
              }
              return null;
            })}
          </div>
        );
      })}
      {error ? <div className="mc-error" role="alert">{error}</div> : null}
    </div>
  );
}
