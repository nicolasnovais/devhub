import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb } from '../../../../server/db.ts';
import { createPoller } from '../../../../server/deploy/poller.ts';
import { createTokenStore } from '../../../../server/deploy/secrets.ts';
import { VercelError } from '../../../../server/deploy/vercel.ts';
import { createGitService } from '../../../../server/git/service.ts';
import { createGitReader } from '../../../../server/projects/git.ts';
import { createProjectRegistry } from '../../../../server/projects/registry.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';
import { makeRepo } from '../git/fixture.ts';

const TOKEN = 'g'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const fake = { protect: async (s: string) => `x${s}`, unprotect: async (s: string) => s.slice(1) };
const fakeClient = { user: vi.fn(async () => 'nico'), projects: vi.fn(async () => []), deployments: vi.fn(async () => []), log: vi.fn(async () => 'log') };
let r: ReturnType<typeof makeRepo>;
let app: FastifyInstance;
let projects: ReturnType<typeof createProjectRegistry>;
let services: Services;

beforeEach(async () => {
  r = makeRepo();
  fakeClient.user.mockReset().mockResolvedValue('nico');
  fakeClient.projects.mockReset().mockResolvedValue([]);
  fakeClient.log.mockReset().mockResolvedValue('log');
  const db = openDb(':memory:');
  const bus = createBus();
  projects = createProjectRegistry({ bus, git: createGitReader(), getRoots: () => [r.base], getPrefs: () => repo.listProjectPrefs(db), getLinks: () => repo.listProjectWorkspaces(db) });
  await projects.refresh();
  const tokens = createTokenStore({ file: join(r.base, 't.bin'), cipher: fake });
  const makeClient = () => fakeClient as never;
  const poller = createPoller({
    links: () => repo.listDeployLinks(db),
    client: async () => ((await tokens.get()) ? makeClient() : null),
    projectName: () => 'p',
    notify: vi.fn(),
    emit: vi.fn(),
  });
  services = {
    projects,
    settings: () => repo.getSettings(db),
    openExternal: vi.fn(),
    onSettings: vi.fn(),
    git: createGitService({ bus, link: () => null, onChanged: vi.fn() }),
    deploy: { tokens, makeClient, poller, error: null },
  } as unknown as Services;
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

const put = (url: string, payload: object) => app.inject({ method: 'PUT', url, headers, payload });
const get = (url: string) => app.inject({ method: 'GET', url, headers });
const q = (p: string) => encodeURIComponent(p);

describe('deploy routes', () => {
  it('never returns the token', async () => {
    expect((await put('/api/deploy/token', { token: 'SECRET-TOKEN' })).statusCode).toBe(200);
    const res = await get('/api/deploy/token');
    expect(res.json()).toEqual({ configured: true, user: 'nico', error: null, invalid: false });
    expect(res.body).not.toContain('SECRET');
    expect((await get('/api/settings')).body).not.toContain('SECRET');
  });

  it('redacts the token from the error of GET /token', async () => {
    await put('/api/deploy/token', { token: 'SECRET-TOKEN' });
    fakeClient.user.mockRejectedValueOnce(new Error('network down SECRET-TOKEN'));
    const res = await get('/api/deploy/token');
    expect(res.json().error).toBe('network down ***');
    expect(res.body).not.toContain('SECRET');
  });

  it('refuses a token the API rejects and stores nothing', async () => {
    fakeClient.user.mockRejectedValueOnce(new VercelError(403, 'no'));
    expect((await put('/api/deploy/token', { token: 'BAD-TOKEN' })).statusCode).toBe(400);
    expect((await get('/api/deploy/token')).json().configured).toBe(false);
  });

  it('suggests the link from the origin url', async () => {
    r.sh('remote', 'set-url', 'origin', 'https://github.com/o/r.git');
    await put('/api/deploy/token', { token: 'TOKEN-123' });
    fakeClient.projects.mockResolvedValue([{ id: 'p', name: 'r', teamId: null, repo: 'o/r', productionBranch: 'main' }] as never);
    expect((await get(`/api/deploy/projects?path=${q(r.dir)}`)).json().suggested).toBe('p');
  });

  it('answers 502 with a redacted message when Vercel fails', async () => {
    await put('/api/deploy/token', { token: 'TOKEN-123' });
    fakeClient.projects.mockRejectedValue(new Error('fetch failed TOKEN-123'));
    const res = await get(`/api/deploy/projects?path=${q(r.dir)}`);
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: 'vercel_error', message: 'fetch failed ***' });
    fakeClient.log.mockRejectedValue(new Error('boom'));
    const log = await get(`/api/deploy/deployments/d1/log?path=${q(r.dir)}`);
    expect(log.statusCode).toBe(502);
    expect(log.json().error).toBe('vercel_error');
  });

  it('flags only a 401 or 403 as an invalid token', async () => {
    await put('/api/deploy/token', { token: 'TOKEN-123' });
    fakeClient.user.mockRejectedValueOnce(new VercelError(401, 'expired'));
    expect((await get('/api/deploy/token')).json()).toEqual({ configured: true, user: null, error: 'expired', invalid: true });
    fakeClient.user.mockRejectedValueOnce(new VercelError(403, 'forbidden'));
    expect((await get('/api/deploy/token')).json().invalid).toBe(true);
    fakeClient.user.mockRejectedValueOnce(new VercelError(500, 'down'));
    expect((await get('/api/deploy/token')).json()).toEqual({ configured: true, user: null, error: 'down', invalid: false });
    fakeClient.user.mockRejectedValueOnce(new Error('fetch failed'));
    expect((await get('/api/deploy/token')).json().invalid).toBe(false);
  });

  describe('when DPAPI fails', () => {
    beforeEach(async () => {
      await put('/api/deploy/token', { token: 'TOKEN-123' });
      vi.spyOn(services.deploy!.tokens, 'get').mockRejectedValue(new Error('DPAPI indisponível'));
    });

    it('returns the error from GET /token', async () => {
      const res = await get('/api/deploy/token');
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ configured: true, user: null, error: 'DPAPI indisponível', invalid: false });
    });

    it('answers 502 with the message in /projects and /log', async () => {
      const projectsRes = await get(`/api/deploy/projects?path=${q(r.dir)}`);
      expect(projectsRes.statusCode).toBe(502);
      expect(projectsRes.json()).toEqual({ error: 'vercel_error', message: 'DPAPI indisponível' });
      const log = await get(`/api/deploy/deployments/d1/log?path=${q(r.dir)}`);
      expect(log.statusCode).toBe(502);
      expect(log.json()).toEqual({ error: 'vercel_error', message: 'DPAPI indisponível' });
    });
  });

  it('forgets the cached deployments only when the Vercel project changes', async () => {
    const forget = vi.spyOn(services.deploy!.poller, 'forget');
    const link = { path: r.dir, vercelProjectId: 'p', vercelProjectName: 'r', vercelTeamId: null, productionBranch: 'main', supabaseRef: null };
    await put('/api/deploy/link', link);
    forget.mockClear();
    await put('/api/deploy/link', { ...link, supabaseRef: 'abcdefghijklmnopqrst' });
    expect(forget).not.toHaveBeenCalled();
    await put('/api/deploy/link', { ...link, vercelProjectId: 'p2' });
    expect(forget).toHaveBeenCalledTimes(1);
    await put('/api/deploy/link', { ...link, vercelProjectId: null, vercelProjectName: null, productionBranch: null, supabaseRef: 'abcdefghijklmnopqrst' });
    expect(forget).toHaveBeenCalledTimes(2);
    expect((await get(`/api/deploy/link?path=${q(r.dir)}`)).json()).toMatchObject({ vercelProjectId: null, supabaseRef: 'abcdefghijklmnopqrst' });
  });

  it('stores a link and validates the Supabase ref', async () => {
    const link = { path: r.dir, vercelProjectId: 'p', vercelProjectName: 'r', vercelTeamId: null, productionBranch: 'main', supabaseRef: 'abcdefghijklmnopqrst' };
    expect((await put('/api/deploy/link', link)).statusCode).toBe(200);
    expect((await put('/api/deploy/link', { ...link, supabaseRef: '../x' })).statusCode).toBe(400);
    expect((await get(`/api/deploy/link?path=${q(r.dir)}`)).json().supabaseRef).toBe('abcdefghijklmnopqrst');
  });

  it('marks one or all migrations and unmarks', async () => {
    r.write('supabase/migrations/0001.sql', 'a');
    r.write('supabase/migrations/0002.sql', 'b');
    expect((await put('/api/deploy/migrations/mark', { path: r.dir, file: '0001.sql' })).statusCode).toBe(204);
    let rows = (await get(`/api/deploy/migrations?path=${q(r.dir)}`)).json().rows;
    expect(rows.map((x: { state: string }) => x.state)).toEqual(['applied', 'pending']);
    await put('/api/deploy/migrations/mark', { path: r.dir });
    rows = (await get(`/api/deploy/migrations?path=${q(r.dir)}`)).json().rows;
    expect(rows.every((x: { state: string }) => x.state === 'applied')).toBe(true);
    await app.inject({ method: 'DELETE', url: '/api/deploy/migrations/mark', headers, payload: { path: r.dir, file: '0001.sql' } });
    rows = (await get(`/api/deploy/migrations?path=${q(r.dir)}`)).json().rows;
    expect(rows[0].state).toBe('pending');
  });

  it('refuses to mark an unknown file', async () => {
    r.write('supabase/migrations/0001.sql', 'a');
    expect((await put('/api/deploy/migrations/mark', { path: r.dir, file: '../../x.sql' })).statusCode).toBe(404);
  });

  it('answers 503 when the deploy module failed', async () => {
    services.deploy = { error: 'DPAPI indisponível' } as never;
    expect((await get('/api/deploy/token')).statusCode).toBe(503);
  });

  it('answers 404 for a project outside the registry', async () => {
    expect((await get(`/api/deploy/migrations?path=${q('C:\\Windows')}`)).statusCode).toBe(404);
  });
});
