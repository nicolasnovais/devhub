import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb, type Db } from '../../../../server/db.ts';
import { rgBinary } from '../../../../server/files/rg.ts';
import { createFilesService } from '../../../../server/files/service.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';
import type { FileRoot, SearchLine } from '../../../../shared/types.ts';

const TOKEN = 'f'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const base = mkdtempSync(join(tmpdir(), 'dh-froutes-'));
const root = join(base, 'root');
afterAll(() => rmSync(base, { recursive: true, force: true }));

let app: FastifyInstance;
let db: Db;
let trash: ReturnType<typeof vi.fn>;
let openExternal: ReturnType<typeof vi.fn>;
beforeEach(async () => {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, '.git'));
  writeFileSync(join(root, 'src', 'a.ts'), 'export const needle = 1;\r\n');
  writeFileSync(join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1]));
  writeFileSync(join(root, 'page.html'), '<script>alert(1)</script>');
  db = openDb(':memory:');
  const bus = createBus();
  const roots: FileRoot[] = [{ path: root, name: 'root', kind: 'root', missing: false, indexed: true }];
  const rg = (await rgBinary()).path;
  const service = createFilesService({ bus, getRoots: () => roots, listFiles: async () => ['src/a.ts', 'logo.png'], watch: () => ({ close() {} }) });
  service.sync();
  trash = vi.fn(async (paths: string[]) => paths.map((p) => ({ path: p, error: null })));
  openExternal = vi.fn(async () => 'ok' as const);
  const services = {
    projects: { state: () => ({ roots: [], projects: [] }), remerge: vi.fn(), get: () => undefined } as unknown as Services['projects'],
    settings: () => repo.getSettings(db),
    openExternal,
    onSettings: vi.fn(),
    files: { service, trash, marks: { read: async () => new Map([['src/a.ts', 'M' as const]]) }, rg, rgError: null },
  } as Services;
  app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '.', checkAutostart: async () => false, services });
  await new Promise((r) => setTimeout(r, 10)); // let the index build
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => app.inject({ method, url, headers, payload: payload as object });
const q = (p: string) => encodeURIComponent(p);
const mtime = (p: string) => Math.trunc(statSync(p).mtimeMs);

