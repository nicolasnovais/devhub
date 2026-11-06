import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ClaudeDecision } from '../../shared/types.ts';
import type { Services } from '../services.ts';

const strict = { not: {} } as const;
const idParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', minLength: 1, maxLength: 64 } } } as const;
type Id = { Params: { id: string } };

export function registerClaudeRoutes(app: FastifyInstance, s: Services): void {
  const down = (reply: FastifyReply) => reply.code(503).send({ error: 'unavailable', message: 'Console do Claude indisponível.' });
  const missing = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found', message: 'Conversa não encontrada.' });

  app.get('/api/claude/chats', async (_req, reply) => (s.claude ? s.claude.list() : down(reply)));

  app.post<{ Body: { projectPath: string } }>('/api/claude/chats', {
    schema: { body: { type: 'object', required: ['projectPath'], additionalProperties: strict, properties: { projectPath: { type: 'string', minLength: 1, maxLength: 260 } } } },
  }, async (req, reply) => {
    if (!s.claude) return down(reply);
    const project = s.projects.get(req.body.projectPath);
    if (!project || project.missing) return reply.code(400).send({ error: 'unknown_project', message: 'Projeto indisponível.' });
    return s.claude.create(project.path);
  });

  app.get<Id>('/api/claude/chats/:id', { schema: { params: idParams } }, async (req, reply) => {
    if (!s.claude) return down(reply);
    return s.claude.detail(req.params.id) ?? missing(reply);
  });

  app.post<Id & { Body: { text: string } }>('/api/claude/chats/:id/messages', {
    schema: { params: idParams, body: { type: 'object', required: ['text'], additionalProperties: strict, properties: { text: { type: 'string', minLength: 1, maxLength: 20000 } } } },
  }, async (req, reply) => {
    if (!s.claude) return down(reply);
    const r = s.claude.send(req.params.id, req.body.text);
    if (r === 'not_found') return missing(reply);
    if (r === 'busy') return reply.code(409).send({ error: 'busy', message: 'O Claude ainda está trabalhando nesta conversa.' });
    if (r === 'limit') return reply.code(429).send({ error: 'limit', message: 'Três conversas já estão trabalhando. Espere uma terminar.' });
    return { ok: true };
  });

  app.post<Id & { Body: { requestId: string; decision: ClaudeDecision } }>('/api/claude/chats/:id/approval', {
    schema: {
      params: idParams,
      body: { type: 'object', required: ['requestId', 'decision'], additionalProperties: strict, properties: { requestId: { type: 'string', minLength: 1, maxLength: 64 }, decision: { enum: ['once', 'chat', 'deny'] } } },
    },
  }, async (req, reply) => {
    if (!s.claude) return down(reply);
    const r = s.claude.decide(req.params.id, req.body.requestId, req.body.decision);
    if (r === 'stale') return reply.code(409).send({ error: 'stale', message: 'Este pedido já foi resolvido.' });
    if (r === 'invalid') return reply.code(400).send({ error: 'invalid_decision', message: 'Comandos precisam de aprovação a cada vez.' });
    return { ok: true };
  });

  app.post<Id>('/api/claude/chats/:id/stop', { schema: { params: idParams } }, async (req, reply) => {
    if (!s.claude) return down(reply);
    return { stopped: s.claude.stop(req.params.id) };
  });

  app.delete<Id>('/api/claude/chats/:id', { schema: { params: idParams } }, async (req, reply) => {
    if (!s.claude) return down(reply);
    const r = s.claude.remove(req.params.id);
    if (r === 'not_found') return missing(reply);
    if (r === 'busy') return reply.code(409).send({ error: 'busy', message: 'Pare o Claude antes de apagar a conversa.' });
    return { ok: true };
  });
}
