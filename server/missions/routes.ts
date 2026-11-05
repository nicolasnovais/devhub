import { relative, resolve } from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { MissionColumn, MissionCreate, MissionPatch, Project } from '../../shared/types.ts';
import { guardExisting } from '../files/guard.ts';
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

const realDate = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

export function registerMissionRoutes(app: FastifyInstance, s: Services): void {
  const db = app.devhub.db!;
  const { bus } = app.devhub;
  const changed = () => bus.emit({ type: 'missions:updated', data: {} });
  const bad = (reply: FastifyReply, error: string) => reply.code(400).send({ error });
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found' });
  const project = (path: string | null | undefined): Project | null => {
    const p = path ? s.projects.get(path) : undefined;
    return p && !p.missing ? p : null;
  };
  /** Null when the path is valid; otherwise the error code. Stores paths relative to the project. */
  const relDoc = async (projectPath: string | null, doc: string): Promise<{ ok: string } | { error: string }> => {
    const p = project(projectPath);
    if (!p) return { error: 'doc_without_project' };
    const g = await guardExisting(resolve(p.path, doc), [p.path]);
    return g.ok ? { ok: relative(g.root, g.path) } : { error: 'doc_outside_project' };
  };
  /** Shared by create and patch: trims the title and checks date and project. */
  const invalid = (b: MissionPatch): string | null => {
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
    schema: { params: idParams, body: { type: 'object', required: ['column', 'beforeId'], additionalProperties: strict, properties: { column, beforeId: { type: ['integer', 'null'] } } } },
  }, async (req, reply) => {
    const r = repo.moveMission(db, req.params.id, req.body.column, req.body.beforeId);
    if (r === 'not_found') return notFound(reply);
    if (r === 'archived') return reply.code(409).send({ error: 'archived', message: 'Restaure a missão antes de mover.' });
    changed();
    return repo.getMission(db, req.params.id);
  });

  app.post<Id & { Body: { archived: boolean } }>('/api/missions/:id/archive', {
    schema: { params: idParams, body: { type: 'object', required: ['archived'], additionalProperties: strict, properties: { archived: { type: 'boolean' } } } },
  }, async (req, reply) => {
    const m = repo.archiveMission(db, req.params.id, req.body.archived);
    if (!m) return notFound(reply);
    changed();
    return m;
  });

  app.delete<Id>('/api/missions/:id', { schema: { params: idParams } }, async (req, reply) => {
    const m = repo.getMission(db, req.params.id);
    if (!m) return notFound(reply);
    if (m.archivedAt === null) return reply.code(409).send({ error: 'not_archived', message: 'Arquive a missão antes de apagar.' });
    repo.deleteMission(db, m.id);
    changed();
    return reply.code(204).send();
  });

  app.put<Id & { Body: { subtasks: { text: string; done: boolean }[] } }>('/api/missions/:id/subtasks', {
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
}
