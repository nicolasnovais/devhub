import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Services } from '../services.ts';

const strict = { not: {} } as const;
const API = 'https://api.elevenlabs.io/v1/text-to-speech';
const MODEL = 'eleven_multilingual_v2';
const MAX_TEXT = 500;

/** Fixed pt-BR text: an upstream body could echo the key. */
function failure(status: number): string {
  if (status === 401 || status === 403) return 'Chave da ElevenLabs recusada.';
  if (status === 402 || status === 429) return 'Limite da ElevenLabs atingido.';
  return 'A ElevenLabs falhou. Tente de novo.';
}

export function registerVoiceRoutes(app: FastifyInstance, s: Services): void {
  const down = (reply: FastifyReply) => reply.code(503).send({ error: 'unavailable', message: 'Voz indisponível.' });
  const failed = (reply: FastifyReply, status: number) => reply.code(502).send({ error: 'voice_failed', message: failure(status) });

  app.get('/api/voice/key', async (_req, reply) => (s.voice ? { configured: s.voice.keys.configured() } : down(reply)));

  app.put<{ Body: { key: string } }>('/api/voice/key', {
    schema: { body: { type: 'object', required: ['key'], additionalProperties: strict, properties: { key: { type: 'string', minLength: 8, maxLength: 200 } } } },
  }, async (req, reply) => {
    if (!s.voice) return down(reply);
    await s.voice.keys.set(req.body.key);
    return { configured: true };
  });

  app.delete('/api/voice/key', async (_req, reply) => {
    if (!s.voice) return down(reply);
    await s.voice.keys.clear();
    return reply.code(204).send();
  });

  app.post<{ Body: { text: string } }>('/api/voice/speak', {
    schema: { body: { type: 'object', required: ['text'], additionalProperties: strict, properties: { text: { type: 'string', minLength: 1, maxLength: MAX_TEXT } } } },
  }, async (req, reply) => {
    if (!s.voice) return down(reply);
    const key = await s.voice.keys.get().catch(() => null);
    if (!key) return reply.code(409).send({ error: 'no_key', message: 'Configure a chave da ElevenLabs.' });
    try {
      const res = await (s.voice.fetch ?? fetch)(`${API}/${encodeURIComponent(s.settings().voiceId)}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'xi-api-key': key },
        body: JSON.stringify({ text: req.body.text, model_id: MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
      });
      if (!res.ok) return failed(reply, res.status);
      return reply.type('audio/mpeg').send(Buffer.from(await res.arrayBuffer()));
    } catch {
      return failed(reply, 0);
    }
  });
}
