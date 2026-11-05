import type { FastifyInstance } from 'fastify';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb } from '../../../../server/db.ts';
import { createGitReader } from '../../../../server/projects/git.ts';
import { createProjectRegistry } from '../../../../server/projects/registry.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';
import { rgBinary } from '../../../../server/files/rg.ts';
import { makeRepo } from '../git/fixture.ts';

const TOKEN = 'g'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };

/** A real app over a real temporary repository at `r.dir`, known to the registry as a project. */
export async function missionHarness() {
  const r = makeRepo();
  const db = openDb(':memory:');
  const bus = createBus();
  const events: string[] = [];
  bus.on((e) => events.push(e.type));
  const projects = createProjectRegistry({ bus, git: createGitReader(), getRoots: () => [r.base], getPrefs: () => repo.listProjectPrefs(db), getLinks: () => repo.listProjectWorkspaces(db) });
  await projects.refresh();
  const { path: rg, error: rgError } = await rgBinary();
  const services = { projects, settings: () => repo.getSettings(db), openExternal: async () => 'ok', onSettings: () => {}, files: { rg, rgError } } as unknown as Services;
  const app: FastifyInstance = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: 't', dataDir: r.base, dbPath: ':memory:', checkAutostart: async () => false, services });
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const close = async () => {
    await app.close();
    projects.stop();
    // A git process started by the registry's .git watcher may still hold the folder for a moment on Windows.
    for (let i = 0; ; i++) {
      try {
        r.cleanup();
        return;
      } catch (e) {
        if (i >= 10) throw e;
        await new Promise((res) => setTimeout(res, 200));
      }
    }
  };
  return { r, db, app, call, events, close, setRg: (v: string | null) => { (services.files as { rg: string | null }).rg = v; } };
}
