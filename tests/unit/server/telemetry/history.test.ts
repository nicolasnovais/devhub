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
