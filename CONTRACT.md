# Parallax API + Gateway Contract

Status: **phase 1** (M0 endpoints remain backward-compatible).
Base URL: `https://parallax-api.kyklos.dev` · Gateway: `wss://parallax-api.kyklos.dev/ws?token=<JWT>`
CORS allows `https://parallax.kyklos.dev` and `http://localhost:*` / `http://127.0.0.1:*`.
All REST bodies are JSON unless noted (`multipart/form-data` for uploads). Auth header: `Authorization: Bearer <JWT>`.
Errors: `{ "error": "<message>" }` with `400` bad input, `401` unauthenticated, `403` missing permission/access, `404` unknown resource, `409` conflict, `410` expired invite, `413` too large, `429` rate limited.

IDs are decimal snowflakes encoded as **strings**. Timestamps are epoch **milliseconds** (numbers). `null` means absent. Presence values: `online | idle | dnd | offline | invisible`.

## Shared objects

### User
```json
{
  "id": "123456789012345678",
  "username": "alice",
  "displayName": "Alice",
  "avatar": "/uploads/abc.png",          // URL or null
  "banner": "/uploads/def.png",          // URL or null
  "accentColor": "#5865F2",              // hex string or null
  "bio": "about me",                     // string (may be "")
  "pronouns": "she/her",                 // string (may be "")
  "customStatus": { "text": "shipping", "emoji": "🚀", "expiresAt": 1735689600000 },
  "presence": "online",                  // online|idle|dnd|offline|invisible
  "createdAt": 1700000000000,
  "bot": false
}
```
`customStatus` is `null` when unset. `avatar`/`banner` are served by `GET /uploads/<file>`. *(M0 fields kept: `id, username, displayName, avatar, createdAt, bot`.)*

### Channel
```json
{
  "id": "222",
  "guildId": "111",            // null for DM / GROUP_DM
  "name": "general",
  "icon": null,               // GROUP_DM icon URL (/uploads/<file>) or null
  "type": 0,
  "position": 0,
  "parentId": null,            // category channel id, or null
  "topic": "",
  "nsfw": false,
  "status": null,              // voice/stage channel status text or null
  "createdAt": 1700000000000,
  "recipients": null,          // DM/GROUP_DM only: [User]
  "ownerId": null,             // GROUP_DM only
  "threadMetadata": null       // threads only: { "archived": false }
}
```
Channel `type`:
`0` text · `2` voice · `4` category · `5` announcement · `13` stage · `15` forum · `16` media · `1` DM · `3` GROUP_DM · `11` public thread · `12` private thread.
*(M0 channels omit the new keys or return them null; existing consumers only read id/guildId/name/type/position/topic.)*

### Role
```json
{
  "id": "111",                 // @everyone role id == guild id
  "guildId": "111",
  "name": "@everyone",
  "icon": null,                     // uploaded image URL or emoji string
  "permissions": "1071698660929",  // decimal string bitfield
  "color": 0,                      // int 0xRRGGBB
  "hoist": false,
  "mentionable": false,
  "position": 0,
  "managed": false,
  "createdAt": 1700000000000
}
```

### Guild (summary)
```json
{ "id": "111", "name": "Server", "icon": null, "banner": null, "splash": null, "description": "", "ownerId": "u1",
  "createdAt": 1700000000000, "channels": [Channel] }
```
### Guild (detail, returned by `GET /api/guilds/:id` and `READY.guilds[]`)
```json
{ ...Guild, "roles": [Role], "members": [GuildMember], "memberCount": 2 }
```
### GuildMember
```json
{ "user": User, "nickname": null, "roles": ["roleId"], "joinedAt": 1700000000000,
  "timeoutUntil": null, "status": "offline" }
```
`status` is the live WS presence (included for convenience).
### Member (REST member endpoints)
Same shape as GuildMember: `{ user, nickname, roles, joinedAt, timeoutUntil, status }`.

### Attachment
```json
{ "id": "333", "filename": "cat.png", "size": 12345, "contentType": "image/png",
  "url": "/uploads/333-abc.png", "width": 800, "height": 600, "createdAt": 1700000000000 }
```
### Message
```json
{
  "id": "444",
  "channelId": "222",
  "guildId": "111",            // null in DMs
  "author": User,
  "content": "hello",
  "type": 0,                          // 0 user message, 1 system message
  "system": null,                     // { kind, ... } for type 1
  "voiceMessage": null,               // { durationMs, waveform } or null
  "createdAt": 1700000000000,
  "editedAt": null,
  "replyTo": { "id": "400", "channelId": "222", "author": User, "content": "hi" },
  "referencedMessage": null,   // M0 alias, same shape as replyTo
  "attachments": [Attachment],
  "embeds": [],
  "components": [],                    // bot/interaction components (rows of buttons/selects)
  "reactions": [ { "emoji": "👍", "count": 2, "me": true, "users": ["u1","u2"] } ],
  "mentions": [User],
  "pinned": false,
  "nonce": "client-123"        // only echoed on the sender's REST response and MESSAGE_CREATE when supplied
}
```
### Invite
```json
{ "code": "abcd1234", "guildId": "111", "channelId": "222", "inviterId": "u1",
  "createdAt": 1700000000000, "uses": 0, "temporary": false, "maxUses": 0, "expiresAt": null,
  "guild": { "id": "111", "name": "Server", "icon": null },
  "channel": { "id": "222", "name": "general", "type": 0 },
  "inviter": User }
```
### Overwrite
```json
{ "channelId": "222", "targetId": "111", "type": "role", "allow": "1024", "deny": "2048" }
```
`type` is `"role"` or `"member"`; `allow`/`deny` decimal strings.
### VoiceState
```json
{ "userId": "u1", "guildId": "111", "channelId": "222", "selfMute": false,
  "selfDeaf": false, "serverMute": false, "serverDeaf": false, "suppress": false,
  "video": false, "streaming": false }
```
`serverMute`/`serverDeaf` are moderator-controlled only (own `VOICE_STATE_UPDATE` can never clear them). `suppress: true` = stage audience; `false` = stage speaker.
`channelId` null means not in voice.
### ReadState
```json
{ "channelId": "222", "lastMessageId": "444", "lastReadAt": 1700000000000, "mentionCount": 0 }
```
### AuditLogEntry
```json
{ "id": "555", "guildId": "111", "actorId": "u1", "actionType": "CHANNEL_CREATE",
  "targetId": "222", "targetType": "channel", "changes": {}, "reason": null, "createdAt": 1700000000000 }
```

## Permission bitfield (Discord-style)
Client sends/receives `permissions` as a **decimal string**. DB stores integer.

| Bit | Name | Bit | Name |
|---|---|---|---|
| 0 | CREATE_INSTANT_INVITE | 20 | CONNECT |
| 1 | KICK_MEMBERS | 21 | SPEAK |
| 2 | BAN_MEMBERS | 22 | MUTE_MEMBERS |
| 3 | ADMINISTRATOR | 23 | DEAFEN_MEMBERS |
| 4 | MANAGE_CHANNELS | 24 | MOVE_MEMBERS |
| 5 | MANAGE_GUILD | 25 | USE_VAD |
| 6 | ADD_REACTIONS | 26 | CHANGE_NICKNAME |
| 7 | VIEW_AUDIT_LOG | 27 | MANAGE_NICKNAMES |
| 8 | PRIORITY_SPEAKER | 28 | MANAGE_ROLES |
| 9 | STREAM | 29 | MANAGE_WEBHOOKS |
| 10 | VIEW_CHANNEL | 30 | MANAGE_EMOJIS_AND_STICKERS |
| 11 | SEND_MESSAGES | 31 | USE_APPLICATION_COMMANDS |
| 12 | SEND_TTS_MESSAGES | 32 | REQUEST_TO_SPEAK |
| 13 | MANAGE_MESSAGES | 33 | MANAGE_EVENTS |
| 14 | EMBED_LINKS | 34 | MANAGE_THREADS |
| 15 | ATTACH_FILES | 35 | CREATE_PUBLIC_THREADS |
| 16 | READ_MESSAGE_HISTORY | 36 | CREATE_PRIVATE_THREADS |
| 17 | MENTION_EVERYONE | 37 | USE_EXTERNAL_STICKERS |
| 18 | USE_EXTERNAL_EMOJIS | 38 | SEND_MESSAGES_IN_THREADS |
| 19 | VIEW_GUILD_INSIGHTS | 39 | USE_EMBEDDED_ACTIVITIES |
| | | 40 | MODERATE_MEMBERS |

Computation: `base = @everyone.permissions | union(member role permissions)`; `ADMINISTRATOR` (bit 3) short-circuits to all bits. Then apply channel overwrites in order `@everyone role overwrite` → `all member role overwrites` (allow/deny unioned) → `member overwrite`: `perms = (perms & ~deny) | allow`. Guild owner and administrators always pass. `@everyone` default permissions: bits 0,6,9,10,11,14,15,16,18,20,21,25,26,31,38.

403 semantics: not a member / can't view channel / lacking specific permission → `403 {"error":"Missing Access"}` or `"Missing Permissions"`. Unknown id → `404 {"error":"Unknown ..."}`.

---

## REST — M0 (existing, unchanged)

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/api/health` | — | `{status:"ok",service:"parallax",version,time,uptime,db,users,guilds,messages}` |
| GET | `/` | — | service info |
| POST | `/api/auth/register` | `{username,email,password,displayName?}` | `201 {token,user}` |
| POST | `/api/auth/login` | `{login,password}` (email or username; `email`/`username` also accepted) | `{token,user}` |
| GET | `/api/users/@me` | — | `User` |
| GET | `/api/users/:id` | — | `User` |
| GET | `/api/guilds` | — | `[Guild]` |
| POST | `/api/guilds` | `{name,icon?}` | `201 GuildDetail` (creates `#general`) |
| GET | `/api/guilds/:id` | — | `GuildDetail` |
| GET | `/api/guilds/:id/channels` | — | `[Channel]` |
| POST | `/api/guilds/:id/channels` | `{name,type?,topic?}` | `201 Channel` |
| POST | `/api/guilds/:id/invites` | `{channelId?,maxUses?,expiresAt?}` | `201 Invite` |
| GET | `/api/invites/:code` | — | `Invite` |
| POST | `/api/invites/:code` | — | `GuildDetail` (joins if not member) |
| GET | `/api/channels/:id/messages` | `?limit=50&before=<msgId>` | `[Message]` newest-first |
| POST | `/api/channels/:id/messages` | `{content,nonce?}` | `201 Message` |
| PATCH | `/api/messages/:id` | `{content}` | `Message` (author only) |
| DELETE | `/api/messages/:id` | — | `204` (author or MANAGE_MESSAGES/owner) |

## REST — Phase 1 (new)

### Profile / presence
| Method | Path | Body | Response / notes |
|---|---|---|---|
| PATCH | `/api/users/@me` | `{displayName?,bio?,pronouns?,accentColor?,customStatus?:{text,emoji?,expiresAt?}\|null,presence?}` | `User`. `presence` ∈ online/idle/dnd/invisible. Broadcasts `PRESENCE_UPDATE` (guilds + friends). |
| PUT | `/api/users/@me/avatar` | multipart field `file` (image ≤8 MB) | `User`; sets `avatar`. |
| DELETE | `/api/users/@me/avatar` | — | `User` (`avatar:null`). |
| PUT | `/api/users/@me/banner` | multipart field `file` (image ≤8 MB) | `User`; sets `banner`. |
| DELETE | `/api/users/@me/banner` | — | `User` (`banner:null`). |

Allowed image types: png/jpeg/webp/gif. Uploads are stored in `UPLOAD_DIR`; URLs are `/uploads/<file>`.

### Friends & blocks
| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/friends` | — | `{friends:[{user:User,since,status}], incoming:[FriendRequest], outgoing:[FriendRequest]}` |
| POST | `/api/friends/requests` | `{username}` or `{userId}` | `201 FriendRequest {id,from:User,to:User,status:"pending",createdAt}` |
| POST | `/api/friends/requests/:id/accept` | — | `{user:User,since}` (emits `FRIEND_ADD` to both) |
| POST | `/api/friends/requests/:id/decline` | — | `204` (emits `FRIEND_REQUEST_REMOVE`) |
| DELETE | `/api/friends/:userId` | — | `204` (emits `FRIEND_REMOVE` to both) |
| GET | `/api/blocks` | — | `[{user:User,createdAt}]` |
| PUT | `/api/blocks/:userId` | — | `204` (removes friendship/pending requests; emits `BLOCK_ADD` to self) |
| DELETE | `/api/blocks/:userId` | — | `204` (emits `BLOCK_REMOVE`) |

Rules: cannot friend yourself; duplicate pending request → accept existing/409; inverse pending request → accept automatically; blocked users cannot send requests/DMs (403); accept/decline only by the recipient.

### DMs & group DMs
| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/dms` | — | `[Channel]` (type 1/3, `recipients` populated, ordered by last activity) |
| POST | `/api/dms` | `{recipientId}` | `Channel` (existing or created; emits `DM_CHANNEL_CREATE` to both) |
| POST | `/api/group-dms` | `{recipientIds:[...],name?}` | `201 Channel` type 3 (emits `DM_CHANNEL_CREATE`) |
| PATCH | `/api/channels/:id` | `{name?}` (group owner only) | `Channel` |
| DELETE | `/api/channels/:id` | — | `204` (group owner/leave DM) |

