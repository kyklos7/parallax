import React, { useEffect, useMemo, useRef, useState } from 'react';
import Avatar, { colorFor, textColorFor } from '../Avatar.jsx';
import { ParallaxMark, PlusIcon } from '../icons.jsx';
import ContextMenu from './ContextMenu.jsx';
import { mediaUrl } from '../api.js';
import { useLongPress } from '../lib/touch.js';
import { storageGet, storageSetJson } from '../lib/storage.js';
import {
  addGuildToFolder,
  buildRailItems,
  createFolder,
  deleteFolder,
  folderOfGuild,
  moveGuildInOrder,
  placeGuildAtEnd,
  recolorFolder,
  renameFolder,
} from '../lib/rail.js';

function GuildTile({ guild, active, badges, onSelect, onGuildContextMenu, drag, setDrag, dnd, setOver, over, small = false }) {
  const lp = useLongPress(
    ({ clientX, clientY }) =>
      onGuildContextMenu &&
      onGuildContextMenu(guild, {
        clientX,
        clientY,
        preventDefault() {},
        stopPropagation() {},
      }),
    () => onSelect(guild.id)
  );
  const bg = colorFor(guild.id);
  const unread = !!(badges && badges.unread);
  const mentions = (badges && badges.mentions) || 0;
  const isOver = over && over.kind === 'guild' && over.id === guild.id;
  const cls = `rail-guild ${active ? 'active' : ''} ${small ? 'rail-mini-guild' : ''} ${
    isOver ? `drop-${over.pos}` : ''
  }`;
  return (
    <button
      type="button"
      className={cls}
      style={guild.icon ? undefined : { background: bg, color: textColorFor(bg) }}
      title={guild.name}
      aria-label={`${guild.name}${mentions ? `, ${mentions} mentions` : unread ? ', unread' : ''}`}
      draggable={!small}
      onDragStart={(e) => {
        if (small) return;
        setDrag(guild.id);
        try {
          e.dataTransfer.setData('text/plain', guild.id);
          e.dataTransfer.effectAllowed = 'move';
        } catch {
          /* ignore */
        }
      }}
      onDragEnd={() => {
        setDrag(null);
        setOver(null);
      }}
      onDragOver={(e) => {
        if (small || !drag || drag === guild.id) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const y = e.clientY - rect.top;
        const pos = y < rect.height * 0.3 ? 'before' : y > rect.height * 0.7 ? 'after' : 'into';
        setOver({ kind: 'guild', id: guild.id, pos });
      }}
      onDrop={(e) => {
        if (small || !drag || drag === guild.id) return;
        e.preventDefault();
        e.stopPropagation();
        dnd.dropOnGuild(drag, guild.id, over && over.kind === 'guild' && over.id === guild.id ? over.pos : 'before');
        setDrag(null);
        setOver(null);
      }}
      onContextMenu={(e) => onGuildContextMenu && onGuildContextMenu(guild, e)}
      onClick={() => onSelect(guild.id)}
      {...lp}
    >
      {guild.icon ? <img src={mediaUrl(guild.icon)} alt="" draggable="false" /> : (guild.name || '?').slice(0, 2).toUpperCase()}
      {mentions ? <span className="rail-mention">{mentions > 99 ? '99+' : mentions}</span> : null}
      {!mentions && unread ? <span className="rail-unread-dot" aria-hidden="true" /> : null}
    </button>
  );
}

