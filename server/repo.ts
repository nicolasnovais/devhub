import { randomUUID } from 'node:crypto';
import { DEFAULT_SETTINGS, type Notification, type NotificationKind, type Settings, type WindowRow, type Workspace } from '../shared/types.ts';
import type { Db } from './db.ts';

export function getSettings(db: Db): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const stored = Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)]));
  return { ...DEFAULT_SETTINGS, ...stored };
}

export function putSettings(db: Db, patch: Partial<Settings>): Settings {
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [key, value] of Object.entries(patch)) stmt.run(key, JSON.stringify(value));
  return getSettings(db);
}

export function listWorkspaces(db: Db): Workspace[] {
  return db.prepare('SELECT id, name, position FROM workspaces ORDER BY position, created_at').all() as Workspace[];
}

export function createWorkspace(db: Db, name: string): Workspace {
  const { next } = db.prepare('SELECT COALESCE(MAX(position) + 1, 0) AS next FROM workspaces').get() as { next: number };
  const ws = { id: randomUUID(), name, position: next };
  db.prepare('INSERT INTO workspaces (id, name, position, created_at) VALUES (?, ?, ?, ?)').run(ws.id, ws.name, ws.position, new Date().toISOString());
  return ws;
}

export function updateWorkspace(db: Db, id: string, patch: { name?: string; position?: number }): Workspace | null {
  const cur = db.prepare('SELECT id, name, position FROM workspaces WHERE id = ?').get(id) as Workspace | undefined;
  if (!cur) return null;
  const next = { ...cur, ...patch };
  db.prepare('UPDATE workspaces SET name = ?, position = ? WHERE id = ?').run(next.name, next.position, id);
  return next;
}

export function deleteWorkspace(db: Db, id: string): 'ok' | 'not_found' | 'last' {
  const exists = db.prepare('SELECT 1 FROM workspaces WHERE id = ?').get(id);
  if (!exists) return 'not_found';
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM workspaces').get() as { n: number };
  if (n <= 1) return 'last';
  db.prepare('DELETE FROM workspaces WHERE id = ?').run(id);
  return 'ok';
}

type WindowDbRow = Omit<WindowRow, 'appId' | 'props'> & { app_id: string; props: string };

export function getWindows(db: Db, workspaceId: string): WindowRow[] {
  const rows = db.prepare('SELECT id, app_id, x, y, w, h, z, state, snap, props FROM windows WHERE workspace_id = ? ORDER BY z').all(workspaceId) as WindowDbRow[];
  return rows.map(({ app_id, props, ...r }) => ({ ...r, appId: app_id, props: JSON.parse(props) }));
}

export function putWindows(db: Db, workspaceId: string, rows: WindowRow[]): boolean {
  if (!db.prepare('SELECT 1 FROM workspaces WHERE id = ?').get(workspaceId)) return false;
  const insert = db.prepare('INSERT INTO windows (id, workspace_id, app_id, x, y, w, h, z, state, snap, props) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM windows WHERE workspace_id = ?').run(workspaceId);
    for (const r of rows) insert.run(r.id, workspaceId, r.appId, r.x, r.y, r.w, r.h, r.z, r.state, r.snap, JSON.stringify(r.props ?? {}));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

type NotificationDbRow = { id: string; kind: NotificationKind; title: string; body: string; created_at: string; read: number };
const toNotification = (r: NotificationDbRow): Notification => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, createdAt: r.created_at, read: r.read === 1 });

export function listNotifications(db: Db, limit = 200): Notification[] {
  const rows = db.prepare('SELECT * FROM notifications ORDER BY created_at DESC, rowid DESC LIMIT ?').all(limit) as NotificationDbRow[];
  return rows.map(toNotification);
}

export function createNotification(db: Db, n: { kind: NotificationKind; title: string; body: string }): Notification {
  const row: NotificationDbRow = { id: randomUUID(), kind: n.kind, title: n.title, body: n.body, created_at: new Date().toISOString(), read: 0 };
  db.prepare('INSERT INTO notifications (id, kind, title, body, created_at, read) VALUES (?, ?, ?, ?, ?, 0)').run(row.id, row.kind, row.title, row.body, row.created_at);
  return toNotification(row);
}

export function markNotificationRead(db: Db, id: string): boolean {
  return Number(db.prepare('UPDATE notifications SET read = 1 WHERE id = ?').run(id).changes) > 0;
}
