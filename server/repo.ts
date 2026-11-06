import { randomUUID } from 'node:crypto';
import { DEFAULT_SETTINGS, type DeployLink, type DraftMeta, type Disk, type FileDraft, type Mission, type MissionColumn, type MissionCreate, type MissionDifficulty, type MissionPatch, type MissionPriority, type MissionSubtask, type Notification, type NotificationKind, type RecentFile, type Sample, type Settings, type ClaudeMessage, type WindowRow, type Workspace, type XpEvent } from '../shared/types.ts';
import type { ActivityKind, QuestMetric, QuestPeriod, XpKind } from '../shared/gamification.ts';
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

type MissionRow = { id: number; title: string; description: string; column_id: MissionColumn; position: number; priority: MissionPriority; difficulty: MissionDifficulty; due_date: string | null; project_path: string | null; doc_path: string | null; source_hash: string | null; created_at: number; updated_at: number; done_at: number | null; archived_at: number | null };
type SubtaskRow = { id: number; mission_id: number; text: string; done: number };

const toMission = (r: MissionRow, subtasks: MissionSubtask[]): Mission => ({
  id: r.id, title: r.title, description: r.description, column: r.column_id, position: r.position, priority: r.priority, difficulty: r.difficulty,
  dueDate: r.due_date, projectPath: r.project_path, docPath: r.doc_path, sourceHash: r.source_hash,
  createdAt: r.created_at, updatedAt: r.updated_at, doneAt: r.done_at, archivedAt: r.archived_at, subtasks,
});
const toSubtask = (r: SubtaskRow): MissionSubtask => ({ id: r.id, text: r.text, done: !!r.done });

