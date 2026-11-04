import type { FastifyInstance, FastifyReply } from 'fastify';
import type { PtyServerMsg, ShellId } from '../../shared/types.ts';
import { pathKey, realDir, resolveAllowed } from '../paths.ts';
import type { Services } from '../services.ts';
import { parseClientMsg } from './protocol.ts';
import { MAX_SESSIONS } from './sessions.ts';
import { pickShell, shellOptions } from './shells.ts';

export const SCRIPT_RE = /^[\w:.-]+$/;

type CreateBody = { cwd?: string; shell?: ShellId; projectPath?: string; script?: string };
const createSchema = {
  type: 'object',
  additionalProperties: { not: {} },
  properties: {
    cwd: { type: 'string', minLength: 1, maxLength: 260 },
    shell: { enum: ['powershell', 'pwsh', 'gitbash'] },
    projectPath: { type: 'string', minLength: 1, maxLength: 260 },
    script: { type: 'string', minLength: 1, maxLength: 100 },
  },
} as const;

export function registerPtyRoutes(app: FastifyInstance, s: Services): void {
  const pty = s.pty!;
  const unavailable = (reply: FastifyReply) => reply.code(503).send({ error: 'pty_unavailable', message: `Terminal indisponível: ${pty.error ?? 'erro desconhecido'}` });

  app.get('/api/pty/shells', async () => shellOptions(pty.shells));
  app.get('/api/pty', async (_req, reply) => (pty.manager ? pty.manager.list() : unavailable(reply)));

  app.post<{ Body: CreateBody }>('/api/pty', { schema: { body: createSchema } }, async (req, reply) => {
    const m = pty.manager;
    if (!m) return unavailable(reply);
    const b = req.body ?? {};
    const project = b.projectPath ? s.projects.get(b.projectPath) : undefined;
    if (b.projectPath && !project) return reply.code(400).send({ error: 'unknown_project' });
    if (b.script !== undefined && (!project || !SCRIPT_RE.test(b.script) || !Object.hasOwn(project.scripts, b.script))) {
      return reply.code(400).send({ error: 'unknown_script' });
    }
    const wanted = b.cwd ?? project?.path ?? s.projects.state().roots.find((r) => r.ok)?.path;
    let cwd = wanted ? await resolveAllowed(wanted, [...s.projects.allowedDirs(), ...(s.files?.service.allowed() ?? [])]) : null;
    // A script always runs in its own project folder: a differing cwd would run an unchecked package.json.
    if (cwd && b.script !== undefined && b.cwd !== undefined) {
      const proj = await realDir(project!.path);
      if (!proj || pathKey(cwd) !== pathKey(proj)) cwd = null;
    }
    if (!cwd) return reply.code(400).send({ error: 'cwd_not_allowed', message: 'Pasta fora dos projetos' });
    const shell = pickShell(pty.shells, b.shell, s.settings().defaultShell);
    if (!shell) return reply.code(400).send({ error: 'shell_unavailable' });
    const created = m.create({ cwd, shell, projectPath: project?.path ?? null, script: b.script ?? null });
    if (created === 'limit') return reply.code(429).send({ error: 'too_many_sessions', message: `Limite de ${MAX_SESSIONS} terminais abertos` });
    return reply.code(201).send(created);
  });

  app.delete<{ Params: { id: string } }>('/api/pty/:id', async (req, reply) => {
    if (!pty.manager) return unavailable(reply);
    return (await pty.manager.kill(req.params.id)) ? reply.code(204).send() : reply.code(404).send({ error: 'not_found' });
  });

  app.get<{ Params: { id: string } }>('/ws/pty/:id', { websocket: true }, (socket, req) => {
    const m = pty.manager;
    const id = req.params.id;
    const control = (msg: PtyServerMsg) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    };
    const att = m?.attach(id, {
      data: (d) => {
        if (socket.readyState === socket.OPEN) socket.send(Buffer.from(d, 'utf8'));
      },
      exit: (code) => control({ t: 'exit', code }),
    });
    if (!m || !att) {
      socket.close(4404, 'not_found');
      return;
    }
    if (att.replay) socket.send(Buffer.from(att.replay, 'utf8'));
    control({ t: 'replay-end' });
    if (att.exited !== null) control({ t: 'exit', code: att.exited });
    socket.on('message', (raw: Buffer, isBinary: boolean) => {
      if (isBinary) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(raw));
      } catch {
        return;
      }
      const msg = parseClientMsg(parsed);
      if (!msg) return;
      if (msg.t === 'in') m.write(id, msg.d);
      else m.resize(id, msg.cols, msg.rows);
    });
    const off = () => att.detach();
    socket.on('close', off);
    socket.on('error', off);
  });
}
