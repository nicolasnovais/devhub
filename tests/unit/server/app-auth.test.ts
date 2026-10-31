import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ALLOWED_ORIGINS, buildApp } from '../../../server/app.ts';
import { createBus } from '../../../server/bus.ts';
import { openDb } from '../../../server/db.ts';
import { emptyTelemetry } from '../../../shared/types.ts';

const TOKEN = 't'.repeat(64);
let app: FastifyInstance;
beforeEach(async () => {
  app = await buildApp({ db: openDb(':memory:'), bus: createBus(), token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: '0.1.0', dataDir: '/tmp', checkAutostart: async () => false });
});
afterEach(() => app.close());

const cookie = { cookie: `devhub=${TOKEN}` };

describe('auth', () => {
  it('rejects API calls without the cookie', async () => {
    expect((await app.inject({ url: '/api/health' })).statusCode).toBe(401);
  });

  it('exchanges a valid token for an HttpOnly cookie and redirects to /', async () => {
    const res = await app.inject({ url: `/auth?t=${TOKEN}` });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/');
    const set = String(res.headers['set-cookie']);
    expect(set).toContain(`devhub=${TOKEN}`);
    expect(set).toContain('HttpOnly');
    expect(set).toContain('SameSite=Strict');
  });

  it('refuses a wrong token', async () => {
    const res = await app.inject({ url: '/auth?t=wrong' });
    expect(res.statusCode).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('shows the denied page on / without the cookie', async () => {
    const res = await app.inject({ url: '/' });
    expect(res.statusCode).toBe(401);
    expect(res.body).toContain('Acesso negado');
  });

  it('rejects an encoded API path without the cookie', async () => {
    expect((await app.inject({ url: '/%61pi/health' })).statusCode).toBe(401);
  });

  it('denies unknown static paths without the cookie', async () => {
    const res = await app.inject({ url: '/assets/x.js' });
    expect(res.statusCode).toBe(401);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Acesso negado');
  });

  it('answers 400 for malformed percent-encoding', async () => {
    // Fastify's router rejects this before the hook runs (FST_ERR_BAD_URL); the status is what matters.
    const res = await app.inject({ url: '/%E0%A4%A' });
    expect(res.statusCode).toBe(400);
  });

  it('serves health with the cookie', async () => {
    const res = await app.inject({ url: '/api/health', headers: cookie });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, db: true, version: '0.1.0' });
  });

  it('blocks mutating requests from a foreign origin', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/health', headers: { ...cookie, origin: 'http://evil.example' } });
    expect(res.statusCode).toBe(403);
  });
});

describe('bus', () => {
  it('delivers events, remembers the last per type and unsubscribes', () => {
    const bus = createBus();
    const got: string[] = [];
    const off = bus.on((e) => got.push(e.type));
    const t = { type: 'telemetry' as const, data: emptyTelemetry({ cpu: 1, ramUsed: 1, ramTotal: 2, ts: 1 }) };
    bus.emit(t);
    off();
    bus.emit(t);
    expect(got).toEqual(['telemetry']);
    expect(bus.last('telemetry')).toEqual(t);
  });
});