export default function ServerRail({
  guilds,
  activeGuildId,
  onSelect,
  onAdd,
  onGuildContextMenu,
  onRailContextMenu,
  unreadByGuild,
  prefs,
  onChangePrefs,
  user,
}) {
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const [menu, setMenu] = useState(null);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      const raw = storageGet('rail_collapsed');
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  });
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;

  const items = useMemo(() => buildRailItems(prefs, guilds), [prefs, guilds]);

  function toggleCollapsed(folderId) {
    setCollapsed((prev) => {
      const next = prev.includes(folderId) ? prev.filter((x) => x !== folderId) : [...prev, folderId];
      storageSetJson('rail_collapsed', next);
      return next;
    });
  }

  const dnd = {
    dropOnGuild(dragId, targetId, pos) {
      if (!dragId || dragId === targetId) return;
      const targetFolder = folderOfGuild(prefs, targetId);
      if (pos === 'into') {
        if (targetFolder) onChangePrefs(addGuildToFolder(prefs, dragId, targetFolder.id));
        else onChangePrefs(createFolder(prefs, { name: 'New Folder', guildIds: [targetId, dragId] }));
        return;
      }
      onChangePrefs(moveGuildInOrder(prefs, dragId, targetId, pos));
    },
    dropOnFolder(dragId, folderId) {
      if (!dragId) return;
      onChangePrefs(addGuildToFolder(prefs, dragId, folderId));
    },
  };

  function openFolderMenu(folder, e) {
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      header: folder.name,
      items: [
        {
          label: collapsed.includes(folder.id) ? 'Expand Folder' : 'Collapse Folder',
          onClick: () => toggleCollapsed(folder.id),
        },
        {
          label: 'Rename Folder',
          onClick: () => {
            const next = window.prompt('Folder name', folder.name);
            if (next && next.trim()) onChangePrefs(renameFolder(prefs, folder.id, next.trim().slice(0, 40)));
          },
        },
        {
          label: 'Folder Color',
          hint: folder.color,
          onClick: () => {
            const next = window.prompt('Folder color (hex, e.g. #5865f2)', folder.color);
            if (next && /^#[0-9a-fA-F]{6}$/.test(next.trim())) onChangePrefs(recolorFolder(prefs, folder.id, next.trim()));
            else if (next) window.alert('Enter a hex color like #5865f2');
          },
        },
        { divider: true },
        {
          label: 'Ungroup Folder',
          danger: true,
          onClick: () => onChangePrefs(deleteFolder(prefs, folder.id)),
        },
      ],
    });
  }

  return (
    <nav
      className="server-rail"
      aria-label="Servers"
      onContextMenu={(e) => {
        if (e.target && e.target.closest && e.target.closest('button')) return;
        if (!onRailContextMenu) return;
        onRailContextMenu(e);
      }}
    >
      <button
        className={`rail-home ${activeGuildId ? '' : 'active'}`}
        aria-label="Direct Messages"
        onClick={() => onSelect(null)}
      >
        <ParallaxMark size={28} mono />
      </button>
      <div className="rail-divider" />
      {items.map((it) => {
        if (it.kind === 'guild') {
          return (
            <div className="rail-item" key={it.id}>
              <span
                className={`rail-pill ${it.id === activeGuildId ? 'active' : ''} ${
                  it.id !== activeGuildId && unreadByGuild && unreadByGuild[it.id] && unreadByGuild[it.id].unread
                    ? 'unread'
                    : ''
                }`}
              />
              <GuildTile
                guild={it.guild}
                active={it.id === activeGuildId}
                badges={unreadByGuild && unreadByGuild[it.id]}
                onSelect={onSelect}
                onGuildContextMenu={(g, e) => onGuildContextMenu && onGuildContextMenu(g, e)}
                drag={drag}
                setDrag={setDrag}
                dnd={dnd}
                setOver={setOver}
                over={over}
              />
            </div>
          );
        }
        const folder = it.folder;
        const isCollapsed = collapsed.includes(folder.id);
        const fg = it.guilds;
        const folderUnread = fg.some((g) => {
          const b = unreadByGuild && unreadByGuild[g.id];
          return b && (b.unread || b.mentions);
        });
        const folderMentions = fg.reduce((n, g) => n + ((unreadByGuild && unreadByGuild[g.id] && unreadByGuild[g.id].mentions) || 0), 0);
        return (
          <div className="rail-item rail-folder-item" key={`folder-${folder.id}`}>
            <span className={`rail-pill ${isCollapsed && folderUnread ? 'unread' : ''}`} />
            {isCollapsed ? (
              <button
                type="button"
                className={`rail-folder-tile ${unreadByGuild && fg.some((g) => g.id === activeGuildId) ? 'active' : ''} ${
                  over && over.kind === 'folder' && over.id === folder.id ? 'drop-into' : ''
                }`}
                style={{ background: folder.color, color: textColorFor(folder.color) }}
                title={`${folder.name} — ${fg.length} server${fg.length === 1 ? '' : 's'}`}
                aria-label={`${folder.name} folder, ${fg.length} servers, collapsed`}
                aria-expanded="false"
                draggable={false}
                onClick={() => toggleCollapsed(folder.id)}
                onContextMenu={(e) => openFolderMenu(folder, e)}
                onDragOver={(e) => {
                  if (!drag) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setOver({ kind: 'folder', id: folder.id });
                }}
                onDragLeave={() => setOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  dnd.dropOnFolder(drag, folder.id);
                  setDrag(null);
                  setOver(null);
                }}
              >
                <span className="rail-folder-count">{(folder.name || 'F').slice(0, 1).toUpperCase()}</span>
                <span className="rail-folder-tile-count">{fg.length}</span>
                {folderMentions ? <span className="rail-mention">{folderMentions > 99 ? '99+' : folderMentions}</span> : null}
              </button>
            ) : (
              <div
                className={`rail-folder ${over && over.kind === 'folder' && over.id === folder.id ? 'drop-into' : ''}`}
                title={folder.name}
                aria-label={`${folder.name} folder`}
                onContextMenu={(e) => openFolderMenu(folder, e)}
                onDragOver={(e) => {
                  if (!drag) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setOver({ kind: 'folder', id: folder.id });
                }}
                onDragLeave={() => setOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  dnd.dropOnFolder(drag, folder.id);
                  setDrag(null);
                  setOver(null);
                }}
              >
                <div className="rail-folder-grid">
                  {fg.slice(0, 4).map((g) => (
                    <GuildTile
                      key={g.id}
                      guild={g}
                      small
                      active={g.id === activeGuildId}
                      badges={null}
                      onSelect={onSelect}
                      onGuildContextMenu={(gg, e) => {
                        e.stopPropagation();
                        onGuildContextMenu && onGuildContextMenu(gg, e);
                      }}
                      drag={drag}
                      setDrag={setDrag}
                      dnd={dnd}
                      setOver={setOver}
                      over={over}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="rail-folder-toggle"
                  aria-label={`Collapse ${folder.name}`}
                  title={`Collapse ${folder.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCollapsed(folder.id);
                  }}
                >
                  {folder.name}
                </button>
                {folderMentions ? <span className="rail-mention">{folderMentions > 99 ? '99+' : folderMentions}</span> : null}
              </div>
            )}
          </div>
        );
      })}
      <div
        className={`rail-item rail-drop-end ${over && over.kind === 'end' ? 'is-over' : ''}`}
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault();
          setOver({ kind: 'end' });
        }}
        onDrop={(e) => {
          if (!drag) return;
          e.preventDefault();
          onChangePrefs(placeGuildAtEnd(prefs, drag));
          setDrag(null);
          setOver(null);
        }}
      >
        <button className="rail-add" aria-label="Add a server" title="Add a server" onClick={onAdd}>
          <PlusIcon size={24} />
        </button>
      </div>
      {menu ? (
        <ContextMenu x={menu.x} y={menu.y} header={menu.header} items={menu.items} onClose={() => setMenu(null)} />
      ) : null}
    </nav>
  );
}
