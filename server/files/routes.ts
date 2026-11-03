import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { PassThrough } from 'node:stream';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { BatchResult, FileStat, FilesInfo, SearchLine, SearchQuery } from '../../shared/types.ts';
import { isInside } from '../paths.ts';
import * as repo from '../repo.ts';
import type { Services } from '../services.ts';
import { decorate, findRepo } from './decorate.ts';
import { copyEntries, createEntry, fsError, LIMITS, listDir, moveEntries, readText, renameEntry, writeText } from './fsops.ts';
import { guardExisting, guardReply, guardTarget, isProtected, validName, type Guarded } from './guard.ts';
import { runSearch } from './rg.ts';

const MB = 1024 * 1024;
const strict = { not: {} } as const;
const pathSchema = { type: 'string', minLength: 1, maxLength: 260 } as const;
const pathsSchema = { type: 'array', minItems: 1, maxItems: 500, items: pathSchema } as const;
const pathQuery = { type: 'object', required: ['path'], properties: { path: pathSchema } } as const;
const body = (required: string[], properties: Record<string, unknown>) => ({ type: 'object', required, additionalProperties: strict, properties }) as const;

const RAW_TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.bmp': 'image/bmp', '.pdf': 'application/pdf',
};

const PROTECTED = { error: 'protected', message: 'A raiz e as pastas .git não podem ser alteradas' };

