import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ALLOWED_ORIGINS, buildApp } from '../../../server/app.ts';
import { createBus } from '../../../server/bus.ts';

const TOKEN = 't'.repeat(64);
const cookie = { cookie: `devhub=${TOKEN}` };
let app: FastifyInstance;
beforeEach(async () => {
  app = await buildApp({ db: null, dbError: 'file is not a database', dbPath: 'C:/dh/data/devhub.db', bus: createBus(), token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '/tmp', checkAutostart: async () => false });
});
afterEach(() => app.close());

describe('degraded mode (database failed to open)', () => {
  it('health reports the db failure with path and error', async () => {
    const res = await app.inject({ url: '/api/health', headers: cookie });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, db: false, dbError: 'file is not a database', dbPath: 'C:/dh/data/devhub.db' });
  });

  it('still requires auth', async () => {
    expect((await app.inject({ url: '/api/health' })).statusCode).toBe(401);
  });

  it('other API routes and /ws answer 503 db_unavailable', async () => {
    for (const url of ['/api/settings', '/api/workspaces', '/ws']) {
      const res = await app.inject({ url, headers: cookie });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ error: 'db_unavailable' });
    }
  });
});
