import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb, type Db } from '../../../../server/db.ts';
import { createProjectRegistry } from '../../../../server/projects/registry.ts';
import { createPtyManager, type PtyManager, type PtyProcess } from '../../../../server/pty/sessions.ts';
import type { ShellSpec } from '../../../../server/pty/shells.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';

const TOKEN = 't'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const base = mkdtempSync(join(tmpdir(), 'dh-pty-'));
const root = join(base, 'root');
mkdirSync(join(root, 'alpha', 'src'), { recursive: true });
writeFileSync(join(root, 'alpha', 'package.json'), '{"scripts":{"dev":"vite","build":"vite build"}}');
afterAll(() => rmSync(base, { recursive: true, force: true }));

const SHELLS: ShellSpec[] = [
  { id: 'powershell', label: 'Windows PowerShell', file: 'powershell.exe', args: [] },
  { id: 'gitbash', label: 'Git Bash', file: 'bash.exe', args: [] },
];

let app: FastifyInstance;
let db: Db;
let manager: PtyManager;
let procs: (PtyProcess & { emit(d: string): void; exit(c: number): void; written: string[] })[];
async function make(o: { manager?: PtyManager | null; error?: string | null; max?: number; fileRoots?: string[] } = {}) {
  db = openDb(':memory:');
  const bus = createBus();
  procs = [];
  manager = createPtyManager({
    bus, max: o.max, killTree: async () => {},
    spawn: () => {
      let onData = (_d: string) => {};
      let onExit = (_e: { exitCode: number }) => {};
      const p = { pid: 1, written: [] as string[], onData: (f: typeof onData) => { onData = f; }, onExit: (f: typeof onExit) => { onExit = f; }, write: (d: string) => { p.written.push(d); }, resize: () => {}, kill: () => {}, emit: (d: string) => onData(d), exit: (c: number) => onExit({ exitCode: c }) };
      procs.push(p);
      return p;
    },
  });
  const projects = createProjectRegistry({
    bus, getRoots: () => [root], getPrefs: () => [], getLinks: () => ({}), watch: () => ({ close() {} }), emitDelayMs: 0,
    git: { read: vi.fn(), invalidate: vi.fn(), cached: () => undefined },
  });
  await projects.refresh();
  const services: Services = {
    projects, settings: () => repo.getSettings(db), openExternal: async () => 'ok', onSettings: () => {},
    pty: { manager: o.manager === undefined ? manager : o.manager, error: o.error ?? null, shells: SHELLS },
    ...(o.fileRoots ? { files: { service: { allowed: () => o.fileRoots!, roots: () => [], index: () => [], indexedRoots: () => [], sync() {}, stop() {} } as never, trash: {} as never, marks: {} as never, rg: null, rgError: null } } : {}),
  };
  app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '.', checkAutostart: async () => false, services });
  await app.ready();
}
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) => app.inject({ method, url, headers, payload: payload as object });
const alpha = () => join(root, 'alpha');

describe('/api/pty with extra file roots', () => {
  it('opens a terminal inside an extra root', async () => {
    const extra = join(base, 'notas');
    mkdirSync(extra, { recursive: true });
    await make({ fileRoots: [extra] });
    expect((await call('POST', '/api/pty', { cwd: extra })).statusCode).toBe(201);
    expect((await call('POST', '/api/pty', { cwd: base })).json().error).toBe('cwd_not_allowed');
  });
});

describe('/api/pty', () => {
  beforeEach(() => make());

  it('lists shells and sessions', async () => {
    expect((await call('GET', '/api/pty/shells')).json()).toEqual([{ id: 'powershell', label: 'Windows PowerShell' }, { id: 'gitbash', label: 'Git Bash' }]);
    expect((await call('GET', '/api/pty')).json()).toEqual([]);
  });

  it('creates sessions inside allowed folders only', async () => {
    const r = await call('POST', '/api/pty', { cwd: join(alpha(), 'src') });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ shell: 'powershell', projectPath: null });
    expect((await call('POST', '/api/pty', { cwd: base })).json().error).toBe('cwd_not_allowed');
    expect((await call('POST', '/api/pty', { cwd: join(root, '..') })).statusCode).toBe(400);
    expect((await call('POST', '/api/pty', {})).json().cwd.toLowerCase()).toBe(root.toLowerCase());
  });

  it('runs package scripts of registered projects only', async () => {
    const r = await call('POST', '/api/pty', { projectPath: alpha(), script: 'dev', shell: 'gitbash' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ script: 'dev', title: 'dev', shell: 'gitbash' });
    expect(procs.at(-1)!.written).toEqual(['npm run dev; exit $?\r']);
    expect((await call('POST', '/api/pty', { projectPath: alpha(), script: 'deploy' })).json().error).toBe('unknown_script');
    expect((await call('POST', '/api/pty', { projectPath: alpha(), script: 'dev; calc' })).statusCode).toBe(400);
    expect((await call('POST', '/api/pty', { projectPath: alpha(), script: 'constructor' })).json().error).toBe('unknown_script');
    const stray = await call('POST', '/api/pty', { projectPath: alpha(), script: 'dev', cwd: join(alpha(), 'src') });
    expect(stray.statusCode).toBe(400);
    expect(stray.json().error).toBe('cwd_not_allowed');
    expect((await call('POST', '/api/pty', { projectPath: alpha(), script: 'dev', cwd: alpha() })).statusCode).toBe(201);
    expect((await call('POST', '/api/pty', { projectPath: base })).json().error).toBe('unknown_project');
    expect((await call('POST', '/api/pty', { script: 'dev' })).json().error).toBe('unknown_script');
    expect((await call('POST', '/api/pty', { shell: 'pwsh' })).json().error).toBe('shell_unavailable');
    expect((await call('POST', '/api/pty', { shell: 'cmd' })).statusCode).toBe(400);
  });

  it('deletes sessions', async () => {
    const { id } = (await call('POST', '/api/pty', {})).json();
    expect((await call('DELETE', `/api/pty/${id}`)).statusCode).toBe(204);
    expect((await call('DELETE', `/api/pty/${id}`)).statusCode).toBe(404);
  });
});

