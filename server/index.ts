import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import { allowedOrigins, buildApp } from './app.ts';
import { createBus } from './bus.ts';
import { loadConfig } from './config.ts';
import { openDb, type Db } from './db.ts';
import { listFiles, rgBinary } from './files/rg.ts';
import { computeRoots } from './files/roots.ts';
import { createFilesService, type FilesService } from './files/service.ts';
import { createTrash } from './files/trash.ts';
import { createPoller } from './deploy/poller.ts';
import { createTokenStore } from './deploy/secrets.ts';
import { createVercel } from './deploy/vercel.ts';
import { fakeQuery } from './claude/fake.ts';
import { createClaudeManager, type ClaudeQuery } from './claude/manager.ts';
import { deploymentsOf } from './gamification/deploys.ts';
import { createEngine } from './gamification/engine.ts';
import { readCommits } from './gamification/scan.ts';
import { createGitService } from './git/service.ts';
import { createKeepAwake, type KeepAwake } from './keepawake.ts';
import { createOpener } from './projects/external.ts';
import { createGitMarks, createGitReader } from './projects/git.ts';
import { createProjectRegistry, type ProjectRegistry } from './projects/registry.ts';
import { effectiveRoots } from './projects/roots.ts';
import { loadNodePty } from './pty/node-pty.ts';
import { createPtyManager, type PtyManager } from './pty/sessions.ts';
import { detectShells } from './pty/shells.ts';
import * as repo from './repo.ts';
import type { DeployServices, Services } from './services.ts';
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
let files: FilesService | null = null;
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
  const gitReader = createGitReader();
  registry = createProjectRegistry({
    bus,
    git: gitReader,
    getRoots: () => effectiveRoots(settings()),
    getPrefs: () => repo.listProjectPrefs(store),
    getLinks: () => repo.listProjectWorkspaces(store),
  });
  await registry.start();

  const rg = await rgBinary();
  if (rg.error) console.error(`DEVHUB: busca indisponível: ${rg.error}`);
  const rgPath = rg.path;
  const filesSvc = createFilesService({
    bus,
    getRoots: () => computeRoots({ projects: registry!.state().projects.filter((p) => !p.missing), projectRoots: effectiveRoots(settings()), fileRoots: settings().fileRoots }),
    listFiles: rgPath ? (root) => listFiles(rgPath, root) : null,
  });
  files = filesSvc;
  filesSvc.sync();
  bus.on((e) => {
    if (e.type === 'projects') filesSvc.sync();
  });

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
  const gitSvc = createGitService({
    bus,
    link: (p) => repo.getDeployLink(store, p),
    onChanged: (p) => {
      gitReader.invalidate(p);
      reg.refresh().catch((err) => console.error('DEVHUB: falha ao reler os projetos', err));
    },
  });
  const deployLinks = () => repo.listDeployLinks(store);
  let deploy: DeployServices;
  try {
    const tokens = createTokenStore({ file: join(dataDir, 'vercel-token.bin') });
    const makeClient = (token: string) => createVercel({ token });
    const poller = createPoller({
      links: deployLinks,
      client: async () => {
        const t = await tokens.get();
        return t ? makeClient(t) : null;
      },
      projectName: (p) => registry?.get(p)?.name ?? basename(p),
      notify: (kind, title, body) => bus.emit({ type: 'notification', data: repo.createNotification(store, { kind, title, body }) }),
      emit: (path) => bus.emit({ type: 'deploy:updated', data: { path } }),
    });
    stops.push(poller.start());
    deploy = { tokens, makeClient, poller, error: null };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`DEVHUB: deploy indisponível: ${error}`);
    deploy = { error } as DeployServices;
  }
  const poller = deploy.poller;
  const gamification = createEngine({
    db: store,
    emit: bus.emit,
    on: bus.on,
    projects: () => reg.state().projects,
    settings,
    deployments: () => deploymentsOf(deployLinks(), poller),
    notify: (kind, title, body) => bus.emit({ type: 'notification', data: repo.createNotification(store, { kind, title, body }) }),
    readCommits,
  });
  stops.push(gamification.start());
  // The SDK is big and loads on the first message, so a broken install cannot stop the server.
  const realQuery: ClaudeQuery = async function* (a) {
    const { query } = await import('@anthropic-ai/claude-agent-sdk');
    yield* query(a as never);
  };
  const claude = createClaudeManager({
    db: store,
    query: process.env.DEVHUB_CLAUDE_FAKE === '1' ? fakeQuery : realQuery,
    emit: bus.emit,
    notify: (title, body) => bus.emit({ type: 'notification', data: repo.createNotification(store, { kind: 'warn', title, body }) }),
  });
  stops.push(() => claude.stopAll());
  let lastRoots = JSON.stringify(effectiveRoots(settings()));
  let lastFileRoots = JSON.stringify(settings().fileRoots);
  services = {
    voice: { keys: createTokenStore({ file: join(dataDir, 'elevenlabs-key.bin') }) },
    projects: reg,
    settings,
    openExternal: createOpener(),
    onSettings: (s) => {
      const roots = JSON.stringify(effectiveRoots(s));
      if (roots !== lastRoots) {
        lastRoots = roots;
        reg.refresh().catch((err) => console.error('DEVHUB: falha ao reler os projetos', err));
      }
      const fileRoots = JSON.stringify(s.fileRoots);
      if (fileRoots !== lastFileRoots) {
        lastFileRoots = fileRoots;
        filesSvc.sync();
      }
      if (s.keepAwake !== ka.state().mode) ka.setMode(s.keepAwake);
    },
    pty: { manager, error: ptyError, shells: detectShells() },
    history,
    files: { service: filesSvc, trash: createTrash(), marks: createGitMarks(), rg: rg.path, rgError: rg.error },
    git: gitSvc,
    deploy,
    gamification,
    claude,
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
    files?.stop();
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
