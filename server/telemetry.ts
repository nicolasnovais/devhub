import os from 'node:os';
import type { Bus } from './bus.ts';
import { emptyTelemetry } from '../shared/types.ts';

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
    bus.emit({ type: 'telemetry', data: emptyTelemetry({ cpu: cpuPercent(prev, next), ramUsed: ramTotal - os.freemem(), ramTotal, ts: Date.now() }) });
    prev = next;
  }, intervalMs);
  return () => clearInterval(timer);
}
