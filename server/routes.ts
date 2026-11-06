import type { FastifyInstance } from 'fastify';
import type { Settings, SystemInfo, WindowRow } from '../shared/types.ts';
import { registerDeployRoutes } from './deploy/routes.ts';
import { registerVoiceRoutes } from './voice/routes.ts';
import { registerClaudeRoutes } from './claude/routes.ts';
import { registerGamificationRoutes } from './gamification/routes.ts';
import { registerMissionRoutes } from './missions/routes.ts';
import { registerFileRoutes } from './files/routes.ts';
import { registerGitRoutes } from './git/routes.ts';
import { registerProjectRoutes } from './projects/routes.ts';
import { registerPtyRoutes } from './pty/routes.ts';
import * as repo from './repo.ts';
import { registerTelemetryRoutes } from './telemetry/routes.ts';

// `additionalProperties: { not: {} }` instead of `false`: Fastify's default Ajv has removeAdditional on,
// which strips unknown keys under `false` and would turn { hacker: 1 } into {} (200) instead of a 400.
const settingsSchema = {
  type: 'object',
  additionalProperties: { not: {} },
  minProperties: 1,
  properties: {
    quality: { enum: ['auto', 'full', 'eco', 'off'] },
    sound: { type: 'boolean' },
    volume: { type: 'number', minimum: 0, maximum: 1 },
    reduceMotion: { enum: ['system', 'on', 'off'] },
    fastBoot: { type: 'boolean' },
    probedQuality: { enum: ['full', 'eco', null] },
    projectRoots: { type: 'array', maxItems: 10, items: { type: 'string', minLength: 1, maxLength: 260 } },
    defaultShell: { enum: ['powershell', 'pwsh', 'gitbash', null] },
    keepAwake: { enum: ['auto', 'on', 'off'] },
    fileRoots: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 260 } },
    showHidden: { type: 'boolean' },
    editorFontSize: { type: 'integer', minimum: 13, maximum: 20 },
    editorWrap: { type: 'boolean' },
    editorTabSize: { enum: [2, 4, 8] },
    gamificationEmails: { type: 'array', maxItems: 10, items: { type: 'string', minLength: 3, maxLength: 254 } },
    voiceEnabled: { type: 'boolean' },
    voiceSpeak: { type: 'boolean' },
    voiceId: { type: 'string', pattern: '^[A-Za-z0-9]{8,64}$' },
  },
} as const;

const nameSchema = { type: 'string', minLength: 1, maxLength: 40 } as const;
const frac = { type: 'number', minimum: -1, maximum: 2 } as const;

const windowsSchema = {
  type: 'array',
  maxItems: 50,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'appId', 'x', 'y', 'w', 'h', 'z', 'state', 'snap', 'props'],
    properties: {
      id: { type: 'string', minLength: 1, maxLength: 64 },
      appId: { type: 'string', minLength: 1, maxLength: 40 },
      x: frac, y: frac, w: frac, h: frac,
      z: { type: 'integer', minimum: 0 },
      state: { enum: ['normal', 'minimized', 'maximized', 'snapped'] },
      snap: { enum: ['left', 'right', 'tl', 'tr', 'bl', 'br', null] },
      props: { type: 'object' },
    },
  },
} as const;

export function registerRoutes(app: FastifyInstance): void {
  const { bus } = app.devhub;
  const db = app.devhub.db!; // routes are only registered when the database opened
  type IdParams = { Params: { id: string } };

  app.get('/api/settings', async () => repo.getSettings(db));
  app.put<{ Body: Partial<Settings> }>('/api/settings', { schema: { body: settingsSchema } }, async (req) => {
    const next = repo.putSettings(db, req.body);
    app.devhub.services?.onSettings(next);
    return next;
  });

  app.get('/api/workspaces', async () => repo.listWorkspaces(db));
  app.post<{ Body: { name: string } }>(
    '/api/workspaces',
    { schema: { body: { type: 'object', required: ['name'], additionalProperties: false, properties: { name: nameSchema } } } },
    async (req, reply) => reply.code(201).send(repo.createWorkspace(db, req.body.name.trim())),
  );
  app.patch<IdParams & { Body: { name?: string; position?: number } }>(
    '/api/workspaces/:id',
    { schema: { body: { type: 'object', minProperties: 1, additionalProperties: false, properties: { name: nameSchema, position: { type: 'integer', minimum: 0 } } } } },
    async (req, reply) => repo.updateWorkspace(db, req.params.id, req.body) ?? reply.code(404).send({ error: 'not_found' }),
  );
  app.delete<IdParams>('/api/workspaces/:id', async (req, reply) => {
    const r = repo.deleteWorkspace(db, req.params.id);
    if (r === 'not_found') return reply.code(404).send({ error: 'not_found' });
    if (r === 'last') return reply.code(409).send({ error: 'last_workspace' });
    app.devhub.services?.projects.remerge(); // the cascade dropped the project link
    return reply.code(204).send();
  });
  app.get<IdParams>('/api/workspaces/:id/windows', async (req) => repo.getWindows(db, req.params.id));
  app.put<IdParams & { Body: WindowRow[] }>('/api/workspaces/:id/windows', { schema: { body: windowsSchema } }, async (req, reply) =>
    repo.putWindows(db, req.params.id, req.body) ? reply.code(204).send() : reply.code(404).send({ error: 'not_found' }),
  );

  app.get('/api/notifications', async () => repo.listNotifications(db));
  app.post<{ Body: { kind: 'info' | 'warn' | 'error'; title: string; body: string } }>(
    '/api/notifications',
    {
      schema: {
        body: {
          type: 'object',
          required: ['kind', 'title', 'body'],
          additionalProperties: false,
          properties: { kind: { enum: ['info', 'warn', 'error'] }, title: { type: 'string', minLength: 1, maxLength: 120 }, body: { type: 'string', maxLength: 2000 } },
        },
      },
    },
    async (req, reply) => {
      const n = repo.createNotification(db, req.body);
      bus.emit({ type: 'notification', data: n });
      return reply.code(201).send(n);
    },
  );
  app.patch<IdParams & { Body: { read: true } }>(
    '/api/notifications/:id',
    { schema: { body: { type: 'object', required: ['read'], properties: { read: { const: true } } } } },
    async (req, reply) => {
      if (!repo.markNotificationRead(db, req.params.id)) return reply.code(404).send({ error: 'not_found' });
      return repo.listNotifications(db).find((n) => n.id === req.params.id);
    },
  );

  app.get('/api/system', async (): Promise<SystemInfo> => ({
    version: app.devhub.version,
    uptime: Math.round((Date.now() - app.devhub.started) / 1000),
    dataDir: app.devhub.dataDir,
    autostart: await app.devhub.checkAutostart(),
  }));

  const services = app.devhub.services;
  if (services) {
    registerProjectRoutes(app, services);
    registerTelemetryRoutes(app, services);
    registerFileRoutes(app, services);
    if (services.pty) registerPtyRoutes(app, services);
    if (services.git) registerGitRoutes(app, services);
    registerDeployRoutes(app, services); // always: its hook answers 503 when the module is unavailable
    registerMissionRoutes(app, services);
    registerGamificationRoutes(app, services);
    registerClaudeRoutes(app, services);
    registerVoiceRoutes(app, services);
  }
}
