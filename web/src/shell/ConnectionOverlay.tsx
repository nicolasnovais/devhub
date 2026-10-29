import { useTelemetry } from '../telemetry/store.ts';

export function ConnectionOverlay() {
  const { status, everOpen } = useTelemetry();
  if (!everOpen || status === 'open') return null;
  return (
    <div className="conn-lost" role="alert">
      <b>Conexão perdida</b>
      <span>Reconectando ao servidor do DEVHUB…</span>
    </div>
  );
}
