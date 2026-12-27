export function isDmChannel(channel) {
  return !!channel && (channel.type === 1 || channel.type === 3);
}

export function isGroupDm(channel) {
  return !!channel && channel.type === 3;
}

export function dmOthers(channel, me) {
  const recipients = Array.isArray(channel && channel.recipients) ? channel.recipients : [];
  return recipients.filter((u) => u && u.id !== (me && me.id));
}

export function dmChannelName(channel, me) {
  if (!channel) return 'Direct Message';
  if (channel.type === 3) {
    const name = (channel.name || '').trim();
    if (name) return name;
    const others = dmOthers(channel, me);
    if (others.length === 0) return 'Group DM';
    return others.map((u) => u.displayName || u.username || 'User').join(', ');
  }
  const other = dmOthers(channel, me)[0];
  return other ? other.displayName || other.username || 'Direct Message' : 'Direct Message';
}

export function dmAvatarUser(channel, me) {
  if (channel.type === 3) {
    return { id: channel.id, displayName: dmChannelName(channel, me), avatar: channel.icon || null };
  }
  const other = dmOthers(channel, me)[0];
  return other || { id: channel.id, displayName: 'Direct Message' };
}

export function presenceLabel(status, user) {
  if (user && user.customStatus && (user.customStatus.text || user.customStatus.emoji)) {
    return `${user.customStatus.emoji ? `${user.customStatus.emoji} ` : ''}${user.customStatus.text || ''}`.trim();
  }
  switch (status) {
    case 'online':
      return 'Online';
    case 'idle':
      return 'Idle';
    case 'dnd':
      return 'Do Not Disturb';
    case 'invisible':
    case 'offline':
    default:
      return 'Offline';
  }
}

export function dmUnreadCount(channelId, readStates, unreadLocal) {
  const local = (unreadLocal && unreadLocal[channelId]) || 0;
  const mention = (readStates && readStates[channelId] && readStates[channelId].mentionCount) || 0;
  const badge = Math.max(local, mention);
  return badge > 0 ? badge : 0;
}
