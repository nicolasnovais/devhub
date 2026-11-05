import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Services } from '../services.ts';

export function registerGamificationRoutes(app: FastifyInstance, s: Services): void {
  const down = (reply: FastifyReply) => reply.code(503).send({ error: 'unavailable', message: 'Gamificação indisponível.' });
  app.get('/api/gamification/profile', async (_req, reply) => (s.gamification ? s.gamification.profile() : down(reply)));
  app.post('/api/gamification/sync', async (_req, reply) => {
    if (!s.gamification) return down(reply);
    await s.gamification.sync({ commits: true });
    return s.gamification.profile();
  });
}
