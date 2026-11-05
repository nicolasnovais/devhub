# Part 2 · Deploy server (Tasks 7–10)

### Task 7: DPAPI token store

**Files:**
- Create: `server/deploy/secrets.ts`
- Test: `tests/unit/server/deploy/secrets.test.ts`

**Interfaces:**
- Produces: `dpapi: Cipher` (real PowerShell), `type Cipher = { protect(plain: string): Promise<string>; unprotect(b64: string): Promise<string> }`, `createTokenStore(o: { file: string; cipher?: Cipher }): TokenStore`, `TokenStore = { get(): Promise<string | null>; set(token: string): Promise<void>; clear(): Promise<void>; configured(): boolean }`, `redact(text: string, token: string | null): string`.

- [ ] **Step 1: Write the failing test**

```ts
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createTokenStore, dpapi, redact } from '../../../../server/deploy/secrets.ts';

const dir = mkdtempSync(join(tmpdir(), 'dh-sec-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fake = { protect: async (s: string) => `x${s}`, unprotect: async (s: string) => s.slice(1) };

describe('token store', () => {
  it('stores through the cipher, caches and clears', async () => {
    const file = join(dir, 't.bin');
    const t = createTokenStore({ file, cipher: fake });
    expect(await t.get()).toBeNull();
    expect(t.configured()).toBe(false);
    await t.set('abc');
    expect(readFileSync(file, 'utf8')).toBe('xabc');
    expect(await createTokenStore({ file, cipher: fake }).get()).toBe('abc');
    await t.clear();
    expect(existsSync(file)).toBe(false);
    expect(await t.get()).toBeNull();
  });
});

describe('dpapi', () => {
  it('round-trips and the output does not contain the secret', async () => {
    const secret = 'tok_ção_123 "aspas"';
    const enc = await dpapi.protect(secret);
    expect(enc).not.toContain('tok_');
    expect(await dpapi.unprotect(enc)).toBe(secret);
  }, 30_000);
});

describe('redact', () => {
  it('removes the token from any text', () => {
    expect(redact('Bearer abc failed abc', 'abc')).toBe('Bearer *** failed ***');
    expect(redact('nada', null)).toBe('nada');
  });
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `server/deploy/secrets.ts`

```ts
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';

export type Cipher = { protect(plain: string): Promise<string>; unprotect(b64: string): Promise<string> };
export type TokenStore = { get(): Promise<string | null>; set(token: string): Promise<void>; clear(): Promise<void>; configured(): boolean };

// Fixed scripts. Input is base64 on stdin, so the secret is never on a command line and encoding is not a concern.
const HEAD = "$ProgressPreference='SilentlyContinue'; Add-Type -AssemblyName System.Security; $in=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());";
const PROTECT = `${HEAD} [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($in,$null,'CurrentUser'))`;
const UNPROTECT = `${HEAD} [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($in,$null,'CurrentUser'))`;

function run(script: string, stdin: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => child.kill(), 20_000);
    child.stdout.on('data', (b: Buffer) => (out += b.toString('ascii')));
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && out.trim()) resolve(out.trim());
      else reject(new Error('DPAPI indisponível'));
    });
    child.stdin.end(stdin);
  });
}

export const dpapi: Cipher = {
  protect: (plain) => run(PROTECT, Buffer.from(plain, 'utf8').toString('base64')),
  unprotect: async (b64) => Buffer.from(await run(UNPROTECT, b64), 'base64').toString('utf8'),
};

export function createTokenStore(o: { file: string; cipher?: Cipher }): TokenStore {
  const cipher = o.cipher ?? dpapi;
  let cached: string | null = null;
  return {
    configured: () => existsSync(o.file),
    async get() {
      if (cached) return cached;
      if (!existsSync(o.file)) return null;
      cached = await cipher.unprotect(await readFile(o.file, 'utf8'));
      return cached;
    },
    async set(token) {
      await writeFile(o.file, await cipher.protect(token));
      cached = token;
    },
    async clear() {
      rmSync(o.file, { force: true });
      cached = null;
    },
  };
}

