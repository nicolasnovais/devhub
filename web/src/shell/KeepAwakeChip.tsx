import type { KeepAwakeMode, KeepAwakeState } from '../../../shared/types.ts';
import { KEEP_LABEL } from '../projects/actions.ts';
import { useSettings } from '../settings/store.ts';
import { useTelemetry } from '../telemetry/store.ts';

export const nextMode = (m: KeepAwakeMode): KeepAwakeMode => (m === 'auto' ? 'on' : m === 'on' ? 'off' : 'auto');

export function keepAwakeView(s: KeepAwakeState | null): { text: string; cls: '' | 'awake' | 'bad'; title: string } {
  if (!s) return { text: 'desligamento: --', cls: '', title: 'Estado do manter ligado ainda desconhecido' };
  if (s.error) return { text: 'manter ligado falhou', cls: 'bad', title: s.error };
  if (s.active) {
    const text = s.mode === 'on' ? 'ligado · manual' : s.reason === 'grace' ? 'ligado · auto (encerrando)' : `ligado · auto (${s.procs} proc)`;
    return { text, cls: 'awake', title: 'O PC não desliga por inatividade enquanto isto estiver ativo' };
  }
  return { text: 'desligamento: normal', cls: '', title: 'O desligamento por inatividade funciona normalmente' };
}

export function KeepAwakeChip() {
  const state = useTelemetry((s) => s.keepAwake);
  const mode = useSettings((s) => s.settings.keepAwake);
  const view = keepAwakeView(state);
  const next = nextMode(state?.mode ?? mode);
  return (
    <button
      className={`chip ka ${view.cls}`}
      data-testid="keepawake-chip"
      title={`${view.title}. Modo: ${KEEP_LABEL[state?.mode ?? mode]}. Clique para mudar para ${KEEP_LABEL[next]}.`}
      aria-label={`Manter ligado: ${view.text}. Clique para mudar para ${KEEP_LABEL[next]}`}
      onClick={() => void useSettings.getState().update({ keepAwake: next })}
    >
      <span aria-hidden="true">◉</span> {view.text}
    </button>
  );
}
