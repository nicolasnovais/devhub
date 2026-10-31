# E2 · Part 2 — Terminal (server)

Read `00-index.md` first. It holds the global constraints.

---

### Task 7: Shells and session manager

**Files:**
- Create: `server/pty/shells.ts`
- Create: `server/pty/sessions.ts`
- Create: `server/pty/node-pty.ts`
- Test: `tests/unit/server/pty/shells.test.ts`, `tests/unit/server/pty/sessions.test.ts`

**Interfaces:**
- Consumes: `ShellId`, `ShellOption`, `PtySessionInfo` (Task 1), `Bus`.
- Produces:
  - `ShellSpec = { id: ShellId; label: string; file: string; args: string[] }`
  - `detectShells(env?, exists?): ShellSpec[]` — order `pwsh`, `powershell`, `gitbash`, only existing executables
  - `pickShell(available, requested?: ShellId, preferred: ShellId | null): ShellSpec | null`
  - `shellOptions(a: ShellSpec[]): ShellOption[]`
  - `scriptLine(shell: ShellId, script: string): string` — `npm run <s>; exit $LASTEXITCODE\r` or `npm run <s>; exit $?\r`
  - `PtyProcess`, `SpawnPty`, `Sink = { data(d: string): void; exit(code: number): void }`
  - `createScrollback(max?: number): { push(d: string): void; text(): string }`
  - `shellEnv(env?): Record<string, string>`
  - `PtyManager` with `create(o)`, `list()`, `get(id)`, `pid(id)`, `attach(id, sink)`, `write(id, d)`, `resize(id, cols, rows)`, `setChildren(id, has)`, `kill(id)`, `shutdown()`
  - `createPtyManager(d: { spawn: SpawnPty; bus: Bus; killTree?: (pid: number) => Promise<void>; onExit?: (s: PtySessionInfo) => void; max?: number; bufferChars?: number; now?: () => number }): PtyManager`
  - `MAX_SESSIONS = 16`, `BUFFER_CHARS = 512 * 1024`
  - `loadNodePty(): Promise<SpawnPty>`

- [ ] **Step 1: Write the failing shell tests**

Create `tests/unit/server/pty/shells.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { detectShells, pickShell, scriptLine, shellOptions } from '../../../../server/pty/shells.ts';

const env = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' };

describe('detectShells', () => {
  it('keeps only the executables that exist, in a fixed order', () => {
    const all = detectShells(env, () => true);
    expect(all.map((s) => s.id)).toEqual(['pwsh', 'powershell', 'gitbash']);
    expect(all[1].file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(all[2]).toMatchObject({ file: 'C:\\Program Files\\Git\\bin\\bash.exe', args: ['--login', '-i'] });
    expect(detectShells(env, (p) => !p.includes('pwsh')).map((s) => s.id)).toEqual(['powershell', 'gitbash']);
  });
});

describe('pickShell', () => {
  const a = detectShells(env, (p) => !p.includes('pwsh'));
  it('honours the request, then the preference, then the first one', () => {
    expect(pickShell(a, 'gitbash', null)?.id).toBe('gitbash');
    expect(pickShell(a, 'pwsh', null)).toBeNull();
    expect(pickShell(a, undefined, 'gitbash')?.id).toBe('gitbash');
    expect(pickShell(a, undefined, 'pwsh')?.id).toBe('powershell');
    expect(pickShell([], undefined, null)).toBeNull();
    expect(shellOptions(a)).toEqual([{ id: 'powershell', label: 'Windows PowerShell' }, { id: 'gitbash', label: 'Git Bash' }]);
  });
});

describe('scriptLine', () => {
  it('ends the session with the script exit code', () => {
    expect(scriptLine('powershell', 'dev')).toBe('npm run dev; exit $LASTEXITCODE\r');
    expect(scriptLine('gitbash', 'test:e2e')).toBe('npm run test:e2e; exit $?\r');
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `server/pty/shells.ts`**

Run: `npx vitest run tests/unit/server/pty/shells.test.ts` — Expected: FAIL (module not found).

```ts
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ShellId, ShellOption } from '../../shared/types.ts';

export type ShellSpec = { id: ShellId; label: string; file: string; args: string[] };

export function detectShells(env: Record<string, string | undefined> = process.env, exists: (p: string) => boolean = existsSync): ShellSpec[] {
  const sysRoot = env.SystemRoot ?? 'C:\\Windows';
  const pf = env.ProgramFiles ?? 'C:\\Program Files';
  const all: ShellSpec[] = [
    { id: 'pwsh', label: 'PowerShell 7', file: join(pf, 'PowerShell', '7', 'pwsh.exe'), args: ['-NoLogo'] },
    { id: 'powershell', label: 'Windows PowerShell', file: join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), args: ['-NoLogo'] },
    { id: 'gitbash', label: 'Git Bash', file: join(pf, 'Git', 'bin', 'bash.exe'), args: ['--login', '-i'] },
  ];
  return all.filter((s) => exists(s.file));
}

