import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ALLOWED_ORIGINS, buildApp } from '../../../server/app.ts';
import { createBus, type Bus } from '../../../server/bus.ts';
import { openDb } from '../../../server/db.ts';
import type { WsEvent } from '../../../shared/types.ts';

const TOKEN = 'k'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
let app: FastifyInstance;
let bus: Bus;
beforeEach(async () => {
  bus = createBus();
  app = await buildApp({ db: openDb(':memory:'), bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: 'C:/dh/data', checkAutostart: async () => true });
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
  app.inject({ method, url, headers, payload: payload as object });

describe('settings', () => {
  it('reads defaults and accepts known keys only', async () => {
    expect((await call('GET', '/api/settings')).json().quality).toBe('auto');
    expect((await call('PUT', '/api/settings', { quality: 'eco' })).json().quality).toBe('eco');
    expect((await call('PUT', '/api/settings', { hacker: 1 })).statusCode).toBe(400);
    expect((await call('PUT', '/api/settings', { volume: 3 })).statusCode).toBe(400);
  });
  it('accepts the E3 keys and refuses out-of-range values', async () => {
    expect((await call('PUT', '/api/settings', { fileRoots: ['C:\\Docs'], editorFontSize: 16, editorTabSize: 4, editorWrap: true, showHidden: true })).statusCode).toBe(200);
    expect((await call('PUT', '/api/settings', { editorFontSize: 40 })).statusCode).toBe(400);
    expect((await call('PUT', '/api/settings', { editorTabSize: 3 })).statusCode).toBe(400);
  });
  it('accepts the E2 keys', async () => {
    const r = await call('PUT', '/api/settings', { projectRoots: ['C:\\Code'], defaultShell: 'gitbash', keepAwake: 'off' });
    expect(r.json()).toMatchObject({ projectRoots: ['C:\\Code'], defaultShell: 'gitbash', keepAwake: 'off' });
    expect((await call('PUT', '/api/settings', { keepAwake: 'sempre' })).statusCode).toBe(400);
    expect((await call('PUT', '/api/settings', { projectRoots: [''] })).statusCode).toBe(400);
  });
});

describe('workspaces', () => {
  it('runs the full lifecycle', async () => {
    const [geral] = (await call('GET', '/api/workspaces')).json();
    const created = await call('POST', '/api/workspaces', { name: 'varzeapro' });
    expect(created.statusCode).toBe(201);
    const vp = created.json();
    expect((await call('POST', '/api/workspaces', { name: '' })).statusCode).toBe(400);
    expect((await call('PATCH', `/api/workspaces/${vp.id}`, { name: 'VP' })).json().name).toBe('VP');
    expect((await call('PATCH', '/api/workspaces/nope', { name: 'x' })).statusCode).toBe(404);

    const rows = [{ id: 'w1', appId: 'settings', x: 0.1, y: 0.1, w: 0.4, h: 0.5, z: 0, state: 'normal', snap: null, props: {} }];
    expect((await call('PUT', `/api/workspaces/${vp.id}/windows`, rows)).statusCode).toBe(204);
    expect((await call('GET', `/api/workspaces/${vp.id}/windows`)).json()).toEqual(rows);
    expect((await call('PUT', `/api/workspaces/${vp.id}/windows`, [{ ...rows[0], state: 'flying' }])).statusCode).toBe(400);
    expect((await call('PUT', '/api/workspaces/nope/windows', rows)).statusCode).toBe(404);

    expect((await call('DELETE', `/api/workspaces/${geral.id}`)).statusCode).toBe(204);
    const last = await call('DELETE', `/api/workspaces/${vp.id}`);
    expect(last.statusCode).toBe(409);
    expect(last.json()).toEqual({ error: 'last_workspace' });
  });
});

describe('notifications', () => {
  it('creates, broadcasts, lists and marks read', async () => {
    const seen: WsEvent[] = [];
    bus.on((e) => seen.push(e));
    const res = await call('POST', '/api/notifications', { kind: 'warn', title: 'Oi', body: 'corpo' });
    expect(res.statusCode).toBe(201);
    const n = res.json();
    expect(seen).toEqual([{ type: 'notification', data: n }]);
    expect((await call('GET', '/api/notifications')).json()).toHaveLength(1);
    expect((await call('PATCH', `/api/notifications/${n.id}`, { read: true })).json().read).toBe(true);
    expect((await call('PATCH', '/api/notifications/nope', { read: true })).statusCode).toBe(404);
    expect((await call('POST', '/api/notifications', { kind: 'boom', title: 'x', body: '' })).statusCode).toBe(400);
  });
});

describe('system', () => {
  it('reports version, data dir and autostart', async () => {
    expect((await call('GET', '/api/system')).json()).toMatchObject({ version: '0.1.0', dataDir: 'C:/dh/data', autostart: true });
  });
});
