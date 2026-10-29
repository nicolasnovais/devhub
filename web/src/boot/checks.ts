export type CheckState = 'pending' | 'running' | 'ok' | 'fail';
export type Check = { id: string; label: string; run: () => Promise<void> };
export type CheckStatus = { id: string; label: string; state: CheckState; error?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('tempo esgotado')), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

export async function runChecks(
  checks: Check[],
  onUpdate: (s: CheckStatus[]) => void,
  opts: { timeoutMs?: number; pace?: () => number; isCancelled?: () => boolean } = {},
): Promise<boolean> {
  const { timeoutMs = 10_000, pace = () => 0, isCancelled = () => false } = opts;
  const status: CheckStatus[] = checks.map((c) => ({ id: c.id, label: c.label, state: 'pending' }));
  const emit = () => onUpdate(status.map((s) => ({ ...s })));
  emit();
  for (let i = 0; i < checks.length; i++) {
    if (isCancelled()) return false;
    status[i].state = 'running';
    emit();
    try {
      await Promise.all([withTimeout(checks[i].run(), timeoutMs), sleep(pace())]);
      status[i].state = 'ok';
      emit();
    } catch (err) {
      status[i].state = 'fail';
      status[i].error = err instanceof Error ? err.message : String(err);
      emit();
      return false;
    }
  }
  return true;
}