export const redact = (text: string, token: string | null): string => (token ? text.split(token).join('***') : text);
```

- [ ] **Step 4: Run it.** Expected: PASS, including the real DPAPI round trip.

- [ ] **Step 5: Commit** `feat(server): DPAPI token store`

---

### Task 8: Vercel client

**Files:**
- Create: `server/deploy/vercel.ts`
- Test: `tests/unit/server/deploy/vercel.test.ts`

**Interfaces:**
- Consumes: `redact`.
- Produces: `createVercel(o: { token: string; fetch?: typeof fetch }): VercelClient`; `VercelClient = { user(): Promise<string>; projects(): Promise<VercelProject[]>; deployments(projectId, teamId): Promise<Deployment[]>; log(id, teamId): Promise<string> }`; `class VercelError extends Error { status: number }`; `repoFromOrigin(url: string): string | null`.

The API shapes below come from Vercel's public REST docs and could not be checked without a token. Parsing stays tolerant, and the manual checklist validates against the real API.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it, vi } from 'vitest';
import { createVercel, repoFromOrigin, VercelError } from '../../../../server/deploy/vercel.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const client = (routes: Record<string, unknown>) => {
  const f = vi.fn(async (url: string | URL | Request) => {
    const u = new URL(String(url));
    const hit = routes[u.pathname];
    return hit === undefined ? json({ error: { message: 'nope' } }, 404) : json(hit);
  });
  return { f, c: createVercel({ token: 'SECRET', fetch: f as unknown as typeof fetch }) };
};

describe('vercel client', () => {
  it('sends the token only to api.vercel.com', async () => {
    const { c, f } = client({ '/v2/user': { user: { username: 'nico' } } });
    expect(await c.user()).toBe('nico');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).host).toBe('api.vercel.com');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer SECRET');
  });

  it('lists projects of the account and of each team', async () => {
    const f = vi.fn(async (url: string | URL | Request) => {
      const u = new URL(String(url));
      if (u.pathname === '/v2/teams') return json({ teams: [{ id: 'team_1' }] });
      const id = u.searchParams.get('teamId');
      return json({ projects: id ? [{ id: 'p2', name: 'b', link: { org: 'o', repo: 'r', productionBranch: 'main' } }] : [{ id: 'p1', name: 'a' }] });
    });
    const c = createVercel({ token: 'T', fetch: f as unknown as typeof fetch });
    expect(await c.projects()).toEqual([
      { id: 'p1', name: 'a', teamId: null, repo: null, productionBranch: null },
      { id: 'p2', name: 'b', teamId: 'team_1', repo: 'o/r', productionBranch: 'main' },
    ]);
  });

  it('maps deployments', async () => {
    const { c, f } = client({ '/v6/deployments': { deployments: [{ uid: 'd', url: 'x.vercel.app', state: 'READY', target: 'production', created: 5, ready: 9, meta: { githubCommitRef: 'main', githubCommitSha: 'abc', githubCommitMessage: 'm' } }] } });
    expect(await c.deployments('p', 'team_1')).toEqual([{ id: 'd', url: 'https://x.vercel.app', state: 'READY', production: true, branch: 'main', sha: 'abc', message: 'm', createdAt: 5, readyAt: 9 }]);
    const u = new URL(String(f.mock.calls[0][0]));
    expect(u.searchParams.get('projectId')).toBe('p');
    expect(u.searchParams.get('teamId')).toBe('team_1');
  });

  it('joins build log events from both payload shapes', async () => {
    const { c } = client({ '/v3/deployments/d/events': [{ text: 'a' }, { payload: { text: 'b' } }, { type: 'x' }] });
    expect(await c.log('d', null)).toBe('a\nb');
  });

  it('throws VercelError with the status and without the token', async () => {
    const f = vi.fn(async () => json({ error: { message: 'bad SECRET' } }, 403));
    const c = createVercel({ token: 'SECRET', fetch: f as unknown as typeof fetch });
    const e = await c.user().catch((x: unknown) => x as VercelError);
    expect(e).toBeInstanceOf(VercelError);
    expect((e as VercelError).status).toBe(403);
    expect((e as VercelError).message).not.toContain('SECRET');
  });
});

describe('repoFromOrigin', () => {
  it('reads https and ssh urls', () => {
    expect(repoFromOrigin('https://github.com/Nico/VP.git')).toBe('nico/vp');
    expect(repoFromOrigin('git@github.com:nico/vp.git\n')).toBe('nico/vp');
    expect(repoFromOrigin('C:\\x\\remote.git')).toBeNull();
  });
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `server/deploy/vercel.ts`

```ts
import type { Deployment, DeployState, VercelProject } from '../../shared/types.ts';
import { redact } from './secrets.ts';

const API = 'https://api.vercel.com';

export class VercelError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type VercelClient = {
  user(): Promise<string>;
  projects(): Promise<VercelProject[]>;
  deployments(projectId: string, teamId: string | null): Promise<Deployment[]>;
  log(id: string, teamId: string | null): Promise<string>;
};

