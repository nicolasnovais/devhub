# E2 · Part 3 — Telemetry, alerts and keep-awake (server)

Read `00-index.md` first. It holds the global constraints.

---

### Task 9: PowerShell host

**Files:**
- Create: `server/telemetry/ps-host.ts`
- Test: `tests/unit/server/telemetry/ps-host.test.ts`, `tests/unit/server/telemetry/ps-host-real.test.ts`

**Interfaces:**
- Produces:
  - `QUERIES` (fixed scripts) and `QueryName = 'disks' | 'net' | 'procs' | 'ports' | 'thermal'`
  - `queryLine(id: number, name: QueryName): string`
  - `Reply = { id: number; ok: true; data: unknown[] } | { id: number; ok: false; error: string }`
  - `parseReply(line: string): Reply | null`
  - `ChildLike = { stdin: Writable; stdout: Readable; on(ev: 'exit', fn: () => void): unknown; kill(): unknown }`
  - `PsHost = { query(name: QueryName): Promise<unknown[]>; up(): boolean; stop(): void }`
  - `createPsHost(o?: { spawn?: () => ChildLike; timeoutMs?: number; maxBackoffMs?: number }): PsHost`

Protocol (verified in the spike): one `powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command -` process reads one statement per line from stdin. Each query is one line that prints `@@DH <id> <json-array>` or `@@DH <id> !<error message>`. Replies arrive in order. Errors reject only that query. Three timeouts in a row recycle the process. A dead process restarts after 1 s, 2 s, 4 s… up to 30 s; the wait resets after any reply.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/telemetry/ps-host.test.ts`:

```ts
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPsHost, parseReply, queryLine, type ChildLike } from '../../../../server/telemetry/ps-host.ts';

type Fake = ChildLike & { written: string[]; reply(line: string): void; die(): void };
function fakeChild(): Fake {
  const ee = new EventEmitter();
  const stdout = new PassThrough();
  const written: string[] = [];
  const stdin = new Writable({ write(c, _e, cb) { written.push(String(c)); cb(); } });
  const kill = vi.fn(() => { ee.emit('exit'); });
  return Object.assign(ee, { stdin, stdout, written, kill, reply: (l: string) => stdout.write(`${l}\n`), die: () => ee.emit('exit') }) as unknown as Fake;
}
const tick = () => new Promise((r) => setImmediate(r));
afterEach(() => vi.useRealTimers());

describe('parseReply and queryLine', () => {
  it('parses data, errors and ignores noise', () => {
    expect(parseReply('@@DH 3 [{"a":1}]')).toEqual({ id: 3, ok: true, data: [{ a: 1 }] });
    expect(parseReply('@@DH 4 {"a":1}\r')).toEqual({ id: 4, ok: true, data: [{ a: 1 }] });
    expect(parseReply('@@DH 5 !Sem suporte')).toEqual({ id: 5, ok: false, error: 'Sem suporte' });
    expect(parseReply('@@DH 6 [oops')).toEqual({ id: 6, ok: false, error: 'bad_json' });
    expect(parseReply('PS C:\\>')).toBeNull();
  });
  it('builds a single-line query that always returns an array', () => {
    const l = queryLine(7, 'disks');
    expect(l).not.toContain('\n');
    expect(l).toContain("'@@DH 7 '");
    expect(l).toContain('ConvertTo-Json -InputObject $r -Compress');
  });
});

