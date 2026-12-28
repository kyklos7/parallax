import React, { useEffect, useState } from 'react';
import { fetchMyReports } from '../api.js';
import { Spinner } from '../icons.jsx';

function fmt(ts) {
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '';
  }
}

export default function ReportsSection() {
  const [state, setState] = useState({ loading: true, reports: [], error: '' });

  useEffect(() => {
    let alive = true;
    fetchMyReports()
      .then((list) => alive && setState({ loading: false, reports: Array.isArray(list) ? list : [], error: '' }))
      .catch((err) => alive && setState({ loading: false, reports: [], error: err.message || 'Could not load reports' }));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="settings-section">
      <div className="settings-subhead">My Reports</div>
      <p className="settings-muted">
        Reports you send from message, member and server menus show up here with their review status.
      </p>
      {state.loading ? (
        <Spinner size={22} />
      ) : state.error ? (
        <div className="auth-error">{state.error}</div>
      ) : state.reports.length === 0 ? (
        <div className="gs-empty">You haven't sent any reports.</div>
      ) : (
        <div className="gs-audit-list">
          {state.reports.map((r) => (
            <div className="gs-audit-row" key={r.id}>
              <div className="gs-audit-head">
                <strong>{r.targetType === 'message' ? 'Message' : r.targetType === 'guild' ? 'Server' : 'User'} report</strong>
                <span className={`report-status report-status-${r.status || 'open'}`}>
                  {(r.status || 'open').replace(/^./, (c) => c.toUpperCase())}
                </span>
                <span className="settings-muted">{fmt(r.createdAt)}</span>
              </div>
              <div className="gs-audit-meta">
                Reason: {r.reason || 'other'}
                {r.details ? ` — ${r.details}` : ''}
              </div>
              <div className="settings-muted">Target ID: {r.targetId}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
