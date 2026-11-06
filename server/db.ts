import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const MIGRATIONS: string[] = [
  `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL, created_at TEXT NOT NULL);
   CREATE TABLE windows (
     id TEXT PRIMARY KEY,
     workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
     app_id TEXT NOT NULL,
     x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
     z INTEGER NOT NULL,
     state TEXT NOT NULL,
     snap TEXT,
     props TEXT NOT NULL DEFAULT '{}'
   );
   CREATE TABLE notifications (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
     created_at TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0
   );`,
  `CREATE TABLE projects_prefs (
     key TEXT PRIMARY KEY,
     path TEXT NOT NULL,
     hidden INTEGER,
     pinned INTEGER NOT NULL DEFAULT 0,
     extra INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE project_workspaces (
     project_key TEXT PRIMARY KEY,
     workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE
   );
   CREATE TABLE telemetry_samples (
     ts INTEGER PRIMARY KEY,
     cpu REAL NOT NULL,
     ram_used INTEGER NOT NULL,
     ram_total INTEGER NOT NULL,
     net_rx INTEGER NOT NULL,
     net_tx INTEGER NOT NULL,
     disk_json TEXT NOT NULL
   );`,
  `CREATE TABLE recent_files (
     key TEXT PRIMARY KEY,
     path TEXT NOT NULL,
     opened_at INTEGER NOT NULL
   );
   CREATE TABLE file_drafts (
     key TEXT PRIMARY KEY,
     path TEXT NOT NULL,
     content TEXT NOT NULL,
     base_mtime INTEGER NOT NULL,
     base_size INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );`,
  `CREATE TABLE deploy_links (
     project_key TEXT PRIMARY KEY,
     project_path TEXT NOT NULL,
     vercel_project_id TEXT,
     vercel_project_name TEXT,
     vercel_team_id TEXT,
     production_branch TEXT,
     supabase_ref TEXT
   );
   CREATE TABLE migration_marks (
     project_key TEXT NOT NULL,
     file_name TEXT NOT NULL,
     sha256 TEXT NOT NULL,
     applied_at TEXT NOT NULL,
     PRIMARY KEY (project_key, file_name)
   );`,
  `CREATE TABLE missions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     title TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     column_id TEXT NOT NULL,
     position INTEGER NOT NULL,
     priority TEXT NOT NULL DEFAULT 'medium',
     difficulty TEXT NOT NULL DEFAULT 'medium',
     due_date TEXT,
     project_key TEXT,
     project_path TEXT,
     doc_path TEXT,
     source_hash TEXT,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     done_at INTEGER,
     archived_at INTEGER
   );
   CREATE INDEX missions_board ON missions (archived_at, column_id, position);
   CREATE TABLE mission_subtasks (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     mission_id INTEGER NOT NULL REFERENCES missions (id) ON DELETE CASCADE,
     text TEXT NOT NULL,
     done INTEGER NOT NULL DEFAULT 0,
     position INTEGER NOT NULL
   );
   CREATE TABLE todo_dismissed (
     project_key TEXT NOT NULL,
     hash TEXT NOT NULL,
     PRIMARY KEY (project_key, hash)
   );`,
  `CREATE TABLE xp_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     source_key TEXT NOT NULL UNIQUE,
     kind TEXT NOT NULL CHECK (kind IN ('commit', 'mission', 'deploy')),
     tag TEXT,
     label TEXT NOT NULL,
     project_key TEXT,
     project_path TEXT,
     occurred_at INTEGER NOT NULL,
     day TEXT NOT NULL,
     counted INTEGER NOT NULL,
     amount INTEGER NOT NULL
   );
   CREATE INDEX xp_events_day ON xp_events (day);
   CREATE INDEX xp_events_kind_day ON xp_events (kind, day);
   CREATE TABLE achievements_unlocked (id TEXT PRIMARY KEY, unlocked_at INTEGER NOT NULL);
   CREATE TABLE gamification_state (id INTEGER PRIMARY KEY CHECK (id = 1), started_at INTEGER, last_scan_at INTEGER);
   INSERT INTO gamification_state (id) VALUES (1);`,
  `CREATE TABLE xp_events_new (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     source_key TEXT NOT NULL UNIQUE,
     kind TEXT NOT NULL CHECK (kind IN ('commit', 'mission', 'deploy', 'quest', 'boss')),
     tag TEXT,
     label TEXT NOT NULL,
     project_key TEXT,
     project_path TEXT,
     occurred_at INTEGER NOT NULL,
     day TEXT NOT NULL,
     counted INTEGER NOT NULL,
     amount INTEGER NOT NULL,
     skills TEXT
   );
   INSERT INTO xp_events_new (id, source_key, kind, tag, label, project_key, project_path, occurred_at, day, counted, amount)
     SELECT id, source_key, kind, tag, label, project_key, project_path, occurred_at, day, counted, amount FROM xp_events;
   DROP TABLE xp_events;
   ALTER TABLE xp_events_new RENAME TO xp_events;
   CREATE INDEX xp_events_day ON xp_events (day);
   CREATE INDEX xp_events_kind_day ON xp_events (kind, day);
   CREATE TABLE quests (
     period_key TEXT NOT NULL,
     quest_id TEXT NOT NULL,
     period TEXT NOT NULL,
     title TEXT NOT NULL,
     metric TEXT NOT NULL,
     target INTEGER NOT NULL,
     xp INTEGER NOT NULL,
     from_day TEXT NOT NULL,
     to_day TEXT NOT NULL,
     completed_at INTEGER,
     PRIMARY KEY (period_key, quest_id)
   );
   CREATE TABLE skill_tiers (skill TEXT PRIMARY KEY, tier INTEGER NOT NULL);`,
  `CREATE TABLE claude_chats (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     project_path TEXT NOT NULL,
     sdk_session_id TEXT,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE TABLE claude_messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     chat_id TEXT NOT NULL REFERENCES claude_chats (id) ON DELETE CASCADE,
     kind TEXT NOT NULL CHECK (kind IN ('user', 'assistant', 'tool', 'error')),
     body TEXT NOT NULL,
     at INTEGER NOT NULL
   );
   CREATE INDEX claude_messages_chat ON claude_messages (chat_id, id);`,
];

export function openDb(file: string): Db {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);');
  const row = db.prepare('SELECT version FROM schema_version').get() as { version: number } | undefined;
  if (!row) db.prepare('INSERT INTO schema_version (version) VALUES (0)').run();
  for (let v = row?.version ?? 0; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.prepare('UPDATE schema_version SET version = ?').run(v + 1);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM workspaces').get() as { n: number };
  if (n === 0) {
    db.prepare('INSERT INTO workspaces (id, name, position, created_at) VALUES (?, ?, 0, ?)').run(randomUUID(), 'Geral', new Date().toISOString());
  }
  return db;
}
