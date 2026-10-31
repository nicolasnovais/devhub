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
