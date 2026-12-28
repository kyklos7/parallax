// Profile cosmetics: presets are shared by the settings pickers and the
// renderers (messages, member list, profile popout). The backend stores a
// preset id per field (or null) plus an array of up to 6 profile widgets.

export const DISPLAY_NAME_STYLES = [
  { id: 'classic', label: 'Classic', hint: 'Plain, just like Discord' },
  { id: 'blocks', label: 'Blocks', hint: 'Chunky pixel-block letters' },
  { id: 'mainframe', label: 'Mainframe', hint: 'Terminal green monospace' },
  { id: 'journal', label: 'Journal', hint: 'Handwritten ink notes' },
  { id: 'gummy', label: 'Gummy', hint: 'Soft rounded candy letters' },
  { id: 'prism', label: 'Prism', hint: 'Shifting rainbow gradient' },
];

export const AVATAR_DECORATIONS = [
  { id: '', label: 'None' },
  { id: 'orbit', label: 'Orbit' },
  { id: 'sparkles', label: 'Sparkles' },
  { id: 'blossom', label: 'Blossom' },
  { id: 'ember', label: 'Ember' },
  { id: 'frost', label: 'Frost' },
  { id: 'circuit', label: 'Circuit' },
];

export const NAMEPLATES = [
  { id: '', label: 'None' },
  { id: 'aurora', label: 'Aurora' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'midnight', label: 'Midnight' },
  { id: 'forest', label: 'Forest' },
  { id: 'candy', label: 'Candy' },
  { id: 'ember', label: 'Ember' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'mono', label: 'Mono' },
];

export const PROFILE_EFFECTS = [
  { id: '', label: 'None' },
  { id: 'glow', label: 'Soft Glow' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'shimmer', label: 'Shimmer' },
  { id: 'rainbow', label: 'Rainbow' },
  { id: 'sparkle', label: 'Sparkle' },
];

export const PROFILE_WIDGET_TYPES = [
  { type: 'text', label: 'Text', hint: 'A short note (up to 200 characters)' },
  { type: 'activity', label: 'Activity', hint: 'Your current activity status' },
  { type: 'badges', label: 'Badges', hint: 'Badges shown on your profile' },
  { type: 'connections', label: 'Connections', hint: 'Linked accounts' },
];

export const MAX_PROFILE_WIDGETS = 6;

export function normalizeDisplayNameStyle(v) {
  return DISPLAY_NAME_STYLES.some((s) => s.id === v) ? v : null;
}

export function normalizeDecoration(v) {
  return AVATAR_DECORATIONS.some((s) => s.id === v) ? v : null;
}

export function normalizeNameplate(v) {
  return NAMEPLATES.some((s) => s.id === v) ? v : null;
}

export function normalizeEffect(v) {
  return PROFILE_EFFECTS.some((s) => s.id === v) ? v : null;
}

export function normalizeWidgets(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((w) => w && PROFILE_WIDGET_TYPES.some((t) => t.type === w.type))
    .slice(0, MAX_PROFILE_WIDGETS)
    .map((w) => (w.type === 'text' ? { type: 'text', text: String(w.text || '').slice(0, 200) } : { type: w.type }));
}

// CSS class fragment for a display name: style + nameplate.
export function nameCosmeticClass(user) {
  if (!user) return '';
  const parts = [];
  if (user.displayNameStyle) parts.push('dns', `dns-${user.displayNameStyle}`);
  if (user.nameplate) parts.push('np', `np-${user.nameplate}`);
  return parts.join(' ');
}

export function userAvatarDecoration(user) {
  return (user && user.avatarDecoration) || null;
}
