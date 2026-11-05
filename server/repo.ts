import { randomUUID } from 'node:crypto';
import { DEFAULT_SETTINGS, type DeployLink, type DraftMeta, type Disk, type FileDraft, type Notification, type NotificationKind, type RecentFile, type Sample, type Settings, type WindowRow, type Workspace } from '../shared/types.ts';
import type { Db } from './db.ts';
import { sep } from 'node:path';
import { pathKey } from './paths.ts';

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

export type ProjectPref = { key: string; path: string; hidden: boolean | null; pinned: boolean; extra: boolean };
type PrefRow = { key: string; path: string; hidden: number | null; pinned: number; extra: number };
const toPref = (r: PrefRow): ProjectPref => ({ key: r.key, path: r.path, hidden: r.hidden === null ? null : r.hidden === 1, pinned: r.pinned === 1, extra: r.extra === 1 });

export function listProjectPrefs(db: Db): ProjectPref[] {
  return (db.prepare('SELECT key, path, hidden, pinned, extra FROM projects_prefs').all() as PrefRow[]).map(toPref);
}

export function upsertProjectPref(db: Db, path: string, patch: { hidden?: boolean | null; pinned?: boolean; extra?: boolean }): ProjectPref {
  const key = pathKey(path);
  const cur = db.prepare('SELECT key, path, hidden, pinned, extra FROM projects_prefs WHERE key = ?').get(key) as PrefRow | undefined;
  const base: ProjectPref = cur ? toPref(cur) : { key, path, hidden: null, pinned: false, extra: false };
  const next: ProjectPref = { ...base, ...patch, key, path };
  db.prepare(
    `INSERT INTO projects_prefs (key, path, hidden, pinned, extra) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET path = excluded.path, hidden = excluded.hidden, pinned = excluded.pinned, extra = excluded.extra`,
  ).run(key, path, next.hidden === null ? null : Number(next.hidden), Number(next.pinned), Number(next.extra));
  return next;
}

export function deleteProjectPref(db: Db, path: string): boolean {
  return Number(db.prepare('DELETE FROM projects_prefs WHERE key = ?').run(pathKey(path)).changes) > 0;
}

export function listProjectWorkspaces(db: Db): Record<string, string> {
  const rows = db.prepare('SELECT project_key, workspace_id FROM project_workspaces').all() as { project_key: string; workspace_id: string }[];
  return Object.fromEntries(rows.map((r) => [r.project_key, r.workspace_id]));
}

export function setProjectWorkspace(db: Db, path: string, workspaceId: string): boolean {
  if (!db.prepare('SELECT 1 FROM workspaces WHERE id = ?').get(workspaceId)) return false;
  db.prepare('INSERT INTO project_workspaces (project_key, workspace_id) VALUES (?, ?) ON CONFLICT(project_key) DO UPDATE SET workspace_id = excluded.workspace_id').run(pathKey(path), workspaceId);
  return true;
}

