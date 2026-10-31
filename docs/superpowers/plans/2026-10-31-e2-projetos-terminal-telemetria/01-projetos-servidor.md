# E2 · Part 1 — Projects (server)

Read `00-index.md` first. It holds the global constraints.

---

### Task 1: Dependencies and shared types

**Files:**
- Modify: `package.json`
- Modify: `shared/types.ts`
- Modify: `tests/unit/server/ws.test.ts`, `tests/unit/server/app-auth.test.ts` (telemetry fixtures)
- Test: `tests/unit/shared/types.test.ts`

**Interfaces:**
- Produces (all exported from `shared/types.ts`):
  - `ShellId = 'powershell' | 'pwsh' | 'gitbash'`, `ShellOption = { id: ShellId; label: string }`
  - `KeepAwakeMode = 'auto' | 'on' | 'off'`
  - `Settings` gains `projectRoots: string[]`, `defaultShell: ShellId | null`, `keepAwake: KeepAwakeMode`; `DEFAULT_SETTINGS` gains `projectRoots: []`, `defaultShell: null`, `keepAwake: 'auto'`
  - `Stack`, `GitInfo`, `Project`, `RootStatus`, `ProjectsState`
  - `PtyState`, `PtySessionInfo`, `PtyClientMsg`, `PtyServerMsg`
  - `ProcInfo`, `SessionProcs`, `ProcsSnapshot`
  - `Disk`, `Telemetry` (extended), `Sample`, `HistoryRange`, `KeepAwakeState`
  - `WsEvent` gains `projects`, `pty:list`, `procs`, `keepawake`
  - `emptyTelemetry(): Telemetry` helper for fixtures

- [ ] **Step 1: Install the pinned dependencies**

Run:

```bash
npm install --save-exact @lydell/node-pty@1.2.0-beta.15 @xterm/xterm@6.0.0 @xterm/addon-fit@0.11.0 @xterm/addon-web-links@0.12.0
```

Expected: `package.json` `dependencies` now lists the four packages with exact versions, and `node -e "require('@lydell/node-pty')"` prints nothing and exits 0.

- [ ] **Step 2: Write the failing test**

Create `tests/unit/shared/types.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, emptyTelemetry } from '../../../shared/types.ts';

describe('E2 shared defaults', () => {
  it('adds the E2 settings with safe defaults', () => {
    expect(DEFAULT_SETTINGS.projectRoots).toEqual([]);
    expect(DEFAULT_SETTINGS.defaultShell).toBeNull();
    expect(DEFAULT_SETTINGS.keepAwake).toBe('auto');
  });

  it('builds an empty telemetry value for fixtures', () => {
    expect(emptyTelemetry({ cpu: 5 })).toEqual({
      cpu: 5, ramUsed: 0, ramTotal: 1, ts: 0, cores: [], netRx: null, netTx: null, disks: null, tempC: null, uptime: 0,
    });
  });
});
```

- [ ] **Step 3: Run it to make sure it fails**

Run: `npx vitest run tests/unit/shared/types.test.ts`
Expected: FAIL (`emptyTelemetry` is not exported).

- [ ] **Step 4: Add the types**

In `shared/types.ts`, replace the line `export type Telemetry = { cpu: number; ramUsed: number; ramTotal: number; ts: number };` and the `WsEvent` type with:

```ts
export type Disk = { mount: string; used: number; total: number };

export type Telemetry = {
  cpu: number;
  ramUsed: number;
  ramTotal: number;
  ts: number;
  /** Busy percentage per logical core. */
  cores: number[];
  /** Bytes per second; null while the PowerShell host is unavailable. */
  netRx: number | null;
  netTx: number | null;
  disks: Disk[] | null;
  /** Celsius; null when Windows does not expose it. */
  tempC: number | null;
  /** Machine uptime in seconds. */
  uptime: number;
};

export const emptyTelemetry = (p: Partial<Telemetry> = {}): Telemetry => ({
  cpu: 0, ramUsed: 0, ramTotal: 1, ts: 0, cores: [], netRx: null, netTx: null, disks: null, tempC: null, uptime: 0, ...p,
});

export type Sample = { ts: number; cpu: number; ramUsed: number; ramTotal: number; netRx: number; netTx: number };
export type HistoryRange = '5m' | '1h' | '24h';

export type ShellId = 'powershell' | 'pwsh' | 'gitbash';
export type ShellOption = { id: ShellId; label: string };
export type KeepAwakeMode = 'auto' | 'on' | 'off';

export type Stack = 'nextjs' | 'react' | 'vite' | 'node-api' | 'node' | 'python' | 'dotnet' | 'git' | 'folder';

export type GitInfo = {
  /** Null when HEAD is detached. */
  branch: string | null;
  upstream: boolean;
  ahead: number;
  behind: number;
  changed: number;
  untracked: number;
  /** Epoch ms of the last commit; null in a repository without commits. */
  lastCommit: number | null;
};

export type Project = {
  path: string;
  name: string;
  stack: Stack;
  tags: string[];
  hasGit: boolean;
  isProject: boolean;
  scripts: Record<string, string>;
  readme: string;
  hidden: boolean;
  pinned: boolean;
  extra: boolean;
  missing: boolean;
  workspaceId: string | null;
  git: GitInfo | null;
  gitError: string | null;
};

export type RootStatus = { path: string; ok: boolean };
export type ProjectsState = { roots: RootStatus[]; projects: Project[] };

export type PtyState = 'running' | 'exited';
export type PtySessionInfo = {
  id: string;
  projectPath: string | null;
  cwd: string;
  shell: ShellId;
  title: string;
  script: string | null;
  state: PtyState;
  exitCode: number | null;
  hasChildren: boolean;
  clients: number;
  createdAt: number;
};
export type PtyClientMsg = { t: 'in'; d: string } | { t: 'resize'; cols: number; rows: number };
export type PtyServerMsg = { t: 'exit'; code: number } | { t: 'replay-end' };

export type ProcInfo = { pid: number; name: string; cpu: number; ram: number; ports: number[] };
export type SessionProcs = { projectPath: string | null; cpu: number; ram: number; procs: ProcInfo[] };
export type ProcsSnapshot = { available: boolean; sessions: Record<string, SessionProcs> };

export type KeepAwakeState = {
  mode: KeepAwakeMode;
  active: boolean;
  reason: 'manual' | 'procs' | 'grace' | null;
  procs: number;
  error: string | null;
};

export type WsEvent =
  | { type: 'telemetry'; data: Telemetry }
  | { type: 'notification'; data: Notification }
  | { type: 'projects'; data: ProjectsState }
  | { type: 'pty:list'; data: PtySessionInfo[] }
  | { type: 'procs'; data: ProcsSnapshot }
  | { type: 'keepawake'; data: KeepAwakeState };
```

Then extend `Settings` and `DEFAULT_SETTINGS`:

```ts
export type Settings = {
  quality: Quality;
  sound: boolean;
  volume: number;
  reduceMotion: 'system' | 'on' | 'off';
  fastBoot: boolean;
  probedQuality: 'full' | 'eco' | null;
  projectRoots: string[];
  defaultShell: ShellId | null;
  keepAwake: KeepAwakeMode;
};

export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto',
  sound: true,
  volume: 0.3,
  reduceMotion: 'system',
  fastBoot: false,
  probedQuality: null,
  projectRoots: [],
  defaultShell: null,
  keepAwake: 'auto',
};
```

`ShellId` and `KeepAwakeMode` must be declared above `Settings` (move the declarations up if the file order needs it).

- [ ] **Step 5: Fix the E1 telemetry fixtures**

The typecheck now fails on fixtures that build a four-field telemetry. In `tests/unit/server/ws.test.ts` and `tests/unit/server/app-auth.test.ts`, import `emptyTelemetry` from `../../../shared/types.ts` and replace each literal:

```ts
// ws.test.ts
const t = { type: 'telemetry' as const, data: emptyTelemetry({ cpu: 10, ramUsed: 1, ramTotal: 2, ts: 1 }) };
// app-auth.test.ts
const t = { type: 'telemetry' as const, data: emptyTelemetry({ cpu: 1, ramUsed: 1, ramTotal: 2, ts: 1 }) };
```