DM channels support the messages, reactions, pins, read-state, typing and upload endpoints. Access: only recipients (else 403/404). Broadcasting uses per-user fan-out instead of guild broadcast.

### DM / group-DM voice calls
`VOICE_JOIN {guildId:null, channelId}` now accepts **1:1 DM (type 1) and GROUP_DM (type 3) channels** for channel participants only (`isDmMember`; blocked pending message requests are rejected). No guild permissions apply; `guildId` is ignored/null for these channels. Server behavior is identical to guild voice: `VOICE_STATE_LIST` to the joiner, `VOICE_STATE_UPDATE` broadcast **only to channel participants** (with `guildId:null`), `VOICE_SIGNAL` relayed only between users in the same DM channel, `VOICE_LEAVE`/disconnect clears state and broadcasts `channelId:null`. `READY.voiceStates` includes DM voice states visible to the user. `POST /api/channels/:id/read` etc unaffected. WS message flood hygiene: >400 client messages / 10s per socket → `ERROR {code:4029}` and dropped.

### Group DM icon & message requests
- **Group DM icon**: `PATCH /api/channels/:id {name?, icon?}` for type 3 — owner only (`403 Only the group owner...` for other participants, `400 DM channels cannot be edited` for type 1). `icon` must be an uploaded image URL matching `/uploads/<file>.(png|jpg|jpeg|gif|webp)` (upload first via `POST /api/uploads`) or `null` to clear; anything else → `400`. `POST /api/group-dms` also accepts `icon`. `Channel.icon` is returned everywhere (`/api/dms`, `READY.dms`, `DM_CHANNEL_CREATE`, `CHANNEL_UPDATE`); updates broadcast `CHANNEL_UPDATE` to participants.
- **Message requests**: every non-friend 1:1 DM creates a `dm_requests` row (`pending`, from creator → recipient). Endpoints: `GET /api/message-requests` → `{incoming:[{id,channelId,from,to,status,createdAt,channel}], outgoing:[...]}`; `POST /api/message-requests/:id/accept` (recipient) → `200 Channel` (status accepted, emits `DM_CHANNEL_CREATE` to recipient); `POST /api/message-requests/:id/ignore` (recipient) → `204` (status ignored); sender/other → `403`. A recipient replying (or accepting) auto-accepts.
  **Enforcement flag**: set env `MESSAGE_REQUESTS_ENFORCE=1` to hide pending/ignored request channels from the recipient (`/api/dms`, `READY.dms`, `GET/POST /api/channels/:id/messages`, search → `403 Missing Access` / omitted) while senders still see their own DM and messages. Default is **off** (tracking + endpoints active, messages readable) to remain backward-compatible with existing DM clients/tests.

### Guild members
| Method | Path | Body | Response / perm |
|---|---|---|---|
| GET | `/api/guilds/:id/members` | `?limit=100&after=<userId>` | `[Member]` |
| PATCH | `/api/guilds/:id/members/:userId` | `{nickname?,roles?,[roleIds],timeoutUntil?}` | `Member`. Nickname: self needs CHANGE_NICKNAME, others MANAGE_NICKNAMES; roles need MANAGE_ROLES; timeout needs MODERATE_MEMBERS. Emits `GUILD_MEMBER_UPDATE`. |
| PUT | `/api/guilds/:id/members/:userId/roles/:roleId` | — | `Member` (assign role; MANAGE_ROLES; emits `GUILD_MEMBER_UPDATE`). |
| DELETE | `/api/guilds/:id/members/:userId/roles/:roleId` | — | `Member` (remove role). |
| DELETE | `/api/guilds/:id/members/:userId` | `?reason=` | `204` kick (KICK_MEMBERS; cannot kick owner/self; emits `GUILD_MEMBER_REMOVE`). |
| GET | `/api/guilds/:id/bans` | — | `[{user:User,reason,moderatorId,createdAt}]` (BAN_MEMBERS) |
| PUT | `/api/guilds/:id/bans/:userId` | `{deleteMessageSeconds?,reason?}` | `204` (BAN_MEMBERS; cannot ban owner/self; removes member, invalidates invites join; emits `GUILD_MEMBER_REMOVE`). |
| DELETE | `/api/guilds/:id/bans/:userId` | — | `204` unban (BAN_MEMBERS; emits `GUILD_BAN_REMOVE`). |

### Roles
| Method | Path | Body | Response / perm |
|---|---|---|---|
| GET | `/api/guilds/:id/roles` | — | `[Role]` (includes `@everyone`) |
| POST | `/api/guilds/:id/roles` | `{name,permissions?,color?,hoist?,mentionable?,position?}` | `201 Role` (MANAGE_ROLES; emits `ROLE_CREATE`). `permissions` decimal string or number. |
| PATCH | `/api/guilds/:id/roles/:roleId` | any of above (`name,permissions,color,hoist,mentionable,position`) | `Role` (MANAGE_ROLES; cannot edit @everyone name/id; emits `ROLE_UPDATE`). |
| DELETE | `/api/guilds/:id/roles/:roleId` | — | `204` (MANAGE_ROLES; not @everyone; emits `ROLE_DELETE`). |

Role creation also assigns the role to the creating user? **No** — explicit assign only. Role deletion removes `member_roles`, overwrites and emits updates.
Member role assignment emits `GUILD_MEMBER_UPDATE`.

### Channels, categories, reorder, overwrites
| Method | Path | Body | Response / perm |
|---|---|---|---|
| POST | `/api/guilds/:id/channels` | `{name,type?,parentId?,topic?,position?,nsfw?}` | `201 Channel` (MANAGE_CHANNELS; type ∈ 0,2,4,5,13,15,16; categories type 4 have `parentId:null`; emits `CHANNEL_CREATE`). |
| PATCH | `/api/channels/:id` | `{name?,topic?,type?,parentId?,position?,nsfw?}` | `Channel` (MANAGE_CHANNELS; validates parent category; emits `CHANNEL_UPDATE`). |
| DELETE | `/api/channels/:id` | — | `204` (MANAGE_CHANNELS; cascades messages; emits `CHANNEL_DELETE`). |
| PATCH | `/api/guilds/:id/channels/reorder` | `{channels:[{id,position?,parentId?}]}` | `[Channel]` (MANAGE_CHANNELS; emits `CHANNEL_UPDATE` for each changed channel). |
| GET | `/api/channels/:id/overwrites` | — | `[Overwrite]` (MANAGE_CHANNELS or VIEW_CHANNEL) |
| PUT | `/api/channels/:id/overwrites/:targetId` | `{type:"role"\|"member",allow?,deny?,reason?}` | `Overwrite` (MANAGE_CHANNELS; emits `CHANNEL_OVERWRITE_UPDATE`). |
| DELETE | `/api/channels/:id/overwrites/:targetId` | `?type=role\|member` | `204` (emits `CHANNEL_OVERWRITE_DELETE`). |

Also `PATCH /api/guilds/:id` `{name?,icon?,description?}` → `GuildDetail` (MANAGE_GUILD; emits `GUILD_UPDATE`), `DELETE /api/guilds/:id` → `204` (owner; emits `GUILD_DELETE`).
`GET /api/guilds/:id/invites` → `[Invite]` (MANAGE_GUILD or CREATE_INSTANT_INVITE); `DELETE /api/invites/:code` → `204` (MANAGE_GUILD or invite creator; emits nothing required).

### Messages, reactions, pins, threads
| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/api/channels/:id/messages` | `?limit=50&before=&after=&around=` | `[Message]`. `before`/`after` are message ids; `around` returns messages before+after centered on id. Results newest-first. Requires VIEW_CHANNEL + READ_MESSAGE_HISTORY. |
| POST | `/api/channels/:id/messages` | `{content?,nonce?,replyTo?,attachmentIds?:[attachmentId],tts?}` | `201 Message` (SEND_MESSAGES; needs content or attachments; ATTACH_FILES required for attachments; emits `MESSAGE_CREATE`). |
| PATCH | `/api/messages/:id` | `{content}` | `Message` (author; emits `MESSAGE_UPDATE`). |
| DELETE | `/api/messages/:id` | — | `204` (author or MANAGE_MESSAGES; emits `MESSAGE_DELETE`). |
| GET | `/api/messages/:id/reactions` | — | `[{emoji,count,me,users}]` (actually available on every `Message.reactions`; endpoint optional) |
| PUT | `/api/messages/:id/reactions/:emoji/@me` | — | `204` (ADD_REACTIONS; emits `REACTION_ADD` with `{messageId,channelId,guildId,userId,emoji}`). `:emoji` URL-encoded. |
| DELETE | `/api/messages/:id/reactions/:emoji/@me` | — | `204` (emits `REACTION_REMOVE` same shape). |
| GET | `/api/channels/:id/pins` | `?limit=50&before=` | `[Message]` (READ_MESSAGE_HISTORY; pinned) |
| PUT | `/api/channels/:id/pins/:messageId` | `{reason?}` | `204` (MANAGE_MESSAGES; audit MESSAGE_PIN; message.pinned=true) |
| DELETE | `/api/channels/:id/pins/:messageId` | — | `204` (MANAGE_MESSAGES; audit MESSAGE_UNPIN) |
| POST | `/api/channels/:id/threads` | `{name,type?:11\|12,content?,appliedTags?:[tagId],autoArchiveDuration?,pinned?,locked?}` | `201 Channel` (thread; `parentId` = parent channel; forum posts: type 11 with first message from `content`; creator auto-joined; emits `CHANNEL_CREATE` + `THREAD_UPDATE`). |
| GET | `/api/channels/:id/threads` | `?archived=true\|false&sort=creation_date\|latest_activity\|pinned&tag=<tagId>` | `[Channel]` visible threads whose parentId = channel id. |
| GET | `/api/guilds/:id/threads` | `?filter=active\|archived&archived=&tag=&parentId=&sort=` | `[Channel]` visible threads across the guild. |
| PATCH | `/api/channels/:id/threads/:threadId` | `{name?,archived?,locked?,pinned?,autoArchiveDuration?,appliedTags?}` | `Channel` (thread owner, MANAGE_THREADS or MANAGE_CHANNELS; emits `THREAD_UPDATE`). |
| GET | `/api/channels/:id/threads/:threadId/members` | — | `{threadId,members:[{userId,joinedAt,user}]}` |
| PUT/POST | `/api/channels/:id/threads/:threadId/members/:userId` (or POST body `{userId?}`, defaults to self) | — | `{threadId,userId,joinedAt}`; emits `THREAD_MEMBERS_UPDATE` (+`CHANNEL_CREATE` if access newly granted); adding others needs thread owner/MANAGE_THREADS. |
| DELETE | `/api/channels/:id/threads/:threadId/members/:userId` | — | `204` leave/remove; emits `THREAD_MEMBERS_UPDATE` (+`CHANNEL_DELETE` if access lost). |
| GET/POST | `/api/channels/:id/tags` (forum channels only) | POST `{name,emoji?,moderated?,position?}` | `[Tag]/201 Tag {id,channelId,guildId,name,emoji,moderated,position,createdAt}` (MANAGE_CHANNELS). |
| PATCH/DELETE | `/api/channels/:id/tags/:tagId` | `{name?,emoji?,moderated?,position?}` | `Tag` / `204`. |

**Thread metadata** (`Channel.threadMetadata` for types 11/12): `{archived,locked,pinned,autoArchiveDuration,archiveTimestamp,lastActivityAt,messageCount,appliedTags,ownerId}`. Default autoArchiveDuration 10080 (7d); allowed 60/3600/14400/43200/86400/10080. Public threads (11) inherit parent channel permissions; private threads (12) are visible only to `thread_members` + users with MANAGE_THREADS/admin. Posting in a public thread auto-joins; posting in an archived unlocked thread auto-unarchives it and emits `THREAD_UPDATE`; locked threads reject posts (`403 Thread is locked`). Forum posts are type-11 threads under a type-15 channel; tags live in `forum_tags`. `READY.threadCounts` maps parent channel id → active (non-archived) visible thread count. Deleting a parent channel deletes its threads.

### Notifications, inbox & highlights
| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/api/users/@me/notification-settings` | — | `{guilds:[Setting],channels:[Setting]}` |
| PATCH | `/api/users/@me/notification-settings` | `{scope:"guild"\|"channel",id,level?:"all"\|"mentions"\|"none",mutedUntil?:number\|null,muteSeconds?:number,suppressEveryone?:boolean,suppressRoles?:boolean}` | `Setting {scope,id,level,mutedUntil,muted,suppressEveryone,suppressRoles,updatedAt}` |
| GET | `/api/users/@me/highlights` | — | `{words:[string]}` |
| PUT | `/api/users/@me/highlights` | `{words:[string]}` (max 50) | `{words:[string]}` |
| POST | `/api/users/@me/highlights` | `{word}` (add) | `{words:[string]}` |
| GET | `/api/users/@me/inbox` | `?limit=50` | `{mentions:[{id,messageId,channelId,channelName,guildId,type:"mention"\|"everyone"\|"role"\|"highlight",author,content,createdAt}],unread:[{channelId,mentionCount,lastMessageId,lastReadAt}],totalMentions}` |
| POST | `/api/users/@me/inbox/read` | `{channelId?}` (omit = all) | `204` |