export function pickShell(available: ShellSpec[], requested: ShellId | undefined, preferred: ShellId | null): ShellSpec | null {
  if (requested) return available.find((s) => s.id === requested) ?? null;
  return available.find((s) => s.id === preferred) ?? available[0] ?? null;
}

export const shellOptions = (available: ShellSpec[]): ShellOption[] => available.map(({ id, label }) => ({ id, label }));

/** The line a script button types into a fresh shell. The session ends with the script's exit code. */
export const scriptLine = (shell: ShellId, script: string): string =>
  shell === 'gitbash' ? `npm run ${script}; exit $?\r` : `npm run ${script}; exit $LASTEXITCODE\r`;
```

Run the test again — Expected: PASS.

- [ ] **Step 3: Write the failing session tests**

Create `tests/unit/server/pty/sessions.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import type { PtySessionInfo, WsEvent } from '../../../../shared/types.ts';
import { createBus } from '../../../../server/bus.ts';
import { createPtyManager, createScrollback, shellEnv, type PtyProcess, type SpawnPty } from '../../../../server/pty/sessions.ts';
import type { ShellSpec } from '../../../../server/pty/shells.ts';

const PS: ShellSpec = { id: 'powershell', label: 'Windows PowerShell', file: 'powershell.exe', args: ['-NoLogo'] };

type Fake = PtyProcess & { emit(d: string): void; exit(code: number): void; written: string[]; size: [number, number] };
function fakeSpawn() {
  const procs: Fake[] = [];
  const spawn: SpawnPty = vi.fn((_file, _args, o) => {
    let onData: (d: string) => void = () => {};
    let onExit: (e: { exitCode: number }) => void = () => {};
    const p: Fake = {
      pid: 1000 + procs.length,
      written: [],
      size: [o.cols, o.rows],
      onData: (fn) => { onData = fn; },
      onExit: (fn) => { onExit = fn; },
      write: (d) => { p.written.push(d); },
      resize: (c, r) => { p.size = [c, r]; },
      kill: vi.fn(),
      emit: (d) => onData(d),
      exit: (code) => onExit({ exitCode: code }),
    };
    procs.push(p);
    return p;
  });
  return { spawn, procs };
}

function setup(o: { max?: number; bufferChars?: number; onExit?: (s: PtySessionInfo) => void } = {}) {
  const bus = createBus();
  const lists: PtySessionInfo[][] = [];
  bus.on((e: WsEvent) => { if (e.type === 'pty:list') lists.push(e.data); });
  const { spawn, procs } = fakeSpawn();
  const killTree = vi.fn(async () => {});
  const m = createPtyManager({ spawn, bus, killTree, now: () => 42, ...o });
  return { m, procs, lists, killTree, spawn };
}

describe('createScrollback', () => {
  it('keeps the newest characters only', () => {
    const s = createScrollback(10);
    s.push('abcdef');
    s.push('ghijkl');
    expect(s.text()).toBe('cdefghijkl');
    s.push('0123456789XYZ');
    expect(s.text()).toBe('3456789XYZ');
  });
});

describe('shellEnv', () => {
  it('drops the DEVHUB token and sets the terminal type', () => {
    const env = shellEnv({ PATH: 'x', DEVHUB_TOKEN: 'secret', EMPTY: undefined });
    expect(env).toEqual({ PATH: 'x', TERM: 'xterm-256color', COLORTERM: 'truecolor' });
  });
});

