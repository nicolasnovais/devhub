# Part 1 — Servidor (Tasks 1–6)

Read `00-index.md` (Global Constraints) first.

---

### Task 1: Scaffold + config

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `shared/types.ts`, `server/config.ts`
- Test: `tests/unit/server/config.test.ts`

**Interfaces:**
- Produces: `loadConfig(dataDir: string, env?: NodeJS.ProcessEnv): Config` with `Config = { token: string; port: number }`. Also every type in `shared/types.ts`.

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "devhub",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=24" },
  "scripts": {
    "dev": "concurrently -k -n server,web \"node --watch server/index.ts\" \"vite --config web/vite.config.ts\"",
    "build": "vite build --config web/vite.config.ts",
    "start": "node server/index.ts",
    "test": "vitest run",
    "test:e2e": "playwright test",
    "typecheck": "tsc --noEmit -p tsconfig.json",
    "autostart:install": "powershell -NoProfile -ExecutionPolicy Bypass -File scripts/autostart-install.ps1",
    "autostart:remove": "powershell -NoProfile -ExecutionPolicy Bypass -File scripts/autostart-remove.ps1"
  },
  "dependencies": {
    "@fastify/cookie": "11.1.5",
    "@fastify/static": "10.1.8",
    "@fastify/websocket": "11.3.4",
    "fastify": "5.12.7",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "three": "0.186.1",
    "zustand": "5.0.16"
  },
  "devDependencies": {
    "@playwright/test": "1.64.1",
    "@testing-library/react": "16.3.3",
    "@types/node": "26.6.6",
    "@types/react": "19.3.0",
    "@types/react-dom": "19.3.0",
    "@types/three": "0.186.0",
    "@types/ws": "8.18.2",
    "@vitejs/plugin-react": "6.1.2",
    "concurrently": "10.0.6",
    "jsdom": "30.1.3",
    "typescript": "5.9.3",
    "vite": "8.3.5",
    "vitest": "5.0.5",
    "ws": "8.22.0"
  }
}
```

- [ ] **Step 2: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "strict": true,
    "jsx": "react-jsx",
    "types": ["node", "vite/client"],
    "skipLibCheck": true
  },
  "include": ["shared", "server", "web/src", "web/vite.config.ts", "tests", "vitest.config.ts", "playwright.config.ts"]
}
```

- [ ] **Step 3: Create `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
  },
});
```

Web tests opt into jsdom with a first-line comment: `// @vitest-environment jsdom`.

- [ ] **Step 4: Create `shared/types.ts`**

```ts
export type Workspace = { id: string; name: string; position: number };

export type WinState = 'normal' | 'minimized' | 'maximized' | 'snapped';
export type SnapZone = 'left' | 'right' | 'tl' | 'tr' | 'bl' | 'br';

export type WindowRow = {
  id: string;
  appId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  state: WinState;
  snap: SnapZone | null;
  props: Record<string, unknown>;
};

export type NotificationKind = 'info' | 'warn' | 'error';
export type Notification = {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
};

export type Telemetry = { cpu: number; ramUsed: number; ramTotal: number; ts: number };

export type WsEvent =
  | { type: 'telemetry'; data: Telemetry }
  | { type: 'notification'; data: Notification };

export type Quality = 'auto' | 'full' | 'eco' | 'off';
export type Settings = {
  quality: Quality;
  sound: boolean;
  volume: number;
  reduceMotion: 'system' | 'on' | 'off';
  fastBoot: boolean;
  probedQuality: 'full' | 'eco' | null;
};

export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto',
  sound: true,
  volume: 0.3,
  reduceMotion: 'system',
  fastBoot: false,
  probedQuality: null,
};

export type Health = { ok: boolean; db: boolean; version: string; uptime: number };
export type SystemInfo = { version: string; uptime: number; dataDir: string; autostart: boolean };
```

- [ ] **Step 5: Install dependencies**

Run: `npm install`
Expected: completes without errors and creates `package-lock.json`.

- [ ] **Step 6: Write the failing test `tests/unit/server/config.test.ts`**

```ts
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../../server/config.ts';

const tmp = () => mkdtempSync(join(tmpdir(), 'devhub-cfg-'));

describe('loadConfig', () => {
  it('creates config.json with a 64-hex token and port 7777', () => {
    const dir = tmp();
    const cfg = loadConfig(dir, {});
    expect(cfg.token).toMatch(/^[0-9a-f]{64}$/);
    expect(cfg.port).toBe(7777);
    expect(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).token).toBe(cfg.token);
  });

  it('reuses the stored token on the next load', () => {
    const dir = tmp();
    expect(loadConfig(dir, {}).token).toBe(loadConfig(dir, {}).token);
  });

  it('lets DEVHUB_TOKEN and DEVHUB_PORT override the file', () => {
    const cfg = loadConfig(tmp(), { DEVHUB_TOKEN: 'abc', DEVHUB_PORT: '7799' });
    expect(cfg).toEqual({ token: 'abc', port: 7799 });
  });
});
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `npx vitest run tests/unit/server/config.test.ts`
Expected: FAIL, cannot resolve `server/config.ts`.

- [ ] **Step 8: Implement `server/config.ts`**

```ts
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Config = { token: string; port: number };

