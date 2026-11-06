import { afterEach, describe, expect, it } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { createClaudeManager, type ClaudeQuery } from '../../../../server/claude/manager.ts';
import { openDb } from '../../../../server/db.ts';
import type { Services } from '../../../../server/services.ts';
import type { ClaudeChat, ClaudeChatDetail } from '../../../../shared/types.ts';

const TOKEN = 'c'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const P = 'C:/p/a';
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
});

async function boot(query: ClaudeQuery | null) {
  const db = openDb(':memory:');
  const bus = createBus();
  const projects = { get: (p: string) => (p === P ? { path: P, missing: false } : p === 'C:/p/off' ? { path: p, missing: true } : undefined), state: () => ({ projects: [] }) };
  const services = { projects, settings: () => ({}), openExternal: async () => 'ok', onSettings: () => {} } as unknown as Services;
  if (query) services.claude = createClaudeManager({ db, query, emit: bus.emit, notify: () => {} });
  const app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: 't', dataDir: '.', dbPath: ':memory:', checkAutostart: async () => false, services });
  closers.push(() => app.close());
  const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  return { app, call };
}

const blocked: ClaudeQuery = async function* (a) {
  await a.options.canUseTool('Bash', { command: 'x' }, { signal: a.options.abortController.signal });
  yield { type: 'result', subtype: 'success', is_error: false };
};
const chat = async (call: Awaited<ReturnType<typeof boot>>['call']) => (await call('POST', '/api/claude/chats', { projectPath: P })).json() as ClaudeChat;

describe('claude routes', () => {
  it('needs the session cookie', async () => {
    const { app } = await boot(blocked);
    expect((await app.inject({ method: 'GET', url: '/api/claude/chats' })).statusCode).toBe(401);
  });

  it('answers 503 without the manager', async () => {
    const { call } = await boot(null);
    expect((await call('GET', '/api/claude/chats')).statusCode).toBe(503);
  });

  it('accepts only known, present projects', async () => {
    const { call } = await boot(blocked);
    expect((await call('POST', '/api/claude/chats', { projectPath: 'C:/Windows' })).statusCode).toBe(400);
    expect((await call('POST', '/api/claude/chats', { projectPath: 'C:/p/off' })).statusCode).toBe(400);
    expect((await call('POST', '/api/claude/chats', { projectPath: P })).statusCode).toBe(200);
  });

  it('answers 404 for an unknown chat', async () => {
    const { call } = await boot(blocked);
    expect((await call('GET', '/api/claude/chats/nope')).statusCode).toBe(404);
    expect((await call('POST', '/api/claude/chats/nope/messages', { text: 'x' })).statusCode).toBe(404);
    expect((await call('DELETE', '/api/claude/chats/nope')).statusCode).toBe(404);
  });

  it('runs an approval through the API, with 409 and 429 on the way', async () => {
    const { call } = await boot(blocked);
    const c = await chat(call);
    expect((await call('POST', `/api/claude/chats/${c.id}/messages`, { text: 'x' })).statusCode).toBe(200);
    expect((await call('POST', `/api/claude/chats/${c.id}/messages`, { text: 'y' })).statusCode).toBe(409);
    expect((await call('DELETE', `/api/claude/chats/${c.id}`)).statusCode).toBe(409);
    const others = [await chat(call), await chat(call), await chat(call)];
    await call('POST', `/api/claude/chats/${others[0].id}/messages`, { text: 'x' });
    await call('POST', `/api/claude/chats/${others[1].id}/messages`, { text: 'x' });
    expect((await call('POST', `/api/claude/chats/${others[2].id}/messages`, { text: 'x' })).statusCode).toBe(429);

    await new Promise((r) => setTimeout(r, 10));
    const d = (await call('GET', `/api/claude/chats/${c.id}`)).json() as ClaudeChatDetail;
    const requestId = d.approval!.requestId;
    expect((await call('POST', `/api/claude/chats/${c.id}/approval`, { requestId, decision: 'never' })).statusCode).toBe(400);
    expect((await call('POST', `/api/claude/chats/${c.id}/approval`, { requestId, decision: 'chat' })).statusCode).toBe(400);
    expect((await call('POST', `/api/claude/chats/${c.id}/approval`, { requestId: 'old', decision: 'once' })).statusCode).toBe(409);
    expect((await call('POST', `/api/claude/chats/${c.id}/approval`, { requestId, decision: 'once' })).statusCode).toBe(200);
    for (const o of others) await call('POST', `/api/claude/chats/${o.id}/stop`);
  });

  it('rejects an empty message', async () => {
    const { call } = await boot(blocked);
    const c = await chat(call);
    expect((await call('POST', `/api/claude/chats/${c.id}/messages`, { text: '' })).statusCode).toBe(400);
  });
});
