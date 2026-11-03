import type { WsEvent } from '../../../shared/types.ts';
import { setFilesSender, useFiles } from '../files/store.ts';
import { useNotify } from '../notify/store.ts';
import { useProjects } from '../projects/store.ts';
import { usePty } from '../pty/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { connectWs } from './ws.ts';

export function handleEvent(e: WsEvent): void {
  switch (e.type) {
    case 'telemetry':
      useTelemetry.setState({ data: e.data });
      break;
    case 'notification':
      useNotify.getState().add(e.data);
      break;
    case 'projects':
      useProjects.getState().set(e.data);
      if (useFiles.getState().info) void useFiles.getState().load().catch(() => {});
      break;
    case 'files:changed':
      useFiles.getState().changed(e.data);
      break;
    case 'files:index':
      useFiles.getState().setIndex(e.data);
      break;
    case 'pty:list':
      usePty.setState({ sessions: e.data });
      break;
    case 'procs':
      useTelemetry.setState({ procs: e.data });
      break;
    case 'keepawake':
      useTelemetry.setState({ keepAwake: e.data });
      break;
  }
}

export function startLive(): () => void {
  const conn = connectWs(handleEvent, (status) => {
    useTelemetry.setState((s) => ({ status, everOpen: s.everOpen || status === 'open' }));
    if (status === 'open') useFiles.getState().resend();
  });
  setFilesSender((m) => conn.send(m));
  return () => {
    setFilesSender(null);
    conn.close();
  };
}