export function loadConfig(dataDir: string, env: NodeJS.ProcessEnv = process.env): Config {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, 'config.json');
  let stored: Config;
  if (existsSync(file)) {
    stored = JSON.parse(readFileSync(file, 'utf8')) as Config;
  } else {
    stored = { token: randomBytes(32).toString('hex'), port: 7777 };
    writeFileSync(file, JSON.stringify(stored, null, 2));
  }
  return {
    token: env.DEVHUB_TOKEN ?? stored.token,
    port: Number(env.DEVHUB_PORT ?? stored.port),
  };
}
```

- [ ] **Step 9: Run the test to verify it passes**

Run: `npx vitest run tests/unit/server/config.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 10: Commit**

```bash
git add package.json package-lock.json tsconfig.json vitest.config.ts shared server tests
git commit -m "feat: scaffold project and token config"
```

---

### Task 2: Banco + repo

**Files:**
- Create: `server/db.ts`, `server/repo.ts`
- Test: `tests/unit/server/db.test.ts`, `tests/unit/server/repo.test.ts`

**Interfaces:**
- Consumes: types from `shared/types.ts`.
- Produces:
  - `openDb(file: string): Db` (`Db = DatabaseSync`). It applies migrations and seeds the workspace "Geral".
  - `getSettings(db): Settings` returns the defaults merged with stored values.
  - `putSettings(db, patch: Partial<Settings>): Settings`
  - `listWorkspaces(db): Workspace[]`, ordered by position.
  - `createWorkspace(db, name: string): Workspace`
  - `updateWorkspace(db, id, patch: { name?: string; position?: number }): Workspace | null`
  - `deleteWorkspace(db, id): 'ok' | 'not_found' | 'last'`
  - `getWindows(db, workspaceId): WindowRow[]`, ordered by z.
  - `putWindows(db, workspaceId, rows: WindowRow[]): boolean`. It returns false if the workspace is missing.
  - `listNotifications(db, limit?: number): Notification[]`, newest first.
  - `createNotification(db, n: { kind; title; body }): Notification`
  - `markNotificationRead(db, id): boolean`

- [ ] **Step 1: Write the failing test `tests/unit/server/db.test.ts`**

```ts
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDb } from '../../../server/db.ts';

describe('openDb', () => {
  it('creates the schema and seeds the "Geral" workspace', () => {
    const db = openDb(':memory:');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => (r as { name: string }).name);
    expect(tables).toEqual(expect.arrayContaining(['settings', 'workspaces', 'windows', 'notifications', 'schema_version']));
    expect(db.prepare('SELECT name FROM workspaces').all()).toEqual([{ name: 'Geral' }]);
  });

  it('is idempotent when reopened', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'devhub-db-')), 'devhub.db');
    openDb(file).close();
    const db = openDb(file);
    expect(db.prepare('SELECT version FROM schema_version').get()).toEqual({ version: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM workspaces').get()).toEqual({ n: 1 });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/server/db.test.ts`
Expected: FAIL, cannot resolve `server/db.ts`.

- [ ] **Step 3: Implement `server/db.ts`**

```ts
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
```

- [ ] **Step 4: Run it to verify it passes**