describe('createPtyManager', () => {
  it('creates a session, announces it and types the script line', () => {
    const { m, procs, lists, spawn } = setup();
    const s = m.create({ cwd: 'C:\\P', shell: PS, projectPath: 'C:\\P', script: 'dev' });
    expect(s).toMatchObject({ cwd: 'C:\\P', shell: 'powershell', title: 'dev', script: 'dev', state: 'running', exitCode: null, hasChildren: false, clients: 0, createdAt: 42 });
    expect(vi.mocked(spawn).mock.calls[0][2]).toMatchObject({ cwd: 'C:\\P', cols: 100, rows: 30 });
    expect(vi.mocked(spawn).mock.calls[0][2].env.DEVHUB_TOKEN).toBeUndefined();
    expect(procs[0].written).toEqual(['npm run dev; exit $LASTEXITCODE\r']);
    expect(lists.at(-1)!.map((x) => x.id)).toEqual([s !== 'limit' && s.id]);
    const plain = m.create({ cwd: 'C:\\P', shell: PS, projectPath: null, script: null });
    expect(plain !== 'limit' && plain.title).toBe('Windows PowerShell');
  });

  it('enforces the session limit', () => {
    const { m } = setup({ max: 2 });
    m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null });
    m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null });
    expect(m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null })).toBe('limit');
  });

  it('replays the scrollback to new clients and streams to all of them', () => {
    const { m, procs, lists } = setup();
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null }) as PtySessionInfo;
    procs[0].emit('hello ');
    const a = { data: vi.fn(), exit: vi.fn() };
    const b = { data: vi.fn(), exit: vi.fn() };
    const att = m.attach(s.id, a)!;
    expect(att.replay).toBe('hello ');
    expect(att.exited).toBeNull();
    m.attach(s.id, b);
    expect(lists.at(-1)![0].clients).toBe(2);
    procs[0].emit('world');
    expect(a.data).toHaveBeenCalledWith('world');
    expect(b.data).toHaveBeenCalledWith('world');
    att.detach();
    att.detach();
    expect(m.get(s.id)!.clients).toBe(1);
    expect(m.attach('nope', a)).toBeNull();
  });

  it('writes and clamps resizes while running', () => {
    const { m, procs } = setup();
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null }) as PtySessionInfo;
    m.write(s.id, 'ls\r');
    m.resize(s.id, 9999, 0);
    expect(procs[0].written).toEqual(['ls\r']);
    expect(procs[0].size).toEqual([500, 1]);
  });

  it('marks exited sessions, tells clients and calls onExit', () => {
    const onExit = vi.fn();
    const { m, procs } = setup({ onExit });
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: 'C:\\P', script: 'build' }) as PtySessionInfo;
    const sink = { data: vi.fn(), exit: vi.fn() };
    m.attach(s.id, sink);
    m.setChildren(s.id, true);
    procs[0].exit(1);
    expect(sink.exit).toHaveBeenCalledWith(1);
    expect(m.get(s.id)).toMatchObject({ state: 'exited', exitCode: 1, hasChildren: false });
    expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ id: s.id, exitCode: 1, script: 'build' }));
    m.write(s.id, 'x');
    expect(procs[0].written).toEqual(['npm run build; exit $LASTEXITCODE\r']);
    expect(m.attach(s.id, sink)!.exited).toBe(1);
  });

  it('announces child-process changes only when they change', () => {
    const { m, lists } = setup();
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null }) as PtySessionInfo;
    const before = lists.length;
    m.setChildren(s.id, true);
    m.setChildren(s.id, true);
    expect(lists.length).toBe(before + 1);
    expect(m.pid(s.id)).toBe(1000);
  });

  it('kills the process tree, forgets the session and skips onExit', async () => {
    const onExit = vi.fn();
    const { m, procs, killTree } = setup({ onExit });
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null }) as PtySessionInfo;
    expect(await m.kill(s.id)).toBe(true);
    expect(killTree).toHaveBeenCalledWith(1000);
    expect(procs[0].kill).toHaveBeenCalled();
    procs[0].exit(1);
    expect(onExit).not.toHaveBeenCalled();
    expect(m.list()).toEqual([]);
    expect(await m.kill(s.id)).toBe(false);
  });

  it('shuts everything down', async () => {
    const { m, killTree } = setup();
    m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null });
    m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null });
    await m.shutdown();
    expect(killTree).toHaveBeenCalledTimes(2);
    expect(m.list()).toEqual([]);
  });
});
```

- [ ] **Step 4: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/pty/sessions.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 5: Implement `server/pty/sessions.ts`**

```ts
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { PtySessionInfo } from '../../shared/types.ts';
import type { Bus } from '../bus.ts';
import { scriptLine, type ShellSpec } from './shells.ts';

