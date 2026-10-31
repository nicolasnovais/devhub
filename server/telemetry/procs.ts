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