Run: `npx vitest run tests/unit/server/db.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Write the failing test `tests/unit/server/repo.test.ts`**

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type WindowRow } from '../../../shared/types.ts';
import { openDb, type Db } from '../../../server/db.ts';
import * as repo from '../../../server/repo.ts';

let db: Db;
beforeEach(() => { db = openDb(':memory:'); });

const row = (id: string, z: number): WindowRow => ({ id, appId: 'settings', x: 0.1, y: 0.1, w: 0.4, h: 0.5, z, state: 'normal', snap: null, props: { tab: 'a' } });

describe('settings', () => {
  it('returns defaults and merges patches', () => {
    expect(repo.getSettings(db)).toEqual(DEFAULT_SETTINGS);
    const s = repo.putSettings(db, { sound: false, volume: 0.5 });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, sound: false, volume: 0.5 });
    expect(repo.getSettings(db).volume).toBe(0.5);
  });
});

describe('workspaces', () => {
  it('creates, renames, reorders and deletes', () => {
    const [geral] = repo.listWorkspaces(db);
    const vp = repo.createWorkspace(db, 'varzeapro');
    expect(vp.position).toBe(1);
    expect(repo.updateWorkspace(db, vp.id, { name: 'VP', position: 0 })).toEqual({ id: vp.id, name: 'VP', position: 0 });
    expect(repo.updateWorkspace(db, 'nope', { name: 'x' })).toBeNull();
    expect(repo.deleteWorkspace(db, geral.id)).toBe('ok');
    expect(repo.deleteWorkspace(db, 'nope')).toBe('not_found');
    expect(repo.deleteWorkspace(db, vp.id)).toBe('last');
  });

  it('replaces windows and cascades on delete', () => {
    const [geral] = repo.listWorkspaces(db);
    const other = repo.createWorkspace(db, 'outro');
    expect(repo.putWindows(db, geral.id, [row('a', 1), row('b', 0)])).toBe(true);
    expect(repo.getWindows(db, geral.id).map((w) => w.id)).toEqual(['b', 'a']);
    expect(repo.getWindows(db, geral.id)[0].props).toEqual({ tab: 'a' });
    repo.putWindows(db, geral.id, [row('c', 0)]);
    expect(repo.getWindows(db, geral.id).map((w) => w.id)).toEqual(['c']);
    expect(repo.putWindows(db, 'missing', [])).toBe(false);
    repo.deleteWorkspace(db, geral.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM windows').get()).toEqual({ n: 0 });
    expect(repo.listWorkspaces(db).map((w) => w.id)).toEqual([other.id]);
  });
});

describe('notifications', () => {
  it('creates, lists newest first and marks read', () => {
    const a = repo.createNotification(db, { kind: 'info', title: 'A', body: '' });
    const b = repo.createNotification(db, { kind: 'error', title: 'B', body: 'x' });
    expect(repo.listNotifications(db).map((n) => n.id)).toEqual([b.id, a.id]);
    expect(a.read).toBe(false);
    expect(repo.markNotificationRead(db, a.id)).toBe(true);
    expect(repo.markNotificationRead(db, 'nope')).toBe(false);
    expect(repo.listNotifications(db).find((n) => n.id === a.id)?.read).toBe(true);
  });
});
```

`createNotification` uses `createdAt = new Date().toISOString()` and the list orders by `created_at DESC, rowid DESC`, so two rows created in the same millisecond still come out newest first.

- [ ] **Step 6: Run it to verify it fails**

Run: `npx vitest run tests/unit/server/repo.test.ts`
Expected: FAIL, cannot resolve `server/repo.ts`.

- [ ] **Step 7: Implement `server/repo.ts`**

```ts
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
```

- [ ] **Step 8: Run both tests to verify they pass**

Run: `npx vitest run tests/unit/server`
Expected: PASS (all server tests).

- [ ] **Step 9: Commit**

```bash
git add server tests
git commit -m "feat(server): sqlite schema and repositories"
```

---

### Task 3: App + auth

**Files:**
- Create: `server/bus.ts`, `server/app.ts`
- Test: `tests/unit/server/app-auth.test.ts`

**Interfaces:**
- Consumes: `Db` and `openDb` from Task 2, and `WsEvent`/`Health` from shared.
- Produces:
  - `createBus(): Bus` with `Bus = { emit(e: WsEvent): void; on(fn: (e: WsEvent) => void): () => void; last(type: WsEvent['type']): WsEvent | undefined }`
  - `buildApp(o: AppOptions): Promise<FastifyInstance>` with `AppOptions = { db: Db; bus: Bus; token: string; allowedOrigins: string[]; version: string; dataDir: string; checkAutostart: () => Promise<boolean> }`
  - `COOKIE = 'devhub'`, `allowedOrigins(port: number): string[]` (the server port plus the Vite port 5173), `ALLOWED_ORIGINS = allowedOrigins(7777)`

