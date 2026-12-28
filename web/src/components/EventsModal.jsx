import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CloseIcon, GiftIcon, PlusIcon } from '../icons.jsx';
import {
  createEvent,
  deleteEvent,
  fetchEvents,
  patchEvent,
  rsvpEvent,
  unrsvpEvent,
} from '../api.js';
import { hasPerm, memberPermissions } from '../lib/constants.js';

function toLocalInput(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(v) {
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

function fmtRange(ev) {
  const start = new Date(ev.scheduledStartTime);
  const end = ev.scheduledEndTime ? new Date(ev.scheduledEndTime) : null;
  const datePart = start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const timePart = start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${datePart} · ${timePart}${end ? ` – ${end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`;
}

const STATUS_LABEL = { SCHEDULED: 'Scheduled', ACTIVE: 'Live', COMPLETED: 'Ended', CANCELED: 'Canceled' };

function EventForm({ guild, initial, channels, onSubmit, onCancel, busy }) {
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [start, setStart] = useState(toLocalInput(initial?.scheduledStartTime || Date.now() + 3600000));
  const [end, setEnd] = useState(toLocalInput(initial?.scheduledEndTime || 0));
  const [entityType, setEntityType] = useState(initial?.entityType || 2);
  const [channelId, setChannelId] = useState(initial?.channelId || '');
  const [location, setLocation] = useState(initial?.location || '');
  const [frequency, setFrequency] = useState(initial?.recurrence?.frequency || '');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Give your event a name');
      return;
    }
    const startMs = fromLocalInput(start);
    if (!startMs) {
      setError('Pick a start time');
      return;
    }
    const payload = {
      name: name.trim(),
      description,
      scheduledStartTime: startMs,
      scheduledEndTime: end ? fromLocalInput(end) : null,
      entityType: Number(entityType),
      channelId: entityType === 3 ? null : channelId || null,
      location: entityType === 3 ? location.trim() : null,
      recurrence: frequency ? { frequency, interval: 1 } : null,
    };
    if (payload.scheduledEndTime && payload.scheduledEndTime < startMs) {
      setError('End time must be after the start time');
      return;
    }
    try {
      await onSubmit(payload);
    } catch (err) {
      setError(err.message || 'Could not save the event');
    }
  }

  return (
    <form className="event-form" onSubmit={submit}>
      {error ? <div className="auth-error">{error}</div> : null}
      <div className="field">
        <label htmlFor="ev-name">EVENT NAME</label>
        <input id="ev-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="ev-desc">DESCRIPTION</label>
        <textarea id="ev-desc" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="gs-grid-2">
        <div className="field">
          <label htmlFor="ev-start">START</label>
          <input id="ev-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ev-end">END (OPTIONAL)</label>
          <input id="ev-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
      </div>
      <div className="gs-grid-2">
        <div className="field">
          <label htmlFor="ev-entity">WHERE</label>
          <select id="ev-entity" value={entityType} onChange={(e) => setEntityType(Number(e.target.value))}>
            <option value={2}>Voice Channel</option>
            <option value={1}>Stage Channel</option>
            <option value={3}>Somewhere Else</option>
          </select>
        </div>
        {entityType === 3 ? (
          <div className="field">
            <label htmlFor="ev-loc">LOCATION</label>
            <input id="ev-loc" value={location} maxLength={200} onChange={(e) => setLocation(e.target.value)} />
          </div>
        ) : (
          <div className="field">
            <label htmlFor="ev-channel">CHANNEL</label>
            <select id="ev-channel" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
              <option value="">Select a channel…</option>
              {channels
                .filter((c) => (entityType === 1 ? c.type === 13 : [2, 13].includes(c.type)))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>
        )}
      </div>
      <div className="field">
        <label htmlFor="ev-repeat">REPEAT</label>
        <select id="ev-repeat" value={frequency} onChange={(e) => setFrequency(e.target.value)}>
          <option value="">Does not repeat</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : initial ? 'Save Event' : 'Create Event'}
        </button>
      </div>
    </form>
  );
}

export default function EventsModal({ guild, user, onClose, toast }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPast, setShowPast] = useState(false);
  const [editing, setEditing] = useState(null); // null | 'new' | event
  const [busy, setBusy] = useState(false);

  const me = (guild.members || []).find((m) => m.user?.id === user.id);
  const myPerms = useMemo(() => memberPermissions(guild, me), [guild, me]);
  const canManage = hasPerm(myPerms, 33);
  const channels = (guild.channels || []).filter((c) => [2, 13, 0, 15].includes(c.type));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchEvents(guild.id, { upcoming: showPast ? undefined : 'true', limit: 50 });
      setEvents(Array.isArray(list) ? list : []);
    } catch (err) {
      toast?.(err.message || 'Could not load events');
    } finally {
      setLoading(false);
    }
  }, [guild.id, showPast, toast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function create(payload) {
    setBusy(true);
    try {
      await createEvent(guild.id, payload);
      toast?.('Event created', 'success');
      setEditing(null);
      load();
      setBusy(false);
    } catch (err) {
      setBusy(false);
      throw err;
    }
  }

  async function update(ev, payload) {
    setBusy(true);
    try {
      await patchEvent(guild.id, ev.id, payload);
      toast?.('Event updated', 'success');
      setEditing(null);
      load();
      setBusy(false);
    } catch (err) {
      setBusy(false);
      throw err;
    }
  }

  async function cancelEvent(ev) {
    if (!window.confirm(`Cancel "${ev.name}"?`)) return;
    try {
      await patchEvent(guild.id, ev.id, { status: 'CANCELED' });
      toast?.('Event canceled', 'success');
      load();
    } catch (err) {
      toast?.(err.message || 'Could not cancel the event');
    }
  }

  async function removeEvent(ev) {
    if (!window.confirm(`Delete "${ev.name}"?`)) return;
    try {
      await deleteEvent(guild.id, ev.id);
      toast?.('Event deleted', 'success');
      load();
    } catch (err) {
      toast?.(err.message || 'Could not delete the event');
    }
  }

  async function toggleRsvp(ev, status) {
    const mine = ev.userInterest;
    try {
      if (mine === status) await unrsvpEvent(guild.id, ev.id);
      else await rsvpEvent(guild.id, ev.id, status);
      load();
    } catch (err) {
      toast?.(err.message || 'Could not update your RSVP');
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal modal-wide events-modal" role="dialog" aria-modal="true" aria-label="Server events">
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Server Events</h2>
        <div className="gs-segment events-tabs">
          <button type="button" className={!showPast ? 'active' : ''} onClick={() => setShowPast(false)}>
            Upcoming
          </button>
          <button type="button" className={showPast ? 'active' : ''} onClick={() => setShowPast(true)}>
            All / Past
          </button>
          {canManage && !editing ? (
            <button type="button" onClick={() => setEditing('new')}>
              <PlusIcon size={14} /> New Event
            </button>
          ) : null}
        </div>

        {editing ? (
          <EventForm
            guild={guild}
            channels={channels}
            initial={editing === 'new' ? null : editing}
            busy={busy}
            onCancel={() => setEditing(null)}
            onSubmit={(payload) => (editing === 'new' ? create(payload) : update(editing, payload))}
          />
        ) : loading ? (
          <div className="gs-empty">Loading events…</div>
        ) : events.length === 0 ? (
          <div className="gs-empty">
            <GiftIcon size={22} />
            <div>No events {showPast ? '' : 'upcoming'} yet.</div>
            {canManage ? (
              <button type="button" className="btn btn-primary btn-small" onClick={() => setEditing('new')}>
                Create an Event
              </button>
            ) : null}
          </div>
        ) : (
          <div className="event-list">
            {events.map((ev) => {
              const mine = ev.userInterest;
              const mineIsCreator = ev.creatorId === user.id;
              const mineCanManage = canManage || mineIsCreator;
              const ch = channels.find((c) => c.id === ev.channelId);
              return (
                <div className={`event-card ${ev.status === 'CANCELED' ? 'canceled' : ''}`} key={ev.id} data-event-id={ev.id}>
                  <div className="event-card-head">
                    <strong>{ev.name}</strong>
                    <span className={`event-status event-status-${ev.status}`}>{STATUS_LABEL[ev.status] || ev.status}</span>
                  </div>
                  <div className="event-time">{fmtRange(ev)}</div>
                  <div className="event-where">
                    {ev.entityType === 3 ? ev.location || 'External location' : ch ? `# ${ch.name}` : ev.channelId ? 'Channel' : '—'}
                    {ev.recurrence ? ` · repeats ${ev.recurrence.frequency}` : ''}
                  </div>
                  {ev.description ? <div className="event-desc">{ev.description}</div> : null}
                  <div className="event-foot">
                    <span className="event-interest">
                      {ev.interestedCount || 0} interested
                    </span>
                    <div className="event-actions">
                      <button
                        type="button"
                        className={`btn btn-small ${mine === 'interested' ? 'btn-primary' : 'btn-ghost'}`}
                        disabled={ev.status === 'CANCELED'}
                        onClick={() => toggleRsvp(ev, 'interested')}
                      >
                        {mine === 'interested' ? 'Interested ✓' : 'Interested'}
                      </button>
                      <button
                        type="button"
                        className={`btn btn-small ${mine === 'going' ? 'btn-primary' : 'btn-ghost'}`}
                        disabled={ev.status === 'CANCELED'}
                        onClick={() => toggleRsvp(ev, 'going')}
                      >
                        {mine === 'going' ? 'Going ✓' : 'Going'}
                      </button>
                      <button
                        type="button"
                        className={`btn btn-small ${mine === 'no' ? 'btn-danger' : 'btn-ghost'}`}
                        disabled={ev.status === 'CANCELED'}
                        onClick={() => toggleRsvp(ev, 'no')}
                      >
                        {mine === 'no' ? 'Not Going ✓' : 'Not Going'}
                      </button>
                      {mineCanManage && ev.status === 'SCHEDULED' ? (
                        <>
                          <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditing(ev)}>
                            Edit
                          </button>
                          <button type="button" className="btn btn-danger btn-small" onClick={() => cancelEvent(ev)}>
                            Cancel
                          </button>
                        </>
                      ) : null}
                      {mineIsCreator || canManage ? (
                        <button type="button" className="btn btn-danger btn-small" onClick={() => removeEvent(ev)}>
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