export type PtyProcess = {
  pid: number;
  onData(fn: (d: string) => void): unknown;
  onExit(fn: (e: { exitCode: number }) => void): unknown;
  write(d: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
};
export type SpawnPty = (file: string, args: string[], o: { cwd: string; cols: number; rows: number; env: Record<string, string> }) => PtyProcess;
export type Sink = { data(d: string): void; exit(code: number): void };
export type CreateOpts = { cwd: string; shell: ShellSpec; projectPath: string | null; script: string | null };
export type Attachment = { replay: string; exited: number | null; detach(): void };

export const MAX_SESSIONS = 16;
export const BUFFER_CHARS = 512 * 1024;

export function createScrollback(max = BUFFER_CHARS) {
  const chunks: string[] = [];
  let size = 0;
  return {
    push(d: string) {
      chunks.push(d);
      size += d.length;
      while (size > max && chunks.length > 1) size -= chunks.shift()!.length;
      if (size > max) {
        chunks[0] = chunks[0].slice(size - max);
        size = max;
      }
    },
    text: () => chunks.join(''),
  };
}

export function shellEnv(env: Record<string, string | undefined> = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string' && k !== 'DEVHUB_TOKEN') out[k] = v;
  out.TERM = 'xterm-256color';
  out.COLORTERM = 'truecolor';
  return out;
}

export const taskkillTree = (pid: number): Promise<void> =>
  new Promise((resolve) => execFile('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true }, () => resolve()));

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(Number.isFinite(n) ? n : lo)));

export type PtyManager = {
  create(o: CreateOpts): PtySessionInfo | 'limit';
  list(): PtySessionInfo[];
  get(id: string): PtySessionInfo | undefined;
  pid(id: string): number | undefined;
  attach(id: string, sink: Sink): Attachment | null;
  write(id: string, d: string): void;
  resize(id: string, cols: number, rows: number): void;
  setChildren(id: string, has: boolean): void;
  kill(id: string): Promise<boolean>;
  shutdown(): Promise<void>;
};

type Session = { info: PtySessionInfo; proc: PtyProcess; scroll: ReturnType<typeof createScrollback>; sinks: Set<Sink> };

export function createPtyManager(d: {
  spawn: SpawnPty;
  bus: Bus;
  killTree?: (pid: number) => Promise<void>;
  onExit?: (s: PtySessionInfo) => void;
  max?: number;
  bufferChars?: number;
  now?: () => number;
}): PtyManager {
  const sessions = new Map<string, Session>();
  const killTree = d.killTree ?? taskkillTree;
  const max = d.max ?? MAX_SESSIONS;
  const now = d.now ?? Date.now;
  const list = () => [...sessions.values()].map((s) => ({ ...s.info }));
  const announce = () => d.bus.emit({ type: 'pty:list', data: list() });

  return {
    create(o) {
      if (sessions.size >= max) return 'limit';
      const id = randomUUID();
      const proc = d.spawn(o.shell.file, o.shell.args, { cwd: o.cwd, cols: 100, rows: 30, env: shellEnv() });
      const info: PtySessionInfo = {
        id, projectPath: o.projectPath, cwd: o.cwd, shell: o.shell.id, title: o.script ?? o.shell.label, script: o.script,
        state: 'running', exitCode: null, hasChildren: false, clients: 0, createdAt: now(),
      };
      const s: Session = { info, proc, scroll: createScrollback(d.bufferChars), sinks: new Set() };
      sessions.set(id, s);
      proc.onData((data) => {
        s.scroll.push(data);
        for (const sink of s.sinks) sink.data(data);
      });
      proc.onExit(({ exitCode }) => {
        if (sessions.get(id) !== s) return; // killed on purpose
        info.state = 'exited';
        info.exitCode = exitCode;
        info.hasChildren = false;
        for (const sink of s.sinks) sink.exit(exitCode);
        announce();
        d.onExit?.({ ...info });
      });
      if (o.script) proc.write(scriptLine(o.shell.id, o.script));
      announce();
      return { ...info };
    },
    list,
    get: (id) => {
      const s = sessions.get(id);
      return s ? { ...s.info } : undefined;
    },
    pid: (id) => sessions.get(id)?.proc.pid,
    attach(id, sink) {
      const s = sessions.get(id);
      if (!s) return null;
      s.sinks.add(sink);
      s.info.clients++;
      announce();
      return {
        replay: s.scroll.text(),
        exited: s.info.state === 'exited' ? s.info.exitCode : null,
        detach() {
          if (!s.sinks.delete(sink)) return;
          s.info.clients--;
          if (sessions.get(id) === s) announce();
        },
      };
    },
    write(id, data) {
      const s = sessions.get(id);
      if (s?.info.state === 'running') s.proc.write(data);
    },
    resize(id, cols, rows) {
      const s = sessions.get(id);
      if (s?.info.state === 'running') s.proc.resize(clamp(cols, 1, 500), clamp(rows, 1, 200));
    },
    setChildren(id, has) {
      const s = sessions.get(id);
      if (!s || s.info.state !== 'running' || s.info.hasChildren === has) return;
      s.info.hasChildren = has;
      announce();
    },
    async kill(id) {
      const s = sessions.get(id);
      if (!s) return false;
      sessions.delete(id);
      if (s.info.state === 'running') await killTree(s.proc.pid).catch(() => {});
      try {
        s.proc.kill();
      } catch {
        // already gone
      }
      announce();
      return true;
    },
    async shutdown() {
      await Promise.all([...sessions.keys()].map((id) => this.kill(id)));
    },
  };
}
```

`shutdown` uses `this`; call it as `manager.shutdown()` (never detached).

- [ ] **Step 6: Implement the real adapter `server/pty/node-pty.ts`**

```ts
import type { SpawnPty } from './sessions.ts';

/** Loads @lydell/node-pty. Throws when the native binary cannot load; index.ts then runs without a terminal. */
export async function loadNodePty(): Promise<SpawnPty> {
  const { default: pty } = await import('@lydell/node-pty');
  return (file, args, o) => pty.spawn(file, args, { name: 'xterm-256color', cwd: o.cwd, cols: o.cols, rows: o.rows, env: o.env, useConpty: true });
}
```

If the typecheck rejects the default import, use `const pty = await import('@lydell/node-pty');` and `pty.spawn(...)` instead; both shapes work at runtime (verified in the spike with the default import).

- [ ] **Step 7: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add server/pty tests/unit/server/pty
git commit -m "feat(pty): shell detection and session manager with scrollback, limits and exit tracking"
```

---

### Task 8: Terminal routes and `/ws/pty`

**Files:**
- Create: `server/pty/protocol.ts`
- Create: `server/pty/routes.ts`
- Modify: `server/services.ts` (add `pty?`)
- Modify: `server/app.ts` (WebSocket auth and origin for `/ws/*`)
- Modify: `server/ws.ts` (`maxPayload`)
- Modify: `server/routes.ts` (register the terminal routes)
- Test: `tests/unit/server/pty/protocol.test.ts`, `tests/unit/server/pty/routes.test.ts`, `tests/unit/server/pty/real.test.ts`

**Interfaces:**
- Consumes: `PtyManager`, `MAX_SESSIONS`, `ShellSpec`, `pickShell`, `shellOptions`, `loadNodePty` (Task 7); `resolveAllowed` (Task 2); `Services` (Task 6).
- Produces:
  - `parseClientMsg(v: unknown): PtyClientMsg | null`
  - `PtyServices = { manager: PtyManager | null; error: string | null; shells: ShellSpec[] }` and `Services.pty?: PtyServices`
  - `SCRIPT_RE = /^[\w:.-]+$/`
  - Routes: `GET /api/pty/shells`, `GET /api/pty`, `POST /api/pty` (`{ cwd?, shell?, projectPath?, script? }` → 201 `PtySessionInfo`), `DELETE /api/pty/:id`, `WS /ws/pty/:id`
  - Error bodies: 503 `pty_unavailable`, 400 `unknown_project` / `unknown_script` / `cwd_not_allowed` / `shell_unavailable`, 429 `too_many_sessions`, 404 `not_found`
  - WebSocket close code `4404` for an unknown session

- [ ] **Step 1: Write the failing protocol test**

Create `tests/unit/server/pty/protocol.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { parseClientMsg } from '../../../../server/pty/protocol.ts';

describe('parseClientMsg', () => {
  it('accepts input and resize messages only', () => {
    expect(parseClientMsg({ t: 'in', d: 'ls\r' })).toEqual({ t: 'in', d: 'ls\r' });
    expect(parseClientMsg({ t: 'resize', cols: 120, rows: 40 })).toEqual({ t: 'resize', cols: 120, rows: 40 });
    expect(parseClientMsg({ t: 'in', d: 5 })).toBeNull();
    expect(parseClientMsg({ t: 'resize', cols: '1', rows: 2 })).toBeNull();
    expect(parseClientMsg({ t: 'exec', d: 'x' })).toBeNull();
    expect(parseClientMsg(null)).toBeNull();
    expect(parseClientMsg('in')).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `server/pty/protocol.ts`**

Run: `npx vitest run tests/unit/server/pty/protocol.test.ts` — Expected: FAIL.

```ts
import type { PtyClientMsg } from '../../shared/types.ts';

export function parseClientMsg(v: unknown): PtyClientMsg | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Record<string, unknown>;
  if (m.t === 'in' && typeof m.d === 'string') return { t: 'in', d: m.d };
  if (m.t === 'resize' && typeof m.cols === 'number' && typeof m.rows === 'number') return { t: 'resize', cols: m.cols, rows: m.rows };
  return null;
}
```

Run again — Expected: PASS.

- [ ] **Step 3: Add `pty` to `Services`**

In `server/services.ts`:

```ts
import type { PtyManager } from './pty/sessions.ts';
import type { ShellSpec } from './pty/shells.ts';

