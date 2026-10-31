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

export type ChildLike = { stdin: Writable; stdout: Readable; on(ev: 'exit' | 'error', fn: () => void): unknown; kill(): unknown };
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
    let c: ChildLike;
    try {
      c = spawnChild();
    } catch {
      child = null;
      scheduleRestart();
      return;
    }
    child = c;
    timeouts = 0;
    c.stdout.setEncoding?.('utf8');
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
    const onGone = () => {
      if (child !== c) return; // recycled, stopped, or already handled
      child = null;
      failAll('ps_host_exited');
      scheduleRestart();
    };
    c.on('exit', onGone);
    c.on('error', onGone);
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
