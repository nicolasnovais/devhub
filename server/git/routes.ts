import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Project } from '../../shared/types.ts';
import type { Services } from '../services.ts';
import { confirmed } from './guard.ts';
import * as ops from './ops.ts';
import { GitError, type GitErrorKind } from './run.ts';

const strict = { not: {} } as const;
const pathSchema = { type: 'string', minLength: 1, maxLength: 260 } as const;
const fileSchema = { type: 'string', minLength: 1, maxLength: 1024 } as const;
const body = (required: string[], properties: Record<string, object>) => ({ type: 'object', required: ['path', ...required], additionalProperties: strict, properties: { path: pathSchema, ...properties } }) as const;

const STATUS: Record<GitErrorKind, number> = { not_found: 503, timeout: 504, locked: 409, rejected: 409, auth: 401, diverged: 409, dirty: 409, stale: 409, failed: 400 };

export function registerGitRoutes(app: FastifyInstance, s: Services): void {
  const g = s.git!;
  const repoOf = (path: string | undefined): Project | null => {
    const p = path ? s.projects.get(path) : undefined;
    return p && p.hasGit && !p.missing ? p : null;
  };
  /** Runs a handler with the resolved project and turns GitError into a status. */
  const guarded = async <T>(reply: FastifyReply, path: string | undefined, fn: (p: Project) => Promise<T>) => {
    const p = repoOf(path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    try {
      const out = await fn(p);
      return out === undefined ? reply.code(204).send() : out;
    } catch (e) {
      if (e instanceof GitError) return reply.code(STATUS[e.kind]).send({ error: e.kind, message: e.message, output: e.output });
      throw e;
    }
  };

  app.get<{ Querystring: { path: string } }>('/api/git/status', (req, reply) => guarded(reply, req.query.path, (p) => ops.readStatus(p.path)));
  app.get<{ Querystring: { path: string; file: string; staged?: string } }>('/api/git/diff', (req, reply) => guarded(reply, req.query.path, (p) => ops.readDiff(p.path, req.query.file ?? '', req.query.staged === 'true')));
  app.get<{ Querystring: { path: string; skip?: string } }>('/api/git/log', (req, reply) => guarded(reply, req.query.path, (p) => ops.readLog(p.path, Math.max(0, Number(req.query.skip) || 0))));
  app.get<{ Querystring: { path: string; hash: string } }>('/api/git/show', (req, reply) => guarded(reply, req.query.path, (p) => ops.readShow(p.path, req.query.hash ?? '')));
  app.get<{ Querystring: { path: string } }>('/api/git/branches', (req, reply) => guarded(reply, req.query.path, (p) => ops.readBranches(p.path)));
  app.get<{ Querystring: { path: string } }>('/api/git/push-preview', (req, reply) => guarded(reply, req.query.path, (p) => ops.pushPreview(p.path, { projectName: p.name, link: g.link(p.path) })));

  const filesBody = body(['files'], { files: { type: 'array', minItems: 1, maxItems: 500, items: fileSchema } });
  const hunkBody = body(['file', 'hunk', 'diffHash'], { file: fileSchema, hunk: { type: 'integer', minimum: 0 }, diffHash: { type: 'string', pattern: '^[0-9a-f]{64}$' } });
  type Files = { path: string; files: string[] };
  type Hunk = { path: string; file: string; hunk: number; diffHash: string };

  app.post<{ Body: Files }>('/api/git/stage', { schema: { body: filesBody } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.stage(p.path, req.body.files))));
  app.post<{ Body: Files }>('/api/git/unstage', { schema: { body: filesBody } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.unstage(p.path, req.body.files))));
  app.post<{ Body: Hunk }>('/api/git/stage-hunk', { schema: { body: hunkBody } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.stageHunk(p.path, req.body.file, req.body.hunk, req.body.diffHash))));
  app.post<{ Body: Hunk }>('/api/git/unstage-hunk', { schema: { body: hunkBody } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.unstageHunk(p.path, req.body.file, req.body.hunk, req.body.diffHash))));

  app.post<{ Body: { path: string; message: string } }>('/api/git/commit', { schema: { body: body(['message'], { message: { type: 'string', minLength: 1, maxLength: 20000 } }) } }, (req, reply) =>
    guarded(reply, req.body.path, (p) => g.write(p.path, async () => ({ output: await ops.commit(p.path, req.body.message) }))));

  const shown = { type: 'string', minLength: 1, maxLength: 260 } as const;
  app.post<{ Body: { path: string; confirmName?: string } & ops.PushExpected }>('/api/git/push', { schema: { body: body([], { confirmName: { type: 'string', maxLength: 260 }, expectedBranch: shown, expectedTarget: shown, expectedHead: shown }) } }, (req, reply) =>
    guarded(reply, req.body.path, (p) => g.write(p.path, async () => {
      // Classified again here, under the lock: the dialog is a convenience, this is the lock.
      const preview = await ops.pushPreview(p.path, { projectName: p.name, link: g.link(p.path) });
      ops.assertAsShown(preview, req.body);
      if (!confirmed(preview.guard, req.body.confirmName)) {
        reply.code(428);
        return { error: 'confirm_required', message: 'Digite o nome do projeto para publicar em produção.', guard: preview.guard };
      }
      return { output: await ops.push(p.path, preview, g.progress(p.path, 'push')) };
    })));

  app.post<{ Body: { path: string } }>('/api/git/pull', { schema: { body: body([], {}) } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, async () => ({ output: await ops.pull(p.path, g.progress(p.path, 'pull')) }))));
  app.post<{ Body: { path: string } }>('/api/git/fetch', { schema: { body: body([], {}) } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, async () => ({ output: await ops.fetchAll(p.path, g.progress(p.path, 'fetch')) }))));

  const name = { type: 'string', minLength: 1, maxLength: 200 } as const;
  app.post<{ Body: { path: string; name: string; from?: string } }>('/api/git/branch', { schema: { body: body(['name'], { name, from: name }) } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.createBranch(p.path, req.body.name, req.body.from))));
  app.post<{ Body: { path: string; name: string } }>('/api/git/switch', { schema: { body: body(['name'], { name }) } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.switchBranch(p.path, req.body.name))));
}
