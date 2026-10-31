import type { FastifyInstance } from 'fastify';
import { pathKey, realDir } from '../paths.ts';
import * as repo from '../repo.ts';
import type { OpenTarget, Services } from '../services.ts';

const pathSchema = { type: 'string', minLength: 1, maxLength: 260 } as const;
const strict = { not: {} } as const; // see routes.ts: rejects unknown keys instead of stripping them
const pathOnly = { type: 'object', required: ['path'], additionalProperties: strict, properties: { path: pathSchema } } as const;

export function registerProjectRoutes(app: FastifyInstance, s: Services): void {
  const db = app.devhub.db!;
  const reg = s.projects;
  const notFound = { error: 'not_found' };

  app.get('/api/projects', async () => reg.state());
  app.post('/api/projects/rescan', async () => reg.refresh());

  app.patch<{ Body: { path: string; hidden?: boolean; pinned?: boolean } }>(
    '/api/projects',
    { schema: { body: { type: 'object', required: ['path'], minProperties: 2, additionalProperties: strict, properties: { path: pathSchema, hidden: { type: 'boolean' }, pinned: { type: 'boolean' } } } } },
    async (req, reply) => {
      const p = reg.get(req.body.path);
      if (!p) return reply.code(404).send(notFound);
      const { path: _path, ...patch } = req.body;
      repo.upsertProjectPref(db, p.path, patch);
      reg.remerge();
      return reg.get(p.path);
    },
  );

  app.post<{ Body: { path: string } }>('/api/projects/extra', { schema: { body: pathOnly } }, async (req, reply) => {
    const dir = await realDir(req.body.path);
    if (!dir) return reply.code(400).send({ error: 'not_a_directory', message: 'Pasta não encontrada' });
    repo.upsertProjectPref(db, dir, { extra: true, hidden: false });
    await reg.refresh();
    return reply.code(201).send(reg.get(dir));
  });

  app.delete<{ Body: { path: string } }>('/api/projects/extra', { schema: { body: pathOnly } }, async (req, reply) => {
    // The folder may be gone already; then compare the path as given.
    const key = pathKey((await realDir(req.body.path)) ?? req.body.path);
    const pref = repo.listProjectPrefs(db).find((p) => p.extra && p.key === key);
    if (!pref) return reply.code(404).send(notFound);
    repo.deleteProjectPref(db, pref.path);
    await reg.refresh();
    return reply.code(204).send();
  });

  app.put<{ Body: { path: string; workspaceId: string } }>(
    '/api/projects/workspace',
    { schema: { body: { type: 'object', required: ['path', 'workspaceId'], additionalProperties: strict, properties: { path: pathSchema, workspaceId: { type: 'string', minLength: 1, maxLength: 64 } } } } },
    async (req, reply) => {
      const p = reg.get(req.body.path);
      if (!p) return reply.code(404).send(notFound);
      if (!repo.setProjectWorkspace(db, p.path, req.body.workspaceId)) return reply.code(404).send({ error: 'workspace_not_found' });
      reg.remerge();
      return reply.code(204).send();
    },
  );

  app.post<{ Body: { path: string; target: OpenTarget } }>(
    '/api/projects/open-external',
    { schema: { body: { type: 'object', required: ['path', 'target'], additionalProperties: strict, properties: { path: pathSchema, target: { enum: ['vscode', 'explorer'] } } } } },
    async (req, reply) => {
      const p = reg.get(req.body.path);
      if (!p || p.missing) return reply.code(404).send(notFound);
      if ((await s.openExternal(req.body.target, p.path)) === 'not_found') return reply.code(404).send({ error: 'app_not_found', message: 'VSCode não encontrado' });
      return reply.code(204).send();
    },
  );
}