Mention counting: on message send in guild/DM channels, direct `<@id>` mentions, `<@&roleId>` role mentions (gated by `suppressRoles`), `@everyone`/`@here` (author needs `MENTION_EVERYONE`; gated by `suppressEveryone`), replies to a message, and highlight keywords create an inbox row and increment `read_states[].mentionCount`. Channel/guild `level:"none"` or an active mute suppresses them. `PUT /api/channels/:id/read` / ack resets `mentionCount` and clears inbox mentions for that channel up to the acked message. Effective setting: channel overrides guild; `suppressEveryone`/`suppressRoles` are ORed across guild+channel.

`READY` payload now also includes `notificationSettings` (`{guilds,channels}`) and `highlights` (`[string]`).

Message fetch permission: for guild channels, VIEW_CHANNEL and READ_MESSAGE_HISTORY required (403 `Missing Access`); posting requires SEND_MESSAGES. Mentions are parsed from `<@userId>` and `<@&roleId>` in content; `mentions` lists mentioned users. `MENTION_EVERYONE` gates @everyone/@here.

### Read state / ack
| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/users/@me/read-states` | — | `[ReadState]` |
| PUT | `/api/channels/:id/read` | `{messageId?}` (defaults to latest message in channel) | `ReadState` (also used by `POST /api/channels/:id/ack` alias; emits `CHANNEL_ACK` `{channelId,lastMessageId,lastReadAt,userId}` to self's other connections and channel recipients? — **to the acking user's connections only**). |

### Audit log
| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/api/guilds/:id/audit-logs` | `?limit=50&before=<entryId>&actionType=A,B&userId=<actorId>&targetId=&targetType=&from=<ms>&to=<ms>` | `[AuditLogEntry]` (VIEW_AUDIT_LOG; newest-first). |

`changes` values are `{before, after}` diffs where applicable (create events carry `{after}`); `reason` is preserved when supplied (e.g. kick/ban/timeout/channel edit). `actionType` accepts a comma-separated list; `from`/`to` are inclusive epoch-ms bounds; `before` is an entry-id cursor.

Audit actions: `MEMBER_KICK`, `MEMBER_BAN_ADD`, `MEMBER_BAN_REMOVE`, `MEMBER_UPDATE`, `MEMBER_ROLE_UPDATE`, `MEMBER_TIMEOUT`, `CHANNEL_CREATE`, `CHANNEL_UPDATE`, `CHANNEL_DELETE`, `CHANNEL_OVERWRITE_UPDATE`, `CHANNEL_OVERWRITE_DELETE`, `ROLE_CREATE`, `ROLE_UPDATE`, `ROLE_DELETE`, `INVITE_CREATE`, `INVITE_DELETE`, `MESSAGE_PIN`, `MESSAGE_UNPIN`, `MESSAGE_DELETE`, `GUILD_UPDATE`, `THREAD_UPDATE`, `THREAD_DELETE`, `EVENT_CREATE`, `EVENT_UPDATE`, `EVENT_DELETE`, `AUTOMOD_ACTION`, `AUTOMOD_RULE_CREATE`, `AUTOMOD_RULE_UPDATE`, `AUTOMOD_RULE_DELETE`, `WEBHOOK_CREATE`, `WEBHOOK_DELETE`.

### Templates, discovery & vanity
| Method | Path | Body / Query | Response |
|---|---|---|---|
| POST | `/api/guilds/:id/templates` | `{name?,description?}` | `201 Template+counts` (MANAGE_GUILD; snapshots roles, channels, categories, role overwrites). |
| GET | `/api/guilds/:id/templates` | — | `[Template]` (MANAGE_GUILD). |
| GET | `/api/templates/:code` | — | Public template preview incl. `snapshot:{name,icon,description,roles:[...],channels:[{name,type,position,topic,nsfw,parentIndex,overwrites:[{roleIndex,allow,deny}]}]}`. |
| POST | `/api/templates/:code` | `{name?}` | `201 GuildDetail` — creates a new guild from the template, maps roles/categories/overwrites, increments `uses`; emits `GUILD_CREATE`. |
| DELETE | `/api/templates/:code` | — | `204` (creator or MANAGE_GUILD). |
| GET | `/api/discovery/guilds` | `?q=&tag=&category=&limit=24&offset=0` | `{total,guilds:[Card]}` public (only `discoverable` guilds). |
| GET | `/api/discovery/guilds/:id` | — | `Card + channels:[{id,name,type,position}]` (404 unless discoverable). |
| GET | `/api/vanity/:code` | — | Public guild preview by vanity code (404 if unset). |

`PATCH /api/guilds/:id` accepts `{name?,description?,icon?,discoverable?,tags?:[string],category?,vanityCode?}` (MANAGE_GUILD; `vanityCode` lowercase `[a-z0-9-]{2,32}`, unique → 409). Guild summaries now include `discoverable,tags,category,vanityCode`. Discovery `Card`: `{id,name,icon,description,memberCount,onlineCount,tags,category,createdAt}`.

### Soundboard
| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/guilds/:id/soundboard` | — | `[Sound]` (member). |
| POST | `/api/guilds/:id/soundboard` | multipart `file` (audio/*) + `name` (1-32) + `volume?` (0-200, default 100) — or JSON `{name,url}`, requires SPEAK | `201 Sound {id,guildId,name,url,volume,uploaderId,createdAt}`. |
| DELETE | `/api/guilds/:id/soundboard/:soundId` | — | `204` (uploader or MANAGE_GUILD). |

WS: client sends `{type:"SOUNDBOARD_SEND",data:{channelId,soundId}}` while in that voice channel → server broadcasts `VOICE_SOUNDBOARD_SEND {guildId,channelId,soundId,sound:{id,name,url,volume},userId}` to channel viewers; errors (`ERROR`) if not in voice or invalid sound.

### Uploads
| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/uploads` | multipart field `file` (≤25 MB; optional `channelId`) | `201 Attachment`. Requires auth; if `channelId` given and guild channel, ATTACH_FILES. |
| GET | `/uploads/:file` | — | raw file with content-type (public, unguessable filename). |

### Emoji & stickers (tables + minimal CRUD)
| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/guilds/:id/emojis` | — | `[{id,guildId,name,url,uploaderId,createdAt}]` |
| POST | `/api/guilds/:id/emojis` | multipart `file` + `name` (or `{name,url}`) | `201 Emoji` (MANAGE_EMOJIS_AND_STICKERS) |
| DELETE | `/api/guilds/:id/emojis/:emojiId` | — | `204` (MANAGE_EMOJIS_AND_STICKERS) |
| GET | `/api/guilds/:id/stickers` | — | `[{id,guildId,name,description,url,uploaderId,createdAt}]` |
| POST | `/api/guilds/:id/stickers` | multipart `file` + `name` + `description?` | `201 Sticker` (MANAGE_EMOJIS_AND_STICKERS) |
| DELETE | `/api/guilds/:id/stickers/:stickerId` | — | `204` (MANAGE_EMOJIS_AND_STICKERS) |

### Voice config
| Method | Path | Response |
|---|---|---|
| GET | `/api/voice/config` | `{iceServers:[{urls:["stun:stun.l.google.com:19302","stun:stun1.l.google.com:19302"]},{urls:[...],username,credential}]}`. **Ephemeral coturn REST credentials**: when `TURN_SECRET` is set, `TURN_URL` (comma-separated URLs → array) yields `username = "<unixExpiry>:<identity>"` (`unixExpiry = now + 3600s`; identity = authenticated user's id when a valid Bearer JWT is supplied, otherwise random hex) and `credential = base64(HMAC-SHA1(TURN_SECRET, username))`. Without `TURN_SECRET`, falls back to static `{urls, username:TURN_USERNAME, credential:TURN_PASSWORD}` if those envs are set. STUN entries always included; `TURN_SECRET` is never exposed. Public (auth optional, used only to bind the username identity). |

### Webhooks
| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET/POST | `/api/channels/:id/webhooks` | POST `{name,avatar?}` | `[Webhook]` / `201 Webhook` (MANAGE_WEBHOOKS; text/announcement/forum channels). |
| GET | `/api/guilds/:id/webhooks` | — | `[Webhook]` (MANAGE_WEBHOOKS). |
| GET/PATCH/DELETE | `/api/webhooks/:id` | PATCH `{name?,avatar?,channelId?}` | `Webhook` / `204` (creator or MANAGE_WEBHOOKS). |
| POST | `/api/webhooks/:id/:token` | **no auth** — `{content?,username?,avatarUrl?,embeds?:[Embed],attachmentIds?:[id],threadId?,wait?}` | `200 Message` (webhook author override: `author.id` = webhook id, `author.webhook:true`, `author.bot:true`; emits `MESSAGE_CREATE`). |

**Webhook**: `{id,guildId,channelId,name,avatar,type,token,creatorId,createdAt,url:"/api/webhooks/:id/:token"}`. Embeds: max 10 objects (title ≤256, description ≤4096, plus url/image/thumbnail/footer/author/fields/timestamp/color), ≤6000 chars JSON. `threadId` lets the webhook post into a thread of its channel. Invalid token → `404`. Audit: `WEBHOOK_CREATE`, `WEBHOOK_DELETE`.

### Apps, bots, commands & interactions
**Bot auth**: send `Authorization: Bot <token>` (created once on app creation, prefix `prx_`). Works on REST and on `wss://.../ws?token=<bot token>`. Bot users get `User.bot:true`.

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/api/apps` | `?q=` | Public directory: `[{App + commands:[Command],commandsCount}]`. |
| POST | `/api/apps` | `{name,description?,icon?}` | `201 {app:App,token:"prx_..."}` (user auth; creates a bot user account). |
| GET | `/api/apps/@me` | — | Bot token → `App`; user token → `{apps:[App]}`. |
| PATCH/DELETE | `/api/apps/@me` | `{appId?,name?,description?,icon?}` (appId required for user auth) | `App` / `204` (owner or bot). |
| GET | `/api/apps/:id/commands` | `?guildId=` | Public commands (global + guild-specific for that guild). |
| GET/POST | `/api/apps/@me/commands` | POST `{name,description?,options?,type?:1\|2\|3,guildId?,defaultMemberPermissions?}` | `[Command]` / `201 Command` (bot or owner). |
| PATCH/DELETE | `/api/apps/@me/commands/:id` | `{name?,description?,options?,defaultMemberPermissions?}` | `Command` / `204`. |
| POST | `/api/interactions` | `{commandId?}` or `{applicationId,commandName}`, plus `guildId?,channelId?,options?}` | `201 Interaction` (user auth; guild from `channelId` if omitted; requires membership + command `defaultMemberPermissions`; emits `INTERACTION_CREATE` to the bot's WS connections). |
| GET | `/api/interactions/:id/:token` | — | `Interaction`. |
| POST | `/api/interactions/:id/:token/callback` | `{type:1\|4\|5,data?:{content?,embeds?,ephemeral?}}` | `{interaction,message?}` (token auth; `4` posts a bot message in the interaction channel, `5` defers; second callback → `409`). |
| POST | `/api/interactions/:id/:token/followup` | `{content?,embeds?}` | `201 {interaction,messageId}` (token auth; allowed after 4/5). |

**App**: `{id,applicationId,userId,name,description,icon,ownerId,createdAt,botUser}`. **Command**: `{id,applicationId,guildId,name,description,options,type,defaultMemberPermissions,createdAt,updatedAt}` (`name` lowercase `[a-z0-9_-]{1,32}`, unique per app+guild). **Interaction**: `{id,applicationId,commandId,commandName,guildId,channelId,userId,token,data,status:"PENDING"\|"RESPONDED"\|"DEFERRED",response,createdAt,respondedAt}`. Bots can also answer over WS: send `{type:"INTERACTION_RESPONSE",data:{interactionId,type,data}}` → server replies `INTERACTION_RESPONSE_OK {interactionId,status}`. Deleting an app removes its commands/interactions but keeps the bot user row (historical messages keep their author).

### Scheduled events
| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/api/guilds/:id/events` | `?upcoming=true&status=SCHEDULED\|ACTIVE\|COMPLETED\|CANCELED&before=<startMs>&limit=50` | `[Event]` ordered by start time. |
| GET | `/api/users/@me/events/upcoming` | `?limit=50` | `[Event]` across the user's guilds, starting/ending in the future. |
| POST | `/api/guilds/:id/events` | `{name,description?,channelId?,scheduledStartTime,scheduledEndTime?,status?,privacyLevel?:2,entityType?:1\|2\|3,location?,recurrence?,image?}` | `201 Event` (MANAGE_EVENTS; emits `GUILD_SCHEDULED_EVENT_CREATE` to guild). |
| GET | `/api/guilds/:id/events/:eventId` | — | `Event` (member). |
| PATCH | `/api/guilds/:id/events/:eventId` | same fields + `status` | `Event` (creator or MANAGE_EVENTS; emits `GUILD_SCHEDULED_EVENT_UPDATE`; audit `EVENT_UPDATE`). |
| DELETE | `/api/guilds/:id/events/:eventId` | — | `204` (creator or MANAGE_EVENTS; emits `GUILD_SCHEDULED_EVENT_DELETE {guildId,eventId}`). |
| GET | `/api/guilds/:id/events/:eventId/interested` | — | `[{user,status,createdAt}]` |
| PUT | `/api/guilds/:id/events/:eventId/interested` | `{status?:"interested"\|"going"}` | `{eventId,userId,status,interestedCount,userInterest}`; emits `GUILD_SCHEDULED_EVENT_USER_ADD {guildId,eventId,userId,status,interestedCount}`. |
| DELETE | `/api/guilds/:id/events/:eventId/interested` | — | `204`; emits `GUILD_SCHEDULED_EVENT_USER_REMOVE {guildId,eventId,userId,interestedCount}`. |