function inTx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const nextPosition = (db: Db, column: MissionColumn): number =>
  (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM missions WHERE column_id = ? AND archived_at IS NULL').get(column) as { n: number }).n;

export function listMissions(db: Db, archived: boolean): Mission[] {
  const rows = db.prepare(`SELECT * FROM missions WHERE archived_at IS ${archived ? 'NOT ' : ''}NULL ORDER BY column_id, position, id`).all() as MissionRow[];
  const subs = db.prepare('SELECT * FROM mission_subtasks ORDER BY position, id').all() as SubtaskRow[];
  const byMission = new Map<number, MissionSubtask[]>();
  for (const s of subs) byMission.set(s.mission_id, [...(byMission.get(s.mission_id) ?? []), toSubtask(s)]);
  return rows.map((r) => toMission(r, byMission.get(r.id) ?? []));
}

export function getMission(db: Db, id: number): Mission | null {
  const r = db.prepare('SELECT * FROM missions WHERE id = ?').get(id) as MissionRow | undefined;
  if (!r) return null;
  const subs = db.prepare('SELECT * FROM mission_subtasks WHERE mission_id = ? ORDER BY position, id').all(id) as SubtaskRow[];
  return toMission(r, subs.map(toSubtask));
}

export function createMission(db: Db, m: MissionCreate, now = Date.now()): Mission {
  const column = m.column ?? 'backlog';
  const path = m.projectPath ?? null;
  const { lastInsertRowid } = db.prepare(`INSERT INTO missions (title, description, column_id, position, priority, difficulty, due_date, project_key, project_path, doc_path, source_hash, created_at, updated_at, done_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(m.title, m.description ?? '', column, nextPosition(db, column), m.priority ?? 'medium', m.difficulty ?? 'medium', m.dueDate ?? null, path ? pathKey(path) : null, path, m.docPath ?? null, m.sourceHash ?? null, now, now, column === 'done' ? now : null);
  return getMission(db, Number(lastInsertRowid))!;
}

export function updateMission(db: Db, id: number, p: MissionPatch, now = Date.now()): Mission | null {
  const cur = getMission(db, id);
  if (!cur) return null;
  const n = { ...cur, ...p };
  db.prepare('UPDATE missions SET title = ?, description = ?, priority = ?, difficulty = ?, due_date = ?, project_key = ?, project_path = ?, doc_path = ?, updated_at = ? WHERE id = ?')
    .run(n.title, n.description, n.priority, n.difficulty, n.dueDate, n.projectPath ? pathKey(n.projectPath) : null, n.projectPath, n.docPath, now, id);
  return getMission(db, id);
}

export function moveMission(db: Db, id: number, column: MissionColumn, beforeId: number | null, now = Date.now()): 'ok' | 'not_found' | 'archived' {
  const cur = getMission(db, id);
  if (!cur) return 'not_found';
  if (cur.archivedAt !== null) return 'archived';
  inTx(db, () => {
    const ids = (db.prepare('SELECT id FROM missions WHERE column_id = ? AND archived_at IS NULL AND id <> ? ORDER BY position, id').all(column, id) as { id: number }[]).map((r) => r.id);
    const at = beforeId === null ? -1 : ids.indexOf(beforeId);
    ids.splice(at < 0 ? ids.length : at, 0, id);
    const place = db.prepare('UPDATE missions SET position = ? WHERE id = ?');
    ids.forEach((m, i) => place.run(i, m));
    const doneAt = column !== 'done' ? null : cur.column === 'done' ? cur.doneAt : now;
    db.prepare('UPDATE missions SET column_id = ?, done_at = ?, updated_at = ? WHERE id = ?').run(column, doneAt, now, id);
  });
  return 'ok';
}

export function archiveMission(db: Db, id: number, archived: boolean, now = Date.now()): Mission | null {
  const cur = getMission(db, id);
  if (!cur) return null;
  if (archived) db.prepare('UPDATE missions SET archived_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
  else db.prepare('UPDATE missions SET archived_at = NULL, position = ?, updated_at = ? WHERE id = ?').run(nextPosition(db, cur.column), now, id);
  return getMission(db, id);
}

export function deleteMission(db: Db, id: number): void {
  db.prepare('DELETE FROM missions WHERE id = ?').run(id);
}

export function setSubtasks(db: Db, id: number, list: { text: string; done: boolean }[], now = Date.now()): Mission | null {
  if (!getMission(db, id)) return null;
  inTx(db, () => {
    db.prepare('DELETE FROM mission_subtasks WHERE mission_id = ?').run(id);
    const add = db.prepare('INSERT INTO mission_subtasks (mission_id, text, done, position) VALUES (?, ?, ?, ?)');
    list.forEach((s, i) => add.run(id, s.text, s.done ? 1 : 0, i));
    db.prepare('UPDATE missions SET updated_at = ? WHERE id = ?').run(now, id);
  });
  return getMission(db, id);
}

export function dismissTodo(db: Db, path: string, hash: string): void {
  db.prepare('INSERT OR IGNORE INTO todo_dismissed VALUES (?, ?)').run(pathKey(path), hash);
}

/** Hashes the TODO list must omit: dismissed ones and those already turned into a mission, archived or not. */
export function handledTodos(db: Db, path: string): Set<string> {
  const key = pathKey(path);
  const rows = db.prepare(`SELECT hash FROM todo_dismissed WHERE project_key = ?
    UNION SELECT source_hash FROM missions WHERE project_key = ? AND source_hash IS NOT NULL`).all(key, key) as { hash: string }[];
  return new Set(rows.map((r) => r.hash));
}

export type NewXpEvent = { sourceKey: string; kind: XpKind; tag: string | null; label: string; projectPath: string | null; occurredAt: number; day: string; counted: boolean; amount: number; skills?: string | null };
type XpRow = { id: number; kind: XpKind; tag: string | null; label: string; project_path: string | null; occurred_at: number; amount: number };

/** Quest and boss bonuses pay XP but are not work: they stay out of the heatmap and the streak. */
const ACTIVITY = "kind IN ('commit', 'mission', 'deploy')";

export const hasXpEvent = (db: Db, key: string): boolean => !!db.prepare('SELECT 1 FROM xp_events WHERE source_key = ?').get(key);
export function insertXpEvent(db: Db, e: NewXpEvent): boolean {
  const r = db.prepare('INSERT OR IGNORE INTO xp_events (source_key, kind, tag, label, project_key, project_path, occurred_at, day, counted, amount, skills) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(e.sourceKey, e.kind, e.tag, e.label.slice(0, 200), e.projectPath ? pathKey(e.projectPath) : null, e.projectPath, e.occurredAt, e.day, e.counted ? 1 : 0, e.amount, e.skills ?? null);
  return Number(r.changes) > 0;
}
export const xpAwardedOn = (db: Db, kind: ActivityKind, day: string): number =>
  (db.prepare('SELECT COALESCE(SUM(amount), 0) AS n FROM xp_events WHERE kind = ? AND day = ?').get(kind, day) as { n: number }).n;
export const xpTotal = (db: Db): number => (db.prepare('SELECT COALESCE(SUM(amount), 0) AS n FROM xp_events').get() as { n: number }).n;
export const xpHeatmap = (db: Db, from: string) => db.prepare(`SELECT day, kind, COUNT(*) AS n FROM xp_events WHERE day >= ? AND ${ACTIVITY} GROUP BY day, kind`).all(from) as { day: string; kind: ActivityKind; n: number }[];
export const xpRecent = (db: Db, limit: number): XpEvent[] =>
  (db.prepare('SELECT id, kind, tag, label, project_path, occurred_at, amount FROM xp_events WHERE counted = 1 ORDER BY occurred_at DESC, id DESC LIMIT ?').all(limit) as XpRow[])
    .map((r) => ({ id: r.id, kind: r.kind, tag: r.tag, label: r.label, projectPath: r.project_path, occurredAt: r.occurred_at, amount: r.amount }));
export const xpCountedDays = (db: Db): string[] => (db.prepare(`SELECT DISTINCT day FROM xp_events WHERE counted = 1 AND ${ACTIVITY}`).all() as { day: string }[]).map((r) => r.day);
export const xpCommitTimes = (db: Db): number[] => (db.prepare("SELECT occurred_at FROM xp_events WHERE counted = 1 AND kind = 'commit'").all() as { occurred_at: number }[]).map((r) => r.occurred_at);
export function xpCounts(db: Db) {
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  return {
    commits: n("SELECT COUNT(*) AS n FROM xp_events WHERE counted = 1 AND kind = 'commit'"),
    missions: n("SELECT COUNT(*) AS n FROM xp_events WHERE counted = 1 AND kind = 'mission'"),
    bossMissions: n("SELECT COUNT(*) AS n FROM xp_events WHERE counted = 1 AND kind = 'mission' AND tag = 'boss'"),
    deploys: n("SELECT COUNT(*) AS n FROM xp_events WHERE counted = 1 AND kind = 'deploy'"),
    commitProjects: n("SELECT COUNT(DISTINCT project_key) AS n FROM xp_events WHERE counted = 1 AND kind = 'commit'"),
    bossKills: n("SELECT COUNT(*) AS n FROM xp_events WHERE kind = 'boss'"),
    quests: n("SELECT COUNT(*) AS n FROM xp_events WHERE kind = 'quest'"),
  };
}
export const listAchievements = (db: Db) => db.prepare('SELECT id, unlocked_at FROM achievements_unlocked').all() as { id: string; unlocked_at: number }[];
export const unlockAchievement = (db: Db, id: string, now: number): boolean => Number(db.prepare('INSERT OR IGNORE INTO achievements_unlocked (id, unlocked_at) VALUES (?, ?)').run(id, now).changes) > 0;
export const gamificationState = (db: Db) => {
  const r = db.prepare('SELECT started_at, last_scan_at FROM gamification_state WHERE id = 1').get() as { started_at: number | null; last_scan_at: number | null };
  return { startedAt: r.started_at, lastScanAt: r.last_scan_at };
};
export const startGamification = (db: Db, now: number): void => void db.prepare('UPDATE gamification_state SET started_at = COALESCE(started_at, ?) WHERE id = 1').run(now);
export const setLastScan = (db: Db, now: number): void => void db.prepare('UPDATE gamification_state SET last_scan_at = ? WHERE id = 1').run(now);

export type QuestRow = { periodKey: string; questId: string; period: QuestPeriod; title: string; metric: QuestMetric; target: number; xp: number; fromDay: string; toDay: string; completedAt: number | null };
type QuestDbRow = { period_key: string; quest_id: string; period: QuestPeriod; title: string; metric: QuestMetric; target: number; xp: number; from_day: string; to_day: string; completed_at: number | null };

export const insertQuest = (db: Db, q: QuestRow): boolean =>
  Number(db.prepare('INSERT OR IGNORE INTO quests (period_key, quest_id, period, title, metric, target, xp, from_day, to_day, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(q.periodKey, q.questId, q.period, q.title, q.metric, q.target, q.xp, q.fromDay, q.toDay, q.completedAt).changes) > 0;
/** Quests whose period ends on `day` or later. */
export const questsFrom = (db: Db, day: string): QuestRow[] =>
  (db.prepare('SELECT * FROM quests WHERE to_day >= ? ORDER BY from_day, period_key, quest_id').all(day) as QuestDbRow[])
    .map((r) => ({ periodKey: r.period_key, questId: r.quest_id, period: r.period, title: r.title, metric: r.metric, target: r.target, xp: r.xp, fromDay: r.from_day, toDay: r.to_day, completedAt: r.completed_at }));
export const completeQuest = (db: Db, periodKey: string, questId: string, now: number): void =>
  void db.prepare('UPDATE quests SET completed_at = ? WHERE period_key = ? AND quest_id = ?').run(now, periodKey, questId);

const QUEST_SQL: Record<QuestMetric, string> = {
  commits: "SELECT COUNT(*) AS n FROM xp_events WHERE kind = 'commit'",
  missions: "SELECT COUNT(*) AS n FROM xp_events WHERE kind = 'mission'",
  hardMissions: "SELECT COUNT(*) AS n FROM xp_events WHERE kind = 'mission' AND tag IN ('hard', 'boss')",
  deploys: "SELECT COUNT(*) AS n FROM xp_events WHERE kind = 'deploy'",
  commitProjects: "SELECT COUNT(DISTINCT project_key) AS n FROM xp_events WHERE kind = 'commit'",
  activeDays: `SELECT COUNT(DISTINCT day) AS n FROM xp_events WHERE ${ACTIVITY}`,
};
/** Capped events count: the work happened even when it paid no XP. */
export const questProgress = (db: Db, metric: QuestMetric, from: string, to: string): number =>
  (db.prepare(`${QUEST_SQL[metric]} AND counted = 1 AND day BETWEEN ? AND ?`).get(from, to) as { n: number }).n;

/** Counted commits and deploys in a time span. A null project means any project. */
export function bossActivity(db: Db, projectPath: string | null, from: number, to: number): { commits: number; deploys: number } {
  const scope = projectPath ? 'AND project_key = ?' : '';
  const args = projectPath ? [from, to, pathKey(projectPath)] : [from, to];
  const n = (kind: string) => (db.prepare(`SELECT COUNT(*) AS n FROM xp_events WHERE kind = '${kind}' AND counted = 1 AND occurred_at BETWEEN ? AND ? ${scope}`).get(...args) as { n: number }).n;
  return { commits: n('commit'), deploys: n('deploy') };
}

export const fillCommitSkills = (db: Db, sourceKey: string, skills: string): boolean =>
  Number(db.prepare('UPDATE xp_events SET skills = ? WHERE source_key = ? AND skills IS NULL').run(skills, sourceKey).changes) > 0;
export function skillPoints(db: Db): Record<string, number> {
  const points: Record<string, number> = {};
  for (const r of db.prepare("SELECT skills FROM xp_events WHERE kind = 'commit' AND skills IS NOT NULL").all() as { skills: string }[]) {
    for (const s of JSON.parse(r.skills) as string[]) points[s] = (points[s] ?? 0) + 1;
  }
  return points;
}
export const skillTiers = (db: Db): Record<string, number> =>
  Object.fromEntries((db.prepare('SELECT skill, tier FROM skill_tiers').all() as { skill: string; tier: number }[]).map((r) => [r.skill, r.tier]));
export const setSkillTier = (db: Db, skill: string, tier: number): void =>
  void db.prepare('INSERT INTO skill_tiers (skill, tier) VALUES (?, ?) ON CONFLICT (skill) DO UPDATE SET tier = excluded.tier').run(skill, tier);

export type ClaudeChatRow = { id: string; title: string; projectPath: string; sdkSessionId: string | null; createdAt: number; updatedAt: number };
type ClaudeChatDb = { id: string; title: string; project_path: string; sdk_session_id: string | null; created_at: number; updated_at: number };
const toClaudeChat = (r: ClaudeChatDb): ClaudeChatRow => ({ id: r.id, title: r.title, projectPath: r.project_path, sdkSessionId: r.sdk_session_id, createdAt: r.created_at, updatedAt: r.updated_at });

export function createClaudeChat(db: Db, projectPath: string, now = Date.now()): ClaudeChatRow {
  const id = randomUUID();
  db.prepare('INSERT INTO claude_chats (id, title, project_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, 'Nova conversa', projectPath, now, now);
  return getClaudeChat(db, id)!;
}
export const listClaudeChats = (db: Db): ClaudeChatRow[] => (db.prepare('SELECT * FROM claude_chats ORDER BY updated_at DESC, id').all() as ClaudeChatDb[]).map(toClaudeChat);
export function getClaudeChat(db: Db, id: string): ClaudeChatRow | null {
  const r = db.prepare('SELECT * FROM claude_chats WHERE id = ?').get(id) as ClaudeChatDb | undefined;
  return r ? toClaudeChat(r) : null;
}
export const setClaudeSession = (db: Db, id: string, sessionId: string): void => void db.prepare('UPDATE claude_chats SET sdk_session_id = ? WHERE id = ?').run(sessionId, id);
export const setClaudeTitle = (db: Db, id: string, title: string): void => void db.prepare('UPDATE claude_chats SET title = ? WHERE id = ?').run(title, id);
export const deleteClaudeChat = (db: Db, id: string): boolean => Number(db.prepare('DELETE FROM claude_chats WHERE id = ?').run(id).changes) > 0;
export function addClaudeMessage(db: Db, chatId: string, kind: ClaudeMessage['kind'], body: string, now = Date.now()): ClaudeMessage {
  const r = db.prepare('INSERT INTO claude_messages (chat_id, kind, body, at) VALUES (?, ?, ?, ?)').run(chatId, kind, body, now);
  db.prepare('UPDATE claude_chats SET updated_at = ? WHERE id = ?').run(now, chatId);
  return { id: Number(r.lastInsertRowid), kind, body, at: now };
}
export const listClaudeMessages = (db: Db, chatId: string): ClaudeMessage[] => db.prepare('SELECT id, kind, body, at FROM claude_messages WHERE chat_id = ? ORDER BY id').all(chatId) as ClaudeMessage[];
