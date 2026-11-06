import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb } from '../../../../server/db.ts';
import type { TokenStore } from '../../../../server/deploy/secrets.ts';
import type { Services } from '../../../../server/services.ts';
import { DEFAULT_SETTINGS } from '../../../../shared/types.ts';

const TOKEN = 'd'.repeat(64);
const KEY = 'sk_secret_key';
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
});

function memoryKeys(start: string | null = null): TokenStore {
  let key = start;
  return { get: async () => key, set: async (k) => { key = k; }, clear: async () => { key = null; }, configured: () => key !== null };
}

async function boot(keys: TokenStore, reply: () => Promise<Response>) {
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => reply());
  const services = { projects: { state: () => ({ projects: [] }) }, settings: () => DEFAULT_SETTINGS, openExternal: async () => 'ok', onSettings: () => {}, voice: { keys, fetch: fetcher as unknown as typeof fetch } } as unknown as Services;
  const app = await buildApp({ db: openDb(':memory:'), bus: createBus(), token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: 't', dataDir: '.', dbPath: ':memory:', checkAutostart: async () => false, services });
  closers.push(() => app.close());
  const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  return { app, call, fetcher };
}
const audio = async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 });

describe('voice routes', () => {
  it('needs the session cookie', async () => {
    const { app } = await boot(memoryKeys(KEY), audio);
    expect((await app.inject({ method: 'POST', url: '/api/voice/speak', payload: { text: 'oi' } })).statusCode).toBe(401);
  });

  it('stores the key and never returns it', async () => {
    const keys = memoryKeys();
    const { call } = await boot(keys, audio);
    expect((await call('GET', '/api/voice/key')).json()).toEqual({ configured: false });
    expect((await call('PUT', '/api/voice/key', { key: KEY })).json()).toEqual({ configured: true });
    expect(await keys.get()).toBe(KEY);
    expect((await call('GET', '/api/voice/key')).body).not.toContain(KEY);
    expect((await call('DELETE', '/api/voice/key')).statusCode).toBe(204);
    expect(keys.configured()).toBe(false);
  });

  it('answers 409 without a key and calls nobody', async () => {
    const { call, fetcher } = await boot(memoryKeys(), audio);
    expect((await call('POST', '/api/voice/speak', { text: 'oi' })).statusCode).toBe(409);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('returns the audio and keeps the key in the upstream header only', async () => {
    const { call, fetcher } = await boot(memoryKeys(KEY), audio);
    const res = await call('POST', '/api/voice/speak', { text: 'Às suas ordens.' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('audio/mpeg');
    expect([...res.rawPayload]).toEqual([1, 2, 3]);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toContain(`/v1/text-to-speech/${DEFAULT_SETTINGS.voiceId}`);
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe(KEY);
    expect(JSON.parse(init.body as string)).toMatchObject({ text: 'Às suas ordens.', model_id: 'eleven_multilingual_v2' });
  });

  it.each([
    [401, 'Chave da ElevenLabs recusada.'],
    [402, 'Limite da ElevenLabs atingido.'],
    [429, 'Limite da ElevenLabs atingido.'],
    [500, 'A ElevenLabs falhou. Tente de novo.'],
  ])('turns upstream %i into fixed text', async (status, message) => {
    const { call } = await boot(memoryKeys(KEY), async () => new Response(`bad ${KEY}`, { status }));
    const res = await call('POST', '/api/voice/speak', { text: 'oi' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: 'voice_failed', message });
  });

  it('survives a network failure without leaking it', async () => {
    const { call } = await boot(memoryKeys(KEY), async () => { throw new Error(`down ${KEY}`); });
    const res = await call('POST', '/api/voice/speak', { text: 'oi' });
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain(KEY);
  });

  it('refuses a text longer than a spoken reply', async () => {
    const { call, fetcher } = await boot(memoryKeys(KEY), audio);
    expect((await call('POST', '/api/voice/speak', { text: 'x'.repeat(501) })).statusCode).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