export function repoFromOrigin(url: string): string | null {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(\.git)?\s*$/i.exec(url);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

type RawProject = { id: string; name: string; link?: { org?: string; repo?: string; productionBranch?: string } };
type RawDeployment = { uid: string; url: string; state?: string; readyState?: string; target?: string | null; created?: number; createdAt?: number; ready?: number; meta?: Record<string, string> };

export function createVercel(o: { token: string; fetch?: typeof fetch }): VercelClient {
  const f = o.fetch ?? fetch;
  const call = async <T>(path: string, query: Record<string, string | null> = {}): Promise<T> => {
    const u = new URL(path, API);
    for (const [k, v] of Object.entries(query)) if (v) u.searchParams.set(k, v);
    const res = await f(u.toString(), { headers: { authorization: `Bearer ${o.token}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new VercelError(res.status, redact(body?.error?.message ?? `Vercel respondeu ${res.status}`, o.token));
    }
    return (await res.json()) as T;
  };
  const list = async (teamId: string | null): Promise<VercelProject[]> => {
    const { projects } = await call<{ projects: RawProject[] }>('/v9/projects', { limit: '100', teamId });
    return projects.map((p) => ({
      id: p.id, name: p.name, teamId,
      repo: p.link?.org && p.link.repo ? `${p.link.org}/${p.link.repo}` : null,
      productionBranch: p.link?.productionBranch ?? null,
    }));
  };
  return {
    user: async () => (await call<{ user: { username: string } }>('/v2/user')).user.username,
    async projects() {
      const { teams } = await call<{ teams: { id: string }[] }>('/v2/teams');
      const all = await Promise.all([null, ...teams.map((t) => t.id)].map(list));
      const seen = new Set<string>();
      return all.flat().filter((p) => !seen.has(p.id) && seen.add(p.id));
    },
    async deployments(projectId, teamId) {
      const { deployments } = await call<{ deployments: RawDeployment[] }>('/v6/deployments', { projectId, teamId, limit: '20' });
      return deployments.map((d) => ({
        id: d.uid,
        url: `https://${d.url}`,
        state: (d.state ?? d.readyState ?? 'QUEUED') as DeployState,
        production: d.target === 'production',
        branch: d.meta?.githubCommitRef ?? null,
        sha: d.meta?.githubCommitSha ?? null,
        message: d.meta?.githubCommitMessage ?? null,
        createdAt: d.created ?? d.createdAt ?? 0,
        readyAt: d.ready ?? null,
      }));
    },
    async log(id, teamId) {
      const ev = await call<{ text?: string; payload?: { text?: string } }[]>(`/v3/deployments/${encodeURIComponent(id)}/events`, { teamId, limit: '-1' });
      return ev.map((e) => e.text ?? e.payload?.text).filter((t): t is string => t !== undefined).join('\n');
    },
  };
}
```

- [ ] **Step 4: Run it.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(server): read-only Vercel client`

---

### Task 9: Deployment poller

**Files:**
- Create: `server/deploy/poller.ts`
- Test: `tests/unit/server/deploy/poller.test.ts`

**Interfaces:**
- Consumes: `VercelClient`, `VercelError`.
- Produces: `createPoller(d: { links(): DeployLink[]; client(): Promise<VercelClient | null>; projectName(path): string; notify(kind, title, body): void; emit(path): void }): Poller`; `Poller = { tick(): Promise<number>; info(path): DeploymentsInfo; start(): () => void; reset(): void }`. `tick` returns the next delay in ms. `reset` clears the auth stop and backoff after the token changes.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it, vi } from 'vitest';
import type { Deployment, DeployLink } from '../../../../shared/types.ts';
import { createPoller } from '../../../../server/deploy/poller.ts';
import { VercelError } from '../../../../server/deploy/vercel.ts';

const link: DeployLink = { projectPath: 'C:\\p', vercelProjectId: 'prj', vercelProjectName: 'p', vercelTeamId: null, productionBranch: 'main', supabaseRef: null };
const dep = (id: string, state: Deployment['state'], production = true): Deployment => ({ id, url: 'u', state, production, branch: 'main', sha: 'abcdef1', message: 'm', createdAt: 1, readyAt: null });