`server/telemetry.ts` still emits the old shape. Make it compile by spreading the helper there too (Task 10 replaces this file):

```ts
import { emptyTelemetry } from '../shared/types.ts';
// inside the interval:
bus.emit({ type: 'telemetry', data: emptyTelemetry({ cpu: cpuPercent(prev, next), ramUsed: ramTotal - os.freemem(), ramTotal, ts: Date.now() }) });
```

- [ ] **Step 6: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: all tests PASS (the E1 count plus 2 new) and no type errors.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json shared/types.ts server/telemetry.ts tests/unit/shared/types.test.ts tests/unit/server/ws.test.ts tests/unit/server/app-auth.test.ts
git commit -m "feat(shared): E2 types, settings defaults and pinned terminal dependencies"
```

---

### Task 2: Paths, migration 2 and repo

**Files:**
- Create: `server/paths.ts`
- Modify: `server/db.ts` (append migration 2)
- Modify: `server/repo.ts`
- Modify: `server/routes.ts` (settings schema)
- Test: `tests/unit/server/paths.test.ts`, `tests/unit/server/repo-e2.test.ts`, `tests/unit/server/routes.test.ts` (one new case)

**Interfaces:**
- Consumes: `Sample`, `Disk`, `Settings` from Task 1.
- Produces:
  - `pathKey(p: string): string` — absolute, no trailing separator, lower-case on Windows
  - `isInside(child: string, parent: string): boolean`
  - `realDir(p: string): Promise<string | null>`
  - `resolveAllowed(p: string, allowed: string[]): Promise<string | null>`
  - `repo.ProjectPref = { key: string; path: string; hidden: boolean | null; pinned: boolean; extra: boolean }`
  - `repo.listProjectPrefs(db): ProjectPref[]`
  - `repo.upsertProjectPref(db, path, patch: { hidden?: boolean | null; pinned?: boolean; extra?: boolean }): ProjectPref`
  - `repo.deleteProjectPref(db, path): boolean`
  - `repo.listProjectWorkspaces(db): Record<string, string>` (key = `pathKey`, value = workspace id)
  - `repo.setProjectWorkspace(db, path, workspaceId): boolean` (false when the workspace does not exist)
  - `repo.insertSample(db, s: Sample & { disks: Disk[] | null }): void`
  - `repo.listSamples(db, since: number): Sample[]`
  - `repo.pruneSamples(db, before: number): number`

- [ ] **Step 1: Write the failing path tests**

Create `tests/unit/server/paths.test.ts`:

```ts
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isInside, pathKey, realDir, resolveAllowed } from '../../../server/paths.ts';

const win = process.platform === 'win32';
const base = mkdtempSync(join(tmpdir(), 'dh-paths-'));
const root = join(base, 'root');
const outside = join(base, 'outside');
mkdirSync(join(root, 'proj', 'src'), { recursive: true });
mkdirSync(outside, { recursive: true });
symlinkSync(outside, join(root, 'escape'), 'junction');
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('pathKey', () => {
  it.runIf(win)('folds case and drops the trailing separator', () => {
    expect(pathKey('C:\\Users\\X\\Proj\\')).toBe('c:\\users\\x\\proj');
    expect(pathKey('C:\\')).toBe('c:\\');
  });
});

describe('isInside', () => {
  it.runIf(win)('accepts the folder itself and children only', () => {
    expect(isInside('C:\\a\\b', 'C:\\a')).toBe(true);
    expect(isInside('C:\\A', 'c:\\a\\')).toBe(true);
    expect(isInside('C:\\ab', 'C:\\a')).toBe(false);
    expect(isInside('C:\\a\\..\\b', 'C:\\a')).toBe(false);
  });
});