**Event**: `{id,guildId,channelId,creatorId,creator,name,description,scheduledStartTime,scheduledEndTime,status,privacyLevel,entityType,location,recurrence,image,interestedCount,userInterest,createdAt,updatedAt}`. `entityType`: 1 stage, 2 voice, 3 external (requires `location`). `recurrence`: `{frequency:"daily"\|"weekly"\|"monthly",interval:1-52,count?:1-100,byWeekday?:[0-6],until?:ms}` or null. `channelId` must be a text/voice/stage/forum channel in the guild. `scheduledEndTime` must be ≥ start. Events emit WS events guild-wide.

### AutoMod
| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/api/guilds/:id/automod/rules` | — | `[Rule]` (MANAGE_GUILD). |
| POST | `/api/guilds/:id/automod/rules` | `{name,triggerType,triggerMetadata,actions,enabled?,eventType?:"MESSAGE_SEND",exemptRoles?,exemptChannels?}` | `201 Rule` (MANAGE_GUILD; emits `AUTOMOD_RULE_CREATE`). |
| GET/PATCH/DELETE | `/api/guilds/:id/automod/rules/:ruleId` | PATCH same fields; DELETE → `204` | `Rule` (`AUTOMOD_RULE_UPDATE` / `AUTOMOD_RULE_DELETE`). |
| GET | `/api/guilds/:id/automod/alerts` | `?limit=50&before=<alertId>` | `[Alert]` newest-first (MANAGE_GUILD). |

**Rule**: `{id,guildId,name,eventType,triggerType,triggerMetadata,actions,enabled,exemptRoles,exemptChannels,creatorId,createdAt,updatedAt}`. `triggerType`:
- `KEYWORD` — `{keywords:[string],allowList?:[string]}` (case-insensitive whole-word; allowList substring bypass)
- `KEYWORD_PRESET` — `{presets:[1|2|3]}` (1 profanity, 2 sexual, 3 slurs)
- `MENTION_SPAM` — `{mentionTotalLimit:1-50,mentionRaidProtectionEnabled?}`
- `SPAM` — `{frequency:1-100,cooldownSeconds:1-3600}` (messages per user+channel within window)
- `LINK` — `{allowList:[domain]}`
- `REGEX` — `{patterns:[string]}` (max 10, validated at save)

`actions`: `[{type:"BLOCK_MESSAGE"}|{type:"ALERT"}|{type:"TIMEOUT",durationSeconds:1-2419200}]` (non-empty). Evaluation runs on message send in guild channels, skipping administrators, authors with an exempt role, and exempt channels (or their parent category). Blocked messages return `403 {"error":"Message blocked by AutoMod (<rule>)"}` and are not stored. `TIMEOUT` sets `guild_members.timeoutUntil`; timed-out users get `403 You are timed out` on send. **Alert**: `{id,guildId,ruleId,messageId,channelId,userId,actionType,matched,createdAt}`. Every trigger also writes an `AUTOMOD_ACTION` audit entry and emits `AUTOMOD_ALERT` to moderators (MANAGE_GUILD or VIEW_AUDIT_LOG). Rule triggers appear in `GET /api/guilds/:id/audit-logs`; `GET /api/guilds/:id/members` exposes `timeoutUntil`.

### Search
| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/api/guilds/:id/search` | `q`, `from` (userId, comma-separated), `in` (channelId list), `mentions` (userId list), `has` (`link\|embed\|file\|attachment\|image\|video\|sound\|audio\|mention`), `pinned=true`, `links=true`, `files=true`, `before`, `after` (messageId or epoch ms), `during` (`YYYY-MM-DD` or `YYYY-MM`, UTC), `limit` (1-100, default 25), `offset`, `context` (`false` to omit) | `{guildId,total,messages:[Message],results:[{message,context:{before:[Message],after:[Message]}}]}` |
| GET | `/api/channels/:id/search` | same as above (channel-scoped; `in` optional) | `{channelId,total,messages,results}` |

Search is case-insensitive substring matching (terms ANDed), requires guild membership (`403` otherwise) and only searches channels the user can VIEW + READ_MESSAGE_HISTORY; hidden/private channels are excluded. Results are newest-first. `context.before`/`context.after` return up to 2 adjacent messages per result (newest-first); pass `context=false` to omit. `400` if neither `q` nor any filter is given.

---

## WebSocket gateway

Connect: `wss://parallax-api.kyklos.dev/ws?token=<JWT>`.
**Every** server frame is `{ "type": "<EVENT>", "data": { ... } }`. Client frames have the same shape (`{type,data}`; `data` may be omitted/merged at top level for backwards compatibility with M0 `{type:...}` frames).

