import { useNotify } from '../notify/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { connectWs } from './ws.ts';

export function startLive(): () => void {
  const conn = connectWs(
    (e) => {
      if (e.type === 'telemetry') useTelemetry.setState({ data: e.data });
      else if (e.type === 'notification') useNotify.getState().add(e.data);
    },
    (status) => useTelemetry.setState((s) => ({ status, everOpen: s.everOpen || status === 'open' })),
  );
  return () => conn.close();
}