export type PtyServices = {
  /** Null when node-pty failed to load; routes answer 503 with `error`. */
  manager: PtyManager | null;
  error: string | null;
  shells: ShellSpec[];
};
// in Services:
  pty?: PtyServices;
```

- [ ] **Step 4: Write the failing route tests**

Create `tests/unit/server/pty/routes.test.ts`:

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
import { createPtyManager, type PtyManager, type PtyProcess } from '../../../../server/pty/sessions.ts';
import type { ShellSpec } from '../../../../server/pty/shells.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';

const TOKEN = 't'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const base = mkdtempSync(join(tmpdir(), 'dh-pty-'));
const root = join(base, 'root');
mkdirSync(join(root, 'alpha', 'src'), { recursive: true });
writeFileSync(join(root, 'alpha', 'package.json'), '{"scripts":{"dev":"vite","build":"vite build"}}');
afterAll(() => rmSync(base, { recursive: true, force: true }));

const SHELLS: ShellSpec[] = [
  { id: 'powershell', label: 'Windows PowerShell', file: 'powershell.exe', args: [] },
  { id: 'gitbash', label: 'Git Bash', file: 'bash.exe', args: [] },
];

let app: FastifyInstance;
let db: Db;
let manager: PtyManager;
let procs: (PtyProcess & { emit(d: string): void; exit(c: number): void; written: string[] })[];
async function make(o: { manager?: PtyManager | null; error?: string | null; max?: number } = {}) {
  db = openDb(':memory:');
  const bus = createBus();
  procs = [];
  manager = createPtyManager({
    bus, max: o.max, killTree: async () => {},
    spawn: () => {
      let onData = (_d: string) => {};
      let onExit = (_e: { exitCode: number }) => {};
      const p = { pid: 1, written: [] as string[], onData: (f: typeof onData) => { onData = f; }, onExit: (f: typeof onExit) => { onExit = f; }, write: (d: string) => { p.written.push(d); }, resize: () => {}, kill: () => {}, emit: (d: string) => onData(d), exit: (c: number) => onExit({ exitCode: c }) };
      procs.push(p);
      return p;
    },
  });
  const projects = createProjectRegistry({
    bus, getRoots: () => [root], getPrefs: () => [], getLinks: () => ({}), watch: () => ({ close() {} }), emitDelayMs: 0,
    git: { read: vi.fn(), invalidate: vi.fn(), cached: () => undefined },
  });
  await projects.refresh();
  const services: Services = {
    projects, settings: () => repo.getSettings(db), openExternal: async () => 'ok', onSettings: () => {},
    pty: { manager: o.manager === undefined ? manager : o.manager, error: o.error ?? null, shells: SHELLS },
  };
  app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '.', checkAutostart: async () => false, services });
  await app.ready();
}
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) => app.inject({ method, url, headers, payload: payload as object });
const alpha = () => join(root, 'alpha');

describe('/api/pty', () => {
  beforeEach(() => make());

  it('lists shells and sessions', async () => {
    expect((await call('GET', '/api/pty/shells')).json()).toEqual([{ id: 'powershell', label: 'Windows PowerShell' }, { id: 'gitbash', label: 'Git Bash' }]);
    expect((await call('GET', '/api/pty')).json()).toEqual([]);
  });

  it('creates sessions inside allowed folders only', async () => {
    const r = await call('POST', '/api/pty', { cwd: join(alpha(), 'src') });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ shell: 'powershell', projectPath: null });
    expect((await call('POST', '/api/pty', { cwd: base })).json().error).toBe('cwd_not_allowed');
    expect((await call('POST', '/api/pty', { cwd: join(root, '..') })).statusCode).toBe(400);
    expect((await call('POST', '/api/pty', {})).json().cwd.toLowerCase()).toBe(root.toLowerCase());
  });

  it('runs package scripts of registered projects only', async () => {
    const r = await call('POST', '/api/pty', { projectPath: alpha(), script: 'dev', shell: 'gitbash' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ script: 'dev', title: 'dev', shell: 'gitbash' });
    expect(procs.at(-1)!.written).toEqual(['npm run dev; exit $?\r']);
    expect((await call('POST', '/api/pty', { projectPath: alpha(), script: 'deploy' })).json().error).toBe('unknown_script');
    expect((await call('POST', '/api/pty', { projectPath: alpha(), script: 'dev; calc' })).statusCode).toBe(400);
    expect((await call('POST', '/api/pty', { projectPath: alpha(), script: 'constructor' })).json().error).toBe('unknown_script');
    expect((await call('POST', '/api/pty', { projectPath: base })).json().error).toBe('unknown_project');
    expect((await call('POST', '/api/pty', { script: 'dev' })).json().error).toBe('unknown_script');
    expect((await call('POST', '/api/pty', { shell: 'pwsh' })).json().error).toBe('shell_unavailable');
    expect((await call('POST', '/api/pty', { shell: 'cmd' })).statusCode).toBe(400);
  });

  it('deletes sessions', async () => {
    const { id } = (await call('POST', '/api/pty', {})).json();
    expect((await call('DELETE', `/api/pty/${id}`)).statusCode).toBe(204);
    expect((await call('DELETE', `/api/pty/${id}`)).statusCode).toBe(404);
  });
});

describe('limits and failures', () => {
  it('answers 429 over the limit', async () => {
    await make({ max: 1 });
    await call('POST', '/api/pty', {});
    const r = await call('POST', '/api/pty', {});
    expect(r.statusCode).toBe(429);
    expect(r.json().message).toBe('Limite de 16 terminais abertos');
  });

  it('answers 503 when node-pty is missing', async () => {
    await make({ manager: null, error: 'binário incompatível' });
    const r = await call('POST', '/api/pty', {});
    expect(r.statusCode).toBe(503);
    expect(r.json()).toEqual({ error: 'pty_unavailable', message: 'Terminal indisponível: binário incompatível' });
    expect((await call('GET', '/api/pty')).statusCode).toBe(503);
  });
});

describe('/ws/pty/:id', () => {
  beforeEach(() => make());

  const open = (id: string, extra: Record<string, string> = {}) => {
    const msgs: (string | Buffer)[] = [];
    return app
      .injectWS(`/ws/pty/${id}`, { headers: { cookie: `devhub=${TOKEN}`, ...extra } }, { onInit: (s) => s.on('message', (d: Buffer, bin: boolean) => msgs.push(bin ? d : String(d))) })
      .then((ws) => ({ ws, msgs }));
  };
  const until = async (fn: () => boolean) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 5)); };

  it('replays, streams, accepts input and reports exit', async () => {
    const { id } = (await call('POST', '/api/pty', {})).json();
    procs[0].emit('PS> ');
    const { ws, msgs } = await open(id);
    await until(() => msgs.length >= 2);
    expect(String(msgs[0])).toBe('PS> ');
    expect(Buffer.isBuffer(msgs[0])).toBe(true);
    expect(JSON.parse(String(msgs[1]))).toEqual({ t: 'replay-end' });
    ws.send(JSON.stringify({ t: 'in', d: 'dir\r' }));
    ws.send('not json');
    ws.send(JSON.stringify({ t: 'exec', d: 'x' }));
    await until(() => procs[0].written.length > 0);
    expect(procs[0].written).toEqual(['dir\r']);
    procs[0].emit('out');
    procs[0].exit(0);
    await until(() => msgs.length >= 4);
    expect(String(msgs[2])).toBe('out');
    expect(JSON.parse(String(msgs[3]))).toEqual({ t: 'exit', code: 0 });
    ws.terminate();
  });

  it('closes with 4404 for unknown sessions', async () => {
    const code = await new Promise<number>((resolve) => {
      void app.injectWS('/ws/pty/nope', { headers: { cookie: `devhub=${TOKEN}` } }, { onInit: (s) => s.on('close', (c: number) => resolve(c)) });
    });
    expect(code).toBe(4404);
  });

  it('rejects missing cookies and foreign origins', async () => {
    const { id } = (await call('POST', '/api/pty', {})).json();
    await expect(app.injectWS(`/ws/pty/${id}`)).rejects.toThrow();
    await expect(app.injectWS(`/ws/pty/${id}`, { headers: { cookie: `devhub=${TOKEN}`, origin: 'http://evil.example' } })).rejects.toThrow();
  });
});
```

