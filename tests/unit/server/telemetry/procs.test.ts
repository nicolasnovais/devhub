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

  it('emits one empty snapshot after the last session ends, then stays quiet', async () => {
    const sessions = [session('s1', null)];
    const { c, snaps } = setup(sessions, [row(10, 1, 'powershell.exe')], []);
    await c.tick();
    expect(snaps).toHaveLength(1);
    sessions.length = 0;
    await c.tick();
    expect(snaps).toHaveLength(2);
    expect(snaps[1]).toEqual({ available: true, sessions: {} });
    await c.tick();
    expect(snaps).toHaveLength(2);
  });

  it('reports the host as unavailable', async () => {
    const { c, snaps } = setup([session('s1', null)], [], [], true);
    await c.tick();
    expect(snaps[0]).toEqual({ available: false, sessions: {} });
  });
});