describe('limits and failures', () => {
  it('answers 429 over the limit', async () => {
    await make({ max: 1 });
    await call('POST', '/api/pty', {});
    const r = await call('POST', '/api/pty', {});
    expect(r.statusCode).toBe(429);
    expect(r.json().message).toBe('Limite de 16 terminais abertos');
  });

  it('answers 503 when node-pty is missing', async () => {
    await make({ manager: null, error: 'binário incompatível' });
    const r = await call('POST', '/api/pty', {});
    expect(r.statusCode).toBe(503);
    expect(r.json()).toEqual({ error: 'pty_unavailable', message: 'Terminal indisponível: binário incompatível' });
    expect((await call('GET', '/api/pty')).statusCode).toBe(503);
  });
});

describe('/ws/pty/:id', () => {
  beforeEach(() => make());

  const open = (id: string, extra: Record<string, string> = {}) => {
    const msgs: (string | Buffer)[] = [];
    return app
      .injectWS(`/ws/pty/${id}`, { headers: { cookie: `devhub=${TOKEN}`, ...extra } }, { onInit: (s) => s.on('message', (d: Buffer, bin: boolean) => msgs.push(bin ? d : String(d))) })
      .then((ws) => ({ ws, msgs }));
  };
  const until = async (fn: () => boolean) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 5)); };

  it('replays, streams, accepts input and reports exit', async () => {
    const { id } = (await call('POST', '/api/pty', {})).json();
    procs[0].emit('PS> ');
    const { ws, msgs } = await open(id);
    await until(() => msgs.length >= 2);
    expect(String(msgs[0])).toBe('PS> ');
    expect(Buffer.isBuffer(msgs[0])).toBe(true);
    expect(JSON.parse(String(msgs[1]))).toEqual({ t: 'replay-end' });
    ws.send(JSON.stringify({ t: 'in', d: 'dir\r' }));
    ws.send('not json');
    ws.send(JSON.stringify({ t: 'exec', d: 'x' }));
    await until(() => procs[0].written.length > 0);
    expect(procs[0].written).toEqual(['dir\r']);
    procs[0].emit('out');
    procs[0].exit(0);
    await until(() => msgs.length >= 4);
    expect(String(msgs[2])).toBe('out');
    expect(JSON.parse(String(msgs[3]))).toEqual({ t: 'exit', code: 0 });
    ws.terminate();
  });

  it('closes with 4404 for unknown sessions', async () => {
    const code = await new Promise<number>((resolve) => {
      void app.injectWS('/ws/pty/nope', { headers: { cookie: `devhub=${TOKEN}` } }, { onInit: (s) => s.on('close', (c: number) => resolve(c)) });
    });
    expect(code).toBe(4404);
  });

  it('rejects missing cookies and foreign origins', async () => {
    const { id } = (await call('POST', '/api/pty', {})).json();
    await expect(app.injectWS(`/ws/pty/${id}`)).rejects.toThrow(/401/);
    await expect(app.injectWS(`/ws/pty/${id}`, { headers: { cookie: `devhub=${TOKEN}`, origin: 'http://evil.example' } })).rejects.toThrow(/403/);
    const { msgs, ws } = await open(id, { origin: 'http://127.0.0.1:7777' });
    await until(() => msgs.length >= 1);
    expect(JSON.parse(String(msgs[0]))).toEqual({ t: 'replay-end' });
    ws.terminate();
  });
});