- [ ] **Step 5: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/pty/routes.test.ts`
Expected: FAIL (404 on `/api/pty/shells`).

- [ ] **Step 6: Implement `server/pty/routes.ts`**

```ts
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { PtyServerMsg, ShellId } from '../../shared/types.ts';
import { resolveAllowed } from '../paths.ts';
import type { Services } from '../services.ts';
import { parseClientMsg } from './protocol.ts';
import { MAX_SESSIONS } from './sessions.ts';
import { pickShell, shellOptions } from './shells.ts';

export const SCRIPT_RE = /^[\w:.-]+$/;

type CreateBody = { cwd?: string; shell?: ShellId; projectPath?: string; script?: string };
const createSchema = {
  type: 'object',
  additionalProperties: { not: {} },
  properties: {
    cwd: { type: 'string', minLength: 1, maxLength: 260 },
    shell: { enum: ['powershell', 'pwsh', 'gitbash'] },
    projectPath: { type: 'string', minLength: 1, maxLength: 260 },
    script: { type: 'string', minLength: 1, maxLength: 100 },
  },
} as const;

export function registerPtyRoutes(app: FastifyInstance, s: Services): void {
  const pty = s.pty!;
  const unavailable = (reply: FastifyReply) => reply.code(503).send({ error: 'pty_unavailable', message: `Terminal indisponível: ${pty.error ?? 'erro desconhecido'}` });

  app.get('/api/pty/shells', async () => shellOptions(pty.shells));
  app.get('/api/pty', async (_req, reply) => (pty.manager ? pty.manager.list() : unavailable(reply)));

  app.post<{ Body: CreateBody }>('/api/pty', { schema: { body: createSchema } }, async (req, reply) => {
    const m = pty.manager;
    if (!m) return unavailable(reply);
    const b = req.body ?? {};
    const project = b.projectPath ? s.projects.get(b.projectPath) : undefined;
    if (b.projectPath && !project) return reply.code(400).send({ error: 'unknown_project' });
    if (b.script !== undefined && (!project || !SCRIPT_RE.test(b.script) || !Object.hasOwn(project.scripts, b.script))) {
      return reply.code(400).send({ error: 'unknown_script' });
    }
    const wanted = b.cwd ?? project?.path ?? s.projects.state().roots.find((r) => r.ok)?.path;
    const cwd = wanted ? await resolveAllowed(wanted, s.projects.allowedDirs()) : null;
    if (!cwd) return reply.code(400).send({ error: 'cwd_not_allowed', message: 'Pasta fora dos projetos' });
    const shell = pickShell(pty.shells, b.shell, s.settings().defaultShell);
    if (!shell) return reply.code(400).send({ error: 'shell_unavailable' });
    const created = m.create({ cwd, shell, projectPath: project?.path ?? null, script: b.script ?? null });
    if (created === 'limit') return reply.code(429).send({ error: 'too_many_sessions', message: `Limite de ${MAX_SESSIONS} terminais abertos` });
    return reply.code(201).send(created);
  });

  app.delete<{ Params: { id: string } }>('/api/pty/:id', async (req, reply) => {
    if (!pty.manager) return unavailable(reply);
    return (await pty.manager.kill(req.params.id)) ? reply.code(204).send() : reply.code(404).send({ error: 'not_found' });
  });

  app.get<{ Params: { id: string } }>('/ws/pty/:id', { websocket: true }, (socket, req) => {
    const m = pty.manager;
    const id = req.params.id;
    const control = (msg: PtyServerMsg) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    };
    const att = m?.attach(id, {
      data: (d) => {
        if (socket.readyState === socket.OPEN) socket.send(Buffer.from(d, 'utf8'));
      },
      exit: (code) => control({ t: 'exit', code }),
    });
    if (!m || !att) {
      socket.close(4404, 'not_found');
      return;
    }
    if (att.replay) socket.send(Buffer.from(att.replay, 'utf8'));
    control({ t: 'replay-end' });
    if (att.exited !== null) control({ t: 'exit', code: att.exited });
    socket.on('message', (raw: Buffer, isBinary: boolean) => {
      if (isBinary) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(raw));
      } catch {
        return;
      }
      const msg = parseClientMsg(parsed);
      if (!msg) return;
      if (msg.t === 'in') m.write(id, msg.d);
      else m.resize(id, msg.cols, msg.rows);
    });
    const off = () => att.detach();
    socket.on('close', off);
    socket.on('error', off);
  });
}
```

The 429 test builds a manager with `max: 1`, but the message uses `MAX_SESSIONS` (16) on purpose: the limit shown to the user is the real one.

- [ ] **Step 7: Guard every `/ws/*` upgrade in `server/app.ts`**

Add above `buildApp`:

```ts
const isWs = (path: string | null) => path !== null && (path === '/ws' || path.startsWith('/ws/'));
```

In the `onRequest` hook, replace both `path === '/ws'` checks with `isWs(path)`:

```ts
    if ((MUTATING.has(req.method) || isWs(path)) && origin && !o.allowedOrigins.includes(origin)) {
```

```ts
      if (path.startsWith('/api/') || isWs(path)) {
```

```ts
    if (!o.db && (isWs(path) || (path.startsWith('/api/') && path !== '/api/health'))) {
```

- [ ] **Step 8: Cap client messages at 64 KB**

In `server/ws.ts`:

```ts
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
```

- [ ] **Step 9: Register the routes**

In `server/routes.ts` add `import { registerPtyRoutes } from './pty/routes.ts';` and extend the block at the end:

```ts
  if (services) {
    registerProjectRoutes(app, services);
    if (services.pty) registerPtyRoutes(app, services);
  }
```

- [ ] **Step 10: Run the route tests**

Run: `npx vitest run tests/unit/server/pty`
Expected: PASS.

- [ ] **Step 11: Add the real node-pty integration test**

Create `tests/unit/server/pty/real.test.ts`:

```ts
import { tmpdir } from 'node:os';
import { afterAll, describe, expect, it } from 'vitest';
import { createBus } from '../../../../server/bus.ts';
import { loadNodePty } from '../../../../server/pty/node-pty.ts';
import { createPtyManager, type PtyManager } from '../../../../server/pty/sessions.ts';
import { detectShells } from '../../../../server/pty/shells.ts';

let m: PtyManager | undefined;
afterAll(async () => { await m?.shutdown(); });

describe.runIf(process.platform === 'win32')('node-pty (real PowerShell)', () => {
  it('runs a command and replays it to a late client', async () => {
    const shell = detectShells().find((s) => s.id === 'powershell')!;
    m = createPtyManager({ spawn: await loadNodePty(), bus: createBus() });
    const s = m.create({ cwd: tmpdir(), shell, projectPath: null, script: null });
    if (s === 'limit') throw new Error('limit');
    let seen = '';
    const early = m.attach(s.id, { data: (d) => { seen += d; }, exit: () => {} })!;
    await new Promise((r) => setTimeout(r, 1500));
    m.write(s.id, 'echo devhub-$((2+3))\r');
    for (let i = 0; i < 100 && !seen.includes('devhub-5'); i++) await new Promise((r) => setTimeout(r, 100));
    expect(seen).toContain('devhub-5');
    early.detach();
    const late = m.attach(s.id, { data: () => {}, exit: () => {} })!;
    expect(late.replay).toContain('devhub-5');
    late.detach();
  }, 20_000);
});
```

Run: `npx vitest run tests/unit/server/pty/real.test.ts`
Expected: PASS within about 3 s. If Vitest reports that the worker did not exit, keep `afterAll` calling `shutdown()` and add `teardownTimeout: 10_000` to `vitest.config.ts`; the ConPTY agent can hold the process for a moment after the shell dies (seen in the spike).

- [ ] **Step 12: Run everything**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 13: Commit**

```bash
git add server/pty server/services.ts server/app.ts server/ws.ts server/routes.ts tests/unit/server/pty vitest.config.ts
git commit -m "feat(pty): terminal REST routes and /ws/pty stream behind auth and origin checks"
```
