import { stat } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { MissionColumn, MissionCreate, MissionPatch, Project } from '../../shared/types.ts';
import { guardExisting } from '../files/guard.ts';
import { missionCommits } from './commits.ts';
import { scanTodos, titleFromTodo } from './todos.ts';
import { pathKey } from '../paths.ts';
import * as repo from '../repo.ts';
import type { Services } from '../services.ts';

const strict = { not: {} } as const;
const fields = {
  title: { type: 'string', minLength: 1, maxLength: 400 },
  description: { type: 'string', maxLength: 20000 },
  priority: { enum: ['low', 'medium', 'high', 'critical'] },
  difficulty: { enum: ['easy', 'medium', 'hard', 'boss'] },
  dueDate: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  projectPath: { type: ['string', 'null'], minLength: 1, maxLength: 260 },
  docPath: { type: ['string', 'null'], minLength: 1, maxLength: 260 },
} as const;
const column = { enum: ['backlog', 'todo', 'doing', 'done'] } as const;
const idParams = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;
type Id = { Params: { id: number } };

const MESSAGES = {
  bad_title: 'O título precisa ter de 1 a 200 caracteres.',
  bad_date: 'Data inválida.',
  unknown_project: 'Projeto indisponível.',
  doc_without_project: 'Escolha um projeto antes de ligar um documento.',
  doc_not_found: 'Documento não encontrado no projeto.',
  doc_outside_project: 'O documento precisa ficar dentro do projeto.',
  doc_bad_path: 'Caminho de documento inválido.',
  doc_not_a_file: 'O documento precisa ser um arquivo.',
} as const;
type BadCode = keyof typeof MESSAGES;

/** The default answer to a schema failure is English and names the field path, and the toast shows it as is. */
const validated = {
  errorHandler(e: FastifyError, _req: FastifyRequest, reply: FastifyReply) {
    if (e.validation) return reply.code(400).send({ error: 'invalid_input', message: 'Dados inválidos. Confira os campos.' });
    return reply.send(e);
  },
};

const realDate = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

