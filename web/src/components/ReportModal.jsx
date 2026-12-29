import React, { useEffect, useState } from 'react';
import { createReport } from '../api.js';
import { CloseIcon } from '../icons.jsx';

const REASONS = {
  user: [
    ['harassment', 'Harassment or bullying'],
    ['spam', 'Spam or scam'],
    ['impersonation', 'Impersonation'],
    ['inappropriate', 'Inappropriate content'],
    ['other', 'Something else'],
  ],
  message: [
    ['spam', 'Spam'],
    ['harassment', 'Harassment or hate'],
    ['inappropriate', 'Inappropriate content'],
    ['self_harm', 'Self-harm or danger'],
    ['scam', 'Scam or fraud'],
    ['other', 'Something else'],
  ],
  guild: [
    ['community', 'Rule-breaking community'],
    ['inappropriate', 'Inappropriate content'],
    ['scam', 'Scam or fraud'],
    ['impersonation', 'Impersonation'],
    ['other', 'Something else'],
  ],
};

export default function ReportModal({ targetType, targetId, targetLabel, guildId, onClose, toast }) {
  const [reason, setReason] = useState(REASONS[targetType]?.[0]?.[0] || 'other');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await createReport({ targetType, targetId, reason, details: details.trim() || undefined, guildId: guildId || undefined });
      toast?.('Report sent — thanks for flagging that.', 'success');
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not send that report');
    } finally {
      setBusy(false);
    }
  }

  const title = targetType === 'message' ? 'Report message' : targetType === 'guild' ? 'Report server' : 'Report user';
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <form className="modal report-modal" role="dialog" aria-modal="true" aria-label={title} onSubmit={submit}>
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
        <h2 className="modal-title">{title}</h2>
        <p className="modal-subtitle">
          {targetLabel ? `About: ${targetLabel}. ` : ''}Reports go to the Parallax review queue. You can see your reports in Settings →
          My Reports.
        </p>
        <div className="field">
          <label htmlFor="report-reason">REASON</label>
          <select id="report-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
            {(REASONS[targetType] || REASONS.user).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="report-details">DETAILS (OPTIONAL)</label>
          <textarea
            id="report-details"
            rows={4}
            maxLength={1000}
            value={details}
            placeholder="What should we know?"
            onChange={(e) => setDetails(e.target.value)}
          />
        </div>
        {error ? <div className="auth-error">{error}</div> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Sending…' : 'Send Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