describe('/api/files', () => {
  it('requires the cookie', async () => {
    expect((await app.inject({ method: 'GET', url: `/api/files/list?path=${q(root)}` })).statusCode).toBe(401);
  });

  it('lists roots and folders with git marks, and refuses paths outside', async () => {
    const info = (await call('GET', '/api/files/roots')).json();
    expect(info.roots[0].path).toBe(root);
    expect(info.rgError).toBeNull();
    const list = (await call('GET', `/api/files/list?path=${q(join(root, 'src'))}`)).json();
    expect(list).toEqual([expect.objectContaining({ name: 'a.ts', git: 'M' })]);
    expect((await call('GET', `/api/files/list?path=${q(base)}`)).statusCode).toBe(403);
    expect((await call('GET', `/api/files/list?path=${q(join(root, 'nope'))}`)).statusCode).toBe(404);
  });

  it('reads text, records it as recent and refuses binary', async () => {
    const t = (await call('GET', `/api/files/read?path=${q(join(root, 'src', 'a.ts'))}`)).json();
    expect(t).toMatchObject({ content: 'export const needle = 1;\n', eol: 'crlf', readOnly: false });
    expect((await call('GET', '/api/files/recent')).json()[0].path.toLowerCase()).toBe(join(root, 'src', 'a.ts').toLowerCase());
    expect((await call('GET', `/api/files/read?path=${q(join(root, 'logo.png'))}`)).statusCode).toBe(415);
  });

  it('serves images raw with safe headers and refuses html', async () => {
    const r = await call('GET', `/api/files/raw?path=${q(join(root, 'logo.png'))}`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toBe('sandbox');
    expect((await call('GET', `/api/files/raw?path=${q(join(root, 'page.html'))}`)).statusCode).toBe(415);
  });

  it('writes with conflict detection and refuses .git and the root', async () => {
    const p = join(root, 'src', 'a.ts');
    const ok = await call('PUT', '/api/files/write', { path: p, content: 'x\n', baseMtime: mtime(p), baseSize: statSync(p).size, eol: 'crlf', bom: false });
    expect(ok.statusCode).toBe(200);
    expect(readFileSync(p, 'utf8')).toBe('x\r\n');
    const stale = await call('PUT', '/api/files/write', { path: p, content: 'y\n', baseMtime: 1, baseSize: 1, eol: 'lf', bom: false });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ error: 'conflict', current: { size: 3 } });
    expect((await call('PUT', '/api/files/write', { path: join(root, '.git', 'config'), content: '', baseMtime: 0, baseSize: 0, eol: 'lf', bom: false })).statusCode).toBe(403);
    expect((await call('PUT', '/api/files/write', { path: p, content: 'x', baseMtime: 0, baseSize: 0, eol: 'lf', bom: false, evil: 1 })).statusCode).toBe(400);
  });

  it('creates, renames, copies, moves and trashes', async () => {
    expect((await call('POST', '/api/files/create', { path: join(root, 'docs', 'n.md'), kind: 'file' })).statusCode).toBe(201);
    expect((await call('POST', '/api/files/create', { path: join(root, 'docs', 'n.md'), kind: 'file' })).statusCode).toBe(409);
    expect((await call('POST', '/api/files/create', { path: join(root, '.git', 'x'), kind: 'file' })).statusCode).toBe(403);
    expect((await call('POST', '/api/files/rename', { path: join(root, 'docs', 'n.md'), name: 'm.md' })).json()).toEqual({ path: join(root, 'docs', 'm.md') });
    expect((await call('POST', '/api/files/rename', { path: join(root, 'docs', 'm.md'), name: '../x' })).statusCode).toBe(400);
    expect((await call('POST', '/api/files/rename', { path: root, name: 'x' })).statusCode).toBe(403);
    const copy = (await call('POST', '/api/files/copy', { paths: [join(root, 'docs', 'm.md')], dest: join(root, 'docs') })).json();
    expect(copy.done[0].to).toBe(join(root, 'docs', 'm (cópia).md'));
    const move = (await call('POST', '/api/files/move', { paths: [join(root, 'docs', 'm.md')], dest: join(root, 'src') })).json();
    expect(move.done[0].to).toBe(join(root, 'src', 'm.md'));
    const tr = (await call('POST', '/api/files/trash', { paths: [join(root, 'src', 'm.md'), join(base, 'outside.txt')] })).json();
    expect(tr.done).toEqual([{ from: join(root, 'src', 'm.md'), to: null }]);
    expect(tr.failed[0].path).toBe(join(base, 'outside.txt'));
    expect(trash).toHaveBeenCalledWith([join(root, 'src', 'm.md')]);
  });

  it('answers 503 when the Recycle Bin is unavailable', async () => {
    trash.mockRejectedValueOnce(new Error('trash_unavailable'));
    expect((await call('POST', '/api/files/trash', { paths: [join(root, 'src', 'a.ts')] })).statusCode).toBe(503);
    expect(existsSync(join(root, 'src', 'a.ts'))).toBe(true);
  });

  it('opens externally with selection for files', async () => {
    expect((await call('POST', '/api/files/open-external', { path: join(root, 'src', 'a.ts'), target: 'explorer' })).statusCode).toBe(204);
    expect(openExternal).toHaveBeenCalledWith('explorer', join(root, 'src', 'a.ts'), { select: true });
  });

  it('answers names and streams content search as NDJSON', async () => {
    expect((await call('GET', '/api/files/names?q=a.ts')).json().hits[0].rel).toBe('src/a.ts');
    const r = await call('POST', '/api/files/search', { query: 'needle', regex: false, caseSensitive: false, wholeWord: false });
    expect(r.headers['content-type']).toMatch(/application\/x-ndjson/);
    const lines = r.body.trim().split('\n').map((l) => JSON.parse(l) as SearchLine);
    expect(lines[0]).toMatchObject({ type: 'match', line: 1, col: 14 });
    expect(lines.at(-1)).toMatchObject({ type: 'done', matches: 1, files: 1 });
    const bad = await call('POST', '/api/files/search', { query: '(', regex: true, caseSensitive: false, wholeWord: false });
    expect(JSON.parse(bad.body.trim().split('\n').at(-1)!)).toMatchObject({ type: 'error' });
    expect((await call('POST', '/api/files/search', { query: 'x', regex: false, caseSensitive: false, wholeWord: false, scope: base })).statusCode).toBe(403);
  });

  it('keeps drafts', async () => {
    const p = join(root, 'src', 'a.ts');
    expect((await call('PUT', '/api/files/drafts', { path: p, content: 'draft', baseMtime: 1, baseSize: 2 })).statusCode).toBe(204);
    expect((await call('GET', '/api/files/drafts')).json()).toEqual([expect.objectContaining({ baseMtime: 1 })]);
    expect((await call('GET', `/api/files/drafts?path=${q(p)}`)).json().content).toBe('draft');
    expect((await call('DELETE', '/api/files/drafts', { path: p })).statusCode).toBe(204);
    expect((await call('GET', `/api/files/drafts?path=${q(p)}`)).statusCode).toBe(404);
  });

  it('keeps drafts and recents of files inside a folder through rename, move and trash', async () => {
    const draft = (p: string) => call('PUT', '/api/files/drafts', { path: p, content: 'd', baseMtime: 1, baseSize: 1 });
    mkdirSync(join(root, 'dir', 'sub'), { recursive: true });
    mkdirSync(join(root, 'dest'));
    writeFileSync(join(root, 'dir', 'sub', 'a.ts'), 'a');
    await draft(join(root, 'dir', 'sub', 'a.ts'));
    await call('GET', `/api/files/read?path=${q(join(root, 'dir', 'sub', 'a.ts'))}`);
    await call('POST', '/api/files/rename', { path: join(root, 'dir'), name: 'dir2' });
    expect((await call('GET', `/api/files/drafts?path=${q(join(root, 'dir2', 'sub', 'a.ts'))}`)).statusCode).toBe(200);
    expect((await call('GET', '/api/files/recent')).json()[0].path.toLowerCase()).toBe(join(root, 'dir2', 'sub', 'a.ts').toLowerCase());
    await call('POST', '/api/files/move', { paths: [join(root, 'dir2')], dest: join(root, 'dest') });
    expect((await call('GET', `/api/files/drafts?path=${q(join(root, 'dest', 'dir2', 'sub', 'a.ts'))}`)).statusCode).toBe(200);
    await call('POST', '/api/files/trash', { paths: [join(root, 'dest', 'dir2')] });
    expect((await call('GET', '/api/files/drafts')).json()).toEqual([]);
    expect((await call('GET', '/api/files/recent')).json()).toEqual([]);
  });

  it('refuses renaming to .git and raw of a folder or a missing file', async () => {
    expect((await call('POST', '/api/files/rename', { path: join(root, 'src'), name: '.GIT' })).statusCode).toBe(400);
    expect((await call('GET', `/api/files/raw?path=${q(join(root, 'src.png'))}`)).statusCode).toBe(404);
    mkdirSync(join(root, 'folder.png'));
    expect((await call('GET', `/api/files/raw?path=${q(join(root, 'folder.png'))}`)).statusCode).toBe(415);
  });
});