describe('realDir and resolveAllowed', () => {
  it('returns null for files and missing paths', async () => {
    expect(await realDir(join(root, 'nope'))).toBeNull();
    expect(await realDir(join(root, 'proj', 'src'))).not.toBeNull();
  });

  it('allows folders inside a root and rejects escapes', async () => {
    expect(await resolveAllowed(join(root, 'proj', 'src'), [root])).not.toBeNull();
    expect(await resolveAllowed(join(root, 'proj', '..', '..', 'outside'), [root])).toBeNull();
    expect(await resolveAllowed(join(root, 'escape'), [root])).toBeNull();
    expect(await resolveAllowed(outside, [root, outside])).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/paths.test.ts`
Expected: FAIL (cannot find `server/paths.ts`).

- [ ] **Step 3: Implement `server/paths.ts`**

```ts
import { realpath, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

const WIN = process.platform === 'win32';

/** Stable comparison key: absolute, no trailing separator, case-folded on Windows. */
export function pathKey(p: string): string {
  let r = resolve(p);
  if (r.length > 3 && r.endsWith(sep)) r = r.slice(0, -1);
  return WIN ? r.toLowerCase() : r;
}

/** True when `child` is `parent` or lives under it. Both are compared after resolve(). */
export function isInside(child: string, parent: string): boolean {
  const c = pathKey(child);
  const p = pathKey(parent);
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
}

/** Real path of an existing directory (links and junctions resolved), or null. */
export async function realDir(p: string): Promise<string | null> {
  try {
    const r = await realpath(resolve(p));
    return (await stat(r)).isDirectory() ? r : null;
  } catch {
    return null;
  }
}

/** Real path of `p` when it is a directory inside one of `allowed`, compared after resolving links; otherwise null. */
export async function resolveAllowed(p: string, allowed: string[]): Promise<string | null> {
  const r = await realDir(p);
  if (!r) return null;
  for (const a of allowed) {
    const ra = (await realDir(a)) ?? a;
    if (isInside(r, ra)) return r;
  }
  return null;
}
```

- [ ] **Step 4: Run the path tests**

Run: `npx vitest run tests/unit/server/paths.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing repo tests**

Create `tests/unit/server/repo-e2.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../../../server/db.ts';
import * as repo from '../../../server/repo.ts';

let db: Db;
beforeEach(() => { db = openDb(':memory:'); });

describe('project prefs', () => {
  it('upserts with a case-insensitive key and keeps the display path', () => {
    const a = repo.upsertProjectPref(db, 'C:\\Code\\VarzeaPRO', { pinned: true });
    expect(a).toMatchObject({ path: 'C:\\Code\\VarzeaPRO', pinned: true, hidden: null, extra: false });
    const b = repo.upsertProjectPref(db, 'c:\\code\\varzeapro', { hidden: true });
    expect(b).toMatchObject({ pinned: true, hidden: true });
    expect(repo.listProjectPrefs(db)).toHaveLength(1);
    expect(repo.upsertProjectPref(db, 'C:\\Code\\VarzeaPRO', { hidden: null }).hidden).toBeNull();
    expect(repo.deleteProjectPref(db, 'C:\\CODE\\varzeapro')).toBe(true);
    expect(repo.deleteProjectPref(db, 'C:\\Code\\VarzeaPRO')).toBe(false);
  });
});

describe('project workspaces', () => {
  it('links a project to an existing workspace and cascades on delete', () => {
    const ws = repo.createWorkspace(db, 'vp');
    expect(repo.setProjectWorkspace(db, 'C:\\Code\\vp', 'missing')).toBe(false);
    expect(repo.setProjectWorkspace(db, 'C:\\Code\\vp', ws.id)).toBe(true);
    const key = Object.keys(repo.listProjectWorkspaces(db))[0];
    expect(repo.listProjectWorkspaces(db)[key]).toBe(ws.id);
    repo.deleteWorkspace(db, ws.id);
    expect(repo.listProjectWorkspaces(db)).toEqual({});
  });
});

describe('telemetry samples', () => {
  it('inserts, lists since a time and prunes', () => {
    for (const ts of [1000, 2000, 3000]) {
      repo.insertSample(db, { ts, cpu: ts / 100, ramUsed: 1, ramTotal: 2, netRx: 3, netTx: 4, disks: [{ mount: 'C:', used: 1, total: 2 }] });
    }
    expect(repo.listSamples(db, 2000).map((s) => s.ts)).toEqual([2000, 3000]);
    expect(repo.listSamples(db, 0)[0]).toEqual({ ts: 1000, cpu: 10, ramUsed: 1, ramTotal: 2, netRx: 3, netTx: 4 });
    expect(repo.pruneSamples(db, 2500)).toBe(2);
    expect(repo.listSamples(db, 0)).toHaveLength(1);
  });
});
```

- [ ] **Step 6: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/repo-e2.test.ts`
Expected: FAIL (`repo.upsertProjectPref` is not a function).

- [ ] **Step 7: Add migration 2**

In `server/db.ts`, add a second string to `MIGRATIONS`:

```ts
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
```

`hidden` is nullable on purpose: `NULL` means "automatic" (hidden only when the folder is not a project).

- [ ] **Step 8: Add the repo functions**

Append to `server/repo.ts` (add `Disk` and `Sample` to the type import from `../shared/types.ts`, and `import { pathKey } from './paths.ts';`):

```ts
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
```

- [ ] **Step 9: Accept the new settings keys**

In `server/routes.ts`, add to `settingsSchema.properties`:

```ts
    projectRoots: { type: 'array', maxItems: 10, items: { type: 'string', minLength: 1, maxLength: 260 } },
    defaultShell: { enum: ['powershell', 'pwsh', 'gitbash', null] },
    keepAwake: { enum: ['auto', 'on', 'off'] },
```

Add this case to the `settings` describe block in `tests/unit/server/routes.test.ts`:

```ts
  it('accepts the E2 keys', async () => {
    const r = await call('PUT', '/api/settings', { projectRoots: ['C:\\Code'], defaultShell: 'gitbash', keepAwake: 'off' });
    expect(r.json()).toMatchObject({ projectRoots: ['C:\\Code'], defaultShell: 'gitbash', keepAwake: 'off' });
    expect((await call('PUT', '/api/settings', { keepAwake: 'sempre' })).statusCode).toBe(400);
    expect((await call('PUT', '/api/settings', { projectRoots: [''] })).statusCode).toBe(400);
  });
```

- [ ] **Step 10: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS. The E1 `db.test.ts` checks the schema version; if it asserts `version === 1`, update that assertion to `2` (the migration count) and nothing else.

- [ ] **Step 11: Commit**

```bash
git add server/paths.ts server/db.ts server/repo.ts server/routes.ts tests/unit/server
git commit -m "feat(server): path guards, migration 2 and E2 repo queries"
```

---

### Task 3: Project scanner

**Files:**
- Create: `server/projects/scan.ts`
- Test: `tests/unit/server/projects/scan.test.ts`

**Interfaces:**
- Consumes: `Stack`, `RootStatus` (Task 1), `pathKey` (Task 2).
- Produces:
  - `Scanned = { path: string; name: string; stack: Stack; tags: string[]; hasGit: boolean; isProject: boolean; scripts: Record<string, string>; readme: string; missing: boolean; extra: boolean }`
  - `detectStack(files: Set<string>, pkg: Pkg | null): { stack: Stack; tags: string[] }`
  - `readmeText(md: string, max?: number): string`
  - `scanFolder(path: string, extra?: boolean): Promise<Scanned>`
  - `scanRoots(roots: string[], extras: string[]): Promise<{ roots: RootStatus[]; projects: Scanned[] }>`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/projects/scan.test.ts`:

```ts
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { detectStack, readmeText, scanRoots } from '../../../../server/projects/scan.ts';

const base = mkdtempSync(join(tmpdir(), 'dh-scan-'));
const root = join(base, 'Codigos');
const mk = (rel: string, files: Record<string, string> = {}) => {
  const dir = join(root, rel);
  mkdirSync(dir, { recursive: true });
  for (const [f, c] of Object.entries(files)) writeFileSync(join(dir, f), c);
  return dir;
};
mk('varzeapro', { 'package.json': JSON.stringify({ scripts: { dev: 'next dev', build: 'next build', bad: 1 }, dependencies: { next: '16', react: '19' }, devDependencies: { typescript: '5' } }), 'README.md': '# VarzeaPRO\n\nGestão de **times** de [várzea](http://x).' });
mk('devhub', { 'package.json': JSON.stringify({ dependencies: { react: '19', fastify: '5' }, devDependencies: { vite: '8' } }) });
mkdirSync(join(mk('Oversight'), '.git'));
mk('py', { 'requirements.txt': 'flask' });
mk('Claude_Economia', { 'notes.txt': 'x' });
mk('.hidden', { 'package.json': '{}' });
mk('_old', { 'package.json': '{}' });
mk('node_modules', { 'package.json': '{}' });
writeFileSync(join(root, 'loose.txt'), 'x');
const extra = mk('../Outside', { 'package.json': '{"scripts":{"start":"node ."}}' });
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('detectStack', () => {
  it('orders the rules', () => {
    expect(detectStack(new Set(), { dependencies: { next: '1', react: '1' } }).stack).toBe('nextjs');
    expect(detectStack(new Set(), { dependencies: { react: '1', vite: '1' } }).stack).toBe('react');
    expect(detectStack(new Set(), { dependencies: { express: '1' } }).stack).toBe('node-api');
    expect(detectStack(new Set(['pyproject.toml']), null).stack).toBe('python');
    expect(detectStack(new Set(['App.csproj']), null).stack).toBe('dotnet');
    expect(detectStack(new Set(['.git']), null).stack).toBe('git');
    expect(detectStack(new Set(), null).stack).toBe('folder');
  });

  it('adds TypeScript and server tags', () => {
    expect(detectStack(new Set(['tsconfig.json']), { dependencies: { react: '1', vite: '1', fastify: '1' } }).tags).toEqual(['TypeScript', 'Fastify']);
  });
});

describe('readmeText', () => {
  it('strips markdown and limits the size', () => {
    expect(readmeText('# T\n\nGestão de **times** de [várzea](http://x).\n```js\ncode\n```\n- item')).toBe('T Gestão de times de várzea. item');
    expect(readmeText('a'.repeat(900))).toHaveLength(600);
  });
});

describe('scanRoots', () => {
  it('lists first-level folders, skips hidden ones and adds extras', async () => {
    const r = await scanRoots([root, join(base, 'missing')], [extra]);
    expect(r.roots).toEqual([{ path: root, ok: true }, { path: join(base, 'missing'), ok: false }]);
    const by = Object.fromEntries(r.projects.map((p) => [p.name, p]));
    expect(Object.keys(by).sort()).toEqual(['Claude_Economia', 'Outside', 'Oversight', 'devhub', 'py', 'varzeapro']);
    expect(by.varzeapro).toMatchObject({ stack: 'nextjs', tags: ['TypeScript'], isProject: true, hasGit: false, scripts: { dev: 'next dev', build: 'next build' }, readme: 'VarzeaPRO Gestão de times de várzea.' });
    expect(by.devhub).toMatchObject({ stack: 'react', tags: ['Fastify'] });
    expect(by.Oversight).toMatchObject({ stack: 'git', hasGit: true, isProject: true });
    expect(by.py.stack).toBe('python');
    expect(by.Claude_Economia).toMatchObject({ isProject: false, stack: 'folder' });
    expect(by.Outside).toMatchObject({ extra: true, scripts: { start: 'node .' } });
  });

  it('marks a missing extra folder', async () => {
    const r = await scanRoots([], [join(base, 'gone')]);
    expect(r.projects[0]).toMatchObject({ name: 'gone', missing: true, extra: true, isProject: false });
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/projects/scan.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `server/projects/scan.ts`**

```ts
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { RootStatus, Stack } from '../../shared/types.ts';
import { pathKey } from '../paths.ts';

export type Pkg = { scripts?: Record<string, unknown>; dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };

export type Scanned = {
  path: string;
  name: string;
  stack: Stack;
  tags: string[];
  hasGit: boolean;
  isProject: boolean;
  scripts: Record<string, string>;
  readme: string;
  missing: boolean;
  extra: boolean;
};

const SKIP = (name: string) => name.startsWith('.') || name.startsWith('_') || name === 'node_modules';

export function detectStack(files: Set<string>, pkg: Pkg | null): { stack: Stack; tags: string[] } {
  const deps = new Set([...Object.keys(pkg?.dependencies ?? {}), ...Object.keys(pkg?.devDependencies ?? {})]);
  const lower = new Set([...files].map((f) => f.toLowerCase()));
  let stack: Stack;
  if (deps.has('next')) stack = 'nextjs';
  else if (deps.has('vite') && deps.has('react')) stack = 'react';
  else if (deps.has('vite')) stack = 'vite';
  else if (deps.has('fastify') || deps.has('express')) stack = 'node-api';
  else if (pkg) stack = 'node';
  else if (lower.has('pyproject.toml') || lower.has('requirements.txt')) stack = 'python';
  else if ([...lower].some((f) => f.endsWith('.csproj'))) stack = 'dotnet';
  else if (files.has('.git')) stack = 'git';
  else stack = 'folder';
  const tags: string[] = [];
  if (deps.has('typescript') || lower.has('tsconfig.json')) tags.push('TypeScript');
  if (stack !== 'node-api' && deps.has('fastify')) tags.push('Fastify');
  else if (stack !== 'node-api' && deps.has('express')) tags.push('Express');
  return { stack, tags };
}

export function readmeText(md: string, max = 600): string {
  return md
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[ \t]*(#{1,6}|>|[-*+]|\d+\.)[ \t]+/gm, '')
    .replace(/[*_`~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export async function scanFolder(path: string, extra = false): Promise<Scanned> {
  const name = basename(path);
  let entries: string[];
  try {
    entries = await readdir(path);
  } catch {
    return { path, name, stack: 'folder', tags: [], hasGit: false, isProject: false, scripts: {}, readme: '', missing: true, extra };
  }
  const files = new Set(entries);
  let pkg: Pkg | null = null;
  if (files.has('package.json')) {
    try {
      pkg = JSON.parse(await readFile(join(path, 'package.json'), 'utf8')) as Pkg;
    } catch {
      pkg = {};
    }
  }
  const scripts = Object.fromEntries(Object.entries(pkg?.scripts ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string'));
  const readmeName = entries.find((e) => e.toLowerCase() === 'readme.md');
  const readme = readmeName ? readmeText(await readFile(join(path, readmeName), 'utf8').catch(() => '')) : '';
  const hasGit = files.has('.git');
  const { stack, tags } = detectStack(files, pkg);
  const isProject = hasGit || pkg !== null || stack === 'python' || stack === 'dotnet';
  return { path, name, stack, tags, hasGit, isProject, scripts, readme, missing: false, extra };
}

export async function scanRoots(roots: string[], extras: string[]): Promise<{ roots: RootStatus[]; projects: Scanned[] }> {
  const out = new Map<string, Scanned>();
  const status: RootStatus[] = [];
  for (const root of roots) {
    let dirents;
    try {
      dirents = await readdir(root, { withFileTypes: true });
    } catch {
      status.push({ path: root, ok: false });
      continue;
    }
    status.push({ path: root, ok: true });
    for (const d of dirents) {
      if (!d.isDirectory() || SKIP(d.name)) continue;
      const p = join(root, d.name);
      out.set(pathKey(p), await scanFolder(p));
    }
  }
  for (const e of extras) if (!out.has(pathKey(e))) out.set(pathKey(e), await scanFolder(e, true));
  return { roots: status, projects: [...out.values()] };
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/server/projects/scan.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/projects/scan.ts tests/unit/server/projects/scan.test.ts
git commit -m "feat(projects): folder scanner with stack and README detection"
```

---

### Task 4: Git reader

**Files:**
- Create: `server/projects/git.ts`
- Test: `tests/unit/server/projects/git.test.ts`

**Interfaces:**
- Consumes: `GitInfo` (Task 1), `pathKey` (Task 2).
- Produces:
  - `GitRun = (args: string[], cwd: string) => Promise<string>` and the real `runGit`
  - `parseStatus(out: string): Omit<GitInfo, 'lastCommit'>`
  - `createLimiter(n: number): <T>(fn: () => Promise<T>) => Promise<T>`
  - `GitReader = { read(path): Promise<GitInfo>; invalidate(path): void; cached(path): GitInfo | undefined }`
  - `createGitReader(o?: { run?: GitRun; ttlMs?: number; concurrency?: number; now?: () => number }): GitReader`
  - `gitMessage(err: unknown): string` — user-facing reason

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/projects/git.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createGitReader, createLimiter, gitMessage, parseStatus } from '../../../../server/projects/git.ts';

const CLEAN = '# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +0 -0\n';
const DIRTY = '# branch.oid abc\n# branch.head feat/x\n# branch.upstream origin/feat/x\n# branch.ab +3 -1\n1 .M N... 100644 100644 100644 a b src/a.ts\n2 R. N... 100644 100644 100644 a b R100 n.ts\to.ts\nu UU N... 1 2 3 4 a b c x.ts\n? notes.md\n? tmp/\n';

describe('parseStatus', () => {
  it('reads a clean branch with upstream', () => {
    expect(parseStatus(CLEAN)).toEqual({ branch: 'main', upstream: true, ahead: 0, behind: 0, changed: 0, untracked: 0 });
  });
  it('counts changes, conflicts and untracked files', () => {
    expect(parseStatus(DIRTY)).toEqual({ branch: 'feat/x', upstream: true, ahead: 3, behind: 1, changed: 3, untracked: 2 });
  });
  it('handles detached HEAD and no upstream', () => {
    expect(parseStatus('# branch.oid abc\n# branch.head (detached)\n')).toEqual({ branch: null, upstream: false, ahead: 0, behind: 0, changed: 0, untracked: 0 });
  });
  it('accepts CRLF output', () => {
    expect(parseStatus(CLEAN.replace(/\n/g, '\r\n')).branch).toBe('main');
  });
});

describe('createLimiter', () => {
  it('runs at most n tasks at once', async () => {
    const limit = createLimiter(2);
    let active = 0;
    let peak = 0;
    const job = () => limit(async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 5)); active--; });
    await Promise.all([job(), job(), job(), job(), job()]);
    expect(peak).toBe(2);
  });
});

describe('createGitReader', () => {
  it('reads status and last commit, then serves the cache until invalidated', async () => {
    const run = vi.fn(async (args: string[]) => (args[0] === 'status' ? CLEAN : '1793400000\n'));
    let t = 0;
    const g = createGitReader({ run, now: () => t });
    expect(await g.read('C:\\P')).toEqual({ branch: 'main', upstream: true, ahead: 0, behind: 0, changed: 0, untracked: 0, lastCommit: 1793400000000 });
    await g.read('c:\\p');
    expect(run).toHaveBeenCalledTimes(2);
    expect(g.cached('C:\\P')?.branch).toBe('main');
    t = 31_000;
    await g.read('C:\\P');
    expect(run).toHaveBeenCalledTimes(4);
    g.invalidate('C:\\P');
    await g.read('C:\\P');
    expect(run).toHaveBeenCalledTimes(6);
  });

  it('shares one in-flight read and tolerates repositories without commits', async () => {
    const run = vi.fn(async (args: string[]) => {
      if (args[0] === 'log') throw new Error('does not have any commits yet');
      return CLEAN;
    });
    const g = createGitReader({ run });
    const [a, b] = await Promise.all([g.read('C:\\Q'), g.read('C:\\Q')]);
    expect(a).toBe(b);
    expect(a.lastCommit).toBeNull();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('rejects when status fails', async () => {
    const g = createGitReader({ run: async () => { throw Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' }); } });
    await expect(g.read('C:\\R')).rejects.toThrow();
  });
});

describe('gitMessage', () => {
  it('explains a missing git binary', () => {
    expect(gitMessage(Object.assign(new Error('x'), { code: 'ENOENT' }))).toBe('git não encontrado');
    expect(gitMessage(new Error('fatal'))).toBe('git indisponível');
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/projects/git.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `server/projects/git.ts`**

```ts
import { execFile } from 'node:child_process';
import type { GitInfo } from '../../shared/types.ts';
import { pathKey } from '../paths.ts';

export type GitRun = (args: string[], cwd: string) => Promise<string>;

export const runGit: GitRun = (args, cwd) =>
  new Promise((resolve, reject) => {
    execFile('git', args, { cwd, timeout: 5000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

export function parseStatus(out: string): Omit<GitInfo, 'lastCommit'> {
  const info = { branch: null as string | null, upstream: false, ahead: 0, behind: 0, changed: 0, untracked: 0 };
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('# branch.head ')) {
      const head = line.slice('# branch.head '.length);
      info.branch = head === '(detached)' ? null : head;
    } else if (line.startsWith('# branch.upstream ')) {
      info.upstream = true;
    } else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line);
      if (m) {
        info.ahead = Number(m[1]);
        info.behind = Number(m[2]);
      }
    } else if (/^[12u] /.test(line)) {
      info.changed++;
    } else if (line.startsWith('? ')) {
      info.untracked++;
    }
  }
  return info;
}

export function createLimiter(n: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const start = () => {
        active++;
        fn().then(resolve, reject).finally(() => {
          active--;
          queue.shift()?.();
        });
      };
      if (active < n) start();
      else queue.push(start);
    });
}

export function gitMessage(err: unknown): string {
  return (err as { code?: string } | null)?.code === 'ENOENT' ? 'git não encontrado' : 'git indisponível';
}

export type GitReader = { read(path: string): Promise<GitInfo>; invalidate(path: string): void; cached(path: string): GitInfo | undefined };

export function createGitReader(o: { run?: GitRun; ttlMs?: number; concurrency?: number; now?: () => number } = {}): GitReader {
  const run = o.run ?? runGit;
  const ttl = o.ttlMs ?? 30_000;
  const now = o.now ?? Date.now;
  const limit = createLimiter(o.concurrency ?? 2);
  const cache = new Map<string, { at: number; info: GitInfo }>();
  const inflight = new Map<string, Promise<GitInfo>>();

  const load = async (path: string): Promise<GitInfo> => {
    const status = parseStatus(await run(['status', '--porcelain=v2', '--branch'], path));
    let lastCommit: number | null = null;
    try {
      const ct = (await run(['log', '-1', '--format=%ct'], path)).trim();
      lastCommit = ct ? Number(ct) * 1000 : null;
    } catch {
      lastCommit = null; // a repository without commits
    }
    return { ...status, lastCommit };
  };

  return {
    read(path) {
      const key = pathKey(path);
      const hit = cache.get(key);
      if (hit && now() - hit.at < ttl) return Promise.resolve(hit.info);
      const running = inflight.get(key);
      if (running) return running;
      const p = limit(() => load(path))
        .then((info) => {
          cache.set(key, { at: now(), info });
          return info;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p;
    },
    invalidate(path) {
      cache.delete(pathKey(path));
    },
    cached(path) {
      return cache.get(pathKey(path))?.info;
    },
  };
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/server/projects/git.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/projects/git.ts tests/unit/server/projects/git.test.ts
git commit -m "feat(projects): read-only git status reader with cache and concurrency limit"
```

---

### Task 5: Project registry

**Files:**
- Create: `server/projects/roots.ts`
- Create: `server/projects/registry.ts`
- Test: `tests/unit/server/projects/registry.test.ts`

**Interfaces:**
- Consumes: `Scanned`, `scanRoots` (Task 3); `GitReader`, `gitMessage` (Task 4); `ProjectPref` (Task 2); `Bus`; `Project`, `ProjectsState`, `Settings`.
- Produces:
  - `defaultRoots(): string[]` → `[<home>\Desktop\Codigos]`
  - `effectiveRoots(s: Settings): string[]`
  - `mergeProjects(scanned, prefs, links, git, gitErrors): Project[]`
  - `ProjectRegistry = { state(): ProjectsState; get(path): Project | undefined; refresh(): Promise<ProjectsState>; remerge(): ProjectsState; allowedDirs(): string[]; start(): Promise<void>; stop(): void }`
  - `createProjectRegistry(d: RegistryDeps): ProjectRegistry`
  - `Watch = (path: string, onChange: (file: string | null) => void) => { close(): void }`

Every change to the list is announced as one `{ type: 'projects', data: ProjectsState }` event. Git results arrive later and trigger a new `projects` event, grouped with a 200 ms delay.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/projects/registry.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GitInfo, ProjectsState, WsEvent } from '../../../../shared/types.ts';
import { createBus } from '../../../../server/bus.ts';
import type { GitReader } from '../../../../server/projects/git.ts';
import { createProjectRegistry, type Watch } from '../../../../server/projects/registry.ts';
import type { Scanned } from '../../../../server/projects/scan.ts';
import type { ProjectPref } from '../../../../server/repo.ts';

const sc = (name: string, p: Partial<Scanned> = {}): Scanned => ({
  path: `C:\\Code\\${name}`, name, stack: 'node', tags: [], hasGit: false, isProject: true, scripts: {}, readme: '', missing: false, extra: false, ...p,
});
const GIT: GitInfo = { branch: 'main', upstream: true, ahead: 1, behind: 0, changed: 0, untracked: 0, lastCommit: 1 };

function setup(o: { scanned: Scanned[]; prefs?: ProjectPref[]; links?: Record<string, string>; git?: Partial<GitReader> }) {
  const bus = createBus();
  const events: ProjectsState[] = [];
  bus.on((e: WsEvent) => { if (e.type === 'projects') events.push(e.data); });
  const cache = new Map<string, GitInfo>();
  const git: GitReader = {
    read: vi.fn(async (p: string) => { cache.set(p.toLowerCase(), GIT); return GIT; }),
    invalidate: vi.fn(),
    cached: (p: string) => cache.get(p.toLowerCase()),
    ...o.git,
  };
  const watchers = new Map<string, (f: string | null) => void>();
  const watch: Watch = (path, fn) => { watchers.set(path, fn); return { close: () => watchers.delete(path) }; };
  const scan = vi.fn(async () => ({ roots: [{ path: 'C:\\Code', ok: true }], projects: o.scanned }));
  const reg = createProjectRegistry({
    bus, git, scan, watch, getRoots: () => ['C:\\Code'], getPrefs: () => o.prefs ?? [], getLinks: () => o.links ?? {}, debounceMs: 0, emitDelayMs: 0,
  });
  return { reg, events, git, watchers, scan };
}

const flush = () => new Promise((r) => setTimeout(r, 5));
afterEach(() => vi.useRealTimers());

describe('project registry', () => {
  it('publishes the merged list: pinned first, then by name; non-projects hidden', async () => {
    const { reg, events } = setup({
      scanned: [sc('zeta'), sc('alpha'), sc('Claude_Economia', { isProject: false, stack: 'folder' }), sc('beta')],
      prefs: [{ key: 'c:\\code\\zeta', path: 'C:\\Code\\zeta', hidden: null, pinned: true, extra: false }, { key: 'c:\\code\\beta', path: 'C:\\Code\\beta', hidden: true, pinned: false, extra: false }],
      links: { 'c:\\code\\alpha': 'ws-1' },
    });
    const s = await reg.refresh();
    expect(s.projects.map((p) => [p.name, p.hidden, p.pinned])).toEqual([
      ['zeta', false, true], ['alpha', false, false], ['beta', true, false], ['Claude_Economia', true, false],
    ]);
    expect(reg.get('c:\\CODE\\alpha')?.workspaceId).toBe('ws-1');
    expect(events).toHaveLength(1);
    expect(reg.allowedDirs()).toEqual(['C:\\Code', 'C:\\Code\\zeta', 'C:\\Code\\alpha', 'C:\\Code\\Claude_Economia', 'C:\\Code\\beta']);
  });

  it('reads git for repositories and republishes', async () => {
    const { reg, events, git } = setup({ scanned: [sc('vp', { hasGit: true }), sc('plain')] });
    await reg.refresh();
    await flush();
    expect(git.read).toHaveBeenCalledTimes(1);
    expect(events.at(-1)!.projects.find((p) => p.name === 'vp')!.git).toEqual(GIT);
    expect(events.at(-1)!.projects.find((p) => p.name === 'plain')!.git).toBeNull();
  });

  it('records git errors', async () => {
    const { reg, events } = setup({ scanned: [sc('vp', { hasGit: true })], git: { read: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } } });
    await reg.refresh();
    await flush();
    expect(events.at(-1)!.projects[0].gitError).toBe('git não encontrado');
  });

  it('rescans when a root changes and rereads git when HEAD or index changes', async () => {
    const { reg, git, watchers, scan } = setup({ scanned: [sc('vp', { hasGit: true })] });
    await reg.start();
    expect(scan).toHaveBeenCalledTimes(1);
    watchers.get('C:\\Code')!('novo');
    await flush();
    expect(scan).toHaveBeenCalledTimes(2);
    const gitWatch = watchers.get('C:\\Code\\vp\\.git')!;
    gitWatch('objects');
    gitWatch('HEAD');
    await flush();
    expect(git.invalidate).toHaveBeenCalledTimes(1);
    reg.stop();
    expect(watchers.size).toBe(0);
  });

  it('remerge applies new prefs without scanning', async () => {
    let prefs: ProjectPref[] = [];
    const bus = createBus();
    const scan = vi.fn(async () => ({ roots: [], projects: [sc('a')] }));
    const reg = createProjectRegistry({
      bus, scan, getRoots: () => [], getPrefs: () => prefs, getLinks: () => ({}), watch: () => ({ close() {} }), debounceMs: 0, emitDelayMs: 0,
      git: { read: vi.fn(), invalidate: vi.fn(), cached: () => undefined },
    });
    await reg.refresh();
    prefs = [{ key: 'c:\\code\\a', path: 'C:\\Code\\a', hidden: null, pinned: true, extra: false }];
    expect(reg.remerge().projects[0].pinned).toBe(true);
    expect(scan).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/projects/registry.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `server/projects/roots.ts`**

```ts
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Settings } from '../../shared/types.ts';

export const defaultRoots = (): string[] => [join(homedir(), 'Desktop', 'Codigos')];
export const effectiveRoots = (s: Settings): string[] => (s.projectRoots.length > 0 ? s.projectRoots : defaultRoots());
```

- [ ] **Step 4: Implement `server/projects/registry.ts`**

```ts
import { watch as fsWatch } from 'node:fs';
import { join } from 'node:path';
import type { Project, ProjectsState, RootStatus } from '../../shared/types.ts';
import type { Bus } from '../bus.ts';
import { pathKey } from '../paths.ts';
import type { ProjectPref } from '../repo.ts';
import { gitMessage, type GitReader } from './git.ts';
import { scanRoots, type Scanned } from './scan.ts';

export type Watch = (path: string, onChange: (file: string | null) => void) => { close(): void };

export type RegistryDeps = {
  bus: Bus;
  git: GitReader;
  getRoots: () => string[];
  getPrefs: () => ProjectPref[];
  getLinks: () => Record<string, string>;
  scan?: typeof scanRoots;
  watch?: Watch;
  /** Delay before a rescan after a root folder changes. */
  debounceMs?: number;
  /** Delay that groups git results into one `projects` event. */
  emitDelayMs?: number;
};

export type ProjectRegistry = {
  state(): ProjectsState;
  get(path: string): Project | undefined;
  refresh(): Promise<ProjectsState>;
  remerge(): ProjectsState;
  allowedDirs(): string[];
  start(): Promise<void>;
  stop(): void;
};

const defaultWatch: Watch = (path, onChange) => {
  try {
    const w = fsWatch(path, (_event, file) => onChange(file ? String(file) : null));
    w.on('error', () => w.close());
    return w;
  } catch {
    return { close() {} };
  }
};

export function mergeProjects(scanned: Scanned[], prefs: ProjectPref[], links: Record<string, string>, git: GitReader, gitErrors: Map<string, string>): Project[] {
  const byKey = new Map(prefs.map((p) => [p.key, p]));
  return scanned
    .map((s): Project => {
      const key = pathKey(s.path);
      const pref = byKey.get(key);
      return {
        ...s,
        hidden: pref?.hidden ?? !s.isProject,
        pinned: pref?.pinned ?? false,
        workspaceId: links[key] ?? null,
        git: s.hasGit ? (git.cached(s.path) ?? null) : null,
        gitError: gitErrors.get(key) ?? null,
      };
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || Number(a.hidden) - Number(b.hidden) || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

export function createProjectRegistry(d: RegistryDeps): ProjectRegistry {
  const scan = d.scan ?? scanRoots;
  const watch = d.watch ?? defaultWatch;
  const debounceMs = d.debounceMs ?? 500;
  const emitDelayMs = d.emitDelayMs ?? 200;
  let scanned: Scanned[] = [];
  let roots: RootStatus[] = [];
  let current: ProjectsState = { roots: [], projects: [] };
  const gitErrors = new Map<string, string>();
  const gitTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let watchers: { close(): void }[] = [];
  let emitTimer: ReturnType<typeof setTimeout> | null = null;
  let rescanTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const publish = (): ProjectsState => {
    current = { roots, projects: mergeProjects(scanned, d.getPrefs(), d.getLinks(), d.git, gitErrors) };
    d.bus.emit({ type: 'projects', data: current });
    return current;
  };
  const publishSoon = () => {
    if (emitTimer || stopped) return;
    emitTimer = setTimeout(() => {
      emitTimer = null;
      publish();
    }, emitDelayMs);
  };
  const readGit = (p: Scanned) =>
    d.git
      .read(p.path)
      .then(() => gitErrors.delete(pathKey(p.path)), (err: unknown) => gitErrors.set(pathKey(p.path), gitMessage(err)))
      .finally(publishSoon);
  const rereadGitSoon = (p: Scanned) => {
    const key = pathKey(p.path);
    clearTimeout(gitTimers.get(key));
    gitTimers.set(key, setTimeout(() => {
      gitTimers.delete(key);
      d.git.invalidate(p.path);
      void readGit(p);
    }, debounceMs));
  };
  const scheduleRescan = () => {
    if (rescanTimer || stopped) return;
    rescanTimer = setTimeout(() => {
      rescanTimer = null;
      void reg.refresh();
    }, debounceMs);
  };
  const rewatch = () => {
    for (const w of watchers) w.close();
    watchers = [];
    if (stopped) return;
    for (const r of roots) if (r.ok) watchers.push(watch(r.path, scheduleRescan));
    for (const p of scanned) {
      if (!p.hasGit || p.missing) continue;
      watchers.push(watch(join(p.path, '.git'), (file) => {
        if (file === null || file === 'HEAD' || file === 'index') rereadGitSoon(p);
      }));
    }
  };

  const reg: ProjectRegistry = {
    state: () => current,
    get: (path) => {
      const key = pathKey(path);
      return current.projects.find((p) => pathKey(p.path) === key);
    },
    async refresh() {
      const extras = d.getPrefs().filter((p) => p.extra).map((p) => p.path);
      const r = await scan(d.getRoots(), extras);
      scanned = r.projects;
      roots = r.roots;
      const state = publish();
      rewatch();
      for (const p of scanned) if (p.hasGit && !p.missing) void readGit(p);
      return state;
    },
    remerge: publish,
    allowedDirs: () => [...roots.filter((r) => r.ok).map((r) => r.path), ...scanned.filter((p) => !p.missing).map((p) => p.path)],
    async start() {
      await reg.refresh();
    },
    stop() {
      stopped = true;
      if (emitTimer) clearTimeout(emitTimer);
      if (rescanTimer) clearTimeout(rescanTimer);
      for (const t of gitTimers.values()) clearTimeout(t);
      for (const w of watchers) w.close();
      watchers = [];
    },
  };
  return reg;
}
```

The sort puts hidden projects after visible ones inside each group; the first test expects `beta` (hidden by pref) and `Claude_Economia` (hidden automatically) after `alpha`. `allowedDirs()` keeps scan order, which is what the test checks.

- [ ] **Step 5: Run the test**

Run: `npx vitest run tests/unit/server/projects/registry.test.ts`
Expected: PASS. If the `allowedDirs` assertion fails only on order, check that it lists roots first and then `scanned` in scan order (not the sorted list).

- [ ] **Step 6: Commit**

```bash
git add server/projects/roots.ts server/projects/registry.ts tests/unit/server/projects/registry.test.ts
git commit -m "feat(projects): registry that merges scan, prefs, links and git and watches folders"
```

---

### Task 6: Services, project routes and event replay

**Files:**
- Create: `server/services.ts`
- Create: `server/projects/external.ts`
- Create: `server/projects/routes.ts`
- Modify: `server/app.ts` (`services` option)
- Modify: `server/routes.ts` (settings hook, workspace delete hook, E2 route registration)
- Modify: `server/ws.ts` (replay)
- Test: `tests/unit/server/projects/routes.test.ts`, `tests/unit/server/projects/external.test.ts`, `tests/unit/server/ws.test.ts` (one new case)

**Interfaces:**
- Consumes: `ProjectRegistry` (Task 5), `repo.*` (Task 2), `realDir`, `pathKey` (Task 2).
- Produces:
  - `Services` and `OpenTarget = 'vscode' | 'explorer'` in `server/services.ts`, with four fields in this task: `projects: ProjectRegistry`, `settings: () => Settings`, `openExternal(target, path): Promise<'ok' | 'not_found'>`, `onSettings(s: Settings): void`. Task 8 adds the optional field `pty`, and Task 12 adds the optional field `history`.
  - `AppOptions.services?: Services`
  - `vscodeExe(env?, exists?): string | null`, `createOpener(launch?, findCode?)`, `launchDetached(file, args)`
  - `registerProjectRoutes(app, s: Services): void`
  - Routes: `GET /api/projects`, `POST /api/projects/rescan`, `PATCH /api/projects`, `POST /api/projects/extra`, `DELETE /api/projects/extra`, `PUT /api/projects/workspace`, `POST /api/projects/open-external`
  - `/ws` replays the last `telemetry`, `projects`, `pty:list`, `procs` and `keepawake` events on connect, in that order.

- [ ] **Step 1: Write the failing external-opener test**

Create `tests/unit/server/projects/external.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createOpener, vscodeExe } from '../../../../server/projects/external.ts';

describe('vscodeExe', () => {
  it('prefers the per-user install and falls back to Program Files', () => {
    const env = { LOCALAPPDATA: 'C:\\U\\AppData\\Local', ProgramFiles: 'C:\\PF' };
    expect(vscodeExe(env, (p) => p.startsWith('C:\\U'))).toBe('C:\\U\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe');
    expect(vscodeExe(env, (p) => p.startsWith('C:\\PF'))).toBe('C:\\PF\\Microsoft VS Code\\Code.exe');
    expect(vscodeExe(env, () => false)).toBeNull();
  });
});

describe('createOpener', () => {
  it('launches Explorer or VSCode with the path as a single argument', async () => {
    const launch = vi.fn();
    const open = createOpener(launch, () => 'C:\\Code.exe');
    expect(await open('explorer', 'C:\\P & calc')).toBe('ok');
    expect(await open('vscode', 'C:\\P')).toBe('ok');
    expect(launch.mock.calls).toEqual([['explorer.exe', ['C:\\P & calc']], ['C:\\Code.exe', ['C:\\P']]]);
    expect(await createOpener(launch, () => null)('vscode', 'C:\\P')).toBe('not_found');
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `server/projects/external.ts`**

Run: `npx vitest run tests/unit/server/projects/external.test.ts` — Expected: FAIL (module not found).

```ts
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { OpenTarget } from '../services.ts';

export function vscodeExe(env: Record<string, string | undefined> = process.env, exists: (p: string) => boolean = existsSync): string | null {
  const candidates = [
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe') : null,
    env.ProgramFiles ? join(env.ProgramFiles, 'Microsoft VS Code', 'Code.exe') : null,
  ].filter((p): p is string => p !== null);
  return candidates.find((p) => exists(p)) ?? null;
}

export type Launch = (file: string, args: string[]) => void;

export const launchDetached: Launch = (file, args) => {
  const child = spawn(file, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
};

export function createOpener(launch: Launch = launchDetached, findCode: () => string | null = vscodeExe) {
  return async (target: OpenTarget, path: string): Promise<'ok' | 'not_found'> => {
    if (target === 'explorer') {
      launch('explorer.exe', [path]);
      return 'ok';
    }
    const exe = findCode();
    if (!exe) return 'not_found';
    launch(exe, [path]);
    return 'ok';
  };
}
```

Run the test again — Expected: PASS.

- [ ] **Step 3: Create `server/services.ts`**

```ts
import type { Settings } from '../shared/types.ts';
import type { ProjectRegistry } from './projects/registry.ts';

export type OpenTarget = 'vscode' | 'explorer';

/** Long-lived E2 services, built in index.ts and handed to buildApp. Routes read them from app.devhub.services. */
export type Services = {
  projects: ProjectRegistry;
  settings: () => Settings;
  openExternal: (target: OpenTarget, path: string) => Promise<'ok' | 'not_found'>;
  /** Called after PUT /api/settings stores a change. */
  onSettings: (s: Settings) => void;
};
```

- [ ] **Step 4: Write the failing route tests**

Create `tests/unit/server/projects/routes.test.ts`:

```ts
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb, type Db } from '../../../../server/db.ts';
import { createProjectRegistry } from '../../../../server/projects/registry.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';

const TOKEN = 'p'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const base = mkdtempSync(join(tmpdir(), 'dh-proutes-'));
const root = join(base, 'root');
mkdirSync(join(root, 'alpha'), { recursive: true });
writeFileSync(join(root, 'alpha', 'package.json'), '{"scripts":{"dev":"vite"}}');
const outside = join(base, 'Outside');
mkdirSync(outside);
afterAll(() => rmSync(base, { recursive: true, force: true }));

let app: FastifyInstance;
let db: Db;
let services: Services;
beforeEach(async () => {
  db = openDb(':memory:');
  const bus = createBus();
  const projects = createProjectRegistry({
    bus, getRoots: () => [root], getPrefs: () => repo.listProjectPrefs(db), getLinks: () => repo.listProjectWorkspaces(db),
    git: { read: vi.fn(), invalidate: vi.fn(), cached: () => undefined }, watch: () => ({ close() {} }), emitDelayMs: 0,
  });
  await projects.refresh();
  services = { projects, settings: () => repo.getSettings(db), openExternal: vi.fn(async () => 'ok' as const), onSettings: vi.fn() };
  app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '.', checkAutostart: async () => false, services });
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) => app.inject({ method, url, headers, payload: payload as object });
const alpha = () => join(root, 'alpha');

describe('/api/projects', () => {
  it('lists, pins and hides', async () => {
    const list = (await call('GET', '/api/projects')).json();
    expect(list.roots).toEqual([{ path: root, ok: true }]);
    expect(list.projects.map((p: { name: string }) => p.name)).toEqual(['alpha']);
    expect((await call('PATCH', '/api/projects', { path: alpha(), pinned: true })).json().pinned).toBe(true);
    expect((await call('PATCH', '/api/projects', { path: alpha(), hidden: true })).json()).toMatchObject({ pinned: true, hidden: true });
    expect((await call('PATCH', '/api/projects', { path: join(root, 'nope'), pinned: true })).statusCode).toBe(404);
    expect((await call('PATCH', '/api/projects', { path: alpha() })).statusCode).toBe(400);
    expect((await call('PATCH', '/api/projects', { path: alpha(), evil: 1 })).statusCode).toBe(400);
  });

  it('adds and removes extra folders', async () => {
    expect((await call('POST', '/api/projects/extra', { path: join(base, 'missing') })).statusCode).toBe(400);
    const added = await call('POST', '/api/projects/extra', { path: outside });
    expect(added.statusCode).toBe(201);
    expect(added.json()).toMatchObject({ name: 'Outside', extra: true, hidden: false });
    expect(services.projects.allowedDirs()).toContain(added.json().path);
    expect((await call('DELETE', '/api/projects/extra', { path: outside })).statusCode).toBe(204);
    expect((await call('DELETE', '/api/projects/extra', { path: outside })).statusCode).toBe(404);
    expect((await call('GET', '/api/projects')).json().projects).toHaveLength(1);
  });

  it('links a workspace and forgets it when the workspace is deleted', async () => {
    const ws = repo.createWorkspace(db, 'alpha');
    expect((await call('PUT', '/api/projects/workspace', { path: alpha(), workspaceId: 'nope' })).statusCode).toBe(404);
    expect((await call('PUT', '/api/projects/workspace', { path: alpha(), workspaceId: ws.id })).statusCode).toBe(204);
    expect(services.projects.get(alpha())!.workspaceId).toBe(ws.id);
    expect((await call('DELETE', `/api/workspaces/${ws.id}`)).statusCode).toBe(204);
    expect(services.projects.get(alpha())!.workspaceId).toBeNull();
  });

  it('opens registered projects only', async () => {
    expect((await call('POST', '/api/projects/open-external', { path: alpha(), target: 'vscode' })).statusCode).toBe(204);
    expect(services.openExternal).toHaveBeenCalledWith('vscode', expect.stringMatching(/alpha$/));
    expect((await call('POST', '/api/projects/open-external', { path: 'C:\\Windows', target: 'explorer' })).statusCode).toBe(404);
    expect((await call('POST', '/api/projects/open-external', { path: alpha(), target: 'cmd' })).statusCode).toBe(400);
    vi.mocked(services.openExternal).mockResolvedValueOnce('not_found');
    expect((await call('POST', '/api/projects/open-external', { path: alpha(), target: 'vscode' })).statusCode).toBe(404);
  });

  it('rescans and calls the settings hook', async () => {
    expect((await call('POST', '/api/projects/rescan')).json().projects).toHaveLength(1);
    await call('PUT', '/api/settings', { keepAwake: 'off' });
    expect(services.onSettings).toHaveBeenCalledWith(expect.objectContaining({ keepAwake: 'off' }));
  });

  it('requires the cookie', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/projects' })).statusCode).toBe(401);
  });
});
```

- [ ] **Step 5: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/projects/routes.test.ts`
Expected: FAIL (`services` is not accepted / 404 on `/api/projects`).

- [ ] **Step 6: Implement `server/projects/routes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { pathKey, realDir } from '../paths.ts';
import * as repo from '../repo.ts';
import type { OpenTarget, Services } from '../services.ts';

const pathSchema = { type: 'string', minLength: 1, maxLength: 260 } as const;
const strict = { not: {} } as const; // see routes.ts: rejects unknown keys instead of stripping them
const pathOnly = { type: 'object', required: ['path'], additionalProperties: strict, properties: { path: pathSchema } } as const;

export function registerProjectRoutes(app: FastifyInstance, s: Services): void {
  const db = app.devhub.db!;
  const reg = s.projects;
  const notFound = { error: 'not_found' };

  app.get('/api/projects', async () => reg.state());
  app.post('/api/projects/rescan', async () => reg.refresh());

  app.patch<{ Body: { path: string; hidden?: boolean; pinned?: boolean } }>(
    '/api/projects',
    { schema: { body: { type: 'object', required: ['path'], minProperties: 2, additionalProperties: strict, properties: { path: pathSchema, hidden: { type: 'boolean' }, pinned: { type: 'boolean' } } } } },
    async (req, reply) => {
      const p = reg.get(req.body.path);
      if (!p) return reply.code(404).send(notFound);
      const { path: _path, ...patch } = req.body;
      repo.upsertProjectPref(db, p.path, patch);
      reg.remerge();
      return reg.get(p.path);
    },
  );

  app.post<{ Body: { path: string } }>('/api/projects/extra', { schema: { body: pathOnly } }, async (req, reply) => {
    const dir = await realDir(req.body.path);
    if (!dir) return reply.code(400).send({ error: 'not_a_directory', message: 'Pasta não encontrada' });
    repo.upsertProjectPref(db, dir, { extra: true, hidden: false });
    await reg.refresh();
    return reply.code(201).send(reg.get(dir));
  });

  app.delete<{ Body: { path: string } }>('/api/projects/extra', { schema: { body: pathOnly } }, async (req, reply) => {
    // The folder may be gone already; then compare the path as given.
    const key = pathKey((await realDir(req.body.path)) ?? req.body.path);
    const pref = repo.listProjectPrefs(db).find((p) => p.extra && p.key === key);
    if (!pref) return reply.code(404).send(notFound);
    repo.deleteProjectPref(db, pref.path);
    await reg.refresh();
    return reply.code(204).send();
  });

  app.put<{ Body: { path: string; workspaceId: string } }>(
    '/api/projects/workspace',
    { schema: { body: { type: 'object', required: ['path', 'workspaceId'], additionalProperties: strict, properties: { path: pathSchema, workspaceId: { type: 'string', minLength: 1, maxLength: 64 } } } } },
    async (req, reply) => {
      const p = reg.get(req.body.path);
      if (!p) return reply.code(404).send(notFound);
      if (!repo.setProjectWorkspace(db, p.path, req.body.workspaceId)) return reply.code(404).send({ error: 'workspace_not_found' });
      reg.remerge();
      return reply.code(204).send();
    },
  );

  app.post<{ Body: { path: string; target: OpenTarget } }>(
    '/api/projects/open-external',
    { schema: { body: { type: 'object', required: ['path', 'target'], additionalProperties: strict, properties: { path: pathSchema, target: { enum: ['vscode', 'explorer'] } } } } },
    async (req, reply) => {
      const p = reg.get(req.body.path);
      if (!p || p.missing) return reply.code(404).send(notFound);
      if ((await s.openExternal(req.body.target, p.path)) === 'not_found') return reply.code(404).send({ error: 'app_not_found', message: 'VSCode não encontrado' });
      return reply.code(204).send();
    },
  );
}
```

`POST /api/projects/extra` stores the real path, and `DELETE` resolves the path the same way before comparing.

- [ ] **Step 7: Accept `services` in `buildApp`**

In `server/app.ts`:

```ts
import type { Services } from './services.ts';
// in AppOptions:
  /** E2 services; absent in E1-only tests. */
  services?: Services;
```

No other change in `app.ts` here; `app.devhub` already spreads the options, so routes read `app.devhub.services`.

- [ ] **Step 8: Wire the hooks in `server/routes.ts`**

Add the import `import { registerProjectRoutes } from './projects/routes.ts';`. Then:

```ts
  app.put<{ Body: Partial<Settings> }>('/api/settings', { schema: { body: settingsSchema } }, async (req) => {
    const next = repo.putSettings(db, req.body);
    app.devhub.services?.onSettings(next);
    return next;
  });
```

In the `DELETE /api/workspaces/:id` handler, after a successful delete and before `reply.code(204)`, add:

```ts
    app.devhub.services?.projects.remerge(); // the cascade dropped the project link
```

At the end of `registerRoutes`:

```ts
  const services = app.devhub.services;
  if (services) registerProjectRoutes(app, services);
```

- [ ] **Step 9: Replay the last E2 events on `/ws`**

In `server/ws.ts`, replace the two lines that send the last telemetry with:

```ts
    for (const type of ['telemetry', 'projects', 'pty:list', 'procs', 'keepawake'] as const) {
      const last = bus.last(type);
      if (last) send(last);
    }
```

Add this case to `tests/unit/server/ws.test.ts`:

```ts
  it('replays the last E2 events in a fixed order', async () => {
    bus.emit({ type: 'keepawake', data: { mode: 'auto', active: false, reason: null, procs: 0, error: null } });
    bus.emit({ type: 'projects', data: { roots: [], projects: [] } });
    const got: string[] = [];
    let done!: () => void;
    const all = new Promise<void>((r) => { done = r; });
    const ws = await app.injectWS('/ws', { headers: { cookie: `devhub=${TOKEN}` } }, {
      onInit: (sock) => sock.on('message', (d: Buffer) => { got.push(JSON.parse(String(d)).type); if (got.length === 2) done(); }),
    });
    await all;
    expect(got).toEqual(['projects', 'keepawake']);
    ws.terminate();
  });
```

- [ ] **Step 10: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 11: Commit**

```bash
git add server/services.ts server/projects/external.ts server/projects/routes.ts server/app.ts server/routes.ts server/ws.ts tests/unit/server
git commit -m "feat(projects): project routes, open in VSCode/Explorer and event replay on /ws"
```
