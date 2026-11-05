import type { FastifyInstance, FastifyReply } from 'fastify';
import type { DeployLink, Project, TokenInfo, VercelProject } from '../../shared/types.ts';
import { git } from '../git/run.ts';
import * as repo from '../repo.ts';
import type { Services } from '../services.ts';
import { readMigrations } from './migrations.ts';
import { redact } from './secrets.ts';
import { repoFromOrigin, VercelError } from './vercel.ts';

const strict = { not: {} } as const;
const pathSchema = { type: 'string', minLength: 1, maxLength: 260 } as const;
const nullable = (max: number, pattern?: string) => ({ type: ['string', 'null'], maxLength: max, ...(pattern ? { pattern } : {}) });

const originOf = (path: string): Promise<string> => git(path, ['remote', 'get-url', 'origin']).catch(() => '');

export function registerDeployRoutes(app: FastifyInstance, s: Services): void {
  const db = app.devhub.db!;
  const project = (path: string | undefined): Project | null => {
    const p = path ? s.projects.get(path) : undefined;
    return p && !p.missing ? p : null;
  };
  const clientOr = async () => {
    const token = await s.deploy!.tokens.get();
    return token ? s.deploy!.makeClient(token) : null;
  };
  const unavailable = (reply: FastifyReply) => reply.code(503).send({ error: 'deploy_unavailable', message: s.deploy?.error ?? 'Deploy indisponível' });
  const ready = () => !!s.deploy && !s.deploy.error;
  /** Any failure of a Vercel call (API error or network) becomes a 502 with the token scrubbed. */
  const vercelFailed = async (reply: FastifyReply, e: unknown) => {
    const message = redact(e instanceof Error ? e.message : String(e), await s.deploy!.tokens.get().catch(() => null));
    return reply.code(502).send({ error: 'vercel_error', message });
  };

  app.addHook('preHandler', async (req, reply) => {
    if (req.url.startsWith('/api/deploy/') && !ready()) return unavailable(reply);
  });

  app.get('/api/deploy/token', async (): Promise<TokenInfo> => {
    let token: string | null;
    try {
      token = await s.deploy!.tokens.get();
    } catch (e) {
      return { configured: s.deploy!.tokens.configured(), user: null, error: e instanceof Error ? e.message : String(e), invalid: false };
    }
    if (!token) return { configured: s.deploy!.tokens.configured(), user: null, error: null, invalid: false };
    try {
      return { configured: true, user: await s.deploy!.makeClient(token).user(), error: null, invalid: false };
    } catch (e) {
      const invalid = e instanceof VercelError && (e.status === 401 || e.status === 403);
      return { configured: true, user: null, error: redact(e instanceof Error ? e.message : String(e), token), invalid };
    }
  });

  app.put<{ Body: { token: string } }>('/api/deploy/token', { schema: { body: { type: 'object', required: ['token'], additionalProperties: strict, properties: { token: { type: 'string', minLength: 8, maxLength: 200 } } } } }, async (req, reply) => {
    let user: string;
    try {
      user = await s.deploy!.makeClient(req.body.token).user();
    } catch (e) {
      const message = redact(e instanceof Error ? e.message : String(e), req.body.token);
      return reply.code(e instanceof VercelError ? 400 : 502).send({ error: 'token_rejected', message });
    }
    await s.deploy!.tokens.set(req.body.token);
    s.deploy!.poller.reset();
    return { configured: true, user, error: null, invalid: false } satisfies TokenInfo;
  });

  app.delete('/api/deploy/token', async (_req, reply) => {
    await s.deploy!.tokens.clear();
    return reply.code(204).send();
  });

  app.get<{ Querystring: { path?: string } }>('/api/deploy/projects', async (req, reply) => {
    let projects: VercelProject[];
    try {
      const client = await clientOr();
      if (!client) return reply.code(409).send({ error: 'no_token', message: 'Configure o token da Vercel.' });
      projects = await client.projects();
    } catch (e) {
      return vercelFailed(reply, e);
    }
    const p = project(req.query.path);
    const repoName = p ? repoFromOrigin(await originOf(p.path)) : null;
    const suggested = repoName ? projects.find((x) => x.repo?.toLowerCase() === repoName)?.id ?? null : null;
    return { projects, suggested };
  });

  app.get<{ Querystring: { path: string } }>('/api/deploy/link', async (req, reply) => {
    const p = project(req.query.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    return repo.getDeployLink(db, p.path) ?? { projectPath: p.path, vercelProjectId: null, vercelProjectName: null, vercelTeamId: null, productionBranch: null, supabaseRef: null };
  });

  app.put<{ Body: Omit<DeployLink, 'projectPath'> & { path: string } }>('/api/deploy/link', {
    schema: { body: { type: 'object', required: ['path', 'vercelProjectId', 'vercelProjectName', 'vercelTeamId', 'productionBranch', 'supabaseRef'], additionalProperties: strict, properties: {
      path: pathSchema, vercelProjectId: nullable(100), vercelProjectName: nullable(200), vercelTeamId: nullable(100), productionBranch: nullable(200), supabaseRef: nullable(40, '^[a-z0-9]{10,40}$'),
    } } },
  }, async (req, reply) => {
    const p = project(req.body.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    const { path: _path, ...rest } = req.body;
    const before = repo.getDeployLink(db, p.path)?.vercelProjectId ?? null;
    repo.upsertDeployLink(db, { projectPath: p.path, ...rest });
    if (before !== rest.vercelProjectId) s.deploy!.poller.forget(p.path);
    void s.deploy!.poller.tick().catch(() => undefined);
    return repo.getDeployLink(db, p.path);
  });

  app.get<{ Querystring: { path: string } }>('/api/deploy/deployments', async (req, reply) => {
    const p = project(req.query.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    return s.deploy!.poller.info(p.path);
  });

  app.get<{ Params: { id: string }; Querystring: { path: string } }>('/api/deploy/deployments/:id/log', async (req, reply) => {
    const p = project(req.query.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    try {
      const client = await clientOr();
      if (!client) return reply.code(409).send({ error: 'no_token', message: 'Configure o token da Vercel.' });
      return { log: await client.log(req.params.id, repo.getDeployLink(db, p.path)?.vercelTeamId ?? null) };
    } catch (e) {
      return vercelFailed(reply, e);
    }
  });

  app.get<{ Querystring: { path: string } }>('/api/deploy/migrations', async (req, reply) => {
    const p = project(req.query.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    const { present, rows } = await readMigrations(p.path, repo.listMigrationMarks(db, p.path));
    return { present, rows, supabaseRef: repo.getDeployLink(db, p.path)?.supabaseRef ?? null };
  });

  const markBody = { type: 'object', required: ['path'], additionalProperties: strict, properties: { path: pathSchema, file: { type: 'string', minLength: 1, maxLength: 260 } } } as const;

  app.put<{ Body: { path: string; file?: string } }>('/api/deploy/migrations/mark', { schema: { body: markBody } }, async (req, reply) => {
    const p = project(req.body.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    const { hashes } = await readMigrations(p.path, []);
    const files = req.body.file === undefined ? [...hashes.keys()] : [req.body.file];
    if (files.some((f) => !hashes.has(f))) return reply.code(404).send({ error: 'not_found' });
    const at = new Date().toISOString();
    for (const f of files) repo.setMigrationMark(db, p.path, f, hashes.get(f)!, at);
    return reply.code(204).send();
  });

  app.delete<{ Body: { path: string; file: string } }>('/api/deploy/migrations/mark', { schema: { body: { ...markBody, required: ['path', 'file'] } } }, async (req, reply) => {
    const p = project(req.body.path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    repo.deleteMigrationMark(db, p.path, req.body.file);
    return reply.code(204).send();
  });
}
