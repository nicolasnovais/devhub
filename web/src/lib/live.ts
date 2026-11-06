import type { WsEvent } from '../../../shared/types.ts';
import { useClaude } from '../claude/store.ts';
import { useDeploy } from '../deploy/store.ts';
import { useGit } from '../git/store.ts';
import { setFilesSender, useFiles } from '../files/store.ts';
import { useProfile } from '../profile/store.ts';
import { useMissions } from '../missions/store.ts';
import { useNotify } from '../notify/store.ts';
import { samePath, useProjects } from '../projects/store.ts';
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
      if (useGit.getState().path) void useGit.getState().refresh();
      break;
    case 'git:progress':
      if (useGit.getState().busy && samePath(useGit.getState().path, e.data.path)) useGit.setState({ progress: e.data.line });
      break;
    case 'deploy:updated':
      useDeploy.getState().updated(e.data.path);
      break;
    case 'missions:updated':
      void useMissions.getState().load();
      break;
    case 'claude:event':
      useClaude.getState().event(e.data);
      break;
    case 'gamification:updated':
      void useProfile.getState().load();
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
    if (status === 'open') {
      useFiles.getState().resend();
      // gamification:updated is not replayed, so anything missed while offline is read again.
      void useProfile.getState().load();
      void useClaude.getState().load();
    }
  });
  setFilesSender((m) => conn.send(m));
  return () => {
    setFilesSender(null);
    conn.close();
  };
}
