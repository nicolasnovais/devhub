import { timingSafeEqual } from 'node:crypto';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Health } from '../shared/types.ts';
import type { Bus } from './bus.ts';
import type { Db } from './db.ts';
import { registerRoutes } from './routes.ts';
import type { Services } from './services.ts';
import { registerWs } from './ws.ts';

export type AppOptions = {
  db: Db | null;
  /** Set when the database could not be opened: the app runs degraded (health only). */
  dbError?: string;
  dbPath?: string;
  bus: Bus;
  token: string;
  allowedOrigins: string[];
  version: string;
  dataDir: string;
  checkAutostart: () => Promise<boolean>;
  /** E2 services; absent in E1-only tests. */
  services?: Services;
};

export const COOKIE = 'devhub';
export const allowedOrigins = (port: number, dev = false): string[] => [
  `http://127.0.0.1:${port}`,
  `http://localhost:${port}`,
  ...(dev ? ['http://127.0.0.1:5173', 'http://localhost:5173'] : []),
];
export const ALLOWED_ORIGINS = allowedOrigins(7777);
const isWs = (path: string | null) => path !== null && (path === '/ws' || path.startsWith('/ws/'));

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const DENIED = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>DEVHUB</title>
<body style="margin:0;background:#07020a;color:#f1ecee;font:16px 'JetBrains Mono',monospace;display:grid;place-items:center;height:100vh">
<div><h1 style="color:#fcee0a;font-size:28px">Acesso negado</h1>
<p>Abra o DEVHUB pelo atalho, ou pelo link com token mostrado no terminal do servidor.</p></div></body></html>`;

function safeEqual(a: string | undefined, b: string): boolean {
  if (!a) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Decoded path without query, repeated slashes collapsed. Null when the percent-encoding is malformed. */
function normalizePath(url: string): string | null {
  try {
    return decodeURIComponent(url.split('?')[0]).replace(/\/{2,}/g, '/');
  } catch {
    return null;
  }
}

function dbOk(db: Db | null): boolean {
  if (!db) return false;
  try {
    db.prepare('SELECT 1').get();
    return true;
  } catch {
    return false;
  }
}

export async function buildApp(o: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cookie);
  const started = Date.now();
  app.decorate('devhub', { ...o, started });
  await registerWs(app);

  // Default-deny: every request needs the cookie except GET /auth (which checks the token itself).
  // Classification uses the decoded, slash-collapsed path, the same one the router sees.
  app.addHook('onRequest', async (req, reply) => {
    const path = normalizePath(req.url);
    const origin = req.headers.origin;
    // Requests with no Origin header skip this check on purpose: non-browser clients still need the cookie,
    // and SameSite=Strict covers browsers.
    if ((MUTATING.has(req.method) || isWs(path)) && origin && !o.allowedOrigins.includes(origin)) {
      return reply.code(403).send({ error: 'forbidden_origin' });
    }
    if (path === null) return reply.code(400).send({ error: 'bad_path' });
    if (req.method === 'GET' && path === '/auth') return;
    if (!safeEqual(req.cookies[COOKIE], o.token)) {
      if (path.startsWith('/api/') || isWs(path)) {
        return reply.code(401).send({ error: 'unauthorized' });
      }
      return reply.code(401).type('text/html').send(DENIED);
    }
    // Degraded mode (database failed to open): only the health endpoint answers.
    if (!o.db && (isWs(path) || (path.startsWith('/api/') && path !== '/api/health'))) {
      return reply.code(503).send({ error: 'db_unavailable' });
    }
  });

  app.get('/auth', async (req, reply) => {
    const { t } = req.query as { t?: string };
    if (!safeEqual(t, o.token)) return reply.code(401).type('text/html').send(DENIED);
    reply.setCookie(COOKIE, o.token, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 60 * 60 * 24 * 400 });
    return reply.redirect('/');
  });

  app.get('/api/health', async (): Promise<Health> => ({
    ok: true,
    db: dbOk(o.db),
    version: o.version,
    uptime: Math.round((Date.now() - started) / 1000),
    ...(o.db ? {} : { dbError: o.dbError ?? 'unknown', dbPath: o.dbPath }),
  }));

  if (o.db) registerRoutes(app);
  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    devhub: AppOptions & { started: number };
  }
}
