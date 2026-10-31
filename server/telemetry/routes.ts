import type { FastifyInstance } from 'fastify';
import type { HistoryRange } from '../../shared/types.ts';
import type { Services } from '../services.ts';

export function registerTelemetryRoutes(app: FastifyInstance, s: Services): void {
  const history = s.history;
  if (!history) return;
  app.get<{ Querystring: { range: HistoryRange } }>(
    '/api/telemetry/history',
    { schema: { querystring: { type: 'object', required: ['range'], properties: { range: { enum: ['5m', '1h', '24h'] } } } } },
    async (req) => history.query(req.query.range),
  );
}