- [ ] **Step 1: Write the failing test `tests/unit/server/app-auth.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ALLOWED_ORIGINS, buildApp } from '../../../server/app.ts';
import { createBus } from '../../../server/bus.ts';
import { openDb } from '../../../server/db.ts';

const TOKEN = 't'.repeat(64);
let app: FastifyInstance;
beforeEach(async () => {
  app = await buildApp({ db: openDb(':memory:'), bus: createBus(), token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '/tmp', checkAutostart: async () => false });
});
afterEach(() => app.close());

const cookie = { cookie: `devhub=${TOKEN}` };

describe('auth', () => {
  it('rejects API calls without the cookie', async () => {
    expect((await app.inject({ url: '/api/health' })).statusCode).toBe(401);
  });

  it('exchanges a valid token for an HttpOnly cookie and redirects to /', async () => {
    const res = await app.inject({ url: `/auth?t=${TOKEN}` });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/');
    const set = String(res.headers['set-cookie']);
    expect(set).toContain(`devhub=${TOKEN}`);
    expect(set).toContain('HttpOnly');
    expect(set).toContain('SameSite=Strict');
  });

  it('refuses a wrong token', async () => {
    const res = await app.inject({ url: '/auth?t=wrong' });
    expect(res.statusCode).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('shows the denied page on / without the cookie', async () => {
    const res = await app.inject({ url: '/' });
    expect(res.statusCode).toBe(401);
    expect(res.body).toContain('Acesso negado');
  });

  it('serves health with the cookie', async () => {
    const res = await app.inject({ url: '/api/health', headers: cookie });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, db: true, version: '0.1.0' });
  });

  it('blocks mutating requests from a foreign origin', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/health', headers: { ...cookie, origin: 'http://evil.example' } });
    expect(res.statusCode).toBe(403);
  });
});

describe('bus', () => {
  it('delivers events, remembers the last per type and unsubscribes', () => {
    const bus = createBus();
    const got: string[] = [];
    const off = bus.on((e) => got.push(e.type));
    const t = { type: 'telemetry' as const, data: { cpu: 1, ramUsed: 1, ramTotal: 2, ts: 1 } };
    bus.emit(t);
    off();
    bus.emit(t);
    expect(got).toEqual(['telemetry']);
    expect(bus.last('telemetry')).toEqual(t);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/server/app-auth.test.ts`
Expected: FAIL, cannot resolve `server/app.ts`.

- [ ] **Step 3: Implement `server/bus.ts`**

```ts
import type { WsEvent } from '../shared/types.ts';

export type Bus = {
  emit(e: WsEvent): void;
  on(fn: (e: WsEvent) => void): () => void;
  last(type: WsEvent['type']): WsEvent | undefined;
};

export function createBus(): Bus {
  const subs = new Set<(e: WsEvent) => void>();
  const lastByType = new Map<WsEvent['type'], WsEvent>();
  return {
    emit(e) {
      lastByType.set(e.type, e);
      for (const fn of subs) fn(e);
    },
    on(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    last: (type) => lastByType.get(type),
  };
}
```

- [ ] **Step 4: Implement `server/app.ts`**

```ts
import { timingSafeEqual } from 'node:crypto';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Health } from '../shared/types.ts';
import type { Bus } from './bus.ts';
import type { Db } from './db.ts';

export type AppOptions = {
  db: Db;
  bus: Bus;
  token: string;
  allowedOrigins: string[];
  version: string;
  dataDir: string;
  checkAutostart: () => Promise<boolean>;
};

export const COOKIE = 'devhub';
export const allowedOrigins = (port: number): string[] => [`http://127.0.0.1:${port}`, `http://localhost:${port}`, 'http://127.0.0.1:5173', 'http://localhost:5173'];
export const ALLOWED_ORIGINS = allowedOrigins(7777);
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const DENIED = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>DEVHUB</title>
<body style="margin:0;background:#07020a;color:#f1ecee;font:16px 'JetBrains Mono',monospace;display:grid;place-items:center;height:100vh">
<div><h1 style="color:#fcee0a;font-size:28px">Acesso negado</h1>
<p>Abra o DEVHUB pelo atalho, ou pelo link com token mostrado no terminal do servidor.</p></div></body></html>`;

function safeEqual(a: string | undefined, b: string): boolean {
  if (!a) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function dbOk(db: Db): boolean {
  try {
    db.prepare('SELECT 1').get();
    return true;
  } catch {
    return false;
  }
}

export async function buildApp(o: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cookie);
  const started = Date.now();
  app.decorate('devhub', { ...o, started });

  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    const origin = req.headers.origin;
    if ((MUTATING.has(req.method) || path === '/ws') && origin && !o.allowedOrigins.includes(origin)) {
      return reply.code(403).send({ error: 'forbidden_origin' });
    }
    if (path === '/auth') return;
    const authed = safeEqual(req.cookies[COOKIE], o.token);
    if ((path.startsWith('/api/') || path === '/ws') && !authed) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    if ((path === '/' || path === '/index.html') && !authed) {
      return reply.code(401).type('text/html').send(DENIED);
    }
  });

  app.get('/auth', async (req, reply) => {
    const { t } = req.query as { t?: string };
    if (!safeEqual(t, o.token)) return reply.code(401).type('text/html').send(DENIED);
    reply.setCookie(COOKIE, o.token, { httpOnly: true, sameSite: 'strict', path: '/' });
    return reply.redirect('/');
  });

  app.get('/api/health', async (): Promise<Health> => ({
    ok: true,
    db: dbOk(o.db),
    version: o.version,
    uptime: Math.round((Date.now() - started) / 1000),
  }));

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    devhub: AppOptions & { started: number };
  }
}
```

- [ ] **Step 5: Run it to verify it passes**

