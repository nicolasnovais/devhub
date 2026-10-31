import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import { allowedOrigins, buildApp } from './app.ts';
import { createBus } from './bus.ts';
import { loadConfig } from './config.ts';
import { openDb, type Db } from './db.ts';
import { createKeepAwake, type KeepAwake } from './keepawake.ts';
import { createOpener } from './projects/external.ts';
import { createGitReader } from './projects/git.ts';
import { createProjectRegistry, type ProjectRegistry } from './projects/registry.ts';
import { effectiveRoots } from './projects/roots.ts';
import { loadNodePty } from './pty/node-pty.ts';
import { createPtyManager, type PtyManager } from './pty/sessions.ts';
import { detectShells } from './pty/shells.ts';
import * as repo from './repo.ts';
import type { Services } from './services.ts';
import { isAutostartInstalled } from './system.ts';
import { createAlerts } from './telemetry/alerts.ts';
import { createHistory, type History } from './telemetry/history.ts';
import { createProcsCollector } from './telemetry/procs.ts';
import { createPsHost } from './telemetry/ps-host.ts';
import { startSystemTelemetry } from './telemetry/system.ts';

const root = resolve(import.meta.dirname, '..');
const dataDir = process.env.DEVHUB_DATA ?? join(root, 'data');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const config = loadConfig(dataDir);
const dbPath = join(dataDir, 'devhub.db');
let db: Db | null = null;
let dbError: string | undefined;
try {
  db = openDb(dbPath);
} catch (err) {
  dbError = err instanceof Error ? err.message : String(err);
  console.error(`DEVHUB: banco indisponível (${dbPath}): ${dbError}`);
}
const bus = createBus();

let registry: ProjectRegistry | null = null;
let history: History | null = null;
let keepAwake: KeepAwake | null = null;
let manager: PtyManager | null = null;
const stops: (() => void | Promise<void>)[] = [];

const alerts = createAlerts({
  notify: (kind, title, body) => {
    if (!db) return;
    bus.emit({ type: 'notification', data: repo.createNotification(db, { kind, title, body }) });
  },
  projectName: (p) => registry?.get(p)?.name ?? basename(p),
});

const ps = createPsHost();
stops.push(startSystemTelemetry({ bus, ps, onSample: (t) => { history?.add(t); alerts.onTelemetry(t); } }));

let services: Services | undefined;
if (db) {
  const store = db;
  const settings = () => repo.getSettings(store);
  registry = createProjectRegistry({
    bus,
    git: createGitReader(),
    getRoots: () => effectiveRoots(settings()),
    getPrefs: () => repo.listProjectPrefs(store),
    getLinks: () => repo.listProjectWorkspaces(store),
  });
  await registry.start();

  let ptyError: string | null = null;
  try {
    manager = createPtyManager({ spawn: await loadNodePty(), bus, onExit: (s) => alerts.onSessionExit(s) });
  } catch (err) {
    ptyError = err instanceof Error ? err.message : String(err);
    console.error(`DEVHUB: terminal indisponível: ${ptyError}`);
  }

  history = createHistory({ db: store });
  stops.push(history.start());

  const ka = createKeepAwake({ bus, mode: settings().keepAwake, onError: (m) => alerts.onKeepAwakeError(m) });
  keepAwake = ka;
  bus.on((e) => {
    if (e.type === 'pty:list') ka.setProcs(e.data.filter((s) => s.state === 'running' && s.hasChildren).length);
  });

  if (manager) stops.push(createProcsCollector({ ps, pty: manager, bus }).start());

  const reg = registry;
  let lastRoots = JSON.stringify(effectiveRoots(settings()));
  services = {
    projects: reg,
    settings,
    openExternal: createOpener(),
    onSettings: (s) => {
      const roots = JSON.stringify(effectiveRoots(s));
      if (roots !== lastRoots) {
        lastRoots = roots;
        reg.refresh().catch((err) => console.error('DEVHUB: falha ao reler os projetos', err));
      }
      if (s.keepAwake !== ka.state().mode) ka.setMode(s.keepAwake);
    },
    pty: { manager, error: ptyError, shells: detectShells() },
    history,
  };
}

const app = await buildApp({ db, bus, token: config.token, allowedOrigins: allowedOrigins(config.port, process.argv.includes('--dev')), dbError, dbPath, version, dataDir, checkAutostart: isAutostartInstalled, services });

const dist = join(root, 'web', 'dist');
if (existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist, index: 'index.html' });
} else {
  app.get('/', async () => 'web/dist não encontrado. Rode "npm run build" ou use "npm run dev".');
}

await app.listen({ host: '127.0.0.1', port: config.port });
console.log(`DEVHUB pronto em http://127.0.0.1:${config.port}/auth?t=${config.token}`);

let closing = false;
const shutdown = async () => {
  if (closing) process.exit(1);
  closing = true;
  let code = 0;
  try {
    for (const stop of stops) await stop();
    keepAwake?.stop();
    await manager?.shutdown();
    registry?.stop();
    ps.stop();
    await app.close();
    db?.close();
  } catch (err) {
    code = 1;
    console.error('DEVHUB: erro ao encerrar', err);
  } finally {
    process.exit(code);
  }
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
