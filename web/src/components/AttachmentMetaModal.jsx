import React, { useState } from 'react';
import { patchAttachmentMeta } from '../api.js';
import { CloseIcon } from '../icons.jsx';

export default function AttachmentMetaModal({ message, onClose, onSaved, toast }) {
  const attachments = message.attachments || [];
  const [drafts, setDrafts] = useState(() =>
    attachments.map((a) => ({
      id: a.id,
      altText: a.altText || '',
      spoiler: !!a.spoiler,
      originalAlt: a.altText || '',
      originalSpoiler: !!a.spoiler,
    }))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function update(id, patch) {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = [];
      for (const d of drafts) {
        const changed = d.altText.trim() !== d.originalAlt.trim() || d.spoiler !== d.originalSpoiler;
        if (!changed) continue;
        const res = await patchAttachmentMeta(message.id, d.id, {
          altText: d.altText.trim() || null,
          spoiler: d.spoiler,
        });
        updated.push(res);
      }
      if (updated.length) {
        onSaved?.(message.id, updated);
        toast?.('Attachment details updated', 'success');
      }
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not update that attachment');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <form className="modal attachment-meta-modal" role="dialog" aria-modal="true" aria-label="Edit attachment details" onSubmit={save}>
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">Edit Attachment Details</h2>
        <p className="modal-subtitle">Add alt text for screen readers or mark an attachment as a spoiler.</p>
        {attachments.map((a, i) => {
          const d = drafts[i] || { id: a.id, altText: '', spoiler: false };
          return (
            <div className="attachment-meta-row" key={a.id || i}>
              <div className="attachment-meta-name">{a.filename || 'attachment'}</div>
              <div className="field">
                <label htmlFor={`att-alt-${a.id || i}`}>ALT TEXT</label>
                <input
                  id={`att-alt-${a.id || i}`}
                  value={d.altText}
                  maxLength={1000}
                  placeholder="Describe this attachment"
                  onChange={(e) => update(d.id, { altText: e.target.value })}
                />
              </div>
              <label className="am-check">
                <input
                  type="checkbox"
                  checked={!!d.spoiler}
                  onChange={(e) => update(d.id, { spoiler: e.target.checked })}
                />
                Mark as spoiler
              </label>
            </div>
          );
        })}
        {error ? <div className="auth-error">{error}</div> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