Run: `npx vitest run tests/unit/server/app-auth.test.ts`
Expected: PASS (7 tests). The foreign-origin POST to `/api/health` returns 403 from the hook before routing.

- [ ] **Step 6: Commit**

```bash
git add server tests
git commit -m "feat(server): cookie auth, origin guard and health"
```

---

### Task 4: Rotas REST

**Files:**
- Create: `server/routes.ts`, `server/system.ts`
- Modify: `server/app.ts` (call `registerRoutes` at the end of `buildApp`)
- Test: `tests/unit/server/routes.test.ts`

**Interfaces:**
- Consumes: the repo functions (Task 2), `buildApp`/`Bus` (Task 3) and `app.devhub`.
- Produces: `registerRoutes(app: FastifyInstance): void`, `isAutostartInstalled(): Promise<boolean>`, and these HTTP routes:
  - `GET/PUT /api/settings`
  - `GET/POST /api/workspaces`
  - `PATCH/DELETE /api/workspaces/:id`
  - `GET/PUT /api/workspaces/:id/windows`
  - `GET/POST /api/notifications`
  - `PATCH /api/notifications/:id`
  - `GET /api/system`

- [ ] **Step 1: Write the failing test `tests/unit/server/routes.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ALLOWED_ORIGINS, buildApp } from '../../../server/app.ts';
import { createBus, type Bus } from '../../../server/bus.ts';
import { openDb } from '../../../server/db.ts';
import type { WsEvent } from '../../../shared/types.ts';

const TOKEN = 'k'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
let app: FastifyInstance;
let bus: Bus;
beforeEach(async () => {
  bus = createBus();
  app = await buildApp({ db: openDb(':memory:'), bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: 'C:/dh/data', checkAutostart: async () => true });
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
  app.inject({ method, url, headers, payload: payload as object });

describe('settings', () => {
  it('reads defaults and accepts known keys only', async () => {
    expect((await call('GET', '/api/settings')).json().quality).toBe('auto');
    expect((await call('PUT', '/api/settings', { quality: 'eco' })).json().quality).toBe('eco');
    expect((await call('PUT', '/api/settings', { hacker: 1 })).statusCode).toBe(400);
    expect((await call('PUT', '/api/settings', { volume: 3 })).statusCode).toBe(400);
  });
});

describe('workspaces', () => {
  it('runs the full lifecycle', async () => {
    const [geral] = (await call('GET', '/api/workspaces')).json();
    const created = await call('POST', '/api/workspaces', { name: 'varzeapro' });
    expect(created.statusCode).toBe(201);
    const vp = created.json();
    expect((await call('POST', '/api/workspaces', { name: '' })).statusCode).toBe(400);
    expect((await call('PATCH', `/api/workspaces/${vp.id}`, { name: 'VP' })).json().name).toBe('VP');
    expect((await call('PATCH', '/api/workspaces/nope', { name: 'x' })).statusCode).toBe(404);

    const rows = [{ id: 'w1', appId: 'settings', x: 0.1, y: 0.1, w: 0.4, h: 0.5, z: 0, state: 'normal', snap: null, props: {} }];
    expect((await call('PUT', `/api/workspaces/${vp.id}/windows`, rows)).statusCode).toBe(204);
    expect((await call('GET', `/api/workspaces/${vp.id}/windows`)).json()).toEqual(rows);
    expect((await call('PUT', `/api/workspaces/${vp.id}/windows`, [{ ...rows[0], state: 'flying' }])).statusCode).toBe(400);
    expect((await call('PUT', '/api/workspaces/nope/windows', rows)).statusCode).toBe(404);

    expect((await call('DELETE', `/api/workspaces/${geral.id}`)).statusCode).toBe(204);
    const last = await call('DELETE', `/api/workspaces/${vp.id}`);
    expect(last.statusCode).toBe(409);
    expect(last.json()).toEqual({ error: 'last_workspace' });
  });
});

describe('notifications', () => {
  it('creates, broadcasts, lists and marks read', async () => {
    const seen: WsEvent[] = [];
    bus.on((e) => seen.push(e));
    const res = await call('POST', '/api/notifications', { kind: 'warn', title: 'Oi', body: 'corpo' });
    expect(res.statusCode).toBe(201);
    const n = res.json();
    expect(seen).toEqual([{ type: 'notification', data: n }]);
    expect((await call('GET', '/api/notifications')).json()).toHaveLength(1);
    expect((await call('PATCH', `/api/notifications/${n.id}`, { read: true })).json().read).toBe(true);
    expect((await call('PATCH', '/api/notifications/nope', { read: true })).statusCode).toBe(404);
    expect((await call('POST', '/api/notifications', { kind: 'boom', title: 'x', body: '' })).statusCode).toBe(400);
  });
});

describe('system', () => {
  it('reports version, data dir and autostart', async () => {
    expect((await call('GET', '/api/system')).json()).toMatchObject({ version: '0.1.0', dataDir: 'C:/dh/data', autostart: true });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/server/routes.test.ts`
