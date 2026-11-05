import { afterEach, describe, expect, it } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb } from '../../../../server/db.ts';
import { createEngine } from '../../../../server/gamification/engine.ts';
import { readCommits } from '../../../../server/gamification/scan.ts';
import { createGitReader } from '../../../../server/projects/git.ts';
import { createProjectRegistry } from '../../../../server/projects/registry.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';
import type { GamificationProfile } from '../../../../shared/types.ts';
import { makeRepo } from '../git/fixture.ts';

const TOKEN = 'g'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
});

async function boot(withEngine: boolean) {
  const r = makeRepo();
  const db = openDb(':memory:');
  const bus = createBus();
  const projects = createProjectRegistry({ bus, git: createGitReader(), getRoots: () => [r.base], getPrefs: () => repo.listProjectPrefs(db), getLinks: () => repo.listProjectWorkspaces(db) });
  await projects.refresh();
  const settings = () => repo.getSettings(db);
  const services = { projects, settings, openExternal: async () => 'ok', onSettings: () => {} } as unknown as Services;
  if (withEngine) {
    services.gamification = createEngine({
      db, emit: bus.emit, on: bus.on,
      projects: () => projects.state().projects,
      settings, deployments: () => [], notify: () => {}, readCommits,
    });
  }
  const app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: 't', dataDir: r.base, dbPath: ':memory:', checkAutostart: async () => false, services });
  closers.push(async () => {
    await app.close();
    projects.stop();
    for (let i = 0; ; i++) {
      try {
        r.cleanup();
        return;
      } catch (e) {
        if (i >= 10) throw e;
        await new Promise((res) => setTimeout(res, 200));
      }
    }
  });
  return { r, app };
}

describe('gamification routes', () => {
  it('refuses an unauthenticated request', async () => {
    const { app } = await boot(true);
    expect((await app.inject({ url: '/api/gamification/profile' })).statusCode).toBe(401);
  });

  it('serves a profile', async () => {
    const { app } = await boot(true);
    const res = await app.inject({ url: '/api/gamification/profile', headers });
    expect(res.statusCode).toBe(200);
    const p = res.json<GamificationProfile>();
    expect(p).toMatchObject({ xp: 0, level: 1, rank: 'Novato' });
    expect(p.heatmap).toHaveLength(365);
    expect(p.achievements).toHaveLength(17);
  });

  it('POST scans real commits and never leaks the author email', async () => {
    const { r, app } = await boot(true);
    const first = await app.inject({ method: 'POST', url: '/api/gamification/sync', headers });
    expect(first.statusCode).toBe(200);
    expect(first.json<GamificationProfile>().xp).toBe(0);
    await new Promise((res) => setTimeout(res, 1100)); // commit dates have 1 s resolution
    r.sh('commit', '--allow-empty', '-qm', 'after start');
    const res = await app.inject({ method: 'POST', url: '/api/gamification/sync', headers });
    expect(res.statusCode).toBe(200);
    expect(res.json<GamificationProfile>().xp).toBe(10);
    expect(res.body).not.toContain('t@t.t');
  });

  it('answers 503 in pt-BR without the engine', async () => {
    const { app } = await boot(false);
    for (const [method, url] of [['GET', '/api/gamification/profile'], ['POST', '/api/gamification/sync']] as const) {
      const res = await app.inject({ method, url, headers });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ error: 'unavailable', message: 'Gamificação indisponível.' });
    }
  });

  it('answers 503 db_unavailable when the database failed to open', async () => {
    const app = await buildApp({ db: null, dbError: 'x', dbPath: 'C:/x.db', bus: createBus(), token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: 't', dataDir: '/tmp', checkAutostart: async () => false });
    closers.push(() => app.close());
    for (const [method, url] of [['GET', '/api/gamification/profile'], ['POST', '/api/gamification/sync']] as const) {
      const res = await app.inject({ method, url, headers });
      expect(res.statusCode).toBe(503);
    }
  });

  it('stores gamificationEmails and rejects 11 of them', async () => {
    const { app } = await boot(true);
    const ok = await app.inject({ method: 'PUT', url: '/api/settings', headers, payload: { gamificationEmails: ['a@b.c'] } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().gamificationEmails).toEqual(['a@b.c']);
    const bad = await app.inject({ method: 'PUT', url: '/api/settings', headers, payload: { gamificationEmails: Array.from({ length: 11 }, (_, i) => `u${i}@b.c`) } });
    expect(bad.statusCode).toBe(400);
  });
});
