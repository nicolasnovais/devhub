import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ALLOWED_ORIGINS, buildApp } from '../../../server/app.ts';
import { createBus, type Bus } from '../../../server/bus.ts';
import { openDb } from '../../../server/db.ts';
import { emptyTelemetry } from '../../../shared/types.ts';

const TOKEN = 'w'.repeat(64);
let app: FastifyInstance;
let bus: Bus;
beforeEach(async () => {
  bus = createBus();
  app = await buildApp({ db: openDb(':memory:'), bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '.', checkAutostart: async () => false });
  await app.ready();
});
afterEach(() => app.close());

const nextMessage = (ws: { once(ev: 'message', fn: (d: Buffer) => void): void }) =>
  new Promise<unknown>((resolve) => ws.once('message', (d) => resolve(JSON.parse(String(d)))));

describe('/ws', () => {
  it('rejects connections without the cookie', async () => {
    await expect(app.injectWS('/ws')).rejects.toThrow();
  });

  it('sends the last telemetry on connect and streams bus events', async () => {
    const t = { type: 'telemetry' as const, data: emptyTelemetry({ cpu: 10, ramUsed: 1, ramTotal: 2, ts: 1 }) };
    bus.emit(t);
    let first: Promise<unknown> | undefined;
    const ws = await app.injectWS('/ws', { headers: { cookie: `devhub=${TOKEN}` } }, { onInit: (sock) => { first = nextMessage(sock); } });
    expect(await first).toEqual(t);
    const n = { type: 'notification' as const, data: { id: '1', kind: 'info' as const, title: 'a', body: '', createdAt: 'x', read: false } };
    const pending = nextMessage(ws);
    bus.emit(n);
    expect(await pending).toEqual(n);
    ws.terminate();
  });

  it('replays the last E2 events in a fixed order', async () => {
    bus.emit({ type: 'keepawake', data: { mode: 'auto', active: false, reason: null, procs: 0, error: null } });
    bus.emit({ type: 'projects', data: { roots: [], projects: [] } });
    const got: string[] = [];
    let done!: () => void;
    const all = new Promise<void>((r) => { done = r; });
    const ws = await app.injectWS('/ws', { headers: { cookie: `devhub=${TOKEN}` } }, {
      onInit: (sock) => sock.on('message', (d: Buffer) => { got.push(JSON.parse(String(d)).type); if (got.length === 2) done(); }),
    });
    await all;
    expect(got).toEqual(['projects', 'keepawake']);
    ws.terminate();
  });

  it('forwards files:changed only for what the socket watches', async () => {
    const got: unknown[] = [];
    const ws = await app.injectWS('/ws', { headers: { cookie: `devhub=${TOKEN}` } }, { onInit: (sock) => sock.on('message', (d: Buffer) => got.push(JSON.parse(String(d)))) });
    ws.send(JSON.stringify({ type: 'files:watching', dirs: ['C:\\R\\src'], files: [] }));
    await new Promise((r) => setTimeout(r, 50));
    bus.emit({ type: 'files:changed', data: { root: 'C:\\R', paths: ['C:\\R\\other.ts'] } });
    bus.emit({ type: 'files:changed', data: { root: 'C:\\R', paths: ['C:\\R\\src\\a.ts', 'C:\\R\\other.ts'] } });
    await new Promise((r) => setTimeout(r, 50));
    expect(got).toEqual([{ type: 'files:changed', data: { root: 'C:\\R', paths: ['C:\\R\\src\\a.ts'] } }]);
    ws.terminate();
  });
});
