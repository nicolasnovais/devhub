import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb, type Db } from '../../../../server/db.ts';
import { createProjectRegistry } from '../../../../server/projects/registry.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';

const TOKEN = 'p'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const base = mkdtempSync(join(tmpdir(), 'dh-proutes-'));
const root = join(base, 'root');
mkdirSync(join(root, 'alpha'), { recursive: true });
writeFileSync(join(root, 'alpha', 'package.json'), '{"scripts":{"dev":"vite"}}');
const outside = join(base, 'Outside');
mkdirSync(outside);
afterAll(() => rmSync(base, { recursive: true, force: true }));

let app: FastifyInstance;
let db: Db;
let services: Services;
beforeEach(async () => {
  db = openDb(':memory:');
  const bus = createBus();
  const projects = createProjectRegistry({
    bus, getRoots: () => [root], getPrefs: () => repo.listProjectPrefs(db), getLinks: () => repo.listProjectWorkspaces(db),
    git: { read: vi.fn(), invalidate: vi.fn(), cached: () => undefined }, watch: () => ({ close() {} }), emitDelayMs: 0,
  });
  await projects.refresh();
  services = { projects, settings: () => repo.getSettings(db), openExternal: vi.fn(async () => 'ok' as const), onSettings: vi.fn() };
  app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '.', checkAutostart: async () => false, services });
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) => app.inject({ method, url, headers, payload: payload as object });
const alpha = () => join(root, 'alpha');

describe('/api/projects', () => {
  it('lists, pins and hides', async () => {
    const list = (await call('GET', '/api/projects')).json();
    expect(list.roots).toEqual([{ path: root, ok: true }]);
    expect(list.projects.map((p: { name: string }) => p.name)).toEqual(['alpha']);
    expect((await call('PATCH', '/api/projects', { path: alpha(), pinned: true })).json().pinned).toBe(true);
    expect((await call('PATCH', '/api/projects', { path: alpha(), hidden: true })).json()).toMatchObject({ pinned: true, hidden: true });
    expect((await call('PATCH', '/api/projects', { path: join(root, 'nope'), pinned: true })).statusCode).toBe(404);
    expect((await call('PATCH', '/api/projects', { path: alpha() })).statusCode).toBe(400);
    expect((await call('PATCH', '/api/projects', { path: alpha(), evil: 1 })).statusCode).toBe(400);
  });

  it('adds and removes extra folders', async () => {
    expect((await call('POST', '/api/projects/extra', { path: join(base, 'missing') })).statusCode).toBe(400);
    const added = await call('POST', '/api/projects/extra', { path: outside });
    expect(added.statusCode).toBe(201);
    expect(added.json()).toMatchObject({ name: 'Outside', extra: true, hidden: false });
    expect(services.projects.allowedDirs()).toContain(added.json().path);
    expect((await call('DELETE', '/api/projects/extra', { path: outside })).statusCode).toBe(204);
    expect((await call('DELETE', '/api/projects/extra', { path: outside })).statusCode).toBe(404);
    expect((await call('GET', '/api/projects')).json().projects).toHaveLength(1);
  });

  it('links a workspace and forgets it when the workspace is deleted', async () => {
    const ws = repo.createWorkspace(db, 'alpha');
    expect((await call('PUT', '/api/projects/workspace', { path: alpha(), workspaceId: 'nope' })).statusCode).toBe(404);
    expect((await call('PUT', '/api/projects/workspace', { path: alpha(), workspaceId: ws.id })).statusCode).toBe(204);
    expect(services.projects.get(alpha())!.workspaceId).toBe(ws.id);
    expect((await call('DELETE', `/api/workspaces/${ws.id}`)).statusCode).toBe(204);
    expect(services.projects.get(alpha())!.workspaceId).toBeNull();
  });

  it('opens registered projects only', async () => {
    expect((await call('POST', '/api/projects/open-external', { path: alpha(), target: 'vscode' })).statusCode).toBe(204);
    expect(services.openExternal).toHaveBeenCalledWith('vscode', expect.stringMatching(/alpha$/));
    expect((await call('POST', '/api/projects/open-external', { path: 'C:\\Windows', target: 'explorer' })).statusCode).toBe(404);
    expect((await call('POST', '/api/projects/open-external', { path: alpha(), target: 'cmd' })).statusCode).toBe(400);
    vi.mocked(services.openExternal).mockResolvedValueOnce('not_found');
    expect((await call('POST', '/api/projects/open-external', { path: alpha(), target: 'vscode' })).statusCode).toBe(404);
  });

  it('rescans and calls the settings hook', async () => {
    expect((await call('POST', '/api/projects/rescan')).json().projects).toHaveLength(1);
    await call('PUT', '/api/settings', { keepAwake: 'off' });
    expect(services.onSettings).toHaveBeenCalledWith(expect.objectContaining({ keepAwake: 'off' }));
  });

  it('requires the cookie', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/projects' })).statusCode).toBe(401);
  });
});
