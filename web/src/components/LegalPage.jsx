import React from 'react';
import { ParallaxMark } from '../icons.jsx';

const PAGES = {
  terms: {
    title: 'Terms of Service',
    kicker: 'Parallax · Terms',
    updated: 'Last updated 2026-12-28',
    sections: [
      {
        heading: 'Using Parallax',
        body: [
          'Parallax is a free chat, voice and community platform. Every feature is available to every account — there is nothing to buy, no paywall and no advertising.',
          'You must follow the rules of any server you join and the law where you live. Do not harass, threaten, dox or impersonate other people. Server owners and moderators can remove messages, kick, ban or time out members.',
          'You are responsible for keeping your password and passkeys safe. You can sign out of one device or all devices at any time from User Settings → Devices.',
        ],
      },
      {
        heading: 'Your content',
        body: [
          'You keep ownership of the messages, files and profile details you upload. By posting, you allow Parallax to store and display that content to the people and channels you send it to.',
          'You can delete your messages and attachments, export your data, or disable and delete your account from User Settings → My Account.',
        ],
      },
      {
        heading: 'Availability and changes',
        body: [
          'Parallax is provided as-is while it is under active development. Features may change or be interrupted. We will update these terms here when something material changes.',
        ],
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    kicker: 'Parallax · Privacy',
    updated: 'Last updated 2026-12-28',
    sections: [
      {
        heading: 'What we store',
        body: [
          'Your account basics: username, display name, email, password hash, avatar, banner, bio, pronouns, custom status and preferences.',
          'Your activity: server memberships, roles, channels, messages, reactions, attachments you upload, read state, bookmarks, reminders and scheduled messages you create.',
          'Technical data needed to run the service: active sessions (for the device list), uploads and server audit logs.',
        ],
      },
      {
        heading: 'What we do not do',
        body: [
          'We do not sell your data or show ads. There is no third-party analytics or tracking script in the Parallax web client.',
          'Messages are stored on the Parallax server so they can be delivered to channel members. Voice and video media is sent peer-to-peer when your network allows it.',
        ],
      },
      {
        heading: 'Your choices',
        body: [
          'You can block users, choose who can friend-request you (Privacy & Safety), control profile visibility, and hide your bio from people outside your chosen audience.',
          'You can export your data as JSON from User Settings → My Account, and delete your account there. Deleting anonymizes your account and removes your personal details.',
        ],
      },
    ],
  },
  support: {
    title: 'Support & Feedback',
    kicker: 'Parallax · Support',
    updated: 'Help, bug reports and contact',
    sections: [
      {
        heading: 'Report a problem',
        body: [
          'Use the report action on any message (right-click → Report Message), in a user profile, or from the user menu. Reports go to the Parallax moderation queue with the context attached.',
          'For server-specific issues, contact the owner or a moderator of that server — they control channels, roles and bans.',
        ],
      },
      {
        heading: 'Bugs and feature feedback',
        body: [
          'Open an issue at https://github.com/kyklos7/parallax/issues with what you did, what you expected and what happened. Screenshots or the debug block from User Settings → Advanced → Debug info help a lot.',
        ],
      },
      {
        heading: 'Account access',
        body: [
          'Use “Forgot your password?” on the login page to request a reset token, and “Passkey” or QR sign-in from a signed-in device for alternatives. If email delivery is unavailable, ask a server owner you know to verify your account in person.',
        ],
      },
    ],
  },
};

export default function LegalPage({ page, navigate }) {
  const data = PAGES[page] || PAGES.terms;
  return (
    <div className="public-preview-page legal-page" data-testid={`legal-${page}`}>
      <header className="discover-head">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => navigate('/login')}>
          ← Back to Log In
        </button>
        <div className="discover-brand">
          <ParallaxMark size={28} />
          <span>Parallax</span>
        </div>
        <span className="discover-head-spacer" />
      </header>
      <main className="public-preview-card legal-card">
        <div className="legal-kicker">{data.kicker}</div>
        <h1>{data.title}</h1>
        <div className="legal-updated">{data.updated}</div>
        {data.sections.map((sec) => (
          <section key={sec.heading} className="legal-section">
            <h2>{sec.heading}</h2>
            {sec.body.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </section>
        ))}
        <div className="legal-foot">
          <a href="/terms" onClick={(e) => { e.preventDefault(); navigate('/terms'); }}>Terms</a>
          <a href="/privacy" onClick={(e) => { e.preventDefault(); navigate('/privacy'); }}>Privacy</a>
          <a href="/support" onClick={(e) => { e.preventDefault(); navigate('/support'); }}>Support</a>
        </div>
      </main>
    </div>
  );
}