function setup(results: (Deployment[] | Error)[]) {
  const deployments = vi.fn(async () => {
    const r = results.shift()!;
    if (r instanceof Error) throw r;
    return r;
  });
  const notify = vi.fn();
  const emit = vi.fn();
  const p = createPoller({ links: () => [link], client: async () => ({ deployments }) as never, projectName: () => 'p', notify, emit });
  return { p, notify, emit, deployments };
}

describe('poller', () => {
  it('stays silent on the first read, then notifies once per finished production deploy', async () => {
    const { p, notify } = setup([[dep('old', 'ERROR')], [dep('a', 'BUILDING')], [dep('a', 'ERROR')], [dep('a', 'ERROR')]]);
    await p.tick();
    expect(notify).not.toHaveBeenCalled();
    await p.tick();
    await p.tick();
    await p.tick();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toBe('error');
  });

  it('notifies info for a ready production deploy and nothing for a preview', async () => {
    const { p, notify } = setup([[], [dep('a', 'READY'), dep('b', 'ERROR', false)]]);
    await p.tick();
    await p.tick();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toBe('info');
  });

  it('polls faster while a deploy runs and emits on change only', async () => {
    const { p, emit } = setup([[dep('a', 'BUILDING')], [dep('a', 'BUILDING')], [dep('a', 'READY')]]);
    expect(await p.tick()).toBe(10_000);
    expect(emit).toHaveBeenCalledTimes(1);
    await p.tick();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(await p.tick()).toBe(60_000);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('keeps the last read and doubles the delay up to 10 minutes on failure', async () => {
    const { p } = setup([[dep('a', 'READY')], new Error('down'), new Error('down'), new Error('down'), new Error('down'), new Error('down'), new Error('down')]);
    await p.tick();
    expect(await p.tick()).toBe(120_000);
    expect(await p.tick()).toBe(240_000);
    await p.tick();
    await p.tick();
    expect(await p.tick()).toBe(600_000);
    expect(p.info('C:\\p')).toMatchObject({ deployments: [{ id: 'a' }], error: 'down' });
  });

  it('stops on an invalid token with one warning, until reset', async () => {
    const { p, notify, deployments } = setup([new VercelError(403, 'no'), [dep('a', 'READY')]]);
    await p.tick();
    await p.tick();
    expect(deployments).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toBe('warn');
    p.reset();
    await p.tick();
    expect(deployments).toHaveBeenCalledTimes(2);
  });

  it('skips work without a token', async () => {
    const p = createPoller({ links: () => [link], client: async () => null, projectName: () => 'p', notify: vi.fn(), emit: vi.fn() });
    expect(await p.tick()).toBe(60_000);
    expect(p.info('C:\\p')).toEqual({ deployments: [], fetchedAt: null, error: null });
  });
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `server/deploy/poller.ts`

```ts
import type { Deployment, DeploymentsInfo, DeployLink, NotificationKind } from '../../shared/types.ts';
import { pathKey } from '../paths.ts';
import { VercelError, type VercelClient } from './vercel.ts';

const IDLE = 60_000;
const ACTIVE = 10_000;
const MAX = 600_000;
const running = (d: Deployment) => d.state === 'QUEUED' || d.state === 'INITIALIZING' || d.state === 'BUILDING';

export type Poller = { tick(): Promise<number>; info(path: string): DeploymentsInfo; start(): () => void; reset(): void };

export function createPoller(d: {
  links(): DeployLink[];
  client(): Promise<VercelClient | null>;
  projectName(path: string): string;
  notify(kind: NotificationKind, title: string, body: string): void;
  emit(path: string): void;
}): Poller {
  const cache = new Map<string, DeploymentsInfo>();
  const finished = new Set<string>();
  let authStopped = false;
  let failures = 0;

  const absorb = (link: DeployLink, list: Deployment[]) => {
    const key = pathKey(link.projectPath);
    const first = !cache.get(key)?.fetchedAt;
    const before = JSON.stringify(cache.get(key)?.deployments ?? null);
    cache.set(key, { deployments: list, fetchedAt: Date.now(), error: null });
    if (JSON.stringify(list) !== before) d.emit(link.projectPath);
    for (const x of list) {
      if (running(x) || finished.has(x.id)) continue;
      finished.add(x.id);
      if (first || !x.production) continue; // the first read after a restart only learns history
      const name = d.projectName(link.projectPath);
      if (x.state === 'ERROR') d.notify('error', `Deploy de ${name} falhou`, x.message ?? x.id);
      else if (x.state === 'READY') d.notify('info', `Deploy de ${name} no ar`, x.message ?? x.url);
    }
  };

  const tick = async (): Promise<number> => {
    if (authStopped) return IDLE;
    const client = await d.client().catch(() => null);
    if (!client) return IDLE;
    let failed = false;
    for (const link of d.links()) {
      if (!link.vercelProjectId) continue;
      try {
        absorb(link, await client.deployments(link.vercelProjectId, link.vercelTeamId));
      } catch (e) {
        if (e instanceof VercelError && (e.status === 401 || e.status === 403)) {
          authStopped = true;
          d.notify('warn', 'Token da Vercel inválido', 'Atualize o token em Configurações, seção Deploy.');
          return IDLE;
        }
        failed = true;
        const key = pathKey(link.projectPath);
        const old = cache.get(key) ?? { deployments: [], fetchedAt: null, error: null };
        cache.set(key, { ...old, error: e instanceof Error ? e.message : String(e) });
      }
    }
    if (failed) {
      failures++;
      return Math.min(IDLE * 2 ** failures, MAX);
    }
    failures = 0;
    const active = [...cache.values()].some((c) => c.deployments.some(running));
    return active ? ACTIVE : IDLE;
  };

  return {
    tick,
    info: (path) => cache.get(pathKey(path)) ?? { deployments: [], fetchedAt: null, error: null },
    reset() {
      authStopped = false;
      failures = 0;
    },
    start() {
      let timer: NodeJS.Timeout;
      let stopped = false;
      const loop = async () => {
        const delay = await tick().catch(() => IDLE);
        if (!stopped) timer = setTimeout(() => void loop(), delay);
      };
      void loop();
      return () => {
        stopped = true;
        clearTimeout(timer);
      };
    },
  };
}
```

If `NotificationKind` lacks `'info'`, use the kinds that exist and adjust the test; check `shared/types.ts`.

- [ ] **Step 4: Run it.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(server): Vercel deployment poller with alerts and backoff`

---

### Task 10: Migrations, deploy routes and wiring

**Files:**
- Create: `server/deploy/migrations.ts`, `server/deploy/routes.ts`
- Modify: `server/services.ts`, `server/routes.ts`, `server/index.ts`
- Test: `tests/unit/server/deploy/migrations.test.ts`, `tests/unit/server/deploy/routes.test.ts`

**Interfaces:**
- Produces:
  - `readMigrations(path, marks): Promise<{ present: boolean; rows: MigrationRow[]; hashes: Map<string,string> }>`
  - `registerDeployRoutes(app, s)`
  - `Services.deploy?: DeployServices`, `DeployServices = { tokens: TokenStore; makeClient(token: string): VercelClient; poller: Poller; error: string | null }`.

- [ ] **Step 1: Write the failing tests**

`migrations.test.ts`

```ts
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readMigrations } from '../../../../server/deploy/migrations.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
let d: string;
beforeEach(() => { d = mkdtempSync(join(tmpdir(), 'dh-mig-')); });
afterEach(() => rmSync(d, { recursive: true, force: true }));

describe('readMigrations', () => {
  it('reports absence', async () => {
    expect((await readMigrations(d, [])).present).toBe(false);
  });

  it('classifies pending, applied, changed and out of order, sorted by name', async () => {
    const m = join(d, 'supabase', 'migrations');
    mkdirSync(m, { recursive: true });
    writeFileSync(join(m, '0003_c.sql'), 'c');
    writeFileSync(join(m, '0001_a.sql'), 'a');
    writeFileSync(join(m, '0002_b.sql'), 'b');
    writeFileSync(join(m, '0004_d.sql'), 'd');
    writeFileSync(join(m, 'notes.txt'), 'x');
    const r = await readMigrations(d, [
      { file: '0001_a.sql', sha256: sha('a'), appliedAt: 't' },
      { file: '0003_c.sql', sha256: 'stale', appliedAt: 't' },
    ]);
    expect(r.rows.map((x) => [x.file, x.state, x.outOfOrder])).toEqual([
      ['0001_a.sql', 'applied', false],
      ['0002_b.sql', 'pending', true],
      ['0003_c.sql', 'changed', false],
      ['0004_d.sql', 'pending', false],
    ]);
    expect(r.rows[0].path).toBe(join(m, '0001_a.sql'));
  });
});
```

`routes.test.ts`: reuse the app setup from `tests/unit/server/git/routes.test.ts`, with `services.deploy = { tokens: createTokenStore({ file: join(r.base,'t.bin'), cipher: fake }), makeClient: () => fakeClient, poller: createPoller(...), error: null }`.

```ts
describe('deploy routes', () => {
  it('never returns the token', async () => {
    expect((await put('/api/deploy/token', { token: 'SECRET' })).statusCode).toBe(200);
    const res = await get('/api/deploy/token');
    expect(res.json()).toEqual({ configured: true, user: 'nico', error: null });
    expect(res.body).not.toContain('SECRET');
    expect((await get('/api/settings')).body).not.toContain('SECRET');
  });

  it('refuses a token the API rejects and stores nothing', async () => {
    fakeClient.user.mockRejectedValueOnce(new VercelError(403, 'no'));
    expect((await put('/api/deploy/token', { token: 'BAD' })).statusCode).toBe(400);
    expect((await get('/api/deploy/token')).json().configured).toBe(false);
  });

  it('suggests the link from the origin url', async () => {
    r.sh('remote', 'set-url', 'origin', 'https://github.com/o/r.git');
    await put('/api/deploy/token', { token: 'T' });
    fakeClient.projects.mockResolvedValue([{ id: 'p', name: 'r', teamId: null, repo: 'o/r', productionBranch: 'main' }]);
    expect((await get(`/api/deploy/projects?path=${q(r.dir)}`)).json().suggested).toBe('p');
  });

  it('stores a link and validates the Supabase ref', async () => {
    const link = { path: r.dir, vercelProjectId: 'p', vercelProjectName: 'r', vercelTeamId: null, productionBranch: 'main', supabaseRef: 'abcdefghijklmnopqrst' };
    expect((await put('/api/deploy/link', link)).statusCode).toBe(200);
    expect((await put('/api/deploy/link', { ...link, supabaseRef: '../x' })).statusCode).toBe(400);
    expect((await get(`/api/deploy/link?path=${q(r.dir)}`)).json().supabaseRef).toBe('abcdefghijklmnopqrst');
  });

  it('marks one or all migrations and unmarks', async () => {
    r.write('supabase/migrations/0001.sql', 'a');
    r.write('supabase/migrations/0002.sql', 'b');
    expect((await put('/api/deploy/migrations/mark', { path: r.dir, file: '0001.sql' })).statusCode).toBe(204);
    let rows = (await get(`/api/deploy/migrations?path=${q(r.dir)}`)).json().rows;
    expect(rows.map((x: { state: string }) => x.state)).toEqual(['applied', 'pending']);
    await put('/api/deploy/migrations/mark', { path: r.dir });
    rows = (await get(`/api/deploy/migrations?path=${q(r.dir)}`)).json().rows;
    expect(rows.every((x: { state: string }) => x.state === 'applied')).toBe(true);
    await app.inject({ method: 'DELETE', url: '/api/deploy/migrations/mark', headers, payload: { path: r.dir, file: '0001.sql' } });
    rows = (await get(`/api/deploy/migrations?path=${q(r.dir)}`)).json().rows;
    expect(rows[0].state).toBe('pending');
  });

  it('refuses to mark an unknown file', async () => {
    r.write('supabase/migrations/0001.sql', 'a');
    expect((await put('/api/deploy/migrations/mark', { path: r.dir, file: '../../x.sql' })).statusCode).toBe(404);
  });

  it('answers 503 when the deploy module failed', async () => {
    services.deploy = { error: 'DPAPI indisponível' } as never;
    expect((await get('/api/deploy/token')).statusCode).toBe(503);
  });

  it('answers 404 for a project outside the registry', async () => {
    expect((await get(`/api/deploy/migrations?path=${q('C:\\Windows')}`)).statusCode).toBe(404);
  });
});
```

Define `put`, `get`, `q`, `headers`, `fake`, and `fakeClient = { user: vi.fn(async () => 'nico'), projects: vi.fn(async () => []), deployments: vi.fn(async () => []), log: vi.fn(async () => 'log') }` in the test file.

- [ ] **Step 2: Run them.** Expected: FAIL, modules not found.

- [ ] **Step 3: Implement** `server/deploy/migrations.ts`

```ts
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MigrationRow } from '../../shared/types.ts';

type Mark = { file: string; sha256: string; appliedAt: string };

export async function readMigrations(path: string, marks: Mark[]) {
  const dir = join(path, 'supabase', 'migrations');
  const hashes = new Map<string, string>();
  if (!existsSync(dir)) return { present: false, rows: [] as MigrationRow[], hashes };
  const names = (await readdir(dir)).filter((n) => n.toLowerCase().endsWith('.sql')).sort();
  const byFile = new Map(marks.map((m) => [m.file, m]));
  const rows: MigrationRow[] = [];
  for (const file of names) {
    const hash = createHash('sha256').update(await readFile(join(dir, file))).digest('hex');
    hashes.set(file, hash);
    const m = byFile.get(file);
    rows.push({ file, path: join(dir, file), state: !m ? 'pending' : m.sha256 === hash ? 'applied' : 'changed', outOfOrder: false, appliedAt: m?.appliedAt ?? null });
  }
  let lastMarked = -1;
  rows.forEach((r, i) => { if (r.state !== 'pending') lastMarked = i; });
  rows.forEach((r, i) => { r.outOfOrder = r.state === 'pending' && i < lastMarked; });
  return { present: true, rows, hashes };
}
```

`server/deploy/routes.ts`

```ts
import { execFile } from 'node:child_process';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { DeployLink, Project, TokenInfo, VercelProject } from '../../shared/types.ts';
import * as repo from '../repo.ts';
import type { Services } from '../services.ts';
import { readMigrations } from './migrations.ts';
import { redact } from './secrets.ts';
import { repoFromOrigin, VercelError } from './vercel.ts';

const strict = { not: {} } as const;
const pathSchema = { type: 'string', minLength: 1, maxLength: 260 } as const;
const nullable = (max: number, pattern?: string) => ({ type: ['string', 'null'], maxLength: max, ...(pattern ? { pattern } : {}) });

const originOf = (path: string): Promise<string> =>
  new Promise((resolve) => execFile('git', ['remote', 'get-url', 'origin'], { cwd: path, windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? '' : out)));

export function registerDeployRoutes(app: FastifyInstance, s: Services): void {
  const db = app.devhub.db!;
  const project = (path: string | undefined): Project | null => {
    const p = path ? s.projects.get(path) : undefined;
    return p && !p.missing ? p : null;
  };
  const clientOr = async () => {
    const token = await s.deploy!.tokens.get();
    return token ? s.deploy!.makeClient(token) : null;
  };
  const unavailable = (reply: FastifyReply) => reply.code(503).send({ error: 'deploy_unavailable', message: s.deploy?.error ?? 'Deploy indisponível' });
  const ready = () => !!s.deploy && !s.deploy.error;

  app.addHook('preHandler', async (req, reply) => {
    if (req.url.startsWith('/api/deploy/') && !ready()) return unavailable(reply);
  });

  app.get('/api/deploy/token', async (): Promise<TokenInfo> => {
    const client = await clientOr().catch(() => null);
    if (!client) return { configured: s.deploy!.tokens.configured(), user: null, error: null };
    try {
      return { configured: true, user: await client.user(), error: null };
    } catch (e) {
      return { configured: true, user: null, error: e instanceof Error ? e.message : String(e) };
    }
  });

  app.put<{ Body: { token: string } }>('/api/deploy/token', { schema: { body: { type: 'object', required: ['token'], additionalProperties: strict, properties: { token: { type: 'string', minLength: 8, maxLength: 200 } } } } }, async (req, reply) => {
    let user: string;
    try {
      user = await s.deploy!.makeClient(req.body.token).user();
    } catch (e) {
      const message = redact(e instanceof Error ? e.message : String(e), req.body.token);
      return reply.code(e instanceof VercelError ? 400 : 502).send({ error: 'token_rejected', message });
    }
    await s.deploy!.tokens.set(req.body.token);
    s.deploy!.poller.reset();
    return { configured: true, user, error: null } satisfies TokenInfo;
  });

  app.delete('/api/deploy/token', async (_req, reply) => {
    await s.deploy!.tokens.clear();
    return reply.code(204).send();
  });

  app.get<{ Querystring: { path?: string } }>('/api/deploy/projects', async (req, reply) => {
    const client = await clientOr();
    if (!client) return reply.code(409).send({ error: 'no_token', message: 'Configure o token da Vercel.' });
    const projects: VercelProject[] = await client.projects();
    const p = project(req.query.path);
    const repoName = p ? repoFromOrigin(await originOf(p.path)) : null;
    const suggested = repoName ? projects.find((x) => x.repo?.toLowerCase() === repoName)?.id ?? null : null;
    return { projects, suggested };
  });

  app.get<{ Querystring: { path: string } }>('/api/deploy/link', async (req, reply) => {
    const p = project(req.query.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    return repo.getDeployLink(db, p.path) ?? { projectPath: p.path, vercelProjectId: null, vercelProjectName: null, vercelTeamId: null, productionBranch: null, supabaseRef: null };
  });

  app.put<{ Body: Omit<DeployLink, 'projectPath'> & { path: string } }>('/api/deploy/link', {
    schema: { body: { type: 'object', required: ['path', 'vercelProjectId', 'vercelProjectName', 'vercelTeamId', 'productionBranch', 'supabaseRef'], additionalProperties: strict, properties: {
      path: pathSchema, vercelProjectId: nullable(100), vercelProjectName: nullable(200), vercelTeamId: nullable(100), productionBranch: nullable(200), supabaseRef: nullable(40, '^[a-z0-9]{10,40}$'),
    } } },
  }, async (req, reply) => {
    const p = project(req.body.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    const { path: _path, ...rest } = req.body;
    repo.upsertDeployLink(db, { projectPath: p.path, ...rest });
    void s.deploy!.poller.tick();
    return repo.getDeployLink(db, p.path);
  });

  app.get<{ Querystring: { path: string } }>('/api/deploy/deployments', async (req, reply) => {
    const p = project(req.query.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    return s.deploy!.poller.info(p.path);
  });

  app.get<{ Params: { id: string }; Querystring: { path: string } }>('/api/deploy/deployments/:id/log', async (req, reply) => {
    const p = project(req.query.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    const client = await clientOr();
    if (!client) return reply.code(409).send({ error: 'no_token', message: 'Configure o token da Vercel.' });
    return { log: await client.log(req.params.id, repo.getDeployLink(db, p.path)?.vercelTeamId ?? null) };
  });

  app.get<{ Querystring: { path: string } }>('/api/deploy/migrations', async (req, reply) => {
    const p = project(req.query.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    const { present, rows } = await readMigrations(p.path, repo.listMigrationMarks(db, p.path));
    return { present, rows, supabaseRef: repo.getDeployLink(db, p.path)?.supabaseRef ?? null };
  });

  const markBody = { type: 'object', required: ['path'], additionalProperties: strict, properties: { path: pathSchema, file: { type: 'string', minLength: 1, maxLength: 260 } } } as const;

  app.put<{ Body: { path: string; file?: string } }>('/api/deploy/migrations/mark', { schema: { body: markBody } }, async (req, reply) => {
    const p = project(req.body.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    const { hashes } = await readMigrations(p.path, []);
    const files = req.body.file === undefined ? [...hashes.keys()] : [req.body.file];
    if (files.some((f) => !hashes.has(f))) return reply.code(404).send({ error: 'not_found' });
    const at = new Date().toISOString();
    for (const f of files) repo.setMigrationMark(db, p.path, f, hashes.get(f)!, at);
    return reply.code(204).send();
  });

  app.delete<{ Body: { path: string; file: string } }>('/api/deploy/migrations/mark', { schema: { body: { ...markBody, required: ['path', 'file'] } } }, async (req, reply) => {
    const p = project(req.body.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    repo.deleteMigrationMark(db, p.path, req.body.file);
    return reply.code(204).send();
  });
}
```

The spec's API table lacks `GET /api/deploy/link`; add it to section 10 as item 7. A `VercelError` thrown in a route falls to Fastify's error handler: add `app.setErrorHandler` only if none exists, otherwise map it inside `/projects` and `/log` with try/catch returning 502 and the message.

In `server/services.ts`:

```ts
export type DeployServices = { tokens: TokenStore; makeClient(token: string): VercelClient; poller: Poller; error: string | null };
// Services: deploy?: DeployServices;
```

In `server/routes.ts`: always call `registerDeployRoutes(app, services)` so the hook can answer 503.

In `server/index.ts`, inside `if (db)`, wrapped in try/catch so a failure leaves `deploy = { error } as DeployServices`:

```ts
const tokens = createTokenStore({ file: join(dataDir, 'vercel-token.bin') });
const makeClient = (token: string) => createVercel({ token });
const poller = createPoller({
  links: () => repo.listDeployLinks(store),
  client: async () => {
    const t = await tokens.get();
    return t ? makeClient(t) : null;
  },
  projectName: (p) => registry?.get(p)?.name ?? basename(p),
  notify: (kind, title, body) => bus.emit({ type: 'notification', data: repo.createNotification(store, { kind, title, body }) }),
  emit: (path) => bus.emit({ type: 'deploy:updated', data: { path } }),
});
stops.push(poller.start());
```

Check that `data/` is in `.gitignore` (`git check-ignore data/vercel-token.bin`).

- [ ] **Step 4: Run them, then `npm test` and `npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(server): migrations reader, deploy routes and wiring`
