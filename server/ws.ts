import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { WsEvent } from '../shared/types.ts';
import { emptyWatching, filterChanged, parseWatching } from './files/watching.ts';

export async function registerWs(app: FastifyInstance): Promise<void> {
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  const { bus } = app.devhub;
  app.get('/ws', { websocket: true }, (socket) => {
    let watching = emptyWatching();
    const send = (e: WsEvent) => {
      if (socket.readyState !== socket.OPEN) return;
      if (e.type === 'files:changed') {
        const data = filterChanged(e.data, watching);
        if (!data) return;
        socket.send(JSON.stringify({ type: 'files:changed', data }));
        return;
      }
      socket.send(JSON.stringify(e));
    };
    socket.on('message', (raw: Buffer) => {
      const w = parseWatching(String(raw));
      if (w) watching = w;
    });
    for (const type of ['telemetry', 'projects', 'pty:list', 'procs', 'keepawake'] as const) {
      const last = bus.last(type);
      if (last) send(last);
    }
    const off = bus.on(send);
    socket.on('close', off);
    socket.on('error', off);
  });
}