describe('createPsHost', () => {
  it('sends the prelude, then resolves queries by id', async () => {
    const c = fakeChild();
    const host = createPsHost({ spawn: () => c });
    expect(c.written[0]).toContain("$ErrorActionPreference='Stop'");
    const a = host.query('disks');
    const b = host.query('thermal');
    c.reply('@@DH 2 !Sem suporte');
    c.reply('@@DH 1 [{"DeviceID":"C:"}]');
    await expect(a).resolves.toEqual([{ DeviceID: 'C:' }]);
    await expect(b).rejects.toThrow('Sem suporte');
    host.stop();
  });

  it('times out, and recycles the process after three timeouts in a row', async () => {
    vi.useFakeTimers();
    const children: Fake[] = [];
    const host = createPsHost({ spawn: () => { const c = fakeChild(); children.push(c); return c; }, timeoutMs: 100 });
    const qs = [host.query('procs'), host.query('procs'), host.query('procs')];
    for (const q of qs) q.catch(() => {});
    await vi.advanceTimersByTimeAsync(101);
    await expect(qs[0]).rejects.toThrow('ps_timeout');
    expect(children[0].kill).toHaveBeenCalled();
    expect(host.up()).toBe(false);
    await expect(host.query('net')).rejects.toThrow('ps_host_down');
    await vi.advanceTimersByTimeAsync(1000);
    expect(children).toHaveLength(2);
    expect(host.up()).toBe(true);
    host.stop();
  });

  it('restarts with growing waits after the process dies', async () => {
    vi.useFakeTimers();
    const children: Fake[] = [];
    const host = createPsHost({ spawn: () => { const c = fakeChild(); children.push(c); return c; } });
    const q = host.query('net');
    children[0].die();
    await expect(q).rejects.toThrow('ps_host_exited');
    await vi.advanceTimersByTimeAsync(1000);
    expect(children).toHaveLength(2);
    children[1].die();
    await vi.advanceTimersByTimeAsync(1999);
    expect(children).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(children).toHaveLength(3);
    host.stop();
    children[2].die();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(children).toHaveLength(3);
  });

  it('splits replies that arrive in pieces', async () => {
    const c = fakeChild();
    const host = createPsHost({ spawn: () => c });
    const q = host.query('ports');
    c.stdout.write('@@DH 1 [{"LocalPort"');
    await tick();
    c.stdout.write(':3000}]\r\n');
    await expect(q).resolves.toEqual([{ LocalPort: 3000 }]);
    host.stop();
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/telemetry/ps-host.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `server/telemetry/ps-host.ts`**

```ts
import { spawn as nodeSpawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

export const QUERIES = {
  disks: "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,Size,FreeSpace",
  net: 'Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface | Select-Object BytesReceivedPersec,BytesSentPersec',
  procs: 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize,KernelModeTime,UserModeTime',
  ports: 'Get-NetTCPConnection -State Listen | Select-Object LocalPort,OwningProcess',
  thermal: 'Get-CimInstance -Namespace root/wmi MSAcpi_ThermalZoneTemperature | Select-Object CurrentTemperature',
} as const;
export type QueryName = keyof typeof QUERIES;

const PRELUDE = "$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8";

export const queryLine = (id: number, name: QueryName): string =>
  `try { $r = @(${QUERIES[name]}); '@@DH ${id} ' + (ConvertTo-Json -InputObject $r -Compress -Depth 3) } catch { '@@DH ${id} !' + $_.Exception.Message }`;

export type Reply = { id: number; ok: true; data: unknown[] } | { id: number; ok: false; error: string };

export function parseReply(line: string): Reply | null {
  const m = /^@@DH (\d+) (.*)$/.exec(line.trim());
  if (!m) return null;
  const id = Number(m[1]);
  const body = m[2];
  if (body.startsWith('!')) return { id, ok: false, error: body.slice(1) };
  try {
    const v: unknown = JSON.parse(body);
    return { id, ok: true, data: Array.isArray(v) ? v : v == null ? [] : [v] };
  } catch {
    return { id, ok: false, error: 'bad_json' };
  }
}

export type ChildLike = { stdin: Writable; stdout: Readable; on(ev: 'exit', fn: () => void): unknown; kill(): unknown };
export type PsHost = { query(name: QueryName): Promise<unknown[]>; up(): boolean; stop(): void };

const spawnPowerShell = (): ChildLike =>
  nodeSpawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });

export function createPsHost(o: { spawn?: () => ChildLike; timeoutMs?: number; maxBackoffMs?: number } = {}): PsHost {
  const spawnChild = o.spawn ?? spawnPowerShell;
  const timeoutMs = o.timeoutMs ?? 5000;
  const maxBackoff = o.maxBackoffMs ?? 30_000;
  const pending = new Map<number, { resolve(v: unknown[]): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }>();
  let child: ChildLike | null = null;
  let nextId = 1;
  let timeouts = 0;
  let backoff = 1000;
  let stopped = false;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;

  const failAll = (msg: string) => {
    for (const [id, p] of pending) {
      clearTimeout(p.timer);
      pending.delete(id);
      p.reject(new Error(msg));
    }
  };
  const settle = (r: Reply) => {
    const p = pending.get(r.id);
    if (!p) return;
    pending.delete(r.id);
    clearTimeout(p.timer);
    timeouts = 0;
    backoff = 1000;
    if (r.ok) p.resolve(r.data);
    else p.reject(new Error(r.error));
  };
  const scheduleRestart = () => {
    if (stopped || restartTimer) return;
    const wait = backoff;
    backoff = Math.min(maxBackoff, backoff * 2);
    restartTimer = setTimeout(() => {
      restartTimer = null;
      start();
    }, wait);
  };
  const recycle = () => {
    const c = child;
    child = null;
    failAll('ps_host_restarting');
    try {
      c?.kill();
    } catch {
      // already gone
    }
    scheduleRestart();
  };
  function start() {
    if (stopped) return;
    const c = spawnChild();
    child = c;
    let buf = '';
    c.stdout.on('data', (chunk: Buffer | string) => {
      buf += String(chunk);
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const r = parseReply(buf.slice(0, i));
        buf = buf.slice(i + 1);
        if (r) settle(r);
      }
    });
    c.stdin.on('error', () => {});
    c.on('exit', () => {
      if (child !== c) return; // recycled or stopped on purpose
      child = null;
      failAll('ps_host_exited');
      scheduleRestart();
    });
    c.stdin.write(`${PRELUDE}\n`);
  }

  start();
  return {
    query(name) {
      const c = child;
      if (!c) return Promise.reject(new Error('ps_host_down'));
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('ps_timeout'));
          if (++timeouts >= 3) {
            timeouts = 0;
            recycle();
          }
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        c.stdin.write(`${queryLine(id, name)}\n`);
      });
    },
    up: () => child !== null,
    stop() {
      stopped = true;
      if (restartTimer) clearTimeout(restartTimer);
      const c = child;
      child = null;
      failAll('ps_host_stopped');
      try {
        c?.stdin.end();
        c?.kill();
      } catch {
        // already gone
      }
    },
  };
}
```

In the timeout test the fake `kill()` emits `exit`, but `recycle()` cleared `child` first, so the exit handler ignores it and only one restart is scheduled.

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/server/telemetry/ps-host.test.ts`
Expected: PASS.

- [ ] **Step 5: Add the real PowerShell check**

Create `tests/unit/server/telemetry/ps-host-real.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createPsHost } from '../../../../server/telemetry/ps-host.ts';

describe.runIf(process.platform === 'win32')('ps-host (real PowerShell)', () => {
  it('lists drive C:', async () => {
    const host = createPsHost();
    try {
      const disks = (await host.query('disks')) as { DeviceID: string }[];
      expect(disks.map((d) => d.DeviceID)).toContain('C:');
    } finally {
      host.stop();
    }
  }, 15_000);
});
```

Run: `npx vitest run tests/unit/server/telemetry/ps-host-real.test.ts`
Expected: PASS in about 1 s.

- [ ] **Step 6: Commit**

```bash
git add server/telemetry/ps-host.ts tests/unit/server/telemetry
git commit -m "feat(telemetry): persistent PowerShell host with fixed CIM queries, timeouts and restart"
```

---

### Task 10: System telemetry

**Files:**
- Move: `server/telemetry.ts` → `server/telemetry/system.ts` (`git mv`)
- Move: `tests/unit/server/telemetry.test.ts` → `tests/unit/server/telemetry/system.test.ts` (`git mv`)
- Modify: `server/index.ts` (import path only)

**Interfaces:**
- Consumes: `PsHost` (Task 9), `Telemetry`, `Disk` (Task 1).
- Produces:
  - Keeps `CpuTimes`, `readCpuTimes`, `cpuPercent`, `startTelemetry(bus, intervalMs?)` (E1 signature, now a wrapper)
  - `readCores(): CpuTimes[]`, `sumTimes(a: CpuTimes[]): CpuTimes`
  - `toDisks(rows: unknown[]): Disk[]`, `toNet(rows: unknown[]): { rx: number; tx: number }`, `toTempC(rows: unknown[]): number | null`
  - `startSystemTelemetry(o: { bus: Bus; ps: PsHost | null; intervalMs?; netEveryMs?; diskEveryMs?; onSample?: (t: Telemetry) => void }): () => void`

- [ ] **Step 1: Move the files**

```bash
mkdir -p server/telemetry tests/unit/server/telemetry
git mv server/telemetry.ts server/telemetry/system.ts
git mv tests/unit/server/telemetry.test.ts tests/unit/server/telemetry/system.test.ts
```

Fix the imports: in `server/telemetry/system.ts` use `../bus.ts` and `../../shared/types.ts`; in the test use `../../../../server/...`; in `server/index.ts` import `startTelemetry` from `./telemetry/system.ts`.

Run: `npm test` — Expected: PASS (nothing else changed yet).

- [ ] **Step 2: Write the failing tests**

Append to `tests/unit/server/telemetry/system.test.ts` (merge the imports with the existing ones):

```ts
import type { PsHost, QueryName } from '../../../../server/telemetry/ps-host.ts';
import { startSystemTelemetry, sumTimes, toDisks, toNet, toTempC } from '../../../../server/telemetry/system.ts';
import type { Telemetry, WsEvent } from '../../../../shared/types.ts';

describe('parsers', () => {
  it('converts CIM rows', () => {
    expect(toDisks([{ DeviceID: 'C:', Size: 1000, FreeSpace: 250 }, { DeviceID: 'D:' }])).toEqual([{ mount: 'C:', total: 1000, used: 750 }]);
    expect(toNet([{ BytesReceivedPersec: 10, BytesSentPersec: 1 }, { BytesReceivedPersec: 5, BytesSentPersec: 2 }])).toEqual({ rx: 15, tx: 3 });
    expect(toTempC([{ CurrentTemperature: 3132 }])).toBe(40);
    expect(toTempC([])).toBeNull();
    expect(sumTimes([{ idle: 1, total: 2 }, { idle: 3, total: 4 }])).toEqual({ idle: 4, total: 6 });
  });
});

describe('startSystemTelemetry', () => {
  it('emits the extended telemetry with cached network and disks', async () => {
    vi.useFakeTimers();
    const bus = createBus();
    const got: Telemetry[] = [];
    bus.on((e: WsEvent) => { if (e.type === 'telemetry') got.push(e.data); });
    const answers: Record<QueryName, unknown[]> = {
      net: [{ BytesReceivedPersec: 100, BytesSentPersec: 7 }],
      disks: [{ DeviceID: 'C:', Size: 100, FreeSpace: 40 }],
      thermal: [],
      procs: [],
      ports: [],
    };
    const ps: PsHost = { query: vi.fn(async (n: QueryName) => answers[n]), up: () => true, stop: () => {} };
    const samples: Telemetry[] = [];
    const stop = startSystemTelemetry({ bus, ps, onSample: (t) => samples.push(t) });
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ netRx: 100, netTx: 7, disks: [{ mount: 'C:', total: 100, used: 60 }], tempC: null });
    expect(got[0].cores.length).toBeGreaterThan(0);
    expect(got[0].uptime).toBeGreaterThan(0);
    expect(samples).toHaveLength(1);
    expect(vi.mocked(ps.query).mock.calls.filter(([n]) => n === 'thermal')).toHaveLength(1);
    vi.useRealTimers();
  });

  it('reports null while the PowerShell host fails', async () => {
    vi.useFakeTimers();
    const bus = createBus();
    const got: Telemetry[] = [];
    bus.on((e: WsEvent) => { if (e.type === 'telemetry') got.push(e.data); });
    const ps: PsHost = { query: async () => { throw new Error('ps_host_down'); }, up: () => false, stop: () => {} };
    const stop = startSystemTelemetry({ bus, ps });
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    expect(got[0]).toMatchObject({ netRx: null, netTx: null, disks: null, tempC: null });
    vi.useRealTimers();
  });
});
```

- [ ] **Step 3: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/telemetry/system.test.ts`
Expected: FAIL (`startSystemTelemetry` is not exported).

- [ ] **Step 4: Rewrite `server/telemetry/system.ts`**

```ts
import os from 'node:os';
import type { Disk, Telemetry } from '../../shared/types.ts';
import type { Bus } from '../bus.ts';
import type { PsHost } from './ps-host.ts';

export type CpuTimes = { idle: number; total: number };

const times = (c: os.CpuInfo): CpuTimes => {
  const t = c.times;
  return { idle: t.idle, total: t.user + t.nice + t.sys + t.idle + t.irq };
};

export const readCores = (): CpuTimes[] => os.cpus().map(times);
export const sumTimes = (a: CpuTimes[]): CpuTimes => a.reduce((s, c) => ({ idle: s.idle + c.idle, total: s.total + c.total }), { idle: 0, total: 0 });
export const readCpuTimes = (): CpuTimes => sumTimes(readCores());

export function cpuPercent(prev: CpuTimes, next: CpuTimes): number {
  const total = next.total - prev.total;
  if (total <= 0) return 0;
  return Math.round(((total - (next.idle - prev.idle)) / total) * 100);
}

export function toDisks(rows: unknown[]): Disk[] {
  return (rows as { DeviceID?: string; Size?: number; FreeSpace?: number }[])
    .filter((r) => r.DeviceID && r.Size)
    .map((r) => ({ mount: r.DeviceID!, total: Number(r.Size), used: Number(r.Size) - Number(r.FreeSpace ?? 0) }));
}

export function toNet(rows: unknown[]): { rx: number; tx: number } {
  let rx = 0;
  let tx = 0;
  for (const r of rows as { BytesReceivedPersec?: number; BytesSentPersec?: number }[]) {
    rx += Number(r.BytesReceivedPersec ?? 0);
    tx += Number(r.BytesSentPersec ?? 0);
  }
  return { rx, tx };
}

/** MSAcpi reports tenths of a Kelvin. */
export function toTempC(rows: unknown[]): number | null {
  const k = Number((rows[0] as { CurrentTemperature?: number } | undefined)?.CurrentTemperature);
  return Number.isFinite(k) && k > 0 ? Math.round(k / 10 - 273.15) : null;
}

export type SystemOpts = {
  bus: Bus;
  ps: PsHost | null;
  intervalMs?: number;
  netEveryMs?: number;
  diskEveryMs?: number;
  onSample?: (t: Telemetry) => void;
};

export function startSystemTelemetry(o: SystemOpts): () => void {
  const ps = o.ps;
  let prev = readCores();
  let net: { rx: number; tx: number } | null = null;
  let disks: Disk[] | null = null;
  let tempC: number | null = null;
  let thermal = true; // stops asking after the first failure

  const pollNet = async () => {
    if (!ps) return;
    try {
      net = toNet(await ps.query('net'));
    } catch {
      net = null;
    }
  };
  const pollDisks = async () => {
    if (!ps) return;
    try {
      disks = toDisks(await ps.query('disks'));
    } catch {
      disks = null;
    }
    if (!thermal) return;
    try {
      tempC = toTempC(await ps.query('thermal'));
    } catch {
      tempC = null;
    }
    if (tempC === null) thermal = false;
  };

  void pollNet();
  void pollDisks();
  const main = setInterval(() => {
    const next = readCores();
    const ramTotal = os.totalmem();
    const t: Telemetry = {
      cpu: cpuPercent(sumTimes(prev), sumTimes(next)),
      ramUsed: ramTotal - os.freemem(),
      ramTotal,
      ts: Date.now(),
      cores: next.map((c, i) => cpuPercent(prev[i] ?? c, c)),
      netRx: net?.rx ?? null,
      netTx: net?.tx ?? null,
      disks,
      tempC,
      uptime: Math.round(os.uptime()),
    };
    prev = next;
    o.bus.emit({ type: 'telemetry', data: t });
    o.onSample?.(t);
  }, o.intervalMs ?? 1000);
  const netTimer = setInterval(() => void pollNet(), o.netEveryMs ?? 2000);
  const diskTimer = setInterval(() => void pollDisks(), o.diskEveryMs ?? 30_000);
  return () => {
    clearInterval(main);
    clearInterval(netTimer);
    clearInterval(diskTimer);
  };
}

/** E1 entry point, kept for compatibility: system metrics without the PowerShell host. */
export const startTelemetry = (bus: Bus, intervalMs = 1000): (() => void) => startSystemTelemetry({ bus, ps: null, intervalMs });
```

- [ ] **Step 5: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS (the old E1 cases in the same file still pass).

- [ ] **Step 6: Commit**

```bash
git add -A server/telemetry server/index.ts tests/unit/server/telemetry
git commit -m "feat(telemetry): per-core CPU, network, disks and temperature through the PowerShell host"
```

---

### Task 11: Project processes and ports

**Files:**
- Create: `server/telemetry/procs.ts`
- Test: `tests/unit/server/telemetry/procs.test.ts`

**Interfaces:**
- Consumes: `PsHost` (Task 9), `PtyManager` (Task 7), `ProcsSnapshot`, `SessionProcs` (Task 1), `Bus`.
- Produces:
  - `ProcRow = { ProcessId: number; ParentProcessId: number; Name: string; WorkingSetSize: number; KernelModeTime: number; UserModeTime: number }`
  - `PortRow = { LocalPort: number; OwningProcess: number }`
  - `descendants(root: number, rows: ProcRow[]): ProcRow[]`
  - `cpuShares(prev: Map<number, number>, rows: ProcRow[], elapsedMs: number, cores: number): Map<number, number>`
  - `createProcsCollector(d: { ps: PsHost; pty: PtyManager; bus: Bus; intervalMs?: number; cores?: number; now?: () => number }): { tick(): Promise<void>; start(): () => void }`

Each tick emits `procs` with one entry per running session: the shell plus its descendants (minus `conhost.exe` and `OpenConsole.exe`), their CPU and RAM, and the ports they listen on. It also calls `pty.setChildren(id, hasDescendants)`. With no running session it emits one empty snapshot and then stays quiet.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/telemetry/procs.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import type { ProcsSnapshot, PtySessionInfo, WsEvent } from '../../../../shared/types.ts';
import { createBus } from '../../../../server/bus.ts';
import type { PtyManager } from '../../../../server/pty/sessions.ts';
import { cpuShares, createProcsCollector, descendants, type PortRow, type ProcRow } from '../../../../server/telemetry/procs.ts';
import type { PsHost, QueryName } from '../../../../server/telemetry/ps-host.ts';

const row = (pid: number, ppid: number, name: string, ram = 1000, cpu = 0): ProcRow => ({ ProcessId: pid, ParentProcessId: ppid, Name: name, WorkingSetSize: ram, KernelModeTime: 0, UserModeTime: cpu });

describe('descendants', () => {
  it('walks the tree and survives cycles', () => {
    const rows = [row(1, 0, 'node'), row(10, 1, 'pwsh'), row(11, 10, 'npm'), row(12, 11, 'node'), row(20, 1, 'other'), row(30, 31, 'a'), row(31, 30, 'b')];
    expect(descendants(10, rows).map((r) => r.ProcessId).sort()).toEqual([11, 12]);
    expect(descendants(30, rows).map((r) => r.ProcessId)).toEqual([31]);
    expect(descendants(99, rows)).toEqual([]);
  });
});

describe('cpuShares', () => {
  it('turns CPU time deltas into a percentage of the whole machine', () => {
    const prev = new Map([[5, 0]]);
    // 100 ms of CPU (1e6 × 100 ns) over 1000 ms on 2 cores = 5%
    expect(cpuShares(prev, [row(5, 0, 'x', 0, 1_000_000)], 1000, 2).get(5)).toBe(5);
    expect(cpuShares(new Map(), [row(5, 0, 'x', 0, 1_000_000)], 1000, 2).get(5)).toBe(0);
  });
});

function setup(sessions: PtySessionInfo[], rows: ProcRow[], ports: PortRow[], fail = false) {
  const bus = createBus();
  const snaps: ProcsSnapshot[] = [];
  bus.on((e: WsEvent) => { if (e.type === 'procs') snaps.push(e.data); });
  const ps: PsHost = { query: vi.fn(async (n: QueryName) => { if (fail) throw new Error('down'); return n === 'procs' ? rows : ports; }), up: () => !fail, stop: () => {} };
  const pty = { list: () => sessions, pid: (id: string) => (id === 's1' ? 10 : 40), setChildren: vi.fn() } as unknown as PtyManager;
  let t = 0;
  const c = createProcsCollector({ ps, pty, bus, cores: 1, now: () => (t += 3000) });
  return { c, snaps, pty, ps };
}
const session = (id: string, projectPath: string | null): PtySessionInfo => ({ id, projectPath, cwd: 'C:\\', shell: 'powershell', title: 't', script: null, state: 'running', exitCode: null, hasChildren: false, clients: 1, createdAt: 0 });

describe('createProcsCollector', () => {
  it('groups processes and ports by session and flags children', async () => {
    const rows = [row(10, 1, 'powershell.exe', 60), row(11, 10, 'node.exe', 400), row(13, 10, 'conhost.exe', 5), row(40, 1, 'powershell.exe', 50)];
    const { c, snaps, pty } = setup([session('s1', 'C:\\vp'), session('s2', null)], rows, [{ LocalPort: 3000, OwningProcess: 11 }, { LocalPort: 3000, OwningProcess: 11 }, { LocalPort: 5432, OwningProcess: 999 }]);
    await c.tick();
    const s1 = snaps[0].sessions.s1;
    expect(snaps[0].available).toBe(true);
    expect(s1.projectPath).toBe('C:\\vp');
    expect(s1.procs.map((p) => [p.name, p.ports])).toEqual([['powershell.exe', []], ['node.exe', [3000]]]);
    expect(s1.ram).toBe(460);
    expect(pty.setChildren).toHaveBeenCalledWith('s1', true);
    expect(pty.setChildren).toHaveBeenCalledWith('s2', false);
  });

  it('emits an empty snapshot once when no session runs', async () => {
    const { c, snaps, ps } = setup([], [], []);
    await c.tick();
    await c.tick();
    expect(snaps).toEqual([]);
    expect(ps.query).not.toHaveBeenCalled();
  });

  it('reports the host as unavailable', async () => {
    const { c, snaps } = setup([session('s1', null)], [], [], true);
    await c.tick();
    expect(snaps[0]).toEqual({ available: false, sessions: {} });
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/telemetry/procs.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `server/telemetry/procs.ts`**

```ts
import os from 'node:os';
import type { ProcInfo, SessionProcs } from '../../shared/types.ts';
import type { Bus } from '../bus.ts';
import type { PtyManager } from '../pty/sessions.ts';
import type { PsHost } from './ps-host.ts';

export type ProcRow = { ProcessId: number; ParentProcessId: number; Name: string; WorkingSetSize: number; KernelModeTime: number; UserModeTime: number };
export type PortRow = { LocalPort: number; OwningProcess: number };

const IGNORE = new Set(['conhost.exe', 'openconsole.exe']);

export function descendants(root: number, rows: ProcRow[]): ProcRow[] {
  const kids = new Map<number, ProcRow[]>();
  for (const r of rows) {
    if (r.ProcessId === r.ParentProcessId) continue;
    const list = kids.get(r.ParentProcessId) ?? [];
    list.push(r);
    kids.set(r.ParentProcessId, list);
  }
  const out: ProcRow[] = [];
  const seen = new Set<number>([root]);
  const stack = [...(kids.get(root) ?? [])];
  while (stack.length > 0) {
    const r = stack.pop()!;
    if (seen.has(r.ProcessId)) continue;
    seen.add(r.ProcessId);
    out.push(r);
    stack.push(...(kids.get(r.ProcessId) ?? []));
  }
  return out;
}

/** KernelModeTime and UserModeTime are in 100 ns units. */
export function cpuShares(prev: Map<number, number>, rows: ProcRow[], elapsedMs: number, cores: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of rows) {
    const total = Number(r.KernelModeTime) + Number(r.UserModeTime);
    const before = prev.get(r.ProcessId);
    if (before === undefined || elapsedMs <= 0) {
      out.set(r.ProcessId, 0);
      continue;
    }
    const pct = ((total - before) / 1e4 / elapsedMs / cores) * 100;
    out.set(r.ProcessId, Math.max(0, Math.min(100, Math.round(pct * 10) / 10)));
  }
  return out;
}

export function createProcsCollector(d: { ps: PsHost; pty: PtyManager; bus: Bus; intervalMs?: number; cores?: number; now?: () => number }) {
  const cores = d.cores ?? os.cpus().length;
  const now = d.now ?? Date.now;
  let prevTimes = new Map<number, number>();
  let prevAt = 0;
  let quiet = true;

  async function tick(): Promise<void> {
    const sessions = d.pty.list().filter((s) => s.state === 'running');
    if (sessions.length === 0) {
      if (!quiet) d.bus.emit({ type: 'procs', data: { available: true, sessions: {} } });
      quiet = true;
      prevTimes = new Map();
      prevAt = 0;
      return;
    }
    quiet = false;
    let rows: ProcRow[];
    let ports: PortRow[];
    try {
      [rows, ports] = (await Promise.all([d.ps.query('procs'), d.ps.query('ports')])) as [ProcRow[], PortRow[]];
    } catch {
      d.bus.emit({ type: 'procs', data: { available: false, sessions: {} } });
      return;
    }
    const at = now();
    const shares = cpuShares(prevTimes, rows, prevAt ? at - prevAt : 0, cores);
    prevTimes = new Map(rows.map((r) => [r.ProcessId, Number(r.KernelModeTime) + Number(r.UserModeTime)]));
    prevAt = at;
    const portsBy = new Map<number, number[]>();
    for (const p of ports) {
      const list = portsBy.get(p.OwningProcess) ?? [];
      if (!list.includes(p.LocalPort)) list.push(p.LocalPort);
      portsBy.set(p.OwningProcess, list);
    }
    const byPid = new Map(rows.map((r) => [r.ProcessId, r]));
    const out: Record<string, SessionProcs> = {};
    for (const s of sessions) {
      const pid = d.pty.pid(s.id);
      if (pid === undefined) continue;
      const shell = byPid.get(pid);
      const tree = [...(shell ? [shell] : []), ...descendants(pid, rows)].filter((r) => !IGNORE.has(r.Name.toLowerCase()));
      const procs: ProcInfo[] = tree.map((r) => ({
        pid: r.ProcessId,
        name: r.Name,
        cpu: shares.get(r.ProcessId) ?? 0,
        ram: Number(r.WorkingSetSize),
        ports: [...(portsBy.get(r.ProcessId) ?? [])].sort((a, b) => a - b),
      }));
      out[s.id] = {
        projectPath: s.projectPath,
        cpu: Math.round(procs.reduce((a, p) => a + p.cpu, 0) * 10) / 10,
        ram: procs.reduce((a, p) => a + p.ram, 0),
        procs,
      };
      d.pty.setChildren(s.id, tree.some((r) => r.ProcessId !== pid));
    }
    d.bus.emit({ type: 'procs', data: { available: true, sessions: out } });
  }

  return {
    tick,
    start(): () => void {
      let busy = false;
      const timer = setInterval(() => {
        if (busy) return;
        busy = true;
        void tick().finally(() => {
          busy = false;
        });
      }, d.intervalMs ?? 3000);
      return () => clearInterval(timer);
    },
  };
}
```

The "empty snapshot once" test starts with no session, so `quiet` is already true and nothing is emitted; the empty snapshot appears only after a period with sessions. That matches the spec: stop collecting when there is nothing to collect.

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/server/telemetry/procs.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/telemetry/procs.ts tests/unit/server/telemetry/procs.test.ts
git commit -m "feat(telemetry): process trees, CPU, RAM and listening ports per terminal session"
```

---

### Task 12: History

**Files:**
- Create: `server/telemetry/history.ts`
- Create: `server/telemetry/routes.ts`
- Modify: `server/services.ts` (add `history?`)
- Modify: `server/routes.ts` (register)
- Test: `tests/unit/server/telemetry/history.test.ts`

**Interfaces:**
- Consumes: `repo.insertSample`, `repo.listSamples`, `repo.pruneSamples` (Task 2), `Telemetry`, `Sample`, `HistoryRange` (Task 1).
- Produces:
  - `RANGE_MS: Record<HistoryRange, number>` (`5m` 300 000, `1h` 3 600 000, `24h` 86 400 000)
  - `downsample(rows: Sample[], max: number): Sample[]`
  - `History = { add(t: Telemetry): void; flush(): void; prune(): void; query(range: HistoryRange): Sample[]; start(): () => void }`
  - `createHistory(d: { db: Db; now?: () => number; sampleMs?: number; pruneMs?: number; keepMs?: number }): History`
  - `Services.history?: History`
  - Route `GET /api/telemetry/history?range=5m|1h|24h` → `Sample[]` (at most 360)

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/telemetry/history.test.ts`:

```ts
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyTelemetry, type Sample } from '../../../../shared/types.ts';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb } from '../../../../server/db.ts';
import * as repo from '../../../../server/repo.ts';
import { createHistory, downsample } from '../../../../server/telemetry/history.ts';

const s = (ts: number, cpu: number): Sample => ({ ts, cpu, ramUsed: 10, ramTotal: 20, netRx: 2, netTx: 4 });

describe('downsample', () => {
  it('averages buckets and keeps the last timestamp of each', () => {
    expect(downsample([s(1, 10), s(2, 20)], 5)).toHaveLength(2);
    expect(downsample([s(1, 10), s(2, 20), s(3, 30), s(4, 50)], 2)).toEqual([{ ...s(2, 15) }, { ...s(4, 40) }]);
    expect(downsample(Array.from({ length: 8640 }, (_, i) => s(i, 1)), 360)).toHaveLength(360);
  });
});

describe('createHistory', () => {
  it('averages CPU between flushes and stores the last values', () => {
    const db = openDb(':memory:');
    let t = 1_000_000;
    const h = createHistory({ db, now: () => t });
    h.add(emptyTelemetry({ cpu: 10, ramUsed: 5, ramTotal: 8, netRx: 100, netTx: 1 }));
    h.add(emptyTelemetry({ cpu: 30, ramUsed: 6, ramTotal: 8, netRx: null, netTx: null }));
    h.flush();
    h.flush();
    expect(repo.listSamples(db, 0)).toEqual([{ ts: 1_000_000, cpu: 20, ramUsed: 6, ramTotal: 8, netRx: 0, netTx: 0 }]);
    t += 86_400_001;
    h.prune();
    expect(repo.listSamples(db, 0)).toEqual([]);
  });

  it('answers the range from now and survives write errors', () => {
    const db = openDb(':memory:');
    const t = 10_000_000;
    for (const ts of [t - 400_000, t - 200_000, t - 100]) repo.insertSample(db, { ...s(ts, 1), disks: null });
    const h = createHistory({ db, now: () => t });
    expect(h.query('5m').map((x) => x.ts)).toEqual([t - 200_000, t - 100]);
    expect(h.query('1h')).toHaveLength(3);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    db.close();
    h.add(emptyTelemetry());
    expect(() => h.flush()).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('GET /api/telemetry/history', () => {
  let app: FastifyInstance;
  afterEach(() => app.close());

  it('validates the range', async () => {
    const db = openDb(':memory:');
    const history = createHistory({ db });
    const TOKEN = 'h'.repeat(64);
    app = await buildApp({
      db, bus: createBus(), token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '.', checkAutostart: async () => false,
      services: { projects: { state: () => ({ roots: [], projects: [] }) } as never, settings: () => repo.getSettings(db), openExternal: async () => 'ok', onSettings: () => {}, history },
    });
    const get = (q: string) => app.inject({ method: 'GET', url: `/api/telemetry/history${q}`, headers: { cookie: `devhub=${TOKEN}` } });
    expect((await get('?range=1h')).json()).toEqual([]);
    expect((await get('?range=7d')).statusCode).toBe(400);
    expect((await get('')).statusCode).toBe(400);
  });
});
```

The route test passes a stub registry cast with `as never` because `registerProjectRoutes` only reads it lazily inside handlers that this test does not call.

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/telemetry/history.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `server/telemetry/history.ts`**

```ts
import type { HistoryRange, Sample, Telemetry } from '../../shared/types.ts';
import type { Db } from '../db.ts';
import * as repo from '../repo.ts';

export const RANGE_MS: Record<HistoryRange, number> = { '5m': 300_000, '1h': 3_600_000, '24h': 86_400_000 };

export function downsample(rows: Sample[], max: number): Sample[] {
  if (rows.length <= max) return rows;
  const size = Math.ceil(rows.length / max);
  const out: Sample[] = [];
  for (let i = 0; i < rows.length; i += size) {
    const b = rows.slice(i, i + size);
    const avg = (f: (x: Sample) => number) => b.reduce((a, x) => a + f(x), 0) / b.length;
    const last = b[b.length - 1];
    out.push({
      ts: last.ts,
      cpu: Math.round(avg((x) => x.cpu) * 10) / 10,
      ramUsed: Math.round(avg((x) => x.ramUsed)),
      ramTotal: last.ramTotal,
      netRx: Math.round(avg((x) => x.netRx)),
      netTx: Math.round(avg((x) => x.netTx)),
    });
  }
  return out;
}

export type History = { add(t: Telemetry): void; flush(): void; prune(): void; query(range: HistoryRange): Sample[]; start(): () => void };

export function createHistory(d: { db: Db; now?: () => number; sampleMs?: number; pruneMs?: number; keepMs?: number }): History {
  const now = d.now ?? Date.now;
  const keepMs = d.keepMs ?? RANGE_MS['24h'];
  let acc: { cpu: number; n: number; last: Telemetry } | null = null;

  const add = (t: Telemetry) => {
    acc = acc ? { cpu: acc.cpu + t.cpu, n: acc.n + 1, last: t } : { cpu: t.cpu, n: 1, last: t };
  };
  const flush = () => {
    if (!acc) return;
    const { cpu, n, last } = acc;
    acc = null;
    try {
      repo.insertSample(d.db, {
        ts: now(), cpu: Math.round((cpu / n) * 10) / 10, ramUsed: last.ramUsed, ramTotal: last.ramTotal,
        netRx: last.netRx ?? 0, netTx: last.netTx ?? 0, disks: last.disks,
      });
    } catch (err) {
      console.warn('DEVHUB: amostra de telemetria descartada', err);
    }
  };
  const prune = () => {
    try {
      repo.pruneSamples(d.db, now() - keepMs);
    } catch (err) {
      console.warn('DEVHUB: limpeza do histórico falhou', err);
    }
  };

  return {
    add,
    flush,
    prune,
    query: (range) => downsample(repo.listSamples(d.db, now() - RANGE_MS[range]), 360),
    start() {
      const a = setInterval(flush, d.sampleMs ?? 10_000);
      const b = setInterval(prune, d.pruneMs ?? 600_000);
      return () => {
        clearInterval(a);
        clearInterval(b);
      };
    },
  };
}
```

- [ ] **Step 4: Add the route and the service field**

`server/services.ts`: `import type { History } from './telemetry/history.ts';` and add `history?: History;` to `Services`.

Create `server/telemetry/routes.ts`:

```ts
import type { FastifyInstance } from 'fastify';
import type { HistoryRange } from '../../shared/types.ts';
import type { Services } from '../services.ts';

export function registerTelemetryRoutes(app: FastifyInstance, s: Services): void {
  const history = s.history;
  if (!history) return;
  app.get<{ Querystring: { range: HistoryRange } }>(
    '/api/telemetry/history',
    { schema: { querystring: { type: 'object', required: ['range'], properties: { range: { enum: ['5m', '1h', '24h'] } } } } },
    async (req) => history.query(req.query.range),
  );
}
```

In `server/routes.ts` import it and call `registerTelemetryRoutes(app, services);` inside the `if (services)` block.

- [ ] **Step 5: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/telemetry/history.ts server/telemetry/routes.ts server/services.ts server/routes.ts tests/unit/server/telemetry/history.test.ts
git commit -m "feat(telemetry): 10 s history with 24 h retention and a downsampled history route"
```

---

### Task 13: Alerts

**Files:**
- Create: `server/telemetry/alerts.ts`
- Test: `tests/unit/server/telemetry/alerts.test.ts`

**Interfaces:**
- Consumes: `Telemetry`, `PtySessionInfo`, `NotificationKind` (Task 1).
- Produces:
  - `Notifier = (kind: NotificationKind, title: string, body: string) => void`
  - `INTERRUPTED = new Set([3221225786, -1073741510])`
  - `createAlerts(d: { notify: Notifier; now?: () => number; projectName?: (path: string) => string }): { onTelemetry(t: Telemetry): void; onSessionExit(s: PtySessionInfo): void; onKeepAwakeError(msg: string): void }`

Copy (pt-BR, exact):
- RAM: title `Memória quase cheia`, body `RAM em 93% há mais de 30 s.`
- Disk: title `Disco quase cheio`, body `C: com 8% livre (12.3 GB).`
- Script: title `dev do varzeapro caiu`, body `Código de saída 1.`
- Keep-awake: title `Manter ligado falhou`, body = the message given.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/telemetry/alerts.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { emptyTelemetry, type PtySessionInfo } from '../../../../shared/types.ts';
import { createAlerts } from '../../../../server/telemetry/alerts.ts';

const GB = 1024 ** 3;
function setup() {
  let t = 0;
  const notify = vi.fn();
  const a = createAlerts({ notify, now: () => t, projectName: (p) => (p === 'C:\\vp' ? 'varzeapro' : 'x') });
  return { a, notify, at: (ms: number) => { t = ms; } };
}

describe('RAM alert', () => {
  it('fires after 30 s above 90% and then waits 15 min', () => {
    const { a, notify, at } = setup();
    const high = emptyTelemetry({ ramUsed: 93, ramTotal: 100 });
    at(0); a.onTelemetry(high);
    at(29_000); a.onTelemetry(high);
    expect(notify).not.toHaveBeenCalled();
    at(30_000); a.onTelemetry(high);
    expect(notify).toHaveBeenCalledWith('warn', 'Memória quase cheia', 'RAM em 93% há mais de 30 s.');
    at(60_000); a.onTelemetry(high);
    expect(notify).toHaveBeenCalledTimes(1);
    at(15 * 60_000 + 30_000); a.onTelemetry(high);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('restarts the 30 s window when RAM drops', () => {
    const { a, notify, at } = setup();
    at(0); a.onTelemetry(emptyTelemetry({ ramUsed: 95, ramTotal: 100 }));
    at(20_000); a.onTelemetry(emptyTelemetry({ ramUsed: 50, ramTotal: 100 }));
    at(40_000); a.onTelemetry(emptyTelemetry({ ramUsed: 95, ramTotal: 100 }));
    at(60_000); a.onTelemetry(emptyTelemetry({ ramUsed: 95, ramTotal: 100 }));
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('disk alert', () => {
  it('fires per drive at most every 6 h', () => {
    const { a, notify, at } = setup();
    const t = emptyTelemetry({ ramTotal: 100, disks: [{ mount: 'C:', total: 150 * GB, used: 137.7 * GB }, { mount: 'D:', total: 100, used: 10 }] });
    at(0); a.onTelemetry(t);
    at(1000); a.onTelemetry(t);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('warn', 'Disco quase cheio', 'C: com 8% livre (12.3 GB).');
    at(6 * 3_600_000); a.onTelemetry(t);
    expect(notify).toHaveBeenCalledTimes(2);
  });
});

describe('script exit alert', () => {
  const s = (p: Partial<PtySessionInfo>): PtySessionInfo => ({ id: '1', projectPath: 'C:\\vp', cwd: 'C:\\vp', shell: 'powershell', title: 'dev', script: 'dev', state: 'exited', exitCode: 1, hasChildren: false, clients: 0, createdAt: 0, ...p });
  it('fires for scripts that fail, not for success, Ctrl+C or plain shells', () => {
    const { a, notify } = setup();
    a.onSessionExit(s({}));
    a.onSessionExit(s({ exitCode: 0 }));
    a.onSessionExit(s({ exitCode: 3221225786 }));
    a.onSessionExit(s({ exitCode: -1073741510 }));
    a.onSessionExit(s({ script: null }));
    expect(notify.mock.calls).toEqual([['error', 'dev do varzeapro caiu', 'Código de saída 1.']]);
  });
});

describe('keep-awake alert', () => {
  it('forwards the message', () => {
    const { a, notify } = setup();
    a.onKeepAwakeError('parou');
    expect(notify).toHaveBeenCalledWith('error', 'Manter ligado falhou', 'parou');
  });
});
```

- [ ] **Step 2: Run it to make sure it fails, then implement `server/telemetry/alerts.ts`**

Run: `npx vitest run tests/unit/server/telemetry/alerts.test.ts` — Expected: FAIL.

```ts
import { basename } from 'node:path';
import type { NotificationKind, PtySessionInfo, Telemetry } from '../../shared/types.ts';

export type Notifier = (kind: NotificationKind, title: string, body: string) => void;

/** STATUS_CONTROL_C_EXIT, unsigned and signed: the user pressed Ctrl+C. */
export const INTERRUPTED = new Set([3221225786, -1073741510]);

const RAM_SUSTAIN = 30_000;
const RAM_COOLDOWN = 15 * 60_000;
const DISK_COOLDOWN = 6 * 3_600_000;
const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);

export function createAlerts(d: { notify: Notifier; now?: () => number; projectName?: (path: string) => string }) {
  const now = d.now ?? Date.now;
  let ramHighSince: number | null = null;
  let lastRam = -Infinity;
  const lastDisk = new Map<string, number>();

  return {
    onTelemetry(t: Telemetry): void {
      const n = now();
      const pct = (t.ramUsed / t.ramTotal) * 100;
      if (pct > 90) {
        ramHighSince ??= n;
        if (n - ramHighSince >= RAM_SUSTAIN && n - lastRam >= RAM_COOLDOWN) {
          lastRam = n;
          d.notify('warn', 'Memória quase cheia', `RAM em ${Math.round(pct)}% há mais de 30 s.`);
        }
      } else {
        ramHighSince = null;
      }
      for (const disk of t.disks ?? []) {
        const free = 1 - disk.used / disk.total;
        if (free >= 0.1 || n - (lastDisk.get(disk.mount) ?? -Infinity) < DISK_COOLDOWN) continue;
        lastDisk.set(disk.mount, n);
        d.notify('warn', 'Disco quase cheio', `${disk.mount} com ${Math.round(free * 100)}% livre (${gb(disk.total - disk.used)} GB).`);
      }
    },
    onSessionExit(s: PtySessionInfo): void {
      if (!s.script || s.exitCode === null || s.exitCode === 0 || INTERRUPTED.has(s.exitCode)) return;
      const name = s.projectPath ? (d.projectName?.(s.projectPath) ?? basename(s.projectPath)) : 'terminal';
      d.notify('error', `${s.script} do ${name} caiu`, `Código de saída ${s.exitCode}.`);
    },
    onKeepAwakeError(msg: string): void {
      d.notify('error', 'Manter ligado falhou', msg);
    },
  };
}
```

Run again — Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add server/telemetry/alerts.ts tests/unit/server/telemetry/alerts.test.ts
git commit -m "feat(telemetry): RAM, disk, script-exit and keep-awake alerts"
```

---

### Task 14: Keep-awake

**Files:**
- Create: `server/keepawake.ts`
- Test: `tests/unit/server/keepawake.test.ts`

**Interfaces:**
- Consumes: `KeepAwakeMode`, `KeepAwakeState` (Task 1), `Bus`.
- Produces:
  - `Holder = { kill(): void; onExit(fn: () => void): void }`
  - `holdScript(ppid: number): string`, `spawnHolder(ppid?: number): Holder`
  - `KeepAwake = { setMode(m: KeepAwakeMode): void; setProcs(n: number): void; state(): KeepAwakeState; stop(): void }`
  - `createKeepAwake(d: { bus: Bus; mode: KeepAwakeMode; spawn?: () => Holder; onError?: (msg: string) => void; graceMs?: number; stableMs?: number; now?: () => number }): KeepAwake`
  - Error message (pt-BR, exact): `O processo que mantém o PC ligado parou de funcionar.`

Rules:
- Wanted when `mode === 'on'`, or `mode === 'auto'` and (`procs > 0` or still inside the 2 min grace that starts when `procs` drops to 0).
- Wanted and no holder → start one. Not wanted and a holder → kill it (expected exit, ignored).
- An unexpected holder exit restarts it once. A second unexpected exit within `stableMs` (60 s) of its start sets `error`, calls `onError`, and stops retrying. A holder that lived longer than `stableMs` earns a fresh retry.
- `error` clears on `setMode` and when the holder stops being wanted.
- `reason`: `manual` (mode on), `procs` (auto with processes), `grace` (auto inside the grace), `null` when inactive.
- `keepawake` events are emitted only when the state changes.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/keepawake.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeepAwakeState, WsEvent } from '../../../shared/types.ts';
import { createBus } from '../../../server/bus.ts';
import { createKeepAwake, holdScript, type Holder } from '../../../server/keepawake.ts';

type FakeHolder = Holder & { die(): void; killed: boolean };
function setup(mode: 'auto' | 'on' | 'off' = 'auto') {
  vi.useFakeTimers();
  const bus = createBus();
  const states: KeepAwakeState[] = [];
  bus.on((e: WsEvent) => { if (e.type === 'keepawake') states.push(e.data); });
  const holders: FakeHolder[] = [];
  const spawn = () => {
    let fn = () => {};
    const h: FakeHolder = { killed: false, kill: () => { h.killed = true; fn(); }, onExit: (f) => { fn = f; }, die: () => fn() };
    holders.push(h);
    return h;
  };
  const onError = vi.fn();
  const k = createKeepAwake({ bus, mode, spawn, onError, now: () => Date.now() });
  return { k, holders, states, onError };
}
afterEach(() => vi.useRealTimers());

describe('holdScript', () => {
  it('holds the display flag and watches the server pid', () => {
    const s = holdScript(1234);
    expect(s).toContain("SetThreadExecutionState([uint32]'0x80000003')");
    expect(s).toContain('Get-Process -Id 1234');
  });
});

describe('createKeepAwake', () => {
  it('starts idle in auto and publishes the initial state', () => {
    const { k, holders, states } = setup();
    expect(holders).toHaveLength(0);
    expect(states).toEqual([{ mode: 'auto', active: false, reason: null, procs: 0, error: null }]);
    expect(k.state().active).toBe(false);
  });

  it('holds while processes run and for 2 min after', async () => {
    const { k, holders, states } = setup();
    k.setProcs(2);
    expect(holders).toHaveLength(1);
    expect(states.at(-1)).toMatchObject({ active: true, reason: 'procs', procs: 2 });
    k.setProcs(0);
    expect(states.at(-1)).toMatchObject({ active: true, reason: 'grace', procs: 0 });
    await vi.advanceTimersByTimeAsync(119_000);
    expect(holders[0].killed).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(holders[0].killed).toBe(true);
    expect(states.at(-1)).toMatchObject({ active: false, reason: null });
  });

  it('follows the manual modes', () => {
    const { k, holders, states } = setup('off');
    k.setProcs(3);
    expect(holders).toHaveLength(0);
    k.setMode('on');
    expect(states.at(-1)).toMatchObject({ mode: 'on', active: true, reason: 'manual' });
    k.setMode('off');
    expect(holders[0].killed).toBe(true);
    expect(k.state().active).toBe(false);
  });

  it('restarts once, then reports the failure', async () => {
    const { k, holders, onError, states } = setup('on');
    holders[0].die();
    expect(holders).toHaveLength(2);
    holders[1].die();
    expect(holders).toHaveLength(2);
    expect(onError).toHaveBeenCalledWith('O processo que mantém o PC ligado parou de funcionar.');
    expect(states.at(-1)).toMatchObject({ active: false, error: 'O processo que mantém o PC ligado parou de funcionar.' });
    k.setMode('on');
    expect(holders).toHaveLength(3);
    expect(k.state().error).toBeNull();
  });

  it('gives a long-lived holder a fresh retry', async () => {
    const { holders, onError } = setup('on');
    holders[0].die();
    await vi.advanceTimersByTimeAsync(61_000);
    holders[1].die();
    expect(holders).toHaveLength(3);
    expect(onError).not.toHaveBeenCalled();
  });

  it('does not repeat identical states and stops cleanly', () => {
    const { k, holders, states } = setup('on');
    const n = states.length;
    k.setProcs(0);
    expect(states.length).toBe(n + 0);
    k.stop();
    expect(holders[0].killed).toBe(true);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/keepawake.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `server/keepawake.ts`**

```ts
import { spawn } from 'node:child_process';
import type { KeepAwakeMode, KeepAwakeState } from '../shared/types.ts';
import type { Bus } from './bus.ts';

export type Holder = { kill(): void; onExit(fn: () => void): void };

const FAILED = 'O processo que mantém o PC ligado parou de funcionar.';

/** ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED, held until this process ends.
 * The loop exits when the DEVHUB server is gone, because Windows does not end orphaned children. */
export const holdScript = (ppid: number): string =>
  `Add-Type -Name K -Namespace W -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; ` +
  `[void][W.K]::SetThreadExecutionState([uint32]'0x80000003'); ` +
  `while ($true) { Start-Sleep -Seconds 5; if (-not (Get-Process -Id ${Math.trunc(ppid)} -ErrorAction SilentlyContinue)) { exit } }`;

export function spawnHolder(ppid = process.pid): Holder {
  const encoded = Buffer.from(holdScript(ppid), 'utf16le').toString('base64');
  const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], { windowsHide: true, stdio: 'ignore' });
  let done = false;
  return {
    kill() {
      try {
        child.kill();
      } catch {
        // already gone
      }
    },
    onExit(fn) {
      const once = () => {
        if (done) return;
        done = true;
        fn();
      };
      child.once('exit', once);
      child.once('error', once);
    },
  };
}

export type KeepAwake = { setMode(m: KeepAwakeMode): void; setProcs(n: number): void; state(): KeepAwakeState; stop(): void };

export function createKeepAwake(d: {
  bus: Bus;
  mode: KeepAwakeMode;
  spawn?: () => Holder;
  onError?: (msg: string) => void;
  graceMs?: number;
  stableMs?: number;
  now?: () => number;
}): KeepAwake {
  const spawnIt = d.spawn ?? (() => spawnHolder());
  const graceMs = d.graceMs ?? 120_000;
  const stableMs = d.stableMs ?? 60_000;
  const now = d.now ?? Date.now;
  let mode = d.mode;
  let procs = 0;
  let graceUntil = 0;
  let holder: Holder | null = null;
  let startedAt = 0;
  let retried = false;
  let error: string | null = null;
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let last = '';

  const wanted = () => mode === 'on' || (mode === 'auto' && (procs > 0 || now() < graceUntil));
  const reason = (): KeepAwakeState['reason'] => (!holder ? null : mode === 'on' ? 'manual' : procs > 0 ? 'procs' : 'grace');
  const snapshot = (): KeepAwakeState => ({ mode, active: holder !== null, reason: reason(), procs, error });
  const publish = () => {
    const s = snapshot();
    const json = JSON.stringify(s);
    if (json === last) return;
    last = json;
    d.bus.emit({ type: 'keepawake', data: s });
  };

  const launch = () => {
    const h = spawnIt();
    holder = h;
    startedAt = now();
    h.onExit(() => {
      if (holder !== h) return; // killed on purpose
      holder = null;
      const lived = now() - startedAt;
      if (!retried || lived > stableMs) {
        retried = true;
        if (wanted() && !stopped) launch();
      } else {
        error = FAILED;
        d.onError?.(FAILED);
      }
      publish();
    });
  };

  const evaluate = () => {
    if (stopped) return;
    if (wanted()) {
      if (!holder && !error) launch();
    } else {
      if (holder) {
        const h = holder;
        holder = null;
        h.kill();
      }
      error = null;
      retried = false;
    }
    publish();
  };

  evaluate();
  return {
    setMode(m) {
      mode = m;
      error = null;
      retried = false;
      evaluate();
    },
    setProcs(n) {
      if (mode === 'auto' && procs > 0 && n === 0) {
        graceUntil = now() + graceMs;
        if (graceTimer) clearTimeout(graceTimer);
        graceTimer = setTimeout(evaluate, graceMs + 10);
      }
      procs = n;
      evaluate();
    },
    state: snapshot,
    stop() {
      stopped = true;
      if (graceTimer) clearTimeout(graceTimer);
      if (holder) {
        const h = holder;
        holder = null;
        h.kill();
      }
    },
  };
}
```

In the "restarts once" test, `setMode('on')` while `mode` is already `on` clears the error and starts a new holder: that is the user clicking the chip to try again.

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/server/keepawake.test.ts`
Expected: PASS.

- [ ] **Step 5: Check the real holder by hand once**

Run in PowerShell (the scratch check from planning):

```powershell
node -e "import('./server/keepawake.ts').then(m=>{const h=m.spawnHolder();setTimeout(()=>{h.kill();process.exit(0)},8000)})"
```

While it runs (8 s), in a second PowerShell window:

```powershell
Add-Type -Name P -Namespace W -MemberDefinition '[DllImport("powrprof.dll")] public static extern uint CallNtPowerInformation(int l, IntPtr i, uint il, out uint o, uint ol);'
$s = 0; [void][W.P]::CallNtPowerInformation(16, [IntPtr]::Zero, 0, [ref]$s, 4); "0x{0:X}" -f $s
```

Expected: the value has bit `0x2` set (for example `0x3`) while the holder runs, and not after it ends.

- [ ] **Step 6: Commit**

```bash
git add server/keepawake.ts tests/unit/server/keepawake.test.ts
git commit -m "feat(keepawake): display-required holder with auto/on/off modes, grace period and failure reporting"
```

---

### Task 15: Server wiring

**Files:**
- Modify: `server/index.ts`
- Test: `tests/unit/server/index-smoke.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 2–14.
- Produces: a running server where every E2 service is created, connected and stopped on shutdown.

Wiring rules:
- The PowerShell host and system telemetry always run (also in degraded mode).
- Everything that needs the database (registry, history, alerts that write notifications, terminal routes) is built only when `db` opened.
- `loadNodePty()` failure leaves `pty.manager = null` with the message in `pty.error`; the server still starts.
- `pty:list` events update keep-awake with the number of running sessions that have children.
- `onSettings`: rescan when the effective roots change; `setMode` when `keepAwake` changes.
- Shutdown order: stop collectors and timers, `keepAwake.stop()`, `pty.shutdown()`, `registry.stop()`, `ps.stop()`, `app.close()`, `db.close()`.

- [ ] **Step 1: Replace `server/index.ts`**

```ts
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import { allowedOrigins, buildApp } from './app.ts';
import { createBus } from './bus.ts';
import { loadConfig } from './config.ts';
import { openDb, type Db } from './db.ts';
import { createKeepAwake, type KeepAwake } from './keepawake.ts';
import { createOpener } from './projects/external.ts';
import { createGitReader } from './projects/git.ts';
import { createProjectRegistry, type ProjectRegistry } from './projects/registry.ts';
import { effectiveRoots } from './projects/roots.ts';
import { loadNodePty } from './pty/node-pty.ts';
import { createPtyManager, type PtyManager } from './pty/sessions.ts';
import { detectShells } from './pty/shells.ts';
import * as repo from './repo.ts';
import type { Services } from './services.ts';
import { isAutostartInstalled } from './system.ts';
import { createAlerts } from './telemetry/alerts.ts';
import { createHistory, type History } from './telemetry/history.ts';
import { createProcsCollector } from './telemetry/procs.ts';
import { createPsHost } from './telemetry/ps-host.ts';
import { startSystemTelemetry } from './telemetry/system.ts';

const root = resolve(import.meta.dirname, '..');
const dataDir = process.env.DEVHUB_DATA ?? join(root, 'data');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const config = loadConfig(dataDir);
const dbPath = join(dataDir, 'devhub.db');
let db: Db | null = null;
let dbError: string | undefined;
try {
  db = openDb(dbPath);
} catch (err) {
  dbError = err instanceof Error ? err.message : String(err);
  console.error(`DEVHUB: banco indisponível (${dbPath}): ${dbError}`);
}
const bus = createBus();

let registry: ProjectRegistry | null = null;
let history: History | null = null;
let keepAwake: KeepAwake | null = null;
let manager: PtyManager | null = null;
const stops: (() => void | Promise<void>)[] = [];

const alerts = createAlerts({
  notify: (kind, title, body) => {
    if (!db) return;
    bus.emit({ type: 'notification', data: repo.createNotification(db, { kind, title, body }) });
  },
  projectName: (p) => registry?.get(p)?.name ?? basename(p),
});

const ps = createPsHost();
stops.push(startSystemTelemetry({ bus, ps, onSample: (t) => { history?.add(t); alerts.onTelemetry(t); } }));

let services: Services | undefined;
if (db) {
  const store = db;
  const settings = () => repo.getSettings(store);
  registry = createProjectRegistry({
    bus,
    git: createGitReader(),
    getRoots: () => effectiveRoots(settings()),
    getPrefs: () => repo.listProjectPrefs(store),
    getLinks: () => repo.listProjectWorkspaces(store),
  });
  await registry.start();

  let ptyError: string | null = null;
  try {
    manager = createPtyManager({ spawn: await loadNodePty(), bus, onExit: (s) => alerts.onSessionExit(s) });
  } catch (err) {
    ptyError = err instanceof Error ? err.message : String(err);
    console.error(`DEVHUB: terminal indisponível: ${ptyError}`);
  }

  history = createHistory({ db: store });
  stops.push(history.start());

  const ka = createKeepAwake({ bus, mode: settings().keepAwake, onError: (m) => alerts.onKeepAwakeError(m) });
  keepAwake = ka;
  bus.on((e) => {
    if (e.type === 'pty:list') ka.setProcs(e.data.filter((s) => s.state === 'running' && s.hasChildren).length);
  });

  if (manager) stops.push(createProcsCollector({ ps, pty: manager, bus }).start());

  const reg = registry;
  let lastRoots = JSON.stringify(effectiveRoots(settings()));
  services = {
    projects: reg,
    settings,
    openExternal: createOpener(),
    onSettings: (s) => {
      const roots = JSON.stringify(effectiveRoots(s));
      if (roots !== lastRoots) {
        lastRoots = roots;
        void reg.refresh();
      }
      if (s.keepAwake !== ka.state().mode) ka.setMode(s.keepAwake);
    },
    pty: { manager, error: ptyError, shells: detectShells() },
    history,
  };
}

const app = await buildApp({ db, bus, token: config.token, allowedOrigins: allowedOrigins(config.port, process.argv.includes('--dev')), dbError, dbPath, version, dataDir, checkAutostart: isAutostartInstalled, services });

const dist = join(root, 'web', 'dist');
if (existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist, index: 'index.html' });
} else {
  app.get('/', async () => 'web/dist não encontrado. Rode "npm run build" ou use "npm run dev".');
}

await app.listen({ host: '127.0.0.1', port: config.port });
console.log(`DEVHUB pronto em http://127.0.0.1:${config.port}/auth?t=${config.token}`);

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  for (const stop of stops) await stop();
  keepAwake?.stop();
  await manager?.shutdown();
  registry?.stop();
  ps.stop();
  await app.close();
  db?.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
```

The E1 supervisor (`scripts/supervisor.ts`) prints the token line with redaction; keep the `console.log` text identical so its parser still matches.

- [ ] **Step 2: Write a smoke test that boots the real entry point**

Create `tests/unit/server/index-smoke.test.ts`:

```ts
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const data = mkdtempSync(join(tmpdir(), 'dh-smoke-'));
let child: ChildProcess | undefined;
afterAll(() => {
  child?.kill();
  rmSync(data, { recursive: true, force: true });
});

describe.runIf(process.platform === 'win32')('server entry point', () => {
  it('starts with every E2 route answering', async () => {
    child = spawn(process.execPath, [resolve('server/index.ts')], { env: { ...process.env, DEVHUB_DATA: data, DEVHUB_TOKEN: 's'.repeat(64), DEVHUB_PORT: '7797' }, stdio: 'pipe' });
    let out = '';
    child.stdout!.on('data', (d) => { out += String(d); });
    for (let i = 0; i < 100 && !out.includes('DEVHUB pronto'); i++) await new Promise((r) => setTimeout(r, 100));
    expect(out).toContain('DEVHUB pronto');
    const headers = { cookie: `devhub=${'s'.repeat(64)}` };
    const get = (p: string) => fetch(`http://127.0.0.1:7797${p}`, { headers });
    expect((await get('/api/projects')).status).toBe(200);
    expect((await get('/api/pty')).status).toBe(200);
    expect((await (await get('/api/pty/shells')).json()).map((s: { id: string }) => s.id)).toContain('powershell');
    expect((await get('/api/telemetry/history?range=5m')).status).toBe(200);
  }, 30_000);
});
```

- [ ] **Step 3: Run the tests and the typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS, including the smoke test.

- [ ] **Step 4: Run the server by hand once**

Run: `npm start`. Open the printed link. Expected: E1 desktop as before (the front has no E2 apps yet), no error in the server console. Stop with Ctrl+C and confirm the process exits within a few seconds (no PowerShell left in Task Manager after 10 s).

- [ ] **Step 5: Commit**

```bash
git add server/index.ts tests/unit/server/index-smoke.test.ts
git commit -m "feat(server): wire projects, terminal, telemetry, alerts and keep-awake into the server"
```