Expected: FAIL, the routes return 404.

- [ ] **Step 3: Implement `server/routes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import type { Settings, SystemInfo, WindowRow } from '../shared/types.ts';
import * as repo from './repo.ts';

const settingsSchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    quality: { enum: ['auto', 'full', 'eco', 'off'] },
    sound: { type: 'boolean' },
    volume: { type: 'number', minimum: 0, maximum: 1 },
    reduceMotion: { enum: ['system', 'on', 'off'] },
    fastBoot: { type: 'boolean' },
    probedQuality: { enum: ['full', 'eco', null] },
  },
} as const;

const nameSchema = { type: 'string', minLength: 1, maxLength: 40 } as const;
const frac = { type: 'number', minimum: -1, maximum: 2 } as const;

const windowsSchema = {
  type: 'array',
  maxItems: 50,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'appId', 'x', 'y', 'w', 'h', 'z', 'state', 'snap', 'props'],
    properties: {
      id: { type: 'string', minLength: 1, maxLength: 64 },
      appId: { type: 'string', minLength: 1, maxLength: 40 },
      x: frac, y: frac, w: frac, h: frac,
      z: { type: 'integer', minimum: 0 },
      state: { enum: ['normal', 'minimized', 'maximized', 'snapped'] },
      snap: { enum: ['left', 'right', 'tl', 'tr', 'bl', 'br', null] },
      props: { type: 'object' },
    },
  },
} as const;

export function registerRoutes(app: FastifyInstance): void {
  const { db, bus } = app.devhub;
  type IdParams = { Params: { id: string } };

  app.get('/api/settings', async () => repo.getSettings(db));
  app.put<{ Body: Partial<Settings> }>('/api/settings', { schema: { body: settingsSchema } }, async (req) => repo.putSettings(db, req.body));

  app.get('/api/workspaces', async () => repo.listWorkspaces(db));
  app.post<{ Body: { name: string } }>(
    '/api/workspaces',
    { schema: { body: { type: 'object', required: ['name'], additionalProperties: false, properties: { name: nameSchema } } } },
    async (req, reply) => reply.code(201).send(repo.createWorkspace(db, req.body.name.trim())),
  );
  app.patch<IdParams & { Body: { name?: string; position?: number } }>(
    '/api/workspaces/:id',
    { schema: { body: { type: 'object', minProperties: 1, additionalProperties: false, properties: { name: nameSchema, position: { type: 'integer', minimum: 0 } } } } },
    async (req, reply) => repo.updateWorkspace(db, req.params.id, req.body) ?? reply.code(404).send({ error: 'not_found' }),
  );
  app.delete<IdParams>('/api/workspaces/:id', async (req, reply) => {
    const r = repo.deleteWorkspace(db, req.params.id);
    if (r === 'not_found') return reply.code(404).send({ error: 'not_found' });
    if (r === 'last') return reply.code(409).send({ error: 'last_workspace' });
    return reply.code(204).send();
  });
  app.get<IdParams>('/api/workspaces/:id/windows', async (req) => repo.getWindows(db, req.params.id));
  app.put<IdParams & { Body: WindowRow[] }>('/api/workspaces/:id/windows', { schema: { body: windowsSchema } }, async (req, reply) =>
    repo.putWindows(db, req.params.id, req.body) ? reply.code(204).send() : reply.code(404).send({ error: 'not_found' }),
  );

  app.get('/api/notifications', async () => repo.listNotifications(db));
  app.post<{ Body: { kind: 'info' | 'warn' | 'error'; title: string; body: string } }>(
    '/api/notifications',
    {
      schema: {
        body: {
          type: 'object',
          required: ['kind', 'title', 'body'],
          additionalProperties: false,
          properties: { kind: { enum: ['info', 'warn', 'error'] }, title: { type: 'string', minLength: 1, maxLength: 120 }, body: { type: 'string', maxLength: 2000 } },
        },
      },
    },
    async (req, reply) => {
      const n = repo.createNotification(db, req.body);
      bus.emit({ type: 'notification', data: n });
      return reply.code(201).send(n);
    },
  );
  app.patch<IdParams & { Body: { read: true } }>(
    '/api/notifications/:id',
    { schema: { body: { type: 'object', required: ['read'], properties: { read: { const: true } } } } },
    async (req, reply) => {
      if (!repo.markNotificationRead(db, req.params.id)) return reply.code(404).send({ error: 'not_found' });
      return repo.listNotifications(db).find((n) => n.id === req.params.id);
    },
  );

  app.get('/api/system', async (): Promise<SystemInfo> => ({
    version: app.devhub.version,
    uptime: Math.round((Date.now() - app.devhub.started) / 1000),
    dataDir: app.devhub.dataDir,
    autostart: await app.devhub.checkAutostart(),
  }));
}
```

