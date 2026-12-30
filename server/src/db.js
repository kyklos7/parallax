import Database from 'better-sqlite3';
import { DB_PATH } from './config.js';

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  avatar TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT,
  description TEXT,
  owner_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guild_members (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nickname TEXT,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, user_id)
);

CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  topic TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_channels_guild ON channels(guild_id, position);

CREATE TABLE IF NOT EXISTS invites (
  code TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  channel_id TEXT,
  inviter_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER,
  expires_at INTEGER
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  type INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  reference_id TEXT,
  attachments TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);
`);

// ---------------------------------------------------------------------------
// Phase 1 migration (idempotent, gated by PRAGMA user_version)
// ---------------------------------------------------------------------------

function hasColumn(table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
}

function addColumn(table, column, ddl) {
  if (!hasColumn(table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

if (db.pragma('user_version', { simple: true }) < 1) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    // users: profile + presence
    addColumn('users', 'banner', 'banner TEXT');
    addColumn('users', 'accent_color', 'accent_color TEXT');
    addColumn('users', 'bio', 'bio TEXT');
    addColumn('users', 'pronouns', 'pronouns TEXT');
    addColumn('users', 'custom_status_text', 'custom_status_text TEXT');
    addColumn('users', 'custom_status_emoji', 'custom_status_emoji TEXT');
    addColumn('users', 'custom_status_expires', 'custom_status_expires INTEGER');
    addColumn('users', 'presence', 'presence TEXT');

    // guild members: timeout
    addColumn('guild_members', 'timeout_until', 'timeout_until INTEGER');

    // messages: replies + nonce (pinned state lives in pins)
    addColumn('messages', 'reply_to', 'reply_to TEXT');
    addColumn('messages', 'nonce', 'nonce TEXT');

    // channels: nullable guild_id (DMs), parent/category, nsfw, group owner, thread metadata
    const channelSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='channels'").get()?.sql || '';
    if (/guild_id\s+TEXT\s+NOT\s+NULL/i.test(channelSql)) {
      db.exec(`
        CREATE TABLE channels_v1 (
          id TEXT PRIMARY KEY,
          guild_id TEXT REFERENCES guilds(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          type INTEGER NOT NULL DEFAULT 0,
          position INTEGER NOT NULL DEFAULT 0,
          topic TEXT,
          nsfw INTEGER NOT NULL DEFAULT 0,
          parent_id TEXT,
          owner_id TEXT,
          thread_metadata TEXT,
          created_at INTEGER NOT NULL
        );
        INSERT INTO channels_v1 (id, guild_id, name, type, position, topic, nsfw, parent_id, owner_id, thread_metadata, created_at)
          SELECT id, guild_id, name, type, position, topic, 0, NULL, NULL, NULL, created_at FROM channels;
        DROP TABLE channels;
        ALTER TABLE channels_v1 RENAME TO channels;
      `);
    } else {
      addColumn('channels', 'nsfw', 'nsfw INTEGER NOT NULL DEFAULT 0');
      addColumn('channels', 'parent_id', 'parent_id TEXT');
      addColumn('channels', 'owner_id', 'owner_id TEXT');
      addColumn('channels', 'thread_metadata', 'thread_metadata TEXT');
    }
    db.exec('CREATE INDEX IF NOT EXISTS idx_channels_guild ON channels(guild_id, position)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_channels_parent ON channels(parent_id, position)');

    // roles & member roles
    db.exec(`
      CREATE TABLE IF NOT EXISTS roles (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        permissions TEXT NOT NULL DEFAULT '0',
        color INTEGER NOT NULL DEFAULT 0,
        hoist INTEGER NOT NULL DEFAULT 0,
        mentionable INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        managed INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_roles_guild ON roles(guild_id, position);
      CREATE TABLE IF NOT EXISTS member_roles (
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        PRIMARY KEY (user_id, role_id)
      );
      CREATE INDEX IF NOT EXISTS idx_member_roles_guild ON member_roles(guild_id, role_id);
      CREATE TABLE IF NOT EXISTS channel_overwrites (
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        target_id TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('role', 'member')),
        allow TEXT NOT NULL DEFAULT '0',
        deny TEXT NOT NULL DEFAULT '0',
        PRIMARY KEY (channel_id, target_id)
      );
    `);

    // social
    db.exec(`
      CREATE TABLE IF NOT EXISTS friend_requests (
        id TEXT PRIMARY KEY,
        from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_friend_requests_to ON friend_requests(to_id, status);
      CREATE INDEX IF NOT EXISTS idx_friend_requests_from ON friend_requests(from_id, status);
      CREATE TABLE IF NOT EXISTS friends (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, friend_id)
      );
      CREATE TABLE IF NOT EXISTS blocks (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, blocked_id)
      );
      CREATE TABLE IF NOT EXISTS dm_members (
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (channel_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_dm_members_user ON dm_members(user_id);
    `);

    // messages extras
    db.exec(`
      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        channel_id TEXT,
        message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
        filename TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
        width INTEGER,
        height INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_attachments_message ON attachments(message_id);
      CREATE TABLE IF NOT EXISTS pins (
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        pinned_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (channel_id, message_id)
      );
      CREATE TABLE IF NOT EXISTS read_states (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        last_message_id TEXT,
        last_read_at INTEGER NOT NULL,
        mention_count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, channel_id)
      );
      CREATE TABLE IF NOT EXISTS guild_bans (
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        moderator_id TEXT NOT NULL,
        reason TEXT,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS audit_log (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        actor_id TEXT NOT NULL,
        action_type TEXT NOT NULL,
        target_id TEXT,
        target_type TEXT,
        changes TEXT NOT NULL DEFAULT '{}',
        reason TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_guild ON audit_log(guild_id, created_at DESC, id DESC);
      CREATE TABLE IF NOT EXISTS custom_emojis (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        uploader_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS stickers (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT,
        url TEXT NOT NULL,
        uploader_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS voice_states (
        user_id TEXT PRIMARY KEY,
        guild_id TEXT,
        channel_id TEXT,
        self_mute INTEGER NOT NULL DEFAULT 0,
        self_deaf INTEGER NOT NULL DEFAULT 0,
        video INTEGER NOT NULL DEFAULT 0,
        streaming INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
    `);

    // Seed @everyone role for existing guilds
    const DEFAULT_EVERYONE = ((1n << 0n) | (1n << 6n) | (1n << 9n) | (1n << 10n) | (1n << 11n) | (1n << 14n) |
      (1n << 15n) | (1n << 16n) | (1n << 18n) | (1n << 20n) | (1n << 21n) | (1n << 25n) | (1n << 26n) |
      (1n << 31n) | (1n << 38n)).toString();
    const guilds = db.prepare('SELECT id, created_at FROM guilds').all();
    const ins = db.prepare(
      `INSERT OR IGNORE INTO roles (id, guild_id, name, permissions, color, hoist, mentionable, position, managed, created_at)
       VALUES (?, ?, '@everyone', ?, 0, 0, 0, 0, 0, ?)`
    );
    for (const g of guilds) ins.run(g.id, g.id, DEFAULT_EVERYONE, g.created_at);

    db.pragma('user_version = 1');
  });
  migrate();
  db.pragma('foreign_keys = ON');
  const fkIssues = db.pragma('foreign_key_check');
  if (fkIssues.length) console.error('[parallax] foreign_key_check issues:', fkIssues.slice(0, 5));
}

if (db.pragma('user_version', { simple: true }) < 2) {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS notification_settings (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        scope_type TEXT NOT NULL CHECK (scope_type IN ('guild', 'channel')),
        scope_id TEXT NOT NULL,
        level TEXT NOT NULL DEFAULT 'all' CHECK (level IN ('all', 'mentions', 'none')),
        muted_until INTEGER,
        suppress_everyone INTEGER NOT NULL DEFAULT 0,
        suppress_roles INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, scope_type, scope_id)
      );
      CREATE TABLE IF NOT EXISTS highlights (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        word TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, word)
      );
    `);
    db.pragma('user_version = 2');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 3) {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS thread_members (
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (channel_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_thread_members_user ON thread_members(user_id);
      CREATE TABLE IF NOT EXISTS forum_tags (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        emoji TEXT,
        moderated INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_forum_tags_channel ON forum_tags(channel_id, position);
    `);
    db.pragma('user_version = 3');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 4) {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS guild_events (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        channel_id TEXT,
        creator_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        scheduled_start_time INTEGER NOT NULL,
        scheduled_end_time INTEGER,
        status TEXT NOT NULL DEFAULT 'SCHEDULED',
        privacy_level INTEGER NOT NULL DEFAULT 2,
        entity_type INTEGER NOT NULL DEFAULT 2,
        entity_metadata TEXT,
        recurrence TEXT,
        image TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_guild_events_guild ON guild_events(guild_id, scheduled_start_time);
      CREATE TABLE IF NOT EXISTS event_interests (
        event_id TEXT NOT NULL REFERENCES guild_events(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'interested',
        created_at INTEGER NOT NULL,
        PRIMARY KEY (event_id, user_id)
      );
    `);
    db.pragma('user_version = 4');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 5) {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS automod_rules (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        event_type TEXT NOT NULL DEFAULT 'MESSAGE_SEND',
        trigger_type TEXT NOT NULL,
        trigger_metadata TEXT NOT NULL DEFAULT '{}',
        actions TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1,
        exempt_roles TEXT NOT NULL DEFAULT '[]',
        exempt_channels TEXT NOT NULL DEFAULT '[]',
        creator_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_automod_rules_guild ON automod_rules(guild_id, created_at);
      CREATE TABLE IF NOT EXISTS automod_alerts (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        rule_id TEXT,
        message_id TEXT,
        channel_id TEXT,
        user_id TEXT,
        action_type TEXT,
        matched TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_automod_alerts_guild ON automod_alerts(guild_id, created_at DESC, id DESC);
    `);
    db.pragma('user_version = 5');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 6) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    addColumn('users', 'is_bot', 'is_bot INTEGER NOT NULL DEFAULT 0');
    addColumn('messages', 'embeds', "embeds TEXT NOT NULL DEFAULT '[]'");
    addColumn('messages', 'webhook_id', 'webhook_id TEXT');
    addColumn('messages', 'webhook_name', 'webhook_name TEXT');
    addColumn('messages', 'webhook_avatar', 'webhook_avatar TEXT');
    db.exec(`
      CREATE TABLE IF NOT EXISTS webhooks (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        creator_id TEXT NOT NULL,
        name TEXT NOT NULL,
        avatar TEXT,
        token TEXT NOT NULL UNIQUE,
        type INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_webhooks_channel ON webhooks(channel_id);
      CREATE TABLE IF NOT EXISTS bots (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        icon TEXT,
        token_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_commands (
        id TEXT PRIMARY KEY,
        application_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        guild_id TEXT,
        name TEXT NOT NULL,
        description TEXT,
        options TEXT NOT NULL DEFAULT '[]',
        type INTEGER NOT NULL DEFAULT 1,
        default_member_permissions TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_app_commands_app ON app_commands(application_id, guild_id);
      CREATE TABLE IF NOT EXISTS command_interactions (
        id TEXT PRIMARY KEY,
        application_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        command_id TEXT,
        command_name TEXT,
        guild_id TEXT,
        channel_id TEXT,
        user_id TEXT NOT NULL,
        token TEXT NOT NULL UNIQUE,
        data TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'PENDING',
        response TEXT,
        created_at INTEGER NOT NULL,
        responded_at INTEGER
      );
    `);
    db.pragma('user_version = 6');
  });
  migrate();
  db.pragma('foreign_keys = ON');
}

if (db.pragma('user_version', { simple: true }) < 7) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    addColumn('guilds', 'discovery', 'discovery INTEGER NOT NULL DEFAULT 0');
    addColumn('guilds', 'tags', "tags TEXT NOT NULL DEFAULT '[]'");
    addColumn('guilds', 'category', 'category TEXT');
    addColumn('guilds', 'vanity_code', 'vanity_code TEXT');
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_guilds_vanity ON guilds(vanity_code) WHERE vanity_code IS NOT NULL;
      CREATE TABLE IF NOT EXISTS soundboard_sounds (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        volume INTEGER NOT NULL DEFAULT 100,
        uploader_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_soundboard_guild ON soundboard_sounds(guild_id, created_at);
    `);
    db.pragma('user_version = 7');
  });
  migrate();
  db.pragma('foreign_keys = ON');
}

if (db.pragma('user_version', { simple: true }) < 8) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    addColumn('users', 'totp_secret', 'totp_secret TEXT');
    addColumn('users', 'totp_enabled', 'totp_enabled INTEGER NOT NULL DEFAULT 0');
    addColumn('users', 'email_verified', 'email_verified INTEGER NOT NULL DEFAULT 0');
    addColumn('users', 'disabled', 'disabled INTEGER NOT NULL DEFAULT 0');
    addColumn('users', 'token_version', 'token_version INTEGER NOT NULL DEFAULT 0');
    addColumn('users', 'allow_dms', "allow_dms TEXT NOT NULL DEFAULT 'everyone'");
    addColumn('users', 'activity', 'activity TEXT');
    addColumn('users', 'terms_accepted_at', 'terms_accepted_at INTEGER');
    addColumn('users', 'deleted_at', 'deleted_at INTEGER');
    addColumn('messages', 'tts', 'tts INTEGER NOT NULL DEFAULT 0');
    addColumn('messages', 'forwarded_from', 'forwarded_from TEXT');
    addColumn('messages', 'flags', 'flags INTEGER NOT NULL DEFAULT 0');
    addColumn('messages', 'sticker_id', 'sticker_id TEXT');
    addColumn('channels', 'slowmode', 'slowmode INTEGER NOT NULL DEFAULT 0');
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER,
        user_agent TEXT,
        ip TEXT,
        revoked INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE TABLE IF NOT EXISTS auth_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_auth_tokens_hash ON auth_tokens(token_hash, type);
      CREATE TABLE IF NOT EXISTS passkeys (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        credential_id TEXT NOT NULL UNIQUE,
        public_key TEXT NOT NULL,
        counter INTEGER NOT NULL DEFAULT 0,
        transports TEXT,
        name TEXT,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys(user_id);
      CREATE TABLE IF NOT EXISTS passkey_challenges (
        challenge TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        user_id TEXT,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS login_challenges (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS qr_login_requests (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        user_id TEXT,
        token TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        approved_at INTEGER,
        consumed_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS connections (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        name TEXT,
        url TEXT,
        username TEXT,
        verified INTEGER NOT NULL DEFAULT 0,
        visibility INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS authorized_apps (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        application_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        scopes TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        last_used_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS polls (
        id TEXT PRIMARY KEY,
        message_id TEXT,
        channel_id TEXT NOT NULL,
        guild_id TEXT,
        question TEXT NOT NULL,
        answers TEXT NOT NULL,
        multiselect INTEGER NOT NULL DEFAULT 0,
        anonymous INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER,
        ended_at INTEGER,
        creator_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_polls_message ON polls(message_id);
      CREATE TABLE IF NOT EXISTS poll_votes (
        poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        answer_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (poll_id, user_id, answer_id)
      );
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        user_agent TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS guild_boosts (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_guild_boosts_guild ON guild_boosts(guild_id);
      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        guild_id TEXT,
        reason TEXT,
        details TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        created_at INTEGER NOT NULL,
        reviewed_by TEXT,
        reviewed_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS guild_themes (
        guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
        accent TEXT,
        gradient TEXT,
        updated_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS dm_requests (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        from_user_id TEXT NOT NULL,
        to_user_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS user_badges (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        badge_id TEXT NOT NULL,
        granted_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, badge_id)
      );
    `);
    db.pragma('user_version = 8');
  });
  migrate();
  db.pragma('foreign_keys = ON');
}

if (db.pragma('user_version', { simple: true }) < 9) {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS guild_rule_acceptances (
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        accepted_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, user_id)
      );
    `);
    db.pragma('user_version = 9');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 10) {
  const migrate = db.transaction(() => {
    addColumn('guild_events', 'parent_event_id', 'parent_event_id TEXT');
    addColumn('guild_events', 'occurrence_index', 'occurrence_index INTEGER NOT NULL DEFAULT 0');
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_event_occurrence ON guild_events(parent_event_id, scheduled_start_time) WHERE parent_event_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_event_parent ON guild_events(parent_event_id);
      CREATE TABLE IF NOT EXISTS guild_app_installations (
        guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        application_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        installed_by TEXT NOT NULL,
        permissions TEXT NOT NULL DEFAULT '0',
        created_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, application_id)
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(content, content='messages', content_rowid='rowid', tokenize='unicode61');
    `);
    const ftsCount = db.prepare('SELECT COUNT(*) AS n FROM messages_fts').get().n;
    if (ftsCount === 0) {
      db.exec("INSERT INTO messages_fts(rowid, content) SELECT rowid, content FROM messages");
    }
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
      END;
      CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content) VALUES('delete', old.rowid, old.content);
      END;
      CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE OF content ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content) VALUES('delete', old.rowid, old.content);
        INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
      END;
    `);
    db.pragma('user_version = 10');
  });
  migrate();
}


// Built-in sticker packs (always available, seeded once by migration 22).
// guild_id stays 'builtin' and the stickers table no longer has a guild FK.
export const BUILTIN_STICKERS = [
  { id: 'builtin_parallax_01', pack: 'Parallax Pals', name: 'Wave', url: '/stickers/parallax-wave.svg' },
  { id: 'builtin_parallax_02', pack: 'Parallax Pals', name: 'Laugh', url: '/stickers/parallax-laugh.svg' },
  { id: 'builtin_parallax_03', pack: 'Parallax Pals', name: 'Cry', url: '/stickers/parallax-cry.svg' },
  { id: 'builtin_parallax_04', pack: 'Parallax Pals', name: 'Angry', url: '/stickers/parallax-angry.svg' },
  { id: 'builtin_parallax_05', pack: 'Parallax Pals', name: 'Love', url: '/stickers/parallax-love.svg' },
  { id: 'builtin_parallax_06', pack: 'Parallax Pals', name: 'Think', url: '/stickers/parallax-think.svg' },
  { id: 'builtin_parallax_07', pack: 'Parallax Pals', name: 'Thumbs Up', url: '/stickers/parallax-thumbsup.svg' },
  { id: 'builtin_parallax_08', pack: 'Parallax Pals', name: 'Sleep', url: '/stickers/parallax-sleep.svg' },
  { id: 'builtin_spacejunk_01', pack: 'Space Junk', name: 'Rocket', url: '/stickers/spacejunk-rocket.svg' },
  { id: 'builtin_spacejunk_02', pack: 'Space Junk', name: 'Comet', url: '/stickers/spacejunk-comet.svg' },
  { id: 'builtin_spacejunk_03', pack: 'Space Junk', name: 'Moon', url: '/stickers/spacejunk-moon.svg' },
  { id: 'builtin_spacejunk_04', pack: 'Space Junk', name: 'Alien', url: '/stickers/spacejunk-alien.svg' },
  { id: 'builtin_spacejunk_05', pack: 'Space Junk', name: 'Satellite', url: '/stickers/spacejunk-satellite.svg' },
  { id: 'builtin_spacejunk_06', pack: 'Space Junk', name: 'Star', url: '/stickers/spacejunk-star.svg' },
  { id: 'builtin_spacejunk_07', pack: 'Space Junk', name: 'UFO', url: '/stickers/spacejunk-ufo.svg' },
  { id: 'builtin_spacejunk_08', pack: 'Space Junk', name: 'Astronaut', url: '/stickers/spacejunk-astronaut.svg' },
];

if (db.pragma('user_version', { simple: true }) < 24) {
  const migrate = db.transaction(() => {
    addColumn('guild_members', 'join_method', 'join_method TEXT');
    addColumn('soundboard_sounds', 'related_emoji', 'related_emoji TEXT');
    addColumn('stickers', 'related_emoji', 'related_emoji TEXT');
    addColumn('roles', 'style', "style TEXT NOT NULL DEFAULT 'solid'");
    addColumn('guilds', 'join_mode', "join_mode TEXT NOT NULL DEFAULT 'invite'");
    addColumn('guilds', 'community', 'community INTEGER NOT NULL DEFAULT 0');
    addColumn('guilds', 'apply_from_profile', 'apply_from_profile INTEGER NOT NULL DEFAULT 0');
    db.pragma('user_version = 24');
  });
  migrate();
}

// v25: backfill columns that an earlier v24 bump marked applied before they were added.
if (db.pragma('user_version', { simple: true }) < 25) {
  const migrate = db.transaction(() => {
    addColumn('guild_members', 'join_method', 'join_method TEXT');
    addColumn('soundboard_sounds', 'related_emoji', 'related_emoji TEXT');
    addColumn('stickers', 'related_emoji', 'related_emoji TEXT');
    addColumn('roles', 'style', "style TEXT NOT NULL DEFAULT 'solid'");
    addColumn('guilds', 'join_mode', "join_mode TEXT NOT NULL DEFAULT 'invite'");
    addColumn('guilds', 'community', 'community INTEGER NOT NULL DEFAULT 0');
    addColumn('guilds', 'apply_from_profile', 'apply_from_profile INTEGER NOT NULL DEFAULT 0');
    db.pragma('user_version = 25');
  });
  migrate();
}

// v26: Google OAuth linking + OAuth state table + verify existing accounts.
if (db.pragma('user_version', { simple: true }) < 26) {
  const migrate = db.transaction(() => {
    addColumn('users', 'google_id', 'google_id TEXT');
    addColumn('users', 'google_linked_at', 'google_linked_at INTEGER');
    addColumn('users', 'google_email', 'google_email TEXT');
    db.exec(`
      CREATE TABLE IF NOT EXISTS oauth_states (
        state TEXT PRIMARY KEY,
        intent TEXT NOT NULL DEFAULT 'login',
        user_id TEXT,
        return_to TEXT NOT NULL DEFAULT '/',
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL;
      CREATE TABLE IF NOT EXISTS oauth_tickets (
        ticket TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        return_to TEXT NOT NULL DEFAULT '/',
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS mail_outbox (
        id TEXT PRIMARY KEY,
        to_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mail_outbox_to ON mail_outbox(to_email, created_at DESC);
    `);
    // Existing accounts predate compulsory email verification: mark them verified
    // so nobody who already uses Parallax is locked out. Only run the backfill on
    // the migration step itself (fresh installs have no users yet).
    db.prepare("UPDATE users SET email_verified = 1 WHERE email_verified = 0 AND deleted_at IS NULL").run();
    db.pragma('user_version = 26');
  });
  migrate();
}

// v28: App directory categories — bots.category drives the Discover -> Apps tabs.
if (db.pragma('user_version', { simple: true }) < 28) {
  const migrate = db.transaction(() => {
    addColumn('bots', 'category', "category TEXT NOT NULL DEFAULT ''");
    // Deterministic backfill so existing directory rows spread across the five
    // app categories (Featured is the unfiltered view).
    db.exec(`
      UPDATE bots SET category = CASE (CAST(id AS INTEGER) % 5)
        WHEN 0 THEN 'Games'
        WHEN 1 THEN 'Entertainment'
        WHEN 2 THEN 'Moderation and Tools'
        WHEN 3 THEN 'Social'
        ELSE 'Utilities'
      END
      WHERE category IS NULL OR category = '';
    `);
    db.pragma('user_version = 28');
  });
  migrate();
}

// v29: Remove out-of-scope features — date of birth, per-server profiles,
// server templates (user-created snapshots + starter gallery) and the channel
// nsfw/age-restriction flag.
if (db.pragma('user_version', { simple: true }) < 29) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    if (hasColumn('users', 'dob')) db.exec('ALTER TABLE users DROP COLUMN dob');
    if (hasColumn('channels', 'nsfw')) db.exec('ALTER TABLE channels DROP COLUMN nsfw');
    if (hasColumn('guilds', 'explicit_content_filter')) db.exec('ALTER TABLE guilds DROP COLUMN explicit_content_filter');
    db.exec('DROP TABLE IF EXISTS guild_member_profiles');
    db.exec('DROP TABLE IF EXISTS guild_templates');
    db.pragma('user_version = 29');
  });
  migrate();
  db.pragma('foreign_keys = ON');
}

// v30: Remove saved messages/bookmarks, reminders, scheduled messages and the
// inbox (inbox_mentions + user_notifications, which only backed the inbox).
if (db.pragma('user_version', { simple: true }) < 30) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    db.exec('DROP TABLE IF EXISTS bookmarks');
    db.exec('DROP TABLE IF EXISTS scheduled_messages');
    db.exec('DROP TABLE IF EXISTS inbox_mentions');
    db.exec('DROP TABLE IF EXISTS user_notifications');
    db.pragma('user_version = 30');
  });
  migrate();
  db.pragma('foreign_keys = ON');
}

// v31: Per-member Server Tag adoption (opt-in, default off).
if (db.pragma('user_version', { simple: true }) < 31) {
  const migrate = db.transaction(() => {
    addColumn('guild_members', 'tag_adopted', 'tag_adopted INTEGER NOT NULL DEFAULT 0');
    db.pragma('user_version = 31');
  });
  migrate();
}

// v32: Remove the "games the server plays" field.
if (db.pragma('user_version', { simple: true }) < 32) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    if (hasColumn('guilds', 'games')) db.exec('ALTER TABLE guilds DROP COLUMN games');
    db.pragma('user_version = 32');
  });
  migrate();
  db.pragma('foreign_keys = ON');
}

// v33: Remove the community/onboarding bundle (onboarding, welcome screen,
// community flag, join modes, apply-from-profile). Server Rules stay: they move
// from guild_onboarding onto guilds so the rules gate keeps working.
if (db.pragma('user_version', { simple: true }) < 33) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    addColumn('guilds', 'rules_enabled', 'rules_enabled INTEGER NOT NULL DEFAULT 0');
    addColumn('guilds', 'rules', "rules TEXT NOT NULL DEFAULT '[]'");
    if (db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='guild_onboarding'").get()) {
      db.exec(`
        UPDATE guilds SET
          rules_enabled = COALESCE((SELECT rules_enabled FROM guild_onboarding o WHERE o.guild_id = guilds.id), 0),
          rules = COALESCE((SELECT rules FROM guild_onboarding o WHERE o.guild_id = guilds.id), '[]')
        WHERE EXISTS (SELECT 1 FROM guild_onboarding o WHERE o.guild_id = guilds.id)
      `);
      db.exec('DROP TABLE IF EXISTS guild_onboarding');
    }
    if (hasColumn('guilds', 'community')) db.exec('ALTER TABLE guilds DROP COLUMN community');
    if (hasColumn('guilds', 'join_mode')) db.exec('ALTER TABLE guilds DROP COLUMN join_mode');
    if (hasColumn('guilds', 'apply_from_profile')) db.exec('ALTER TABLE guilds DROP COLUMN apply_from_profile');
    db.pragma('user_version = 33');
  });
  migrate();
  db.pragma('foreign_keys = ON');
}

// v41: voice region is no longer a feature; drop the stored column.
// v43: account association by device. The client asserts a stable device id
// (localStorage uuid) on auth; moderation (ban/kick/timeout) reaches the
// associated accounts that share the device.
if (db.pragma('user_version', { simple: true }) < 43) {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS user_devices (
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        first_seen INTEGER NOT NULL,
        PRIMARY KEY (user_id, device_id)
      );
      CREATE INDEX IF NOT EXISTS idx_user_devices_device ON user_devices(device_id);
    `);
    db.pragma('user_version = 43');
  });
  migrate();
}

// v42: pending Google signups. A brand-new Google identity must finish the
// signup form on the SPA (pick username + display name) instead of having a
// user row auto-created; the short-lived ticket carries the verified Google
// profile between the OAuth callback and POST /api/auth/google/complete.
if (db.pragma('user_version', { simple: true }) < 42) {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS google_signup_tickets (
        ticket TEXT PRIMARY KEY,
        google_id TEXT NOT NULL,
        email TEXT NOT NULL,
        name TEXT,
        picture TEXT,
        return_to TEXT NOT NULL DEFAULT '/',
        suggested_username TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0
      )
    `);
    db.pragma('user_version = 42');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 41) {
  const migrate = db.transaction(() => {
    if (hasColumn('guilds', 'voice_region')) db.exec('ALTER TABLE guilds DROP COLUMN voice_region');
    db.pragma('user_version = 41');
  });
  migrate();
}

// v40: persisted email notification prefs (communication/social/announcements).
if (db.pragma('user_version', { simple: true }) < 40) {
  const migrate = db.transaction(() => {
    addColumn('users', 'email_prefs', "email_prefs TEXT NOT NULL DEFAULT '{}'");
    db.pragma('user_version = 40');
  });
  migrate();
}

// v39: 2FA backup codes are gone; TOTP is the only second factor.
if (db.pragma('user_version', { simple: true }) < 39) {
  const migrate = db.transaction(() => {
    db.exec('DROP TABLE IF EXISTS backup_codes');
    db.pragma('user_version = 39');
  });
  migrate();
}

// v38: profile visibility is everyone | small_servers (friends collapsed to
// shared-server) and friend request rule is everyone | server_members
// (friends_of_friends collapsed to server_members).
if (db.pragma('user_version', { simple: true }) < 38) {
  const migrate = db.transaction(() => {
    db.exec("UPDATE users SET profile_visibility = 'small_servers' WHERE profile_visibility = 'friends'");
    db.exec("UPDATE users SET friend_request_rule = 'server_members' WHERE friend_request_rule = 'friends_of_friends'");
    db.pragma('user_version = 38');
  });
  migrate();
}

// v34: Track real member activity for the Members screen/prune (last_active_at).
if (db.pragma('user_version', { simple: true }) < 34) {
  const migrate = db.transaction(() => {
    addColumn('guild_members', 'last_active_at', 'last_active_at INTEGER');
    db.pragma('user_version = 34');
  });
  migrate();
}

// v37: AutoMod only supports spam detection and mention spam; drop the other rule types.
if (db.pragma('user_version', { simple: true }) < 37) {
  const migrate = db.transaction(() => {
    db.exec("DELETE FROM automod_rules WHERE trigger_type NOT IN ('SPAM', 'MENTION_SPAM')");
    db.pragma('user_version = 37');
  });
  migrate();
}

// v36: verification_level only supports 0-3 (phone verification removed).
if (db.pragma('user_version', { simple: true }) < 36) {
  const migrate = db.transaction(() => {
    db.exec('UPDATE guilds SET verification_level = 3 WHERE verification_level >= 4');
    db.pragma('user_version = 36');
  });
  migrate();
}

// v35: Temporary members are gone (temporary on invites/guild_members dropped).
if (db.pragma('user_version', { simple: true }) < 35) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    if (hasColumn('invites', 'temporary')) {
      db.exec('ALTER TABLE invites DROP COLUMN temporary');
    }
    if (hasColumn('guild_members', 'temporary')) {
      db.exec('ALTER TABLE guild_members DROP COLUMN temporary');
    }
    db.pragma('user_version = 35');
  });
  migrate();
  db.pragma('foreign_keys = ON');
}