### Server → client
| Type | Data |
|---|---|
| `READY` | `{sessionId,user,guilds:[GuildDetail],guildIds:[...],dms:[Channel],friends:{friends,incoming,outgoing},readStates:[ReadState],onlineUserIds:[...],voiceStates:[VoiceState],notificationSettings:{guilds,channels},highlights:[string],threadCounts:{[parentChannelId]:number},heartbeatInterval:30000}` |
| `PONG` | `{time}` |
| `ERROR` | `{code,message}` |
| `MESSAGE_CREATE` / `MESSAGE_UPDATE` / `MESSAGE_DELETE` | `Message` (DELETE: `{id,channelId,guildId}`) |
| `REACTION_ADD` / `REACTION_REMOVE` | `{messageId,channelId,guildId,userId,emoji}` |
| `TYPING_START` | `{channelId,guildId,userId,username,displayName,timestamp}` |
| `PRESENCE_UPDATE` | `{userId,status,customStatus,guildId?}` (guild-scoped; DM friends get the same without guildId) |
| `GUILD_CREATE` / `GUILD_UPDATE` | `GuildDetail` |
| `GUILD_DELETE` | `{guildId}` |
| `GUILD_MEMBER_ADD` / `GUILD_MEMBER_UPDATE` | `{guildId,member:Member}` |
| `GUILD_MEMBER_REMOVE` | `{guildId,userId}` |
| `GUILD_BAN_ADD` / `GUILD_BAN_REMOVE` | `{guildId,userId}` |
| `ROLE_CREATE` / `ROLE_UPDATE` | `Role` |
| `ROLE_DELETE` | `{guildId,roleId}` |
| `CHANNEL_CREATE` / `CHANNEL_UPDATE` | `Channel` |
| `CHANNEL_DELETE` | `{id,channelId,guildId}` (both `id` and `channelId` are the channel id) |
| `CHANNEL_OVERWRITE_UPDATE` | `Overwrite` |
| `CHANNEL_OVERWRITE_DELETE` | `{channelId,guildId,targetId,type}` |
| `DM_CHANNEL_CREATE` | `Channel` (DM/GROUP_DM, sent to all recipients) |
| `FRIEND_REQUEST` | `FriendRequest {id,from,to,status,createdAt}` |
| `FRIEND_REQUEST_REMOVE` | `{id}` |
| `FRIEND_ADD` | `{user:User,since}` |
| `FRIEND_REMOVE` | `{userId}` |
| `BLOCK_ADD` / `BLOCK_REMOVE` | `{userId}` |
| `CHANNEL_ACK` | `{channelId,lastMessageId,lastReadAt,userId}` |
| `VOICE_STATE_LIST` | `{guildId,channelId,states:[VoiceState]}` (sent to joiner after `VOICE_JOIN`) |
| `VOICE_STATE_UPDATE` | `VoiceState` |
| `VOICE_SIGNAL` | `{fromUserId,data}` |
| `CHANNEL_FOLLOW_ADD` / `CHANNEL_FOLLOW_REMOVE` | `Follower` / `{sourceChannelId,targetChannelId,guildId}` |
| `MESSAGE_CROSSPOST` | `{messageId,sourceChannelId,guildId,crosspostedTo:[{channelId,guildId,messageId}]}` |
| `SCHEDULED_MESSAGE_CREATE` / `SCHEDULED_MESSAGE_SENT` / `SCHEDULED_MESSAGE_FAILED` / `SCHEDULED_MESSAGE_CANCEL` | Scheduled DTO (SENT adds `messageId,message`; FAILED adds `error`; CANCEL `{id,channelId}`) — sent to the owning user only |
| `REMINDER_FIRE` | `{bookmark:{messageId,channelId,guildId,reminderAt},message:Message}` (to the owning user) |
| `STAGE_STATE_UPDATE` | `{channelId,speakers:[userId],requests:[{userId,requestedAt}],audienceCount}` |
| `ACTIVITY_STATE_UPDATE` | `{channelId,activity:{kind,url,positionMs,playing,hostId,startedAt,updatedAt}\|null}` |
| `THREAD_UPDATE` | `{guildId,thread:Channel}` (rename/archive/unarchive/lock/pin/tags or message activity updates) |
| `THREAD_DELETE` | `{guildId,threadId,parentId}` |
| `THREAD_MEMBERS_UPDATE` | `{guildId,threadId,added:[userId],removed:[userId]}` |
| `GUILD_SCHEDULED_EVENT_CREATE` / `GUILD_SCHEDULED_EVENT_UPDATE` | `Event` |
| `GUILD_SCHEDULED_EVENT_DELETE` | `{guildId,eventId}` |
| `GUILD_SCHEDULED_EVENT_USER_ADD` / `GUILD_SCHEDULED_EVENT_USER_REMOVE` | `{guildId,eventId,userId,status?,interestedCount}` |
| `AUTOMOD_ALERT` | `{id,guildId,ruleId,ruleName,channelId,userId,actions:[type],matched,createdAt}` (moderators only) |
| `AUTOMOD_RULE_CREATE` / `AUTOMOD_RULE_UPDATE` | `Rule` |
| `AUTOMOD_RULE_DELETE` | `{guildId,ruleId}` |
| `INTERACTION_CREATE` | `Interaction` (sent to the bot user's connections) |
| `INTERACTION_RESPONSE_OK` | `{interactionId,status}` |
| `VOICE_SOUNDBOARD_SEND` | `{guildId,channelId,soundId,sound:{id,name,url,volume},userId}` |

Fan-out rules (security — phase 2):
- Guild membership events (GUILD_UPDATE, GUILD_MEMBER_*, ROLE_*, FRIEND_*, PRESENCE_UPDATE guild-scoped, GUILD_BAN_*) go to **current members** of the guild.
- **Channel-scoped events** (`MESSAGE_CREATE/UPDATE/DELETE`, `REACTION_ADD/REMOVE`, `TYPING_START`, `CHANNEL_CREATE/UPDATE/DELETE`, `CHANNEL_OVERWRITE_*`, `VOICE_STATE_UPDATE`, threads) are delivered **only to users with VIEW_CHANNEL on that channel** (computed from roles + overwrites; owner/admin bypass; category channels are visible to all guild members; threads inherit parent channel permissions). DM/group-DM events go to recipients only.
- `GUILD_CREATE`/`READY.guilds[].channels`, `GET /api/guilds`, `GET /api/guilds/:id`, `GET /api/guilds/:id/channels` are filtered to channels the viewer can see. REST reads/posts on a hidden channel return `403 Missing Access`.
- `VOICE_JOIN` requires `VIEW_CHANNEL` + `CONNECT`; voice states are only visible to users who can view the voice channel.
- When overwrites, role permissions, or member roles change channel visibility, newly-allowed users receive `CHANNEL_CREATE` and newly-denied users receive `CHANNEL_DELETE`.
- Friend/block events go to the two users involved (presence also to shared guilds).
- `GUILD_MEMBER_ADD`/`UPDATE`/`REMOVE`, `ROLE_*`, `CHANNEL_*` go to guild members (the acted-on user receives `GUILD_MEMBER_REMOVE` too).

### Client → server
| Type | Data | Effect |
|---|---|---|
| `PING` | — | `PONG` |
| `TYPING_START` | `{channelId}` | Broadcast typing (needs SEND_MESSAGES on channel). |
| `PRESENCE_UPDATE` | `{status?,customStatus?}` | Updates presence/custom status; broadcasts `PRESENCE_UPDATE`. |
| `VOICE_JOIN` | `{guildId,channelId}` | Validates VOICE channel (guild types 2/13 with CONNECT, or DM/GROUP_DM type 1/3 for participants); leaves previous; adds state; sends `VOICE_STATE_LIST` to joiner; broadcasts `VOICE_STATE_UPDATE` to guild members / DM participants. |
| `VOICE_LEAVE` | `{}` | Clears voice state; broadcasts `VOICE_STATE_UPDATE` with `channelId:null`. |
| `VOICE_STATE_UPDATE` | `{selfMute?,selfDeaf?,video?,streaming?}` | Updates own voice state flags; broadcasts `VOICE_STATE_UPDATE` to guild members. |
| `VOICE_SIGNAL` | `{toUserId,data}` | Relays `{type:"VOICE_SIGNAL",data:{fromUserId,data}}` to `toUserId` (must be in the same voice channel, else dropped/ERROR). |
| `INTERACTION_RESPONSE` | `{interactionId,type,data}` (bot token only) | Responds to a pending interaction (types 1/4/5); posts bot message and broadcasts `MESSAGE_CREATE` when type 4. |
| `SOUNDBOARD_SEND` | `{channelId,soundId}` | Broadcasts `VOICE_SOUNDBOARD_SEND` to the voice channel's viewers; requires being in that voice channel. |
| `ACTIVITY_START` | `{channelId,activity:"watch_together",url,positionMs?,playing?}` | Starts a shared activity (host = caller); requires being in that voice channel and `USE_EMBEDDED_ACTIVITIES` (bit 39) in guilds; broadcasts `ACTIVITY_STATE_UPDATE`. |
| `ACTIVITY_UPDATE` | `{channelId,playing?,positionMs?,url?}` | Host or guild mod (MANAGE_CHANNELS/MOVE_MEMBERS) updates; broadcasts `ACTIVITY_STATE_UPDATE`. |
| `ACTIVITY_STOP` | `{channelId}` | Host/mod ends; broadcasts `ACTIVITY_STATE_UPDATE {channelId,activity:null}`. |

Disconnect: any voice state owned by the closed connection is cleared and `VOICE_STATE_UPDATE {channelId:null}` is broadcast. Multiple connections per user are allowed; presence is online if ≥1 connection; voice state belongs to the connection.

---

## Migration notes (phase 1)
Background-compatible SQLite migrations, applied at boot (idempotent, `PRAGMA user_version` gated, backup made before deploy):
- `users`: + `avatar`, `banner`, `accent_color`, `bio`, `pronouns`, `custom_status_text`, `custom_status_emoji`, `custom_status_expires`, `presence` (avatar column existed).
- `channels`: `guild_id` nullable (DMs), + `parent_id`, `nsfw`, `owner_id`, `recipients` (JSON for group DMs; canonical membership in `dm_members`), `thread_metadata`.
- New tables: `friend_requests`, `friends`, `blocks`, `roles`, `member_roles`, `channel_overwrites`, `attachments`, `pins`, `read_states`, `audit_log`, `custom_emojis`, `stickers`, `guild_bans`, `dm_members`, `voice_states` (in-memory canonical, persisted optionally).
- `messages`: + `reply_to`, `nonce`, `edited_at` (existed), `pinned` (canonical via `pins`).
- `guild_members`: + `timeout_until`.
- `reactions` table existed; shape extended.

## Phase 3 additions (auth, messaging, push, server extras)

### Auth / account
- **Sessions**: JWT carries `sid` + `tv` (`users.token_version`); revoked sessions, disabled/deleted accounts reject REST + WS (`401`). `GET /api/users/@me/sessions` → `[{id,createdAt,lastSeenAt,userAgent,ip,current}]`; `DELETE /api/users/@me/sessions/:id`; `DELETE /api/users/@me/sessions?includeCurrent=true`.
- **TOTP 2FA**: `GET /api/users/@me/2fa` → `{enabled,backupCodesRemaining}`; `POST /api/users/@me/2fa/setup` → `{secret,manualEntryKey,otpauthUrl}`; `POST /api/users/@me/2fa/enable {code}` → `{enabled:true,backupCodes:[10]}`; `POST /api/users/@me/2fa/disable {password?|code?}`; `POST /api/users/@me/2fa/backup-codes {code?|password?}` → `{backupCodes}`. Login with 2FA: `POST /api/auth/login` → `{mfaRequired:true,challengeId,challengeToken,expiresAt}`; complete via `POST /api/auth/login/2fa {challengeId,challengeToken,code?|backupCode?}` → `{token,user}` (challenge single-use, 5 min; backup codes single-use).
- **Passkeys (WebAuthn)**: `GET /api/users/@me/passkeys`; `POST /api/users/@me/passkeys/options` → registration options (+`challenge`); `POST /api/users/@me/passkeys {challenge,response,name?}` → passkey; `PATCH/DELETE /api/users/@me/passkeys/:id`; login: `POST /api/auth/passkeys/options {username?}` → options (+`challenge`); `POST /api/auth/passkeys/login {challenge,response}` → `{token,user}`. RP ID/origin derive from the request Origin (`parallax.kyklos.dev` or localhost).
- **QR login**: `POST /api/auth/qr` → `{id,code,status,qrUrl,expiresAt}` (2 min); `GET /api/auth/qr/:id?code=` → `{status:"pending"|"approved"|"consumed"|"denied"|"expired"}`, and on first poll after approval returns `{status:"consumed",token,user}` (one-time); `POST /api/auth/qr/:id/approve {code}` (logged-in) → approved; `POST /api/auth/qr/:id/deny {code}`.
- **Password / email**: `POST /api/users/@me/password {currentPassword,newPassword}` (revokes + closes other sessions); `POST /api/auth/password-reset/request {email}` → **always** `200 {ok:true}` (identical for existing/unknown emails; the reset token is generated server-side, stored hashed, and written to the **service journal only** with `delivery=mailer-not-configured` — never returned to the caller); `POST /api/auth/password-reset/confirm {token,newPassword}`; `POST /api/auth/email/verify/request` → `{token,verifyUrl,delivery}` (authenticated owner only); `POST /api/auth/email/verify/confirm {token}` → `{verified:true}`. Registration duplicate username/email returns one generic `409 {"error":"Username or email is already in use"}`.
- **Account**: `POST /api/users/@me/disable {password}`; `POST /api/auth/reactivate {login,password}` → `{token,user}`; `DELETE /api/users/@me {password}` soft-deletes + anonymizes; `GET /api/users/@me/export` → JSON attachment `{user,accounts,guilds,memberRoles,messages,dmChannels,friendIds,friendRequests,blocks,readStates,notificationSettings,highlights,bookmarks,pollVotes,badges}`.
- **Connections**: `GET/POST /api/users/@me/connections`, `PATCH/DELETE /api/users/@me/connections/:id`, `GET /api/users/:id/connections` (respects `visibility`); types: github, steam, twitch, youtube, x, twitter, spotify, reddit, tiktok, roblox, epic, riot, blizzard, website, other.
- **Authorized apps**: `GET/POST /api/users/@me/authorized-apps` (`{applicationId,scopes?}`), `DELETE /api/users/@me/authorized-apps/:id`, `DELETE /api/users/@me/authorized-apps` (all).
- Profile gains `activity` (`{type,name,details?,state?,url?,startedAt}` or null) via `PATCH /api/users/@me`; `allowDms` (`everyone|friends|server_members`) enforced on `POST /api/dms`; self user includes `email,emailVerified,totpEnabled,allowDms`; `User.activity` on public users and in `PRESENCE_UPDATE`.

### Messaging
- **Forward**: `POST /api/messages/:id/forward {targetChannelId}` → `201 Message` with `forwardedFrom:{messageId,channelId,guildId,author}`.
- **Polls**: `POST /api/channels/:id/polls {question,answers:[string|{text,emoji?}],multiselect?,anonymous?,durationSeconds?|durationHours?,content?}` → `{message,poll}`; `GET /api/polls/:pollId`; `PUT /api/polls/:pollId/votes {answerId|answerIds}` (replaces vote); `DELETE /api/polls/:pollId/votes`; `POST /api/polls/:pollId/close` (creator or MANAGE_MESSAGES). `Message.poll = {id,question,answers:[{answerId,text,emoji,voteCount}],multiselect,anonymous,expiresAt,expired,ended,endedAt,totalVotes,userVotes,creatorId,createdAt}`; WS `POLL_UPDATE {poll,messageId,channelId,guildId}` on vote/close. Duration 60s–30d (default 24h).
- **TTS / stickers**: `POST /api/channels/:id/messages` accepts `tts` and `stickerId`; `Message.tts`, `Message.sticker:{id,name,url,description}`.
- **Slash commands**: `GET /api/commands` → `{builtins:[{name,description,usage,builtin:true}],application:[...]}` (tts, me, spoiler, shrug, tableflip, unflip, nick, poll, gif, join, leave, invite).
- **Slowmode**: `PATCH /api/channels/:id {slowmode:0-21600}`; `Channel.slowmode`; send returns `429 {error:"Slowmode: wait Ns"}` (MANAGE_MESSAGES/MANAGE_CHANNELS bypass).
- **Bookmarks**: `GET /api/users/@me/bookmarks` → `[{message,channelId,bookmarkedAt}]`; `PUT/DELETE /api/messages/:id/bookmark`.
- **Group DM members**: `POST /api/channels/:id/members {userId}` (owner); `DELETE /api/channels/:id/members/:userId` (owner or self).

### Push notifications (optional)
`GET /api/push/config` → `{enabled,publicKey}` (VAPID; persists keypair in `data/vapid.json` unless `VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY` set; `PUSH_DISABLED=1` disables); `POST /api/push/subscribe {subscription:{endpoint,keys:{p256dh,auth}}}` (also flat fields) → `201 {id,endpoint,userAgent,createdAt}`; `DELETE /api/push/subscribe {endpoint}`; `GET /api/push/subscriptions`; `DELETE /api/push/subscriptions/:id`; `POST /api/push/test`. DMs notify offline recipients; mentions notify offline mentioned users (expired 404/410 subscriptions pruned). Payload `{type,title,body,url,channelId?,guildId?,messageId?}`.

### Server extras
- **Boosts (free)**: `GET /api/guilds/:id/boosts` → `{guildId,count,level,nextLevelAt,perks,boosts}` (levels 0/2/7/14 → perks emoji/sticker/soundboard/upload/audio); `POST /api/guilds/:id/boosts` (one per member, 409 duplicate); `DELETE /api/guilds/:id/boosts`; WS `GUILD_BOOST_UPDATE`.
- **Insights**: `GET /api/guilds/:id/insights` (VIEW_GUILD_INSIGHTS) → `{memberCount,onlineCount,messagesTotal,messagesLast7Days,joinsLast7Days,activeChannels,createdAt}`.
- **Onboarding / welcome / rules**: `GET/PATCH /api/guilds/:id/onboarding` → `{enabled,mode,defaultChannels,prompts,welcome:{enabled,description,channels},rules:{enabled,items}}`; `GET /api/guilds/:id/welcome-screen`; `GET /api/guilds/:id/rules` → `{enabled,items,accepted}`; `POST /api/guilds/:id/rules/accept`.
- **Reports**: `POST /api/reports {targetType:"user"|"message"|"guild",targetId,reason,details?,guildId?}` → `201 Report`; `GET /api/reports/mine`.
- **Themes**: `GET/PATCH /api/guilds/:id/theme {accent?,gradient?}` (MANAGE_GUILD); WS `GUILD_THEME_UPDATE`.
- **Per-server profiles**: `GET/PATCH /api/guilds/:id/members/:userId/profile {avatar?,banner?,bio?}`; `Member.profile` included in member lists; update emits `GUILD_MEMBER_UPDATE`.
- **Badges**: `GET /api/badges`; `GET /api/users/@me/badges`; `GET /api/users/:id/badges`; `PUT /api/users/@me/badges/:badgeId` (max 5); `DELETE /api/users/@me/badges/:badgeId`.

## Phase 4 additions (rate limits, FTS search, app installs, recurrence)

### Rate limiting
In-memory fixed-window buckets; rejected requests return `429 {error:"Too many requests",retryAfter}` with a `Retry-After` header (seconds). Defaults: auth POST groups (register/login/login-2FA/reactivate/passkeys-login/QR approve/deny) **200/min per IP**; password-reset + email-verify **20/min per IP**; auth option/poll GETs **120/min per IP**; message send **120/min per user**; reactions **180/min per user**; uploads **60/min per user**; friend requests **30/min per user**; reports **20/min per user**. Env: `RATE_LIMIT_DISABLED=1` disables all buckets; `RATE_LIMIT_MULTIPLIER` scales limits (tests).

### Search (FTS5)
`GET /api/guilds/:id/search`, `GET /api/channels/:id/search`, and new `GET /api/users/@me/search?scope=all|dm|guilds` (DMs + accessible guild channels). Full-text uses SQLite **FTS5** (`messages_fts`, unicode61, prefix tokens) with triggers keeping it in sync on insert/edit/delete; existing messages are migrated at boot. When `q` is present results default to `sort=relevance` (`bm25` ranking); pass `sort=recent` for newest-first. All previous filters (`from`, `in`, `mentions`, `has`, `pinned`, `links`, `files`, `before`, `after`, `during`, `limit`, `offset`, `context`) still apply and are combined with FTS. Query text falls back to LIKE if an FTS query is invalid. Response shape unchanged (`{total,messages,results}` + `guildId`/`channelId`/`scope`).

### App installation (per guild)
| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/guilds/:id/apps` | — | `[Installation+commands]` (member). |
| POST | `/api/apps/:id/install` | `{guildId,permissions?}` | `201 Installation {guildId,applicationId,installedBy,permissions,createdAt,app}` (MANAGE_GUILD; emits `GUILD_APP_INSTALL`; audit `APP_INSTALL`). |
| DELETE | `/api/apps/:id/install/:guildId` | — | `204` (bot owner or MANAGE_GUILD; emits `GUILD_APP_UNINSTALL`; audit `APP_UNINSTALL`). |

Gating: guild-scoped commands can only be registered (`POST /api/apps/@me/commands {guildId}`) and invoked (`POST /api/interactions` with a guild) when the app is installed in that guild (`403 Application is not installed in this guild`). Global commands are likewise only invocable in guilds where the app is installed; bot tokens are scoped to installed guilds for interactions/commands. Installation state is exposed via `GET /api/guilds/:id/apps`; directory/app/command shapes are unchanged.

### Event auto-recurrence
`Event` gains `parentEventId` (root id for generated occurrences, null for roots) and `occurrenceIndex` (0 root, 1..n). Recurring root events (`recurrence.frequency` daily/weekly/monthly, `interval`, optional `count`, `byWeekday`, `until`) materialize up to **10 future occurrences** at creation, on event reads, and via a 60s background tick; occurrences copy channel/entity/location/duration and are idempotent (unique on parent+start). RSVPs on the root are copied to occurrences at materialization and propagated on later `PUT/DELETE .../interested`. `PATCH` root to `status:"CANCELED"` (or `DELETE` root) cancels future scheduled occurrences and emits `GUILD_SCHEDULED_EVENT_UPDATE` for each; generation stops at `recurrence.count` or `recurrence.until`. Audit includes `APP_INSTALL`, `APP_UNINSTALL`; WS adds `GUILD_APP_INSTALL`, `GUILD_APP_UNINSTALL`.

## Phase 5 additions (voice moderation, stages, activities, voice status, guild safety)

**Guild voice moderation** (G10/F7): `PATCH /api/guilds/:gid/voice-states/:uid {mute?,deaf?,channelId?}` — requires `MUTE_MEMBERS` / `DEAFEN_MEMBERS` / `MOVE_MEMBERS` respectively; target must be in voice in that guild (else `404 User not in voice`); `channelId` must be a voice/stage channel of the guild (stage joins as audience); `channelId:null` disconnects. `DELETE /api/guilds/:gid/voice-states/:uid` (MOVE_MEMBERS) disconnects → broadcasts `VOICE_STATE_UPDATE {channelId:null}`. Flags `serverMute/serverDeaf` are serialized in all voice states, `READY.voiceStates`, and `VOICE_STATE_UPDATE`; a user's own `VOICE_STATE_UPDATE` only changes selfMute/selfDeaf/video/streaming. Audit actions: `VOICE_MUTE`, `VOICE_DEAF`, `VOICE_MOVE`, `VOICE_DISCONNECT`.

**Stage channels (type 13; F16)**: join via `VOICE_JOIN` → `suppress:true` (audience); `VOICE_STATE_LIST` includes `stage:{speakers,requests,audienceCount}` and `activity`. REST: `GET /api/channels/:id/stage` → `{channelId,speakers:[userId],requests:[{userId,requestedAt}],audienceCount}`; `POST /api/channels/:id/stage/request` (in-voice, `REQUEST_TO_SPEAK` bit 32) → stage state; `DELETE /api/channels/:id/stage/request`; `PATCH /api/channels/:id/stage/requests/:uid {approve?}` (MUTE_MEMBERS or MOVE_MEMBERS; approve → speaker `suppress:false`, `approve:false` denies); `POST /api/channels/:id/stage/speakers/:uid` promotes (target must be in the stage); `DELETE /api/channels/:id/stage/speakers/:uid` demotes to audience. Changes broadcast `VOICE_STATE_UPDATE` and `STAGE_STATE_UPDATE` to channel viewers. Audit: `STAGE_SPEAKER_ADD`, `STAGE_SPEAKER_REMOVE`, `STAGE_REQUEST_DENY`.

**Activities (Watch Together; F25/J9)**: WS `ACTIVITY_START/UPDATE/STOP` (see client events) on guild or DM voice channels for users currently in that voice channel; guild users need `USE_EMBEDDED_ACTIVITIES` (bit 39) to start; host = starter, guild mods (MANAGE_CHANNELS/MOVE_MEMBERS) may also update/stop. State is in-memory per channel, broadcast via `ACTIVITY_STATE_UPDATE` to channel viewers/participants, included in `VOICE_STATE_LIST.activity` on join, and readable via `GET /api/channels/:id/activity` → `{channelId,activity|null}`. Host leaving voice ends the activity. `watch_together` requires an `http(s)` URL; generic `kind` allows future activities.

**Voice channel status (F18)**: `PATCH /api/channels/:id {status}` on types 2/13 — allowed for `MANAGE_CHANNELS` or a member currently connected to that voice channel (only `status` in the body); string ≤200 or `null` to clear; serialized as `Channel.status`; emits `CHANNEL_UPDATE`; text/other channel types → `400`.

**Guild safety settings (G16)**: `PATCH /api/guilds/:id` accepts `verificationLevel` 0–4, `explicitContentFilter` 0–2, `mfaModeration` boolean, `automodAlertChannelId` (guild channel id or null). Stored and exposed on guild summaries/READY (`verificationLevel,explicitContentFilter,mfaModeration,automodAlertChannelId`) and via `GET /api/guilds/:id/automod/config` → `{guildId,alertChannelId,rulesTotal,rulesEnabled}` (MANAGE_GUILD). Semantics: advisory fields; joins are still allowed at all verification levels (no harsh enforcement), and no MFA enforcement is applied — documented so clients can surface the warnings/settings.

## Phase 6 additions (system messages, voice messages, announcements, ownership transfer, guild folders)

### System messages (E16/E37)
Messages of `type: 1` carry `system: { kind, ...payload }` and a human-readable `content`; they are persisted like normal messages and broadcast as `MESSAGE_CREATE`. `systemChannelId` on `Guild` (defaults to first text/announcement channel; configurable via `PATCH /api/guilds/:id {systemChannelId}`) receives guild-level system rows; channel-scoped ones go to their own channel. Kinds:
`member_join {userId,username}` (invite join), `member_leave {userId,username,kicked:true}` (kick), `member_ban {userId,username}`, `pin`/`unpin {messageId,userId,username}` (in the channel), `boost {userId,username,count,level}` (system channel), `channel_create {channelId,name,channelType,username}`, `channel_update {channelId,name,username}` (rename), `channel_delete {channelId,name,username}` (system channel, excluding deleted channel), `call_started {userId,username,channelId}` (first participant joining a DM/GROUP_DM voice channel), `group_update {field:"name"|"icon",username,value}` (in group DM), `ownership_transfer {username,newOwnerId,newOwnerUsername}`.
System rows are not editable (`PATCH /api/messages/:id` → `403 System messages cannot be edited`); deletion requires `MANAGE_MESSAGES` in a guild channel, otherwise `403` (DM system rows cannot be deleted). Normal sends remain `type: 0`.

### Voice messages (E19)
`POST /api/channels/:id/messages` accepts `voiceDurationMs` (integer 1–3600000 ms) and optional `waveform` (array ≤200 numbers 0–255) **only when exactly one attachment is supplied and its sniffed contentType starts with `audio/`** (else `400`). Serialized as `Message.voiceMessage = { durationMs, waveform }` alongside the audio attachment. Normal attachments/messages unaffected.

### Announcement channels: follow + crosspost (C19/D11)
| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/guilds/:gid/follow/:channelId` | `{targetChannelId}` | `201 Follower {id,channelId,targetChannelId,guildId,targetGuildId,createdBy,createdAt,targetChannel,targetGuild}`; source must be type 5, caller needs MANAGE_GUILD on source and (MEMBER + MANAGE_WEBHOOKS/MANAGE_CHANNELS) on target; emits `CHANNEL_FOLLOW_ADD`; audit `FOLLOWER_ADD`; duplicate → `409`. |
| GET | `/api/channels/:id/followers` | — | `[Follower]` (VIEW_CHANNEL + MANAGE_MESSAGES). |
| DELETE | `/api/guilds/:gid/follow/:channelId` | `{targetChannelId}` (body or query) | `204` (source MANAGE_GUILD or target MANAGE_WEBHOOKS); emits `CHANNEL_FOLLOW_REMOVE`; audit `FOLLOWER_REMOVE`. |
| DELETE | `/api/channels/:id/followers/:followerId` | — | `204`. |
| POST | `/api/channels/:id/messages/:mid/crosspost` | — | `201 {messageId,sourceChannelId,crosspostedTo:[{channelId,guildId,messageId}],messages:[Message]}`; channel must be type 5; needs MANAGE_MESSAGES; copies content/embeds/attachments into each follower target with `forwardedFrom {messageId,channelId,guildId,crossposted:true,author}`; emits `MESSAGE_CREATE` in targets and `MESSAGE_CROSSPOST` in source; audit `MESSAGE_CROSSPOST`; system messages cannot be crossposted (`400`). |

### Ownership transfer (C17)
`POST /api/guilds/:id/transfer-ownership {userId}` — owner only (`403` otherwise); target must be a guild member (`400`); cannot transfer to self (`400`). Updates `owner_id`, re-evaluates channel visibility diffs, emits `GUILD_UPDATE` (all members) and `GUILD_MEMBER_UPDATE` (old + new owner), writes audit `OWNERSHIP_TRANSFER {ownerId:{before,after}}` and a `ownership_transfer` system message. Returns `GuildDetail`. Roles are unchanged: ownership grants implicit full permissions and bypasses hierarchy; the former owner becomes a normal member.

### Guild folders / order sync
`PATCH /api/users/@me` accepts `guildFolders` (≤50 `{id,name,color,guildIds:[guildId]}`) and `guildOrder` (≤1000 guild ids); stored per user and returned as `User.guildFolders` / `User.guildOrder` on `GET /api/users/@me` and in `READY.guildFolders` / `READY.guildOrder` (empty arrays until set).

## Phase 7 additions (2026 delta: L1/L2/L3/L4/L5/L6/L21)

### Scheduled messages (L2)
`POST /api/channels/:id/scheduled-messages {content?,attachmentIds?,replyTo?,nonce?,scheduledAt}` (SEND_MESSAGES/ATTACH_FILES, VIEW, same validation as send; `scheduledAt` epoch ms, ≥ now+1000, ≤ 1 year ahead) → `201 Scheduled {id,channelId,guildId,userId,content,attachmentIds,replyTo,nonce,scheduledAt,status:"PENDING",error,sentMessageId,createdAt,sentAt}`; emits `SCHEDULED_MESSAGE_CREATE` to the owner. `GET /api/users/@me/scheduled-messages?status=PENDING|SENT|FAILED|CANCELED` → `[Scheduled]` (default PENDING); `DELETE /api/scheduled-messages/:id` → `204` (owner, pending only; status CANCELED, emits `SCHEDULED_MESSAGE_CANCEL`). A 5s server tick dispatches due rows: re-checks channel existence, membership, VIEW_CHANNEL + SEND_MESSAGES (+ATTACH_FILES, thread locked, timeout/AutoMod, attachment ownership/unused), applies slowmode by retrying shortly; on loss of access/permission marks `FAILED` with `error` (`SCHEDULED_MESSAGE_FAILED`) and never sends; success inserts a normal type-0 message (same mentions/broadcast/thread activity) and emits `SCHEDULED_MESSAGE_SENT`. Rate limit: 30/min per user.

### Reminders & bookmarks (L1)
`PUT /api/messages/:id/bookmark {reminderAt?}` — future epoch ms sets/updates the reminder (`reminderAt:null` clears it); a due 5s tick fires once → `REMINDER_FIRE` WS to the owner, an inbox entry with `type:"reminder"`, and a Web Push if subscribed (skipped if message/channel no longer visible). `GET /api/users/@me/reminders` → `[{messageId,channelId,guildId,reminderAt,fired,createdAt,message}]` (accessible bookmarks with a reminder, ascending); `POST /api/users/@me/reminders/:messageId/done` → `204` (clears reminder, keeps bookmark); `DELETE /api/users/@me/reminders/:messageId` → `204`.

### Pinned DMs & channels (L3/L4)
`PATCH /api/users/@me {pinnedDms:[channelId],pinnedChannels:[channelId]}` (≤200/≤300 strings, deduped) stored per user and returned as `User.pinnedDms` / `User.pinnedChannels` on `GET /api/users/@me` and `READY.pinnedDms` / `READY.pinnedChannels`.

### Private profile (L5)
`PATCH /api/users/@me {profileVisibility:"everyone"|"small_servers"|"friends", bio}` — bio limit raised to 300 chars; `User.profileVisibility`. Visibility semantics for other viewers: `everyone` = always; `small_servers` = viewer shares ≥1 guild with the user; `friends` = accepted friendship exists; self always sees. `GET /api/users/:id` returns `bio:""` + `bioHidden:true` and `connections:[]` + `connectionsHidden:true` when hidden, otherwise `bio` and visible `connections` (`visibility=1`); `GET /api/users/:id/connections` returns `[]` when hidden. (Frontend `users/@me` always sees own full profile.)

### Friend request note (L6)
`POST /api/friends/requests {username|userId, note?}` — note trimmed to ≤140 chars; included as `note` on incoming/outgoing `FriendRequest` DTOs, `GET /api/friends`, and in the `FRIEND_REQUEST` WS event.

### Attachment cap (L21)
Uploads (`POST /api/uploads`) are capped at **20 MB** (413 above); content sniffing/allowlist and server-derived extensions still apply.

## Security audit 2 fixes (phases 3–6 surface)

- **P1 passkeys**: `credential_id`/`public_key` are always stored and returned as base64url strings (v9 `registrationInfo.credentialID`/`credentialPublicKey` encoded); `allowCredentials`/`excludeCredentials` are passed as byte arrays so options contain valid ids; bad comma-byte-list or empty rows are converted/dropped at boot; registration + login require `userVerification:"required"` and reject UV=false; challenges remain single-use.
- **A1 announcement privacy**: follow requires `VIEW_CHANNEL` on the source announcement channel in addition to MANAGE_GUILD; unfollow/follower endpoints require source VIEW or target manage rights; crosspost re-checks each follower's creator still has VIEW on the source at send time and skips stale followers.
- **A2/A9 interactions**: the interaction `token` is never returned to the invoking user — it is delivered only to the bot via `INTERACTION_CREATE` (WS); `callback`/`followup`/`GET` reject a Bearer JWT or bot token that does not belong to the interaction's application (`403 Interaction token is bound to the application`), tokens expire after **15 minutes** (`410`), callback only while `PENDING` (`409` after), and `followup` is only allowed after an ack (type 4/5; PENDING → `409`).
- **A3 anonymous polls**: `voters` is always `null` for anonymous polls, including after close/expiry.
- **A4 TOTP replay**: `users.totp_last_step` records the last accepted 30s step; login/2FA completion, 2FA enable/disable and backup-code regeneration all reject a code at or below that step (`401`).
- **A5/A7 webhooks**: execute only accepts `threadId` for **public** threads (type 11) whose parent is the webhook's channel and that are not locked (private/locked → `400`); `attachmentIds` must be unused, uploaded by the webhook creator, and belong to the webhook/target channel (else `400/403`).
- **A6 voice/stage moderation + persistence**: `PATCH/DELETE /api/guilds/:gid/voice-states/:uid` and stage approve/promote/demote apply the same strict role hierarchy as kick/ban (`canModerateTarget`: actor highest > target highest; owner exempt; self-protected) → `403`. `serverMute`/`serverDeaf` are persisted in `voice_moderation` per user+guild and restored on rejoin until explicitly cleared.
- **A8 rate limits added**: forwards share the 120/min message bucket; poll create 30/min; poll votes 120/min; app creation 20/min; interaction invoke 60/min; passkey registration options 30/min (per user) and auth passkey options 120/min (per IP, `auth:options`); crosspost 30/min; follow 30/min; stage mutations 60/min; voice moderation 60/min; ownership transfer 5/min; activities 60/min per WS client (plus existing 400 msgs/10s socket limit).

## Guild leave + mutual friends (frontend-4 additions)

- **Leave guild**: `DELETE /api/guilds/:id/leave` (alias `POST /api/guilds/:id/leave`) — for non-owner members only. Owner receives `409 {"error":"Server owner cannot leave — transfer ownership or delete the server"}`; non-members `403`. Removes membership, member roles, boosts and voice moderation state (and disconnects the user from guild voice), emits `GUILD_DELETE {guildId}` to the leaver and `GUILD_MEMBER_REMOVE {guildId,userId}` to remaining members, posts a `member_leave {userId,username,kicked:false}` system message in the guild's system channel, writes audit `MEMBER_LEAVE`, returns `204`.
- **Mutual friends**: `GET /api/users/:id/mutual` → `{friends:[{id,username,displayName,avatar}]}` — users who are friends with both caller and target, sorted by display name. Returns `{friends:[]}` when the target's `profileVisibility` hides the profile from the caller or either party has blocked the other; blocked users are excluded; unknown target → `404`. Self is allowed.

## Attachment metadata & friend-online prefs

- **Attachment metadata edit**: `PATCH /api/messages/:id/attachments/:attachmentId {altText?, spoiler?}` — message author only (`403` otherwise); attachment must belong to that message (`404`); `altText` string ≤1000 chars (trimmed; empty/null clears) or `null`; `spoiler` boolean; at least one field required (`400`). Returns the updated `Attachment {..., altText, spoiler}`; broadcasts `MESSAGE_UPDATE` with the updated message. `Attachment.altText` (string|null) and `Attachment.spoiler` (boolean) are included in all message serialization (history, events, pins, search, crossposts copy the original meta).
- **Friend-online notification prefs**: `PATCH /api/users/@me {friendOnlineNotify:{enabled?:boolean, frequency?:"all"|"friends_only"|"off", fromFriends?:boolean}}` — normalized and stored per user (defaults `{enabled:true, frequency:"all", fromFriends:true}`); invalid types/frequency → `400`. Returned as `User.friendOnlineNotify` on `GET /api/users/@me` and `READY.friendOnlineNotify` (client-side notifications only; no server push is sent for friend presence).

## Phase 8 additions (discovery join, guild branding, role icons, temporary invites, interaction components)

### Discovery join
`POST /api/discovery/guilds/:id/join` (auth) — joins a **discoverable** guild directly (no invite): 404 if unknown/not discoverable; 403 if banned (`You are banned from this server`). Idempotent (already a member → 200). Creates membership (no extra roles), writes audit `MEMBER_JOIN {source:"discovery"}`, posts `member_join` system message, broadcasts `GUILD_MEMBER_ADD` to the guild and sends `GUILD_CREATE` + returns `GuildDetail` (`200`).

### Guild banner / splash
`PATCH /api/guilds/:id` accepts `banner` and `splash` — each `null` or an uploaded-image URL matching `/uploads/<file>.(png|jpg|jpeg|gif|webp)` (upload via `POST /api/uploads`; anything else → 400). Serialized on `Guild` summaries/READY (`Guild.banner`, `Guild.splash`); changes broadcast `GUILD_UPDATE`; audit `GUILD_UPDATE` diffs.

### Role icons
`POST /api/guilds/:id/roles` and `PATCH /api/guilds/:id/roles/:roleId` accept `icon`: `null`, an uploaded-image URL (`/uploads/...png|jpg|jpeg|gif|webp`), or an emoji/short string ≤32 chars without `:` or `/`; anything else → 400. Serialized as `Role.icon`; create→`ROLE_CREATE`, edit→`ROLE_UPDATE` (role edit permission/hierarchy rules unchanged); audit includes icon diff.

### Temporary invites
`POST /api/guilds/:id/invites {..., temporary?:boolean}` stores `temporary`; `Invite.temporary` is surfaced on create, preview (`GET /api/invites/:code`), and `GET /api/guilds/:id/invites`. Joining via a temporary invite sets `guild_members.temporary=1`. When such a member's last WS connection closes (goes offline) and they still have **no roles** (only `@everyone`), they are removed: membership deleted, `GUILD_MEMBER_REMOVE` broadcast, `GUILD_DELETE` sent to them, `member_leave` system message (`temporary:true`), audit `MEMBER_LEAVE {temporary:true}`. Members who gained any role are kept.

### Interaction components (MESSAGE_COMPONENT)
- `Message.components` is an array (≤5 rows, JSON ≤4000 chars) of Discord-like component objects, e.g. `[{type:1, components:[{type:2, style:1, label:"Click me", custom_id:"btn_1"}, {type:3, custom_id:"sel_1", options:[{label:"A", value:"a"}]}]}]` (type 1 action row; 2 button; 3 string select; custom emoji/urls allowed in the object). Included in all message serialization/history/events.
- Interaction callbacks/followups (`type: 4`, `5`, `6`, `7`) accept `data.components`; type 4 creates a bot message with content/embeds/components (at least one required); `5|6` defer (`DEFERRED`); **`7` (UPDATE_MESSAGE)** edits the originating message's `content`/`embeds`/`components` (persisted, `edited_at` set) and broadcasts `MESSAGE_UPDATE` instead of `MESSAGE_CREATE`. Followups also accept `components`.
- Component click: `POST /api/interactions/components` (auth, user) body `{applicationId, customId, componentType?, values?:[string], guildId?, channelId?, messageId?}` → `201 Interaction` with `type: 3`, `data:{custom_id, component_type, values, message_id}`, and **no `token`** in the response (token delivered only to the bot via WS `INTERACTION_CREATE`). Requires the app to be installed in the guild (guild context inferred from `channelId`), channel visibility, and an existing message in that channel if `messageId` given. Bot answers via the existing `POST /api/interactions/:id/:token/callback` (type 4/5/6/7) or WS `INTERACTION_RESPONSE`; interactions expire after 15 minutes and remain single-acknowledged.
- `Interaction.type`: `2` application command (default), `3` message component.

## Phase 9 additions (rules screening, group DM cap, event notifications, thread search, voice joinedAt)

- **Server-side rules enforcement (C16/G15)**: when a guild has `rules.enabled=true` with ≥1 rule in `guild_onboarding`, members who have not accepted (`POST /api/guilds/:id/rules/accept`) are blocked from `POST /api/channels/:id/messages`, `POST /api/channels/:id/threads`, `POST /api/channels/:id/polls`, and scheduled-message dispatch in that guild with `403 {"error":"You must accept the server rules before posting","code":"RULES_NOT_ACCEPTED"}`. Owner and administrators (ADMINISTRATOR) are exempt; DMs and guilds without enabled rules are unaffected. Scheduled messages fail (`FAILED`, error) if rules are not accepted at dispatch.
- **Group DM cap (B8)**: `POST /api/group-dms` now accepts up to **25** members total (creator + 24 recipients); adding a 26th via `POST /api/channels/:id/members` → `400`.
- **Scheduled events depth (C20/J5)**: RSVP accepts `status: "interested" | "going" | "no"`; `interestedCount` counts only interested+going. Background tick (5s) fires **pre-start** (10 minutes before, `SCHEDULED` only) and **start** (at `scheduledStartTime`, within 10 min) notifications for users with `interested`/`going`: inserts `user_notifications` rows (`type: EVENT_STARTING_SOON | EVENT_START`, `data:{eventId,guildId,kind,event}`), sends WS `GUILD_SCHEDULED_EVENT_NOTIFY {kind:"pre"|"start",event,notification:{id,type,title,body,createdAt}}` and Web Push. `GET /api/users/@me/inbox` now also returns `notifications:[{id,type,title,body,data,read,createdAt}]`; `POST /api/users/@me/inbox/read` (no channelId) marks all notifications read. `READY.upcomingEvents` lists up to 20 upcoming/active events the user RSVP'd interested/going to (`{id,guildId,channelId,creatorId,name,description,scheduledStartTime,scheduledEndTime,status,privacyLevel,entityType,location,recurrence,image,parentEventId,occurrenceIndex,userInterest,createdAt}`).
- **Thread-aware `in:` search (E30/L17)**: search `in:` tokens now match channel **and thread names** (case-insensitive substring; optional leading `#`) in addition to channel ids, across guild, channel, and `/api/users/@me/search` scopes.
- **Voice active timer**: `VoiceState.joinedAt` (epoch ms when the connection joined the current voice channel; reset on move) is included in `VOICE_STATE_UPDATE`, `VOICE_STATE_LIST`, and `READY.voiceStates`.

## Phase 10 additions (public banner DTOs, link preview unfurl)

- **Public banner fields**: `GET /api/invites/:code` (anonymous) now includes top-level `banner`, `icon`, `description` plus `guild.banner` / `guild.icon` / `guild.description` alongside the existing fields; discovery cards (`GET /api/discovery/guilds`, `GET /api/discovery/guilds/:id`) and `GET /api/vanity/:code` include `banner` (with existing `icon`, `description`). All shapes remain backward-compatible (additive fields only).
- **Link preview unfurl**: `GET /api/link-preview?url=<http(s) URL>` (auth required, 20/min per user) → `{url,title,description,siteName,image,favicon}` (strings or `null`). Only `http:`/`https:` accepted (`400` for other schemes/invalid URL); each hostname is resolved and **all** resolved addresses must be public (private/loopback/link-local/CGNAT/metadata/IPv6 ULA/link-local/multicast rejected, enforced again at connection time and for each redirect hop); redirects followed ≤3; total timeout 5s; body capped at 512KB; non-HTML responses and failures return `200` with `null` fields (never 500). Extracts `<title>` (og:title preferred), `description` (og:description preferred), `og:site_name`, `og:image`/`twitter:image`, favicon; relative URLs resolved against the final URL; results cached in-memory for 1 hour (max 500 entries).

## Phase 11 additions (super reactions, friend-request rule, priority speaker)

- **Super reactions**: `PUT/DELETE /api/messages/:id/reactions/:emoji/@me?super=true` (or JSON body `{super:true}`; DELETE may include the flag in query/body) marks the user's reaction as super (free for everyone; same 180/min reaction limit). One reaction per (message,user,emoji): adding a normal reaction does not downgrade an existing super reaction, but PUT `super=true` upgrades a normal one. `Message.reactions[]` is now `{emoji, count, superCount, me, meSuper, users:[userId], superUsers:[userId]}` (backward-compatible fields kept). WS `REACTION_ADD`/`REACTION_REMOVE` carry `super:boolean`; aliases `MESSAGE_REACTION_ADD`/`MESSAGE_REACTION_REMOVE` are emitted with the identical `{messageId,channelId,guildId,userId,emoji,super}` payload.
- **Friend-request privacy rule**: `PATCH /api/users/@me {friendRequestRule:"everyone"|"server_members"|"friends_of_friends"}` stored and returned as `User.friendRequestRule` on `/@me` and `READY.friendRequestRule`. On `POST /api/friends/requests` (after self/block/already-friends checks): `server_members` requires sharing ≥1 guild with the target (`403 This user only accepts friend requests from server members`); `friends_of_friends` requires a mutual friend with the target (`403 ...friends of friends`); blocks and existing friendships still take precedence.
- **Priority speaker**: `VoiceState.prioritySpeaker` (boolean, default false) is included in `VOICE_STATE_UPDATE`, `VOICE_STATE_LIST`, and `READY.voiceStates`. A user may send `VOICE_STATE_UPDATE {prioritySpeaker:boolean}` for their own connected state only if they hold `PRIORITY_SPEAKER` (bit 8) on the voice channel (DM members qualify); otherwise the server replies `ERROR {message:"Missing Permissions"}` and ignores it. The flag is broadcast to channel viewers when toggled and reset on leave/move/disconnect.

## Security audit 3 fixes (phases 8–11)

- **F1 type-7 interaction edits**: `type:7 UPDATE_MESSAGE` may only rewrite messages authored by the responding application's bot user; otherwise `403 Cannot edit another user's message`. Component interactions in DMs/non-guild channels require the target message to be the app's own (no installation exists there); otherwise `403 Application is not installed for this channel` (`channelId` required for non-guild component clicks).
- **F2 temporary-invite sweep**: besides disconnect cleanup, the 5s scheduler tick runs `sweepTemporaryMembers()` — temporary members with no roles, no live WS connection, and `joined_at` older than 10 minutes are removed (membership delete, `GUILD_MEMBER_REMOVE`, `GUILD_DELETE`, `member_leave {temporary:true}`, audit `MEMBER_LEAVE {temporary:true}`).
- **F3 discovery privacy**: `GET /api/discovery/guilds/:id` and `GET /api/vanity/:code` channel previews only include channels viewable by an anonymous `@everyone` viewer (computed from @everyone role permissions + `@everyone` role overwrite); private/denied channels are omitted.
- **F4 discovery join rate limit**: `POST /api/discovery/guilds/:id/join` is limited to 10/min per user (`429` + `Retry-After`).
- **F5 media URL validation**: guild `icon` (create + PATCH), `banner`, and `splash` only accept `null` or uploaded-image paths `/uploads/<file>.(png|jpg|jpeg|gif|webp)`; external, `data:`, `javascript:` and other URLs → `400` (role `icon` keeps uploaded-image-or-emoji rule).
- **F6 link-preview media**: extracted `og:image`/`twitter:image`/favicon URLs must be http(s), pass hostname/IP literal checks, and resolve only to public IPs (same SSRF blocklist, DNS-validated); `data:` URLs are stripped; unsafe media fields become `null`.

## GIF provider (server-side KLIPY proxy + media cache)

KLIPY is proxied by the backend so clients only need `parallax-api.kyklos.dev`; the `KLIPY_APP_KEY` is never returned by the proxy endpoints.

- `GET /api/gifs/config` (auth) → `{provider:"klipy", appKey:string|null}` (kept as-is for compatibility; key is the client-side app key).
- `GET /api/gifs/search?q=<query>&page=<n>` (auth, 60/min per user) — proxies KLIPY `/gifs/search` with `per_page=24`; `q` required ≤100 chars, `page` 1–100 (default 1).
- `GET /api/gifs/trending?page=<n>` (auth, 60/min per user) — proxies KLIPY `/gifs/trending` with `per_page=24`.
  Both return normalized `{items:[{id,slug,title,url,previewUrl,width,height}],hasNext,page}` preserving provider order, where `url = file.hd.gif.url || file.md.gif.url` and `previewUrl = file.sm.webp.url || file.sm.gif.url`; provider errors → `502`; unset key → `503`.
- `GET /api/gifs/media?url=<encoded https URL>` — **PUBLIC** (for `<img>`): SSRF-safe media proxy + disk cache. Only `https:` URLs whose hostname is exactly `klipy.com` or ends with `.klipy.com`; userinfo and non-443 ports rejected; hostname DNS-resolved and all addresses must be public (same IP blocklist); redirects re-validated (≤3); upstream timeout 8s; max 25MB; only `image/gif`, `image/webp`, `image/jpeg`, `image/png` accepted. Responses carry the correct `Content-Type`, `Cache-Control: public, max-age=86400`, `X-Content-Type-Options: nosniff`. Cached by `sha256(url)` in `/home/ubuntu/parallax/gifcache` (24h TTL, pruned to ~2000 files); bad URL → `400`, upstream/type failure → `404`; IP rate limit 240/min.
- `POST /api/gifs/share` (auth, 30/min per user) `{slug,q?}` — proxies KLIPY `POST /gifs/share/{slug}` with `{customer_id: userId, q}` and relays the JSON response; invalid slug → `400`, provider failure → `502`.

## Phase 12 additions (cosmetics, channel accent, voice region, event end, refresh, analytics pref)

- **User cosmetics**: `PATCH /api/users/@me` accepts `displayNameStyle` (`classic|blocks|mainframe|journal|gummy|prism` or null), `avatarDecoration`, `nameplate`, `profileEffect` (preset id `[A-Za-z0-9_-]{1,64}` or null), and `profileWidgets` (≤6 array of `{type:"text",text?:≤200}` / `{type:"activity"}` / `{type:"badges"}` / `{type:"connections"}`; text trimmed). Invalid values → `400`. Serialized on all user DTOs (`User.displayNameStyle`, `avatarDecoration`, `nameplate`, `profileEffect`, `profileWidgets`), `/@me`, and `READY.user`.
- **Channel accent**: `PATCH /api/channels/:id {accent?}` — `#rrggbb` hex or null (MANAGE_CHANNELS); `Channel.accent` serialized; broadcast `CHANNEL_UPDATE`; audit `CHANNEL_UPDATE` diff.
- **Guild voice region**: `PATCH /api/guilds/:id {voiceRegion}` — one of `auto|us-east|us-west|europe|asia|india|brazil|sydney`; `Guild.voiceRegion` on summaries/READY; `GUILD_UPDATE` broadcast; audit `GUILD_UPDATE` diff. Default `auto`.
- **Event end notifications**: the 5s scheduler also fires at `scheduledEndTime` (within 10 min, non-canceled events) for `interested`/`going` users: inbox `user_notifications` type `EVENT_END`, WS `GUILD_SCHEDULED_EVENT_NOTIFY {kind:"end",event,notification}`, and Web Push (same shape as pre/start; `notifications[].data.kind` = `pre|start|end`).
- **Sliding auth refresh**: `POST /api/auth/refresh` (Bearer auth) → `{token,user}` — new JWT for the same session `sid`/user with a fresh 30-day expiry (bot tokens rejected 403; revoked/expired/disabled sessions → 401). Previous token remains valid until its own expiry (no blacklist; revocation still governed by session `sid` + `token_version`).
- **Analytics pref**: `PATCH /api/users/@me {analyticsOptOut:boolean}` stored per user; returned as `User.analyticsOptOut` on `/@me`, `READY.analyticsOptOut`, and `READY.user.analyticsOptOut` (not exposed on other users' public DTOs).

## Remaining / notes
Email delivery (tokens returned with `delivery:"mailer-not-configured"`), real-browser WebAuthn attestation QA, async Web Push delivery verification, and client-side-only items (themes rendering, GIF provider, soundboard playback).


## Security audit 1 fixes (2026-12-27)

- **C1 password-reset takeover**: `POST /api/auth/password-reset/request` never returns token/resetUrl; uniform `200 {ok:true}` for existing and unknown emails (enumerator fixed); token logged only to the service journal (mailer-not-configured). **m1**: duplicate username/email now return the same generic 409 message.
- **C2 privilege escalation / M2 hierarchy / m2**: non-admin actors may only grant/edit permission bits they hold; ADMINISTRATOR cannot be granted by non-admins; `@everyone` is treated as position 0 and requires the same subset rule and a positive actor position; roles at/above the actor's highest role cannot be edited, deleted or assigned; role creation ignores client `position` (server assigns below the creator's highest role for non-admins); `PATCH` role positions are validated (0–10000; non-admins must stay below their highest role); member-role assignment/self-assignment requires holding the role's permissions and strict target hierarchy. Moderation (kick/ban/timeout/nickname/role edits) requires actor's highest position > target's highest (owner exempt; self-protected; self role changes denied).
- **H1 uploads**: stored extension and Content-Type are derived from content sniffing only (png/jpeg/gif/webp/mp4/webm/mp3/ogg/wav/pdf/zip/plain-safe-text allowlist); client filename/MIME never determine the extension; HTML/SVG/JS/unknown are rejected (plain text accepted only when declared text/plain and not active-content-like). `/uploads` serves an allowlisted Content-Type, `X-Content-Type-Options: nosniff`, and `Content-Disposition: attachment` for non-media (and octet-stream attachment for legacy/unknown extensions). Soundboard URLs must be local `/uploads/*.mp3|ogg|wav|webm|mp4` audio paths; emoji/sticker JSON URLs must be local `/uploads/*`.
- **H2 logout / WS revocation**: new `POST /api/auth/logout` (revoke current session) and `POST /api/auth/logout-all` (revoke all + bump `token_version`), both `204`. Each WS connection is bound to its JWT `sid` and closed with `4001 Session revoked` when that session is revoked/logged out, or on password change (other sessions), password reset, disable/delete, logout-all; every WS message re-validates session/token_version/disabled state and closes the socket if invalid.
- **M1 rate-limit bypass**: `trust proxy` disabled; bucket key uses `CF-Connecting-IP` with socket-address fallback (X-Forwarded-For ignored). Added per-account login/2FA failure limits: 10 failures / 5 min → `429` + `Retry-After` (keyed by account id and login identifier regardless of IP). Caveat: direct-to-origin connections (bypassing Cloudflare) can spoof `CF-Connecting-IP`; full mitigation requires restricting origin port 2053 to Cloudflare IP ranges (network-level change).
- **M3 QR expiry**: poll checks `expiresAt` before returning any token (approved-but-expired → `expired`, no token); approving or consuming expired requests is denied (`410`/`expired`).
