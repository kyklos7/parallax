import { createGuildChannel, fetchGuild } from '../api.js';

/**
 * Built-in starter layouts offered in the Create-server modal and the public
 * /templates gallery. User-created server templates keep using the
 * Server Settings → Templates snapshot flow.
 */
export const STARTER_TEMPLATES = [
  {
    id: 'gaming',
    name: 'Gaming',
    emoji: '🎮',
    tagline: 'A squad hub with a voice room for game nights',
    description: 'General chat, gaming voice rooms and a clips channel.',
    channels: [
      { name: 'general', type: 0 },
      { name: 'gaming-voice', type: 2 },
      { name: 'clips', type: 0 },
    ],
  },
  {
    id: 'friends',
    name: 'Friends',
    emoji: '💖',
    tagline: 'A cozy hangout for you and your friends',
    description: 'General chat, two voice rooms and a clips channel — ready for game nights.',
    channels: [
      { name: 'general', type: 0 },
      { name: 'voice-lounge', type: 2 },
      { name: 'gaming-voice', type: 2 },
      { name: 'clips', type: 0 },
    ],
  },
  {
    id: 'club',
    name: 'Club',
    emoji: '🎨',
    tagline: 'For hobby clubs, teams and events',
    description: 'Announcements, an events channel, a voice room and a stage for talks.',
    channels: [
      { name: 'general', type: 0 },
      { name: 'announcements', type: 5 },
      { name: 'events', type: 0 },
      { name: 'club-voice', type: 2 },
      { name: 'stage', type: 13 },
    ],
  },
  {
    id: 'study',
    name: 'Study Group',
    emoji: '📚',
    tagline: 'Focused rooms for studying together',
    description: 'General chat, a study-voice room and a resources channel.',
    channels: [
      { name: 'general', type: 0 },
      { name: 'study-voice', type: 2 },
      { name: 'resources', type: 0 },
    ],
  },
  {
    id: 'school',
    name: 'School Club',
    emoji: '🏫',
    tagline: 'A home for a club or student org',
    description: 'Announcements, general chat and a club voice room.',
    channels: [
      { name: 'general', type: 0 },
      { name: 'announcements', type: 5 },
      { name: 'club-voice', type: 2 },
    ],
  },
  {
    id: 'community',
    name: 'Community',
    emoji: '🌐',
    tagline: 'A public hub with rules and support',
    description: 'Rules, help, announcements, a town square voice room and a community stage.',
    channels: [
      { name: 'general', type: 0 },
      { name: 'announcements', type: 5 },
      { name: 'rules', type: 0 },
      { name: 'help', type: 0 },
      { name: 'town-square', type: 2 },
      { name: 'community-stage', type: 13 },
    ],
  },
  {
    id: 'club',
    name: 'Club',
    emoji: '🎨',
    tagline: 'For hobby clubs, teams and events',
    description: 'Announcements, an events channel, a voice room and a stage for talks.',
    channels: [
      { name: 'general', type: 0 },
      { name: 'announcements', type: 5 },
      { name: 'events', type: 0 },
      { name: 'club-voice', type: 2 },
      { name: 'stage', type: 13 },
    ],
  },
  {
    id: 'community',
    name: 'Community',
    emoji: '🌐',
    tagline: 'A public hub with rules and support',
    description: 'Rules, help, announcements, a town square voice room and a community stage.',
    channels: [
      { name: 'general', type: 0 },
      { name: 'announcements', type: 5 },
      { name: 'rules', type: 0 },
      { name: 'help', type: 0 },
      { name: 'town-square', type: 2 },
      { name: 'community-stage', type: 13 },
    ],
  },
];

export function starterTemplate(id) {
  return STARTER_TEMPLATES.find((t) => t.id === id) || null;
}

/** Creates the extra channels for a starter template on a freshly created guild. */
export async function applyStarterTemplate(guild, templateId) {
  const tpl = starterTemplate(templateId);
  if (!tpl || !guild || !guild.id) return guild;
  const existing = new Set((guild.channels || []).map((c) => c.name));
  for (const ch of tpl.channels) {
    if (ch.name === 'general' || existing.has(ch.name)) continue;
    try {
      await createGuildChannel(guild.id, { name: ch.name, type: ch.type });
    } catch {
      /* keep going — the server exists even if one template channel failed */
    }
  }
  try {
    return await fetchGuild(guild.id);
  } catch {
    return guild;
  }
}