if (db.pragma('user_version', { simple: true }) < 23) {
  const migrate = db.transaction(() => {
    addColumn('users', 'game_collection', "game_collection TEXT NOT NULL DEFAULT '{}'");
    db.pragma('user_version = 23');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 22) {
  db.pragma('foreign_keys = OFF');
  const migrate = db.transaction(() => {
    const tableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='stickers'").get()?.sql || '';
    if (!hasColumn('stickers', 'builtin') || /REFERENCES\s+guilds/i.test(tableSql)) {
      const builtinExpr = hasColumn('stickers', 'builtin') ? 'builtin' : '0';
      db.exec(`
        CREATE TABLE IF NOT EXISTS stickers_v22 (
          id TEXT PRIMARY KEY,
          guild_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          url TEXT NOT NULL,
          uploader_id TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          builtin INTEGER NOT NULL DEFAULT 0
        );
        INSERT OR IGNORE INTO stickers_v22 (id, guild_id, name, description, url, uploader_id, created_at, builtin)
          SELECT id, guild_id, name, description, url, uploader_id, created_at, ${builtinExpr} FROM stickers;
        DROP TABLE stickers;
        ALTER TABLE stickers_v22 RENAME TO stickers;
      `);
    } else {
      addColumn('stickers', 'builtin', 'builtin INTEGER NOT NULL DEFAULT 0');
    }
    db.exec('CREATE INDEX IF NOT EXISTS idx_stickers_guild ON stickers(guild_id, created_at ASC)');
    const seed = db.prepare(
      'INSERT OR IGNORE INTO stickers (id, guild_id, name, description, url, uploader_id, created_at, builtin) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
    );
    BUILTIN_STICKERS.forEach((s, i) => {
      seed.run(s.id, 'builtin', s.name, s.pack, s.url, 'system', 1798000000000 + i);
    });
    db.pragma('user_version = 22');
  });
  migrate();
  db.pragma('foreign_keys = ON');
}

// Built-in stickers are permanent fixtures: re-seed them on every startup so a
// purge/cleanup of `stickers` (or a legacy DB that skipped migration 22's body)
// can never leave the builtin packs empty. INSERT OR IGNORE keeps this idempotent.
if (hasColumn('stickers', 'builtin')) {
  const reseed = db.prepare(
    'INSERT OR IGNORE INTO stickers (id, guild_id, name, description, url, uploader_id, created_at, builtin) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
  );
  const tx = db.transaction(() => {
    BUILTIN_STICKERS.forEach((s, i) => {
      reseed.run(s.id, 'builtin', s.name, s.pack, s.url, 'system', 1798000000000 + i);
    });
  });
  tx();
}

if (db.pragma('user_version', { simple: true }) < 21) {
  const migrate = db.transaction(() => {
    addColumn('guilds', 'show_members_channel_list', 'show_members_channel_list INTEGER NOT NULL DEFAULT 0');
    addColumn('guilds', 'restrict_prune_admins', 'restrict_prune_admins INTEGER NOT NULL DEFAULT 0');
    addColumn('guilds', 'activity_alerts', 'activity_alerts INTEGER NOT NULL DEFAULT 1');
    db.pragma('user_version = 21');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 20) {
  const migrate = db.transaction(() => {
    addColumn('users', 'display_name_style', 'display_name_style TEXT');
    addColumn('users', 'avatar_decoration', 'avatar_decoration TEXT');
    addColumn('users', 'nameplate', 'nameplate TEXT');
    addColumn('users', 'profile_effect', 'profile_effect TEXT');
    addColumn('users', 'profile_widgets', 'profile_widgets TEXT');
    addColumn('users', 'analytics_opt_out', 'analytics_opt_out INTEGER NOT NULL DEFAULT 0');
    addColumn('channels', 'accent', 'accent TEXT');
    addColumn('guilds', 'voice_region', "voice_region TEXT NOT NULL DEFAULT 'auto'");
    addColumn('guild_events', 'end_notified', 'end_notified INTEGER NOT NULL DEFAULT 0');
    db.pragma('user_version = 20');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 19) {
  const migrate = db.transaction(() => {
    addColumn('reactions', 'super', 'super INTEGER NOT NULL DEFAULT 0');
    addColumn('users', 'friend_request_rule', "friend_request_rule TEXT NOT NULL DEFAULT 'everyone'");
    db.pragma('user_version = 19');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 18) {
  const migrate = db.transaction(() => {
    addColumn('guild_events', 'start_notified', 'start_notified INTEGER NOT NULL DEFAULT 0');
    addColumn('guild_events', 'pre_notified', 'pre_notified INTEGER NOT NULL DEFAULT 0');
    db.exec(`
    `);
    db.pragma('user_version = 18');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 17) {
  const migrate = db.transaction(() => {
    addColumn('guilds', 'banner', 'banner TEXT');
    addColumn('guilds', 'splash', 'splash TEXT');
    addColumn('roles', 'icon', 'icon TEXT');
    addColumn('invites', 'temporary', 'temporary INTEGER NOT NULL DEFAULT 0');
    addColumn('guild_members', 'temporary', 'temporary INTEGER NOT NULL DEFAULT 0');
    addColumn('messages', 'components', "components TEXT NOT NULL DEFAULT '[]'");
    addColumn('command_interactions', 'interaction_type', 'interaction_type INTEGER NOT NULL DEFAULT 2');
    db.pragma('user_version = 17');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 16) {
  const migrate = db.transaction(() => {
    addColumn('attachments', 'alt_text', 'alt_text TEXT');
    addColumn('attachments', 'spoiler', 'spoiler INTEGER NOT NULL DEFAULT 0');
    addColumn('users', 'friend_online_notify', 'friend_online_notify TEXT');
    db.pragma('user_version = 16');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 15) {
  const migrate = db.transaction(() => {
    addColumn('users', 'totp_last_step', 'totp_last_step INTEGER NOT NULL DEFAULT 0');
    db.exec(`
      CREATE TABLE IF NOT EXISTS voice_moderation (
        user_id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        server_mute INTEGER NOT NULL DEFAULT 0,
        server_deaf INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
    `);
    // P1 migration: repair passkey rows stored as comma-separated byte lists -> base64url
    const fixBytes = (val) => {
      if (typeof val !== 'string' || !val.includes(',')) return val;
      const nums = val.split(',').map((n) => Number(n.trim()));
      if (!nums.length || nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return val;
      return Buffer.from(nums).toString('base64url');
    };
    const rows = db.prepare("SELECT id, credential_id, public_key FROM passkeys WHERE credential_id LIKE '%,%' OR public_key LIKE '%,%'").all();
    for (const r of rows) {
      db.prepare('UPDATE passkeys SET credential_id = ?, public_key = ? WHERE id = ?').run(
        fixBytes(r.credential_id),
        fixBytes(r.public_key),
        r.id
      );
    }
    db.pragma('user_version = 15');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 14) {
  const migrate = db.transaction(() => {
    addColumn('friend_requests', 'note', 'note TEXT');
    addColumn('users', 'pinned_dms', 'pinned_dms TEXT');
    addColumn('users', 'pinned_channels', 'pinned_channels TEXT');
    addColumn('users', 'profile_visibility', "profile_visibility TEXT NOT NULL DEFAULT 'everyone'");
    db.pragma('user_version = 14');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 13) {
  const migrate = db.transaction(() => {
    addColumn('messages', 'system', 'system TEXT');
    addColumn('messages', 'voice_duration_ms', 'voice_duration_ms INTEGER');
    addColumn('messages', 'voice_waveform', 'voice_waveform TEXT');
    addColumn('users', 'guild_folders', 'guild_folders TEXT');
    addColumn('users', 'guild_order', 'guild_order TEXT');
    addColumn('guilds', 'system_channel_id', 'system_channel_id TEXT');
    db.exec(`
      CREATE TABLE IF NOT EXISTS channel_followers (
        id TEXT PRIMARY KEY,
        source_channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        target_channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        guild_id TEXT NOT NULL,
        target_guild_id TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (source_channel_id, target_channel_id)
      );
      CREATE INDEX IF NOT EXISTS idx_channel_followers_source ON channel_followers(source_channel_id);
      CREATE INDEX IF NOT EXISTS idx_channel_followers_target ON channel_followers(target_channel_id);
    `);
    db.exec(`
      UPDATE guilds SET system_channel_id = (
        SELECT c.id FROM channels c WHERE c.guild_id = guilds.id AND c.type IN (0, 5)
        ORDER BY c.position ASC, c.created_at ASC LIMIT 1
      ) WHERE system_channel_id IS NULL;
    `);
    db.pragma('user_version = 13');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 12) {
  const migrate = db.transaction(() => {
    addColumn('channels', 'status', 'status TEXT');
    addColumn('guilds', 'verification_level', 'verification_level INTEGER NOT NULL DEFAULT 0');
    addColumn('guilds', 'mfa_moderation', 'mfa_moderation INTEGER NOT NULL DEFAULT 0');
    addColumn('guilds', 'automod_alert_channel_id', 'automod_alert_channel_id TEXT');
    db.pragma('user_version = 12');
  });
  migrate();
}

if (db.pragma('user_version', { simple: true }) < 11) {
  const migrate = db.transaction(() => {
    addColumn('channels', 'icon', 'icon TEXT');
    db.pragma('user_version = 11');
  });
  migrate();
}

export function dmRequestBlocks(channelId, userId) {
  if (process.env.MESSAGE_REQUESTS_ENFORCE !== '1') return false;
  const row = db
    .prepare('SELECT * FROM dm_requests WHERE channel_id = ? AND to_user_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(channelId, userId);
  if (!row) return false;
  if (row.status === 'accepted') return false;
  if (row.status === 'ignored') return true;
  const replied = db
    .prepare('SELECT 1 AS ok FROM messages WHERE channel_id = ? AND author_id = ? LIMIT 1')
    .get(channelId, userId);
  if (replied) {
    db.prepare("UPDATE dm_requests SET status = 'accepted' WHERE id = ?").run(row.id);
    return false;
  }
  return true;
}
// Recurring passkey hygiene: normalize byte-list ids to base64url and drop unusable rows.
{
  const rows = db.prepare('SELECT id, credential_id, public_key FROM passkeys').all();
  const fix = (v) => {
    if (typeof v !== 'string' || !v) return '';
    if (!v.includes(',')) return /^[A-Za-z0-9_-]+$/.test(v) ? v : '';
    const nums = v.split(',').map((x) => Number(x.trim()));
    if (nums.length && nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return Buffer.from(nums).toString('base64url');
    }
    return '';
  };
  for (const r of rows) {
    const cid = fix(r.credential_id);
    const pub = fix(r.public_key);
    if (!cid || !pub) db.prepare('DELETE FROM passkeys WHERE id = ?').run(r.id);
    else if (cid !== r.credential_id || pub !== r.public_key) {
      db.prepare('UPDATE passkeys SET credential_id = ?, public_key = ? WHERE id = ?').run(cid, pub, r.id);
    }
  }
}

// ---------------------------------------------------------------------------

export function isMember(guildId, userId) {
  return !!db
    .prepare('SELECT 1 AS ok FROM guild_members WHERE guild_id = ? AND user_id = ?')
    .get(guildId, userId);
}

export function guildMemberIds(guildId) {
  return new Set(
    db.prepare('SELECT user_id FROM guild_members WHERE guild_id = ?').all(guildId).map((r) => r.user_id)
  );
}

export function getGuildRow(guildId) {
  return db.prepare('SELECT * FROM guilds WHERE id = ?').get(guildId);
}

export function getChannelRow(channelId) {
  return db.prepare('SELECT * FROM channels WHERE id = ?').get(channelId);
}

export function getMessageRow(messageId) {
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
}

export function getChannels(guildId) {
  return db.prepare('SELECT * FROM channels WHERE guild_id = ? ORDER BY position ASC, created_at ASC').all(guildId);
}

export function getUserRow(userId) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
}

export function getUserByUsername(username) {
  return db.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').get(username);
}

export function getRoles(guildId) {
  return db.prepare('SELECT * FROM roles WHERE guild_id = ? ORDER BY position ASC, created_at ASC').all(guildId);
}

export function getRoleRow(roleId) {
  return db.prepare('SELECT * FROM roles WHERE id = ?').get(roleId);
}

export function getMemberRoleIds(guildId, userId) {
  return db
    .prepare('SELECT role_id FROM member_roles WHERE guild_id = ? AND user_id = ?')
    .all(guildId, userId)
    .map((r) => r.role_id);
}

export function isDmMember(channelId, userId) {
  return !!db
    .prepare('SELECT 1 AS ok FROM dm_members WHERE channel_id = ? AND user_id = ?')
    .get(channelId, userId);
}

export function getDmMemberIds(channelId) {
  return db.prepare('SELECT user_id FROM dm_members WHERE channel_id = ?').all(channelId).map((r) => r.user_id);
}

export function getReadStates(userId) {
  return db
    .prepare('SELECT * FROM read_states WHERE user_id = ? ORDER BY last_read_at DESC')
    .all(userId);
}

export function isBlockedEither(a, b) {
  return !!db
    .prepare('SELECT 1 AS ok FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)')
    .get(a, b, b, a);
}

export function getFriendIds(userId) {
  return db.prepare('SELECT friend_id FROM friends WHERE user_id = ?').all(userId).map((r) => r.friend_id);
}

export function writeAudit(guildId, actorId, actionType, targetId, targetType, changes = {}, reason = null) {
  // lazy import avoids cycle at module init
  const id = `${Date.now()}${Math.floor(Math.random() * 1e6)}`.padStart(20, '0');
  db.prepare(
    `INSERT INTO audit_log (id, guild_id, actor_id, action_type, target_id, target_type, changes, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    guildId,
    actorId,
    actionType,
    targetId ? String(targetId) : null,
    targetType || null,
    JSON.stringify(changes || {}),
    reason || null,
    Date.now()
  );
  return id;
}

/**
 * Touch member activity for the Members screen / prune: records last_active_at
 * on a guild membership (or all memberships of a user when guildId is null).
 */
export function touchMemberActivity(userId, guildId = null) {
  if (!userId) return;
  try {
    const now = Date.now();
    if (guildId) {
      db.prepare('UPDATE guild_members SET last_active_at = ? WHERE guild_id = ? AND user_id = ?').run(now, guildId, userId);
    } else {
      db.prepare('UPDATE guild_members SET last_active_at = ? WHERE user_id = ?').run(now, userId);
    }
  } catch {
    /* activity tracking must never break a request */
  }
}
