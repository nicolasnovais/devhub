import { timingSafeEqual } from 'node:crypto';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Health } from '../shared/types.ts';
import type { Bus } from './bus.ts';
import type { Db } from './db.ts';

export type AppOptions = {
  db: Db;
  bus: Bus;
  token: string;
  allowedOrigins: string[];
  version: string;
  dataDir: string;
  checkAutostart: () => Promise<boolean>;
};

export const COOKIE = 'devhub';
export const allowedOrigins = (port: number): string[] => [`http://127.0.0.1:${port}`, `http://localhost:${port}`, 'http://127.0.0.1:5173', 'http://localhost:5173'];
export const ALLOWED_ORIGINS = allowedOrigins(7777);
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

function dbOk(db: Db): boolean {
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

  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    const origin = req.headers.origin;
    if ((MUTATING.has(req.method) || path === '/ws') && origin && !o.allowedOrigins.includes(origin)) {
      return reply.code(403).send({ error: 'forbidden_origin' });
    }
    if (path === '/auth') return;
    const authed = safeEqual(req.cookies[COOKIE], o.token);
    if ((path.startsWith('/api/') || path === '/ws') && !authed) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    if ((path === '/' || path === '/index.html') && !authed) {
      return reply.code(401).type('text/html').send(DENIED);
    }
  });

  app.get('/auth', async (req, reply) => {
    const { t } = req.query as { t?: string };
    if (!safeEqual(t, o.token)) return reply.code(401).type('text/html').send(DENIED);
    reply.setCookie(COOKIE, o.token, { httpOnly: true, sameSite: 'strict', path: '/' });
    return reply.redirect('/');
  });

  app.get('/api/health', async (): Promise<Health> => ({
    ok: true,
    db: dbOk(o.db),
    version: o.version,
    uptime: Math.round((Date.now() - started) / 1000),
  }));

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    devhub: AppOptions & { started: number };
  }
}