The JSON schema is the source of truth for which settings keys are allowed.

- [ ] **Step 4: Wire the routes into `buildApp`**

In `server/app.ts`, add `import { registerRoutes } from './routes.ts';` and call `registerRoutes(app);` right before `return app;`.

- [ ] **Step 5: Implement `server/system.ts`**

```ts
import { execFile } from 'node:child_process';

export function isAutostartInstalled(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('schtasks', ['/Query', '/TN', 'DEVHUB'], { windowsHide: true }, (err) => resolve(!err));
  });
}
```

- [ ] **Step 6: Run all server tests**

Run: `npx vitest run tests/unit/server`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add server tests
git commit -m "feat(server): REST routes for settings, workspaces, windows, notifications and system"
```

---

### Task 5: WebSocket + telemetria

**Files:**
- Create: `server/telemetry.ts`, `server/ws.ts`
- Modify: `server/app.ts` (register the websocket plugin and route)
- Test: `tests/unit/server/telemetry.test.ts`, `tests/unit/server/ws.test.ts`

**Interfaces:**
- Consumes: `Bus` (Task 3).
- Produces:
  - `cpuPercent(prev: CpuTimes, next: CpuTimes): number` with `CpuTimes = { idle: number; total: number }`
  - `readCpuTimes(): CpuTimes`
  - `startTelemetry(bus: Bus, intervalMs?: number): () => void`
  - `registerWs(app): Promise<void>`. On connect, the endpoint sends the last telemetry sample, then streams every bus event.

- [ ] **Step 1: Write the failing test `tests/unit/server/telemetry.test.ts`**

```ts
import { describe, expect, it, vi } from 'vitest';
import { createBus } from '../../../server/bus.ts';
import { cpuPercent, startTelemetry } from '../../../server/telemetry.ts';

describe('cpuPercent', () => {
  it('computes busy share between two samples', () => {
    expect(cpuPercent({ idle: 100, total: 200 }, { idle: 150, total: 400 })).toBe(75);
  });
  it('returns 0 when no time passed', () => {
    expect(cpuPercent({ idle: 1, total: 1 }, { idle: 1, total: 1 })).toBe(0);
  });
});

