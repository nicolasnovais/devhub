import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb } from '../../../../server/db.ts';
import { createGitService } from '../../../../server/git/service.ts';
import { createGitReader } from '../../../../server/projects/git.ts';
import { createProjectRegistry } from '../../../../server/projects/registry.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';
import { makeRepo } from './fixture.ts';

const TOKEN = 'g'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
let r: ReturnType<typeof makeRepo>;
let app: FastifyInstance;
let projects: ReturnType<typeof createProjectRegistry>;
const onChanged = vi.fn();

beforeEach(async () => {
  r = makeRepo();
  onChanged.mockClear();
  const db = openDb(':memory:');
  const bus = createBus();
  projects = createProjectRegistry({ bus, git: createGitReader(), getRoots: () => [r.base], getPrefs: () => repo.listProjectPrefs(db), getLinks: () => repo.listProjectWorkspaces(db) });
  await projects.refresh();
  const services = { projects, settings: () => repo.getSettings(db), openExternal: vi.fn(), onSettings: vi.fn(), git: createGitService({ bus, link: () => null, onChanged }) } as unknown as Services;
  app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: 't', dataDir: r.base, dbPath: ':memory:', checkAutostart: async () => false, services });
});
afterEach(async () => {
  await app.close();
  projects.stop();
  // A git process started by the registry's .git watcher may still hold the folder for a moment on Windows.
  for (let i = 0; ; i++) {
    try {
      r.cleanup();
      break;
    } catch (e) {
      if (i >= 10) throw e;
      await new Promise((res) => setTimeout(res, 200));
    }
  }
});

const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, payload });
const get = (url: string) => app.inject({ method: 'GET', url, headers });
const q = (p: string) => encodeURIComponent(p);

describe('git routes', () => {
  it('answers 404 for a path outside the registry', async () => {
    expect((await get(`/api/git/status?path=${q('C:\\Windows')}`)).statusCode).toBe(404);
    expect((await get('/api/git/status')).statusCode).toBe(404);
    expect((await post('/api/git/commit', { path: 'C:\\Windows', message: 'x' })).statusCode).toBe(404);
  });

  it('refuses a request without the cookie', async () => {
    expect((await app.inject({ method: 'GET', url: `/api/git/status?path=${q(r.dir)}` })).statusCode).toBe(401);
  });

  it('stages, commits and notifies', async () => {
    r.write('n.txt', 'n\n');
    expect((await post('/api/git/stage', { path: r.dir, files: ['n.txt'] })).statusCode).toBe(204);
    expect((await post('/api/git/commit', { path: r.dir, message: 'feat: n' })).statusCode).toBe(200);
    expect(r.sh('log', '-1', '--format=%s').trim()).toBe('feat: n');
    expect(onChanged).toHaveBeenCalled();
    expect((await get(`/api/git/status?path=${q(r.dir)}`)).json().ahead).toBe(1);
  });

  it('answers 409 for a stale hunk', async () => {
    r.write('a.txt', 'x\n');
    const res = await post('/api/git/stage-hunk', { path: r.dir, file: 'a.txt', hunk: 0, diffHash: 'f'.repeat(64) });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('stale');
  });

  it('answers 400 for an unsafe file', async () => {
    expect((await post('/api/git/stage', { path: r.dir, files: ['../x'] })).statusCode).toBe(400);
  });

  it('blocks a production push without the project name', async () => {
    r.write('vercel.json', '{}');
    r.sh('add', '-A');
    r.sh('commit', '-qm', 'v');
    const before = r.sh('ls-remote', 'origin', 'main');
    const bad = await post('/api/git/push', { path: r.dir });
    expect(bad.statusCode).toBe(428);
    expect(bad.json().guard.level).toBe('production');
    expect((await post('/api/git/push', { path: r.dir, confirmName: 'WRONG' })).statusCode).toBe(428);
    expect(r.sh('ls-remote', 'origin', 'main')).toBe(before);
    expect((await post('/api/git/push', { path: r.dir, confirmName: 'work' })).statusCode).toBe(200);
    expect(r.sh('ls-remote', 'origin', 'main')).not.toBe(before);
  });

  it('serves diff, log, show, branches and preview', async () => {
    r.write('a.txt', 'z\n');
    expect((await get(`/api/git/diff?path=${q(r.dir)}&file=a.txt&staged=false`)).json().file).toBe('a.txt');
    const [c] = (await get(`/api/git/log?path=${q(r.dir)}&skip=0`)).json();
    expect((await get(`/api/git/show?path=${q(r.dir)}&hash=${c.hash}`)).statusCode).toBe(200);
    expect((await get(`/api/git/branches?path=${q(r.dir)}`)).json().length).toBeGreaterThan(0);
    expect((await get(`/api/git/push-preview?path=${q(r.dir)}`)).json().target).toBe('main');
  });

  it('creates and switches branches', async () => {
    expect((await post('/api/git/branch', { path: r.dir, name: 'dev' })).statusCode).toBe(204);
    expect((await post('/api/git/switch', { path: r.dir, name: 'main' })).statusCode).toBe(204);
  });
});