export function insertSample(db: Db, s: Sample & { disks: Disk[] | null }): void {
  db.prepare('INSERT OR REPLACE INTO telemetry_samples (ts, cpu, ram_used, ram_total, net_rx, net_tx, disk_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(s.ts, s.cpu, s.ramUsed, s.ramTotal, s.netRx, s.netTx, JSON.stringify(s.disks ?? []));
}

export function listSamples(db: Db, since: number): Sample[] {
  return db.prepare('SELECT ts, cpu, ram_used AS ramUsed, ram_total AS ramTotal, net_rx AS netRx, net_tx AS netTx FROM telemetry_samples WHERE ts >= ? ORDER BY ts').all(since) as Sample[];
}

export function pruneSamples(db: Db, before: number): number {
  return Number(db.prepare('DELETE FROM telemetry_samples WHERE ts < ?').run(before).changes);
}

const RECENT_MAX = 50;
const DRAFTS_MAX = 20;

export function touchRecent(db: Db, path: string, now = Date.now()): void {
  db.prepare('INSERT INTO recent_files (key, path, opened_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET path = excluded.path, opened_at = excluded.opened_at').run(pathKey(path), path, now);
  db.prepare('DELETE FROM recent_files WHERE key NOT IN (SELECT key FROM recent_files ORDER BY opened_at DESC LIMIT ?)').run(RECENT_MAX);
}

export function listRecent(db: Db, limit = RECENT_MAX): RecentFile[] {
  return db.prepare('SELECT path, opened_at AS openedAt FROM recent_files ORDER BY opened_at DESC LIMIT ?').all(limit) as RecentFile[];
}

export function forgetRecent(db: Db, path: string): void {
  db.prepare('DELETE FROM recent_files WHERE key = ?').run(pathKey(path));
}

export function putDraft(db: Db, d: Omit<FileDraft, 'updatedAt'>, now = Date.now()): 'ok' | 'too_many' {
  const key = pathKey(d.path);
  const exists = db.prepare('SELECT 1 FROM file_drafts WHERE key = ?').get(key);
  if (!exists) {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM file_drafts').get() as { n: number };
    if (n >= DRAFTS_MAX) return 'too_many';
  }
  db.prepare(
    `INSERT INTO file_drafts (key, path, content, base_mtime, base_size, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET path = excluded.path, content = excluded.content, base_mtime = excluded.base_mtime, base_size = excluded.base_size, updated_at = excluded.updated_at`,
  ).run(key, d.path, d.content, d.baseMtime, d.baseSize, now);
  return 'ok';
}

export function getDraft(db: Db, path: string): FileDraft | null {
  return (db.prepare('SELECT path, content, base_mtime AS baseMtime, base_size AS baseSize, updated_at AS updatedAt FROM file_drafts WHERE key = ?').get(pathKey(path)) as FileDraft | undefined) ?? null;
}

export function listDrafts(db: Db): DraftMeta[] {
  return db.prepare('SELECT path, base_mtime AS baseMtime, base_size AS baseSize, updated_at AS updatedAt FROM file_drafts ORDER BY updated_at DESC').all() as DraftMeta[];
}

export function deleteDraft(db: Db, path: string): void {
  db.prepare('DELETE FROM file_drafts WHERE key = ?').run(pathKey(path));
}

export function moveDraft(db: Db, from: string, to: string): void {
  db.prepare('UPDATE OR REPLACE file_drafts SET key = ?, path = ? WHERE key = ?').run(pathKey(to), to, pathKey(from));
}

type TreeTable = 'file_drafts' | 'recent_files';

/** Rows whose key is `from` or lies inside it. */
function treeRows(db: Db, table: TreeTable, from: string): { key: string; path: string }[] {
  const fk = pathKey(from);
  const prefix = fk.endsWith(sep) ? fk : fk + sep;
  const rows = db.prepare(`SELECT key, path FROM ${table}`).all() as { key: string; path: string }[];
  return rows.filter((r) => r.key === fk || r.key.startsWith(prefix));
}

function moveTree(db: Db, table: TreeTable, from: string, to: string): void {
  const fkLen = pathKey(from).length;
  const tk = pathKey(to);
  const upd = db.prepare(`UPDATE OR REPLACE ${table} SET key = ?, path = ? WHERE key = ?`);
  for (const r of treeRows(db, table, from)) upd.run(tk + r.key.slice(fkLen), to + r.path.slice(fkLen), r.key);
}

function deleteTree(db: Db, table: TreeTable, path: string): void {
  const del = db.prepare(`DELETE FROM ${table} WHERE key = ?`);
  for (const r of treeRows(db, table, path)) del.run(r.key);
}

/** Like moveDraft, but also moves the drafts of everything inside a renamed or moved folder. */
export function moveDraftTree(db: Db, from: string, to: string): void {
  moveTree(db, 'file_drafts', from, to);
}

export function deleteDraftTree(db: Db, path: string): void {
  deleteTree(db, 'file_drafts', path);
}

export function moveRecentTree(db: Db, from: string, to: string): void {
  moveTree(db, 'recent_files', from, to);
}

export function forgetRecentTree(db: Db, path: string): void {
  deleteTree(db, 'recent_files', path);
}

type LinkRow = { project_path: string; vercel_project_id: string | null; vercel_project_name: string | null; vercel_team_id: string | null; production_branch: string | null; supabase_ref: string | null };
const toLink = (r: LinkRow): DeployLink => ({ projectPath: r.project_path, vercelProjectId: r.vercel_project_id, vercelProjectName: r.vercel_project_name, vercelTeamId: r.vercel_team_id, productionBranch: r.production_branch, supabaseRef: r.supabase_ref });

export function getDeployLink(db: Db, path: string): DeployLink | null {
  const r = db.prepare('SELECT * FROM deploy_links WHERE project_key = ?').get(pathKey(path)) as LinkRow | undefined;
  return r ? toLink(r) : null;
}
export function listDeployLinks(db: Db): DeployLink[] {
  return (db.prepare('SELECT * FROM deploy_links').all() as LinkRow[]).map(toLink);
}
export function upsertDeployLink(db: Db, l: DeployLink): void {
  db.prepare(`INSERT INTO deploy_links VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (project_key) DO UPDATE SET project_path = excluded.project_path, vercel_project_id = excluded.vercel_project_id, vercel_project_name = excluded.vercel_project_name,
      vercel_team_id = excluded.vercel_team_id, production_branch = excluded.production_branch, supabase_ref = excluded.supabase_ref`)
    .run(pathKey(l.projectPath), l.projectPath, l.vercelProjectId, l.vercelProjectName, l.vercelTeamId, l.productionBranch, l.supabaseRef);
}
export function listMigrationMarks(db: Db, path: string): { file: string; sha256: string; appliedAt: string }[] {
  return db.prepare('SELECT file_name AS file, sha256, applied_at AS appliedAt FROM migration_marks WHERE project_key = ? ORDER BY file_name').all(pathKey(path)) as { file: string; sha256: string; appliedAt: string }[];
}
export function setMigrationMark(db: Db, path: string, file: string, sha256: string, appliedAt: string): void {
  db.prepare('INSERT OR REPLACE INTO migration_marks VALUES (?, ?, ?, ?)').run(pathKey(path), file, sha256, appliedAt);
}
export function deleteMigrationMark(db: Db, path: string, file: string): void {
  db.prepare('DELETE FROM migration_marks WHERE project_key = ? AND file_name = ?').run(pathKey(path), file);
}