describe('startTelemetry', () => {
  it('emits telemetry on each interval and stops', () => {
    vi.useFakeTimers();
    const bus = createBus();
    const fn = vi.fn();
    bus.on(fn);
    const stop = startTelemetry(bus, 1000);
    vi.advanceTimersByTime(2000);
    stop();
    vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(2);
    const e = fn.mock.calls[0][0];
    expect(e.type).toBe('telemetry');
    expect(e.data.ramTotal).toBeGreaterThan(0);
    expect(e.data.cpu).toBeGreaterThanOrEqual(0);
    vi.useRealTimers();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/server/telemetry.test.ts`
Expected: FAIL, cannot resolve `server/telemetry.ts`.

- [ ] **Step 3: Implement `server/telemetry.ts`**

```ts
import os from 'node:os';
import type { Bus } from './bus.ts';

export type CpuTimes = { idle: number; total: number };

export function readCpuTimes(): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

export function cpuPercent(prev: CpuTimes, next: CpuTimes): number {
  const total = next.total - prev.total;
  if (total <= 0) return 0;
  return Math.round(((total - (next.idle - prev.idle)) / total) * 100);
}

export function startTelemetry(bus: Bus, intervalMs = 1000): () => void {
  let prev = readCpuTimes();
  const timer = setInterval(() => {
    const next = readCpuTimes();
    const ramTotal = os.totalmem();
    bus.emit({ type: 'telemetry', data: { cpu: cpuPercent(prev, next), ramUsed: ramTotal - os.freemem(), ramTotal, ts: Date.now() } });
    prev = next;
  }, intervalMs);
  return () => clearInterval(timer);
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `npx vitest run tests/unit/server/telemetry.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Write the failing test `tests/unit/server/ws.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ALLOWED_ORIGINS, buildApp } from '../../../server/app.ts';
import { createBus, type Bus } from '../../../server/bus.ts';
import { openDb } from '../../../server/db.ts';

const TOKEN = 'w'.repeat(64);
let app: FastifyInstance;
let bus: Bus;
beforeEach(async () => {
  bus = createBus();
  app = await buildApp({ db: openDb(':memory:'), bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '.', checkAutostart: async () => false });
  await app.ready();
});
afterEach(() => app.close());

const nextMessage = (ws: { once(ev: 'message', fn: (d: Buffer) => void): void }) =>
  new Promise<unknown>((resolve) => ws.once('message', (d) => resolve(JSON.parse(String(d)))));

describe('/ws', () => {
  it('rejects connections without the cookie', async () => {
    await expect(app.injectWS('/ws')).rejects.toThrow();
  });

  it('sends the last telemetry on connect and streams bus events', async () => {
    const t = { type: 'telemetry' as const, data: { cpu: 10, ramUsed: 1, ramTotal: 2, ts: 1 } };
    bus.emit(t);
    const ws = await app.injectWS('/ws', { headers: { cookie: `devhub=${TOKEN}` } });
    expect(await nextMessage(ws)).toEqual(t);
    const n = { type: 'notification' as const, data: { id: '1', kind: 'info' as const, title: 'a', body: '', createdAt: 'x', read: false } };
    const pending = nextMessage(ws);
    bus.emit(n);
    expect(await pending).toEqual(n);
    ws.terminate();
  });
});
```

The `injectWS` call can hand back the socket before the server sends its first message, because the connect handler sends synchronously. If the first assertion races, register the listener with `app.injectWS('/ws', { headers }, { onInit: (ws) => { first = nextMessage(ws); } })` and await `first` instead.

- [ ] **Step 6: Run it to verify it fails**

Run: `npx vitest run tests/unit/server/ws.test.ts`
Expected: FAIL, `app.injectWS` is not a function.

- [ ] **Step 7: Implement `server/ws.ts`**

```ts
import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { WsEvent } from '../shared/types.ts';

export async function registerWs(app: FastifyInstance): Promise<void> {
  await app.register(websocket);
  const { bus } = app.devhub;
  app.get('/ws', { websocket: true }, (socket) => {
    const send = (e: WsEvent) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(e));
    };
    const last = bus.last('telemetry');
    if (last) send(last);
    const off = bus.on(send);
    socket.on('close', off);
    socket.on('error', off);
  });
}
```

- [ ] **Step 8: Register it in `buildApp`**

In `server/app.ts`, add `import { registerWs } from './ws.ts';`. Right after `await app.register(cookie);` and the `app.decorate(...)` line, add `await registerWs(app);`. The plugin must be registered before the `/ws` route exists, and the `onRequest` hook still guards the upgrade.

- [ ] **Step 9: Run all server tests**

Run: `npx vitest run tests/unit/server`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add server tests
git commit -m "feat(server): websocket events and CPU/RAM telemetry"
```

---

### Task 6: Entrada do servidor

**Files:**
- Create: `server/index.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: the `npm start` entry point. It serves `web/dist` when that folder exists and prints the auth link.

- [ ] **Step 1: Implement `server/index.ts`**

```ts
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import { allowedOrigins, buildApp } from './app.ts';
import { createBus } from './bus.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { isAutostartInstalled } from './system.ts';
import { startTelemetry } from './telemetry.ts';

const root = resolve(import.meta.dirname, '..');
const dataDir = process.env.DEVHUB_DATA ?? join(root, 'data');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const config = loadConfig(dataDir);
const db = openDb(join(dataDir, 'devhub.db'));
const bus = createBus();

const app = await buildApp({ db, bus, token: config.token, allowedOrigins: allowedOrigins(config.port), version, dataDir, checkAutostart: isAutostartInstalled });

const dist = join(root, 'web', 'dist');
if (existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist, index: 'index.html' });
} else {
  app.get('/', async () => 'web/dist não encontrado. Rode "npm run build" ou use "npm run dev".');
}

const stopTelemetry = startTelemetry(bus);
await app.listen({ host: '127.0.0.1', port: config.port });
console.log(`DEVHUB pronto em http://127.0.0.1:${config.port}/auth?t=${config.token}`);

const shutdown = async () => {
  stopTelemetry();
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
```

- [ ] **Step 2: Smoke-test it manually**

Run: `node server/index.ts` in one terminal.
Expected: it prints `DEVHUB pronto em http://127.0.0.1:7777/auth?t=<64 hex>`.

In another terminal run `curl -s -o NUL -w "%{http_code}" http://127.0.0.1:7777/api/health`.
Expected: `401`.

Then run `curl -s -c jar.txt -o NUL "http://127.0.0.1:7777/auth?t=<token>"` and `curl -s -b jar.txt http://127.0.0.1:7777/api/health`.
Expected: JSON containing `"ok":true,"db":true`. Delete `jar.txt` and stop the server with Ctrl+C.

- [ ] **Step 3: Run the typecheck**

Run: `npm run typecheck`
Expected: no errors in `server/`, `shared/` or `tests/unit/server`. The `web/` folder does not exist yet; the `include` globs tolerate that.

- [ ] **Step 4: Commit**

```bash
git add server
git commit -m "feat(server): entry point with static UI, telemetry and auth link"
```
