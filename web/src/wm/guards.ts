import { useWm } from './store.ts';

type Guard = () => boolean | Promise<boolean>;
const guards = new Map<string, Guard>();

/** An app can veto or delay closing its window (for example, to ask about running terminals). */
export function setCloseGuard(winId: string, guard: Guard): () => void {
  guards.set(winId, guard);
  return () => {
    if (guards.get(winId) === guard) guards.delete(winId);
  };
}

export async function requestClose(winId: string): Promise<boolean> {
  const guard = guards.get(winId);
  if (guard && !(await guard())) return false;
  guards.delete(winId);
  useWm.getState().close(winId);
  return true;
}
