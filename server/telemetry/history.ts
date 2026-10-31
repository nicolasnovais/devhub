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
