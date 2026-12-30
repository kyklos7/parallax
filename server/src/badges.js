import { db } from './db.js';

/**
 * Earned badges. A badge is granted by checkAndGrant(userId, trigger) on the
 * relevant server action — never by self-assignment. Missing ids in existing
 * user_badges rows are harmless (they just don't render).
 */
export const BADGE_CATALOG = [
  {
    id: 'founder',
    name: 'Founder',
    description: 'Created your first server on Parallax.',
    icon: '🏕️',
    rarity: 'common',
    unlockedBy: 'Create a server',
  },
  {
    id: 'server_owner',
    name: 'Server Owner',
    description: 'Own a server with at least 10 members.',
    icon: '👑',
    rarity: 'rare',
    unlockedBy: 'Own a server with 10+ members',
  },
  {
    id: 'first_words',
    name: 'First Words',
    description: 'Sent your first message.',
    icon: '💬',
    rarity: 'common',
    unlockedBy: 'Send 1 message',
  },
  {
    id: 'century',
    name: 'Century',
    description: 'Sent 100 messages.',
    icon: '💯',
    rarity: 'common',
    unlockedBy: 'Send 100 messages',
  },
  {
    id: 'prolific',
    name: 'Prolific',
    description: 'Sent 1,000 messages.',
    icon: '📚',
    rarity: 'rare',
    unlockedBy: 'Send 1,000 messages',
  },
  {
    id: 'week_one',
    name: 'Week One',
    description: 'Your account is at least 7 days old.',
    icon: '🌱',
    rarity: 'common',
    unlockedBy: 'Account at least 7 days old',
  },
  {
    id: 'veteran',
    name: 'Veteran',
    description: 'Your account is at least 90 days old.',
    icon: '🎖️',
    rarity: 'epic',
    unlockedBy: 'Account at least 90 days old',
  },
  {
    id: 'social',
    name: 'Social',
    description: 'Made 10 friends.',
    icon: '🤝',
    rarity: 'rare',
    unlockedBy: 'Make 10 friends',
  },
  {
    id: 'night_owl',
    name: 'Night Owl',
    description: 'Posted a message between 2am and 5am.',
    icon: '🌙',
    rarity: 'common',
    unlockedBy: 'Post between 2am and 5am',
  },
  {
    id: 'tag_adopter',
    name: 'Tag Adopter',
    description: 'Adopted a server tag on your profile.',
    icon: '🏷️',
    rarity: 'common',
    unlockedBy: 'Adopt a server tag',
  },
  {
    id: 'voice',
    name: 'Voice',
    description: 'Joined a voice channel.',
    icon: '🎙️',
    rarity: 'common',
    unlockedBy: 'Join a voice channel',
  },
];

const BY_ID = new Map(BADGE_CATALOG.map((b) => [b.id, b]));

const DAY_MS = 24 * 60 * 60 * 1000;

function countOne(sql, ...args) {
  const row = db.prepare(sql).get(...args);
  return Number((row && (row.n ?? row.count)) || 0);
}

function userRow(userId) {
  return db.prepare('SELECT id, created_at FROM users WHERE id = ?').get(userId);
}

function guildsWhereUserOwns(userId) {
  return db.prepare('SELECT id FROM guilds WHERE owner_id = ?').all(userId);
}

function computeEligible(userId, trigger) {
  const user = userRow(userId);
  if (!user) return [];
  const ids = new Set();
  const t = trigger || '';

  const owned = guildsWhereUserOwns(userId);

  // Giving a guild is always enough for founder; guild membership growth or
  // owner triggers re-check server_owner.
  if (t === 'guild_create' || owned.length) ids.add('founder');
  for (const g of owned) {
    if (countOne('SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ?', g.id) >= 10) {
      ids.add('server_owner');
      break;
    }
    if (t === 'member_join') {
      const n = countOne('SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ?', g.id);
      if (n >= 10) ids.add('server_owner');
    }
  }

  const msgCount = countOne('SELECT COUNT(*) AS n FROM messages WHERE author_id = ? AND (system = 0 OR system IS NULL)', userId);
  if (msgCount >= 1) ids.add('first_words');
  if (msgCount >= 100) ids.add('century');
  if (msgCount >= 1000) ids.add('prolific');

  const age = Date.now() - Number(user.created_at || 0);
  if (age >= 7 * DAY_MS) ids.add('week_one');
  if (age >= 90 * DAY_MS) ids.add('veteran');

  if (countOne('SELECT COUNT(*) AS n FROM friends WHERE user_id = ?', userId) >= 10) ids.add('social');

  if (t === 'voice_join') ids.add('voice');
  if (t === 'tag_adopt') {
    const adopted = countOne('SELECT COUNT(*) AS n FROM guild_members WHERE user_id = ? AND tag_adopted = 1', userId);
    if (adopted) ids.add('tag_adopter');
  }
  if (t === 'message_create') {
    const hour = new Date().getHours();
    if (hour >= 2 && hour < 5) ids.add('night_owl');
  }
  return [...ids].filter((id) => BY_ID.has(id));
}

function grant(userId, badgeIds, trigger) {
  if (!badgeIds.length) return [];
  const now = Date.now();
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO user_badges (user_id, badge_id, granted_at) VALUES (?, ?, ?)'
  );
  const fresh = [];
  const tx = db.transaction(() => {
    for (const id of badgeIds) {
      const existing = db
        .prepare('SELECT 1 AS ok FROM user_badges WHERE user_id = ? AND badge_id = ?')
        .get(userId, id);
      if (existing) continue;
      const res = stmt.run(userId, id, now);
      if (res.changes > 0) fresh.push({ ...BY_ID.get(id), id, grantedAt: now, trigger });
    }
  });
  tx();
  return fresh;
}

/**
 * Evaluate every criterion relevant to the trigger and insert any newly earned
 * rows. Idempotent. Returns the newly granted badge objects.
 */
export function checkAndGrant(userId, trigger) {
  if (!userId) return [];
  try {
    const eligible = computeEligible(userId, trigger);
    return grant(userId, eligible, trigger);
  } catch {
    return [];
  }
}

export function badgeCatalog() {
  return BADGE_CATALOG;
}

export function badgeById(id) {
  return BY_ID.get(id) || null;
}
