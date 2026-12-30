/**
 * Shared role styling — one source of truth for how a role's color + style
 * render on every surface (member list, chat author names, profile chips,
 * popovers, role picker, role editor preview).
 *
 * Styles:
 *  - solid:       plain role color text
 *  - gradient:    role color → #eb459e horizontal text gradient
 *  - holographic: animated multi-color gradient clipped to the text
 */

export const GRADIENT_END = '#eb459e';
export const HOLO_COLORS = ['#5865f2', '#eb459e', '#faa81a', '#3ba55c', '#00c8ff'];

export function roleColorHex(color) {
  const n = Number(color);
  if (!n) return null;
  try {
    return `#${n.toString(16).padStart(6, '0')}`;
  } catch {
    return null;
  }
}

export function normalizeRoleStyle(style) {
  return ['solid', 'gradient', 'holographic'].includes(style) ? style : 'solid';
}

/**
 * Inline style + className for a role's text rendering.
 * Returns { className, style } — merge className with existing name classes.
 */
export function roleTextStyle(role) {
  if (!role) return { className: '', style: undefined };
  const style = normalizeRoleStyle(role.style);
  const hex = roleColorHex(role.color) || '#99aab5';
  if (style === 'gradient') {
    return {
      className: 'role-style-gradient',
      style: {
        backgroundImage: `linear-gradient(90deg, ${hex}, ${GRADIENT_END})`,
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
      },
    };
  }
  if (style === 'holographic') {
    return {
      className: 'role-style-holographic',
      style: {
        backgroundImage: `linear-gradient(90deg, ${HOLO_COLORS.join(', ')})`,
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
      },
    };
  }
  return { className: 'role-style-solid', style: { color: hex } };
}

/**
 * Highest role a member has that should style their name: prefer the highest
 * role with a style other than solid or a color (mirrors Discord's "highest
 * colored role"). If no role has a color, the highest role with a style wins.
 */
export function topRoleForMember(memberRoleIds, guildRoles, guildId) {
  const ids = memberRoleIds || [];
  const roles = (guildRoles || []).filter((r) => r && r.id !== guildId && ids.includes(r.id));
  if (!roles.length) return null;
  const sorted = [...roles].sort((a, b) => (b.position || 0) - (a.position || 0));
  return (
    sorted.find((r) => r.color) ||
    sorted.find((r) => normalizeRoleStyle(r.style) !== 'solid') ||
    null
  );
}

/** Role with the highest priority icon (for display beside the name). */
export function topRoleForMemberIcon(memberRoleIds, guildRoles, guildId) {
  const ids = memberRoleIds || [];
  const roles = (guildRoles || []).filter((r) => r && r.id !== guildId && ids.includes(r.id));
  return [...roles].sort((a, b) => (b.position || 0) - (a.position || 0)).find((r) => r.icon) || null;
}