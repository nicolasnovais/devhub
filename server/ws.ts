import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { WsEvent } from '../shared/types.ts';

export async function registerWs(app: FastifyInstance): Promise<void> {
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  const { bus } = app.devhub;
  app.get('/ws', { websocket: true }, (socket) => {
    const send = (e: WsEvent) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(e));
    };
    for (const type of ['telemetry', 'projects', 'pty:list', 'procs', 'keepawake'] as const) {
      const last = bus.last(type);
      if (last) send(last);
    }
    const off = bus.on(send);
    socket.on('close', off);
    socket.on('error', off);
  });
}