export function registerMissionRoutes(app: FastifyInstance, s: Services): void {
  const db = app.devhub.db!;
  const { bus } = app.devhub;
  const changed = () => bus.emit({ type: 'missions:updated', data: {} });
  const bad = (reply: FastifyReply, error: BadCode) => reply.code(400).send({ error, message: MESSAGES[error] });
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found', message: 'Missão não encontrada.' });
  const project = (path: string | null | undefined): Project | null => {
    const p = path ? s.projects.get(path) : undefined;
    return p && !p.missing ? p : null;
  };
  /** Null when the path is valid; otherwise the error code. Stores paths relative to the project. */
  const relDoc = async (projectPath: string | null, doc: string): Promise<{ ok: string } | { error: BadCode }> => {
    const p = project(projectPath);
    if (!p) return { error: 'doc_without_project' };
    const g = await guardExisting(resolve(p.path, doc), [p.path]);
    if (!g.ok) return { error: g.error === 'not_found' ? 'doc_not_found' : g.error === 'outside' ? 'doc_outside_project' : 'doc_bad_path' };
    const rel = relative(g.root, g.path);
    const file = await stat(g.path).then((s) => s.isFile(), () => false);
    return rel && file ? { ok: rel } : { error: 'doc_not_a_file' };
  };
  /** Shared by create and patch: trims the title and checks date and project. */
  const invalid = (b: MissionPatch): BadCode | null => {
    if (b.title !== undefined) {
      b.title = b.title.trim();
      if (!b.title || b.title.length > 200) return 'bad_title';
    }
    if (b.dueDate && !realDate(b.dueDate)) return 'bad_date';
    if (b.projectPath && !project(b.projectPath)) return 'unknown_project';
    return null;
  };

  app.get<{ Querystring: { archived?: string } }>('/api/missions', async (req) => repo.listMissions(db, req.query.archived === '1'));

  app.post<{ Body: MissionCreate }>('/api/missions', {
    ...validated,
    schema: { body: { type: 'object', required: ['title'], additionalProperties: strict, properties: { ...fields, column } } },
  }, async (req, reply) => {
    const b = { ...req.body };
    const err = invalid(b);
    if (err) return bad(reply, err);
    if (b.docPath) {
      const d = await relDoc(b.projectPath ?? null, b.docPath);
      if ('error' in d) return bad(reply, d.error);
      b.docPath = d.ok;
    }
    const m = repo.createMission(db, b);
    changed();
    return reply.code(201).send(m);
  });

  app.patch<Id & { Body: MissionPatch }>('/api/missions/:id', {
    ...validated,
    schema: { params: idParams, body: { type: 'object', minProperties: 1, additionalProperties: strict, properties: fields } },
  }, async (req, reply) => {
    const cur = repo.getMission(db, req.params.id);
    if (!cur) return notFound(reply);
    const b = { ...req.body };
    const err = invalid(b);
    if (err) return bad(reply, err);
    const nextProject = b.projectPath === undefined ? cur.projectPath : b.projectPath;
    const moved = (nextProject ? pathKey(nextProject) : null) !== (cur.projectPath ? pathKey(cur.projectPath) : null);
    if (moved && b.docPath === undefined) b.docPath = null;
    if (b.docPath) {
      const d = await relDoc(nextProject, b.docPath);
      if ('error' in d) return bad(reply, d.error);
      b.docPath = d.ok;
    }
    const m = repo.updateMission(db, cur.id, b);
    changed();
    return m;
  });

  app.post<Id & { Body: { column: MissionColumn; beforeId: number | null } }>('/api/missions/:id/move', {
    ...validated,
    schema: { params: idParams, body: { type: 'object', required: ['column', 'beforeId'], additionalProperties: strict, properties: { column, beforeId: { type: ['integer', 'null'] } } } },
  }, async (req, reply) => {
    const r = repo.moveMission(db, req.params.id, req.body.column, req.body.beforeId);
    if (r === 'not_found') return notFound(reply);
    if (r === 'archived') return reply.code(409).send({ error: 'archived', message: 'Restaure a missão antes de mover.' });
    changed();
    return repo.getMission(db, req.params.id);
  });

  app.post<Id & { Body: { archived: boolean } }>('/api/missions/:id/archive', {
    ...validated,
    schema: { params: idParams, body: { type: 'object', required: ['archived'], additionalProperties: strict, properties: { archived: { type: 'boolean' } } } },
  }, async (req, reply) => {
    const m = repo.archiveMission(db, req.params.id, req.body.archived);
    if (!m) return notFound(reply);
    changed();
    return m;
  });

  app.delete<Id>('/api/missions/:id', { ...validated, schema: { params: idParams } }, async (req, reply) => {
    const m = repo.getMission(db, req.params.id);
    if (!m) return notFound(reply);
    if (m.archivedAt === null) return reply.code(409).send({ error: 'not_archived', message: 'Arquive a missão antes de apagar.' });
    repo.deleteMission(db, m.id);
    changed();
    return reply.code(204).send();
  });

  app.put<Id & { Body: { subtasks: { text: string; done: boolean }[] } }>('/api/missions/:id/subtasks', {
    ...validated,
    schema: {
      params: idParams,
      body: {
        type: 'object', required: ['subtasks'], additionalProperties: strict,
        properties: { subtasks: { type: 'array', maxItems: 100, items: { type: 'object', required: ['text', 'done'], additionalProperties: strict, properties: { text: { type: 'string', minLength: 1, maxLength: 200 }, done: { type: 'boolean' } } } } },
      },
    },
  }, async (req, reply) => {
    const m = repo.setSubtasks(db, req.params.id, req.body.subtasks);
    if (!m) return notFound(reply);
    changed();
    return m;
  });

  const noRg = (reply: FastifyReply) => reply.code(503).send({ error: 'rg_unavailable', message: s.files?.rgError ?? 'Busca indisponível' });
  const missing = (reply: FastifyReply) => reply.code(404).send({ error: 'unknown_project', message: 'Projeto indisponível.' });
  const failed = (reply: FastifyReply, e: unknown) => reply.code(502).send({ error: 'read_failed', message: e instanceof Error ? e.message : String(e) });

  app.get<Id>('/api/missions/:id/commits', { ...validated, schema: { params: idParams } }, async (req, reply) => {
    const m = repo.getMission(db, req.params.id);
    if (!m) return notFound(reply);
    const p = project(m.projectPath);
    if (!p?.hasGit) return [];
    try {
      return await missionCommits(p.path, m.id);
    } catch (e) {
      return failed(reply, e);
    }
  });

  app.get<{ Querystring: { project?: string } }>('/api/missions/todos', async (req, reply) => {
    const p = project(req.query.project);
    if (!p) return missing(reply);
    const rg = s.files?.rg;
    if (!rg) return noRg(reply);
    try {
      return await scanTodos(rg, p.path, repo.handledTodos(db, p.path));
    } catch (e) {
      return failed(reply, e);
    }
  });

  const pathField = { type: 'string', minLength: 1, maxLength: 260 } as const;
  const hashField = { type: 'string', pattern: '^[0-9a-f]{64}$' } as const;

  app.post<{ Body: { project: string; file: string; hash: string } }>('/api/missions/todos/convert', {
    ...validated,
    schema: { body: { type: 'object', required: ['project', 'file', 'hash'], additionalProperties: strict, properties: { project: pathField, file: pathField, hash: hashField } } },
  }, async (req, reply) => {
    const p = project(req.body.project);
    if (!p) return missing(reply);
    const rg = s.files?.rg;
    if (!rg) return noRg(reply);
    const gone = () => reply.code(409).send({ error: 'todo_gone', message: 'Este TODO mudou. A lista foi atualizada.' });
    if (repo.handledTodos(db, p.path).has(req.body.hash)) return gone();
    const g = await guardExisting(resolve(p.path, req.body.file), [p.path]);
    if (!g.ok) return gone();
    let t;
    try {
      t = (await scanTodos(rg, p.path, new Set(), g.path, Infinity)).todos.find((x) => x.hash === req.body.hash);
    } catch (e) {
      return failed(reply, e);
    }
    // The scan awaited, so a concurrent convert of this TODO may have finished. No await from here to the insert.
    if (!t || repo.handledTodos(db, p.path).has(t.hash)) return gone();
    const m = repo.createMission(db, { title: titleFromTodo(t.text, t.file), description: `${t.file}:${t.line}`, projectPath: p.path, sourceHash: t.hash });
    changed();
    return reply.code(201).send(m);
  });

  app.post<{ Body: { project: string; hash: string } }>('/api/missions/todos/dismiss', {
    ...validated,
    schema: { body: { type: 'object', required: ['project', 'hash'], additionalProperties: strict, properties: { project: pathField, hash: hashField } } },
  }, async (req, reply) => {
    const p = project(req.body.project);
    if (!p) return missing(reply);
    repo.dismissTodo(db, p.path, req.body.hash);
    changed();
    return reply.code(204).send();
  });
}