export function registerFileRoutes(app: FastifyInstance, s: Services): void {
  const f = s.files;
  if (!f) return;
  const db = app.devhub.db!;
  const { bus } = app.devhub;
  const allowed = () => f.service.allowed();
  const fail = (reply: FastifyReply, g: Exclude<Guarded, { ok: true }>) => {
    const r = guardReply(g.error);
    return reply.code(r.status).send(r.body);
  };
  const projectOf = (p: string) => s.projects.state().projects.find((x) => isInside(p, x.path))?.path ?? null;
  const noRg = (reply: FastifyReply) => reply.code(503).send({ error: 'rg_unavailable', message: f.rgError ?? 'ripgrep indisponível' });

  app.get('/api/files/roots', async (): Promise<FilesInfo> => ({ roots: f.service.roots(), index: f.service.index(), rgError: f.rgError }));

  app.get<{ Querystring: { path: string } }>('/api/files/list', { schema: { querystring: pathQuery } }, async (req, reply) => {
    const g = await guardExisting(req.query.path, allowed());
    if (!g.ok) return fail(reply, g);
    try {
      const entries = await listDir(g.path);
      const repoDir = findRepo(g.path, g.root);
      if (!repoDir) return entries;
      try {
        return decorate(entries, repoDir, await f.marks.read(repoDir));
      } catch {
        return entries; // git missing or broken: the tree still works
      }
    } catch (err) {
      return reply.code(400).send({ error: 'list_failed', message: fsError(err) });
    }
  });

  app.get<{ Querystring: { path: string } }>('/api/files/read', { schema: { querystring: pathQuery } }, async (req, reply) => {
    const g = await guardExisting(req.query.path, allowed());
    if (!g.ok) return fail(reply, g);
    try {
      const t = await readText(g.path, { protected: isProtected(g.path, g.root) });
      if (t === 'binary') return reply.code(415).send({ error: 'binary' });
      repo.touchRecent(db, g.path);
      return t;
    } catch (err) {
      return reply.code(400).send({ error: 'read_failed', message: fsError(err) });
    }
  });

  app.get<{ Querystring: { path: string } }>('/api/files/raw', { schema: { querystring: pathQuery } }, async (req, reply) => {
    const g = await guardExisting(req.query.path, allowed());
    if (!g.ok) return fail(reply, g);
    const type = RAW_TYPES[extname(g.path).toLowerCase()];
    if (!type) return reply.code(415).send({ error: 'unsupported_type' });
    let st;
    try {
      st = await stat(g.path);
    } catch {
      return reply.code(404).send({ error: 'not_found' });
    }
    if (!st.isFile()) return reply.code(415).send({ error: 'unsupported_type' });
    if (st.size > LIMITS.raw) return reply.code(413).send({ error: 'too_big', message: 'Arquivo com mais de 20 MB' });
    reply.header('x-content-type-options', 'nosniff').header('content-disposition', 'inline').header('cache-control', 'no-store');
    if (type !== 'application/pdf') reply.header('content-security-policy', 'sandbox');
    return reply.type(type).send(createReadStream(g.path));
  });

  app.put<{ Body: { path: string; content: string; baseMtime: number; baseSize: number; eol: 'lf' | 'crlf'; bom: boolean } }>(
    '/api/files/write',
    {
      bodyLimit: 12 * MB,
      schema: {
        body: body(['path', 'content', 'baseMtime', 'baseSize', 'eol', 'bom'], {
          path: pathSchema, content: { type: 'string', maxLength: 5 * MB }, baseMtime: { type: 'integer', minimum: 0 }, baseSize: { type: 'integer', minimum: 0 }, eol: { enum: ['lf', 'crlf'] }, bom: { type: 'boolean' },
        }),
      },
    },
    async (req, reply) => {
      const g = await guardTarget(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      if (isProtected(g.path, g.root)) return reply.code(403).send(PROTECTED);
      try {
        const base: FileStat = { mtime: req.body.baseMtime, size: req.body.baseSize };
        const r = await writeText(g.path, req.body.content, base, req.body.eol, req.body.bom);
        if (!r.ok) return reply.code(409).send({ error: 'conflict', current: r.current });
        repo.deleteDraft(db, g.path);
        bus.emit({ type: 'file:saved', data: { path: g.path, projectPath: projectOf(g.path) } });
        return r.stat;
      } catch (err) {
        return reply.code(400).send({ error: 'write_failed', message: fsError(err) });
      }
    },
  );

  app.post<{ Body: { path: string; kind: 'file' | 'dir' } }>(
    '/api/files/create',
    { schema: { body: body(['path', 'kind'], { path: pathSchema, kind: { enum: ['file', 'dir'] } }) } },
    async (req, reply) => {
      const g = await guardTarget(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      if (isProtected(g.path, g.root)) return reply.code(403).send(PROTECTED);
      try {
        if ((await createEntry(g.path, req.body.kind)) === 'exists') return reply.code(409).send({ error: 'exists', message: 'Já existe um item com esse nome' });
        bus.emit({ type: 'file:created', data: { path: g.path, kind: req.body.kind, projectPath: projectOf(g.path) } });
        return reply.code(201).send({ path: g.path });
      } catch (err) {
        return reply.code(400).send({ error: 'create_failed', message: fsError(err) });
      }
    },
  );

  app.post<{ Body: { path: string; name: string } }>(
    '/api/files/rename',
    { schema: { body: body(['path', 'name'], { path: pathSchema, name: { type: 'string', minLength: 1, maxLength: 255 } }) } },
    async (req, reply) => {
      if (!validName(req.body.name) || req.body.name.toLowerCase() === '.git') return reply.code(400).send(guardReply('bad_name').body);
      const g = await guardExisting(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      if (isProtected(g.path, g.root)) return reply.code(403).send(PROTECTED);
      try {
        const r = await renameEntry(g.path, req.body.name);
        if (r === 'exists') return reply.code(409).send({ error: 'exists', message: 'Já existe um item com esse nome' });
        repo.moveDraftTree(db, g.path, r);
        repo.moveRecentTree(db, g.path, r);
        return { path: r };
      } catch (err) {
        return reply.code(400).send({ error: 'rename_failed', message: fsError(err) });
      }
    },
  );

  /** Splits a multi-path request into guarded sources and failures. `write` also refuses protected sources. */
  const sources = async (paths: string[], write: boolean): Promise<{ ok: string[]; failed: BatchResult['failed'] }> => {
    const ok: string[] = [];
    const failed: BatchResult['failed'] = [];
    for (const p of paths) {
      const g = await guardExisting(p, allowed());
      if (!g.ok) failed.push({ path: p, error: guardReply(g.error).body.message });
      else if (write && isProtected(g.path, g.root)) failed.push({ path: p, error: PROTECTED.message });
      else ok.push(g.path);
    }
    return { ok, failed };
  };
  /** An existing folder inside the roots and outside `.git`. The root itself is a valid destination. */
  const destination = async (dest: string): Promise<Guarded> => {
    const g = await guardExisting(dest, allowed());
    if (!g.ok) return g;
    const insideGit = isProtected(g.path, g.root) && g.path.toLowerCase() !== g.root.toLowerCase();
    return insideGit ? { ok: false, error: 'outside' } : g;
  };

  for (const op of ['move', 'copy'] as const) {
    app.post<{ Body: { paths: string[]; dest: string } }>(
      `/api/files/${op}`,
      { schema: { body: body(['paths', 'dest'], { paths: pathsSchema, dest: pathSchema }) } },
      async (req, reply) => {
        const d = await destination(req.body.dest);
        if (!d.ok) return fail(reply, d);
        const src = await sources(req.body.paths, op === 'move');
        const r = op === 'move' ? await moveEntries(src.ok, d.path) : await copyEntries(src.ok, d.path);
        if (op === 'move') for (const x of r.done) if (x.to) {
          repo.moveDraftTree(db, x.from, x.to);
          repo.moveRecentTree(db, x.from, x.to);
        }
        return { done: r.done, failed: [...src.failed, ...r.failed] };
      },
    );
  }

  app.post<{ Body: { paths: string[] } }>('/api/files/trash', { schema: { body: body(['paths'], { paths: pathsSchema }) } }, async (req, reply) => {
    const src = await sources(req.body.paths, true);
    let results: { path: string; error: string | null }[];
    try {
      results = await f.trash(src.ok);
    } catch {
      return reply.code(503).send({ error: 'trash_unavailable', message: 'A Lixeira do Windows não respondeu' });
    }
    const out: BatchResult = { done: [], failed: [...src.failed] };
    for (const r of results) {
      if (r.error) out.failed.push({ path: r.path, error: r.error });
      else {
        out.done.push({ from: r.path, to: null });
        repo.deleteDraftTree(db, r.path);
        repo.forgetRecentTree(db, r.path);
      }
    }
    return out;
  });

  app.post<{ Body: { path: string; target: 'vscode' | 'explorer' } }>(
    '/api/files/open-external',
    { schema: { body: body(['path', 'target'], { path: pathSchema, target: { enum: ['vscode', 'explorer'] } }) } },
    async (req, reply) => {
      const g = await guardExisting(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      const isFile = !(await stat(g.path)).isDirectory();
      const r = await s.openExternal(req.body.target, g.path, { select: req.body.target === 'explorer' && isFile });
      if (r === 'not_found') return reply.code(404).send({ error: 'app_not_found', message: 'VSCode não encontrado' });
      return reply.code(204).send();
    },
  );

  app.get<{ Querystring: { q?: string; root?: string; under?: string; limit?: number } }>(
    '/api/files/names',
    { schema: { querystring: { type: 'object', properties: { q: { type: 'string', maxLength: 200 }, root: pathSchema, under: pathSchema, limit: { type: 'integer', minimum: 1, maximum: 50 } } } } },
    async (req, reply) => {
      if (!f.rg) return noRg(reply);
      return f.service.names(req.query.q ?? '', { root: req.query.root, under: req.query.under, limit: req.query.limit });
    },
  );

  const active: AbortController[] = [];
  app.post<{ Body: SearchQuery }>(
    '/api/files/search',
    {
      schema: {
        body: body(['query', 'regex', 'caseSensitive', 'wholeWord'], {
          query: { type: 'string', minLength: 1, maxLength: 500 }, regex: { type: 'boolean' }, caseSensitive: { type: 'boolean' }, wholeWord: { type: 'boolean' }, scope: pathSchema,
          include: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 200 } },
          exclude: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 200 } },
        }),
      },
    },
    async (req, reply) => {
      const rg = f.rg;
      if (!rg) return noRg(reply);
      let roots = f.service.indexedRoots();
      if (req.body.scope) {
        const g = await guardExisting(req.body.scope, allowed());
        if (!g.ok) return fail(reply, g);
        roots = [g.path];
      }
      const ac = new AbortController();
      active.push(ac);
      if (active.length > 2) active.shift()!.abort();
      const out = new PassThrough();
      const write = (l: SearchLine) => out.write(`${JSON.stringify(l)}\n`);
      reply.raw.on('close', () => ac.abort());
      const finish = () => {
        const i = active.indexOf(ac);
        if (i >= 0) active.splice(i, 1);
        out.end();
      };
      if (roots.length === 0) {
        write({ type: 'done', matches: 0, files: 0, ms: 0, truncated: false });
        finish();
      } else {
        runSearch({ rg, query: req.body, roots, onMatch: write, signal: ac.signal })
          .then((r) => write({ type: 'done', ...r }))
          .catch((err: unknown) => write({ type: 'error', message: err instanceof Error ? err.message : String(err) }))
          .finally(finish);
      }
      return reply.type('application/x-ndjson').header('cache-control', 'no-store').send(out);
    },
  );

  app.post<{ Body: { root: string } }>('/api/files/rebuild', { schema: { body: body(['root'], { root: pathSchema }) } }, async (req, reply) =>
    f.service.rebuild(req.body.root) ? reply.code(204).send() : reply.code(404).send({ error: 'not_found' }),
  );

  app.get('/api/files/recent', async () => repo.listRecent(db));

  app.get<{ Querystring: { path?: string } }>('/api/files/drafts', { schema: { querystring: { type: 'object', properties: { path: pathSchema } } } }, async (req, reply) => {
    if (!req.query.path) return repo.listDrafts(db);
    return repo.getDraft(db, req.query.path) ?? reply.code(404).send({ error: 'not_found' });
  });

  app.put<{ Body: { path: string; content: string; baseMtime: number; baseSize: number } }>(
    '/api/files/drafts',
    {
      bodyLimit: 12 * MB,
      schema: { body: body(['path', 'content', 'baseMtime', 'baseSize'], { path: pathSchema, content: { type: 'string', maxLength: 5 * MB }, baseMtime: { type: 'integer', minimum: 0 }, baseSize: { type: 'integer', minimum: 0 } }) },
    },
    async (req, reply) => {
      const g = await guardTarget(req.body.path, allowed());
      if (!g.ok) return fail(reply, g);
      if (repo.putDraft(db, { ...req.body, path: g.path }) === 'too_many') return reply.code(409).send({ error: 'too_many', message: 'Limite de 20 rascunhos atingido' });
      return reply.code(204).send();
    },
  );

  app.delete<{ Body: { path: string } }>('/api/files/drafts', { schema: { body: body(['path'], { path: pathSchema }) } }, async (req, reply) => {
    repo.deleteDraft(db, req.body.path);
    return reply.code(204).send();
  });
}
