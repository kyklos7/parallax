import React from 'react';

const ENTRIES = [
  {
    date: '2026-12-28',
    title: 'Voice messages & smarter chat',
    items: [
      'Record and send voice messages with a live waveform, playback speed and download.',
      'Messages now appear instantly with pending / failed / retry states.',
      '@mention autocomplete for people, roles, @everyone and @here with confirmation.',
      'Composer supports up to 4,000 characters with a live counter.',
      'Link previews with hide/show and multi-image galleries with zoom + download.',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Servers, events & threads',
    items: [
      'Server banners, splashes and icon/banner previews in server settings.',
      'Ownership transfer from Server Settings → Members.',
      'Event RSVP “Not going”, upcoming events list and event inbox notifications.',
      'Global Threads inbox with Joined filter and per-thread notification levels.',
      'Channel hover actions, permission calculator preview and server themes.',
    ],
  },
  {
    date: '2026-12-26',
    title: 'Quality of life',
    items: [
      'Keybinds now work at runtime (mute, deafen, quick switcher, search, camera).',
      'Keyboard navigation in context menus and custom 300 ms tooltips.',
      'High contrast mode, app icon picker and resizable channel sidebar.',
      'Move servers to folders and channels to categories from context menus.',
      'Mobile You Bar and tap-to-react.',
    ],
  },
];

export default function ChangelogPanel() {
  return (
    <div className="settings-section changelog-panel" data-testid="whats-new">
      <div className="settings-subhead">What&apos;s New</div>
      <p className="settings-muted">Recent updates to Parallax. Every feature is free for everyone.</p>
      {ENTRIES.map((entry) => (
        <div className="changelog-entry" key={entry.date}>
          <div className="changelog-head">
            <strong>{entry.title}</strong>
            <span className="changelog-date">{entry.date}</span>
          </div>
          <ul className="changelog-list">
            {entry.items.map((it) => (
              <li key={it}>{it}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
