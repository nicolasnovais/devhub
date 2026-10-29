export function waitFor(pred: () => boolean, timeoutMs: number, intervalMs = 50): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      let ok: boolean;
      try {
        ok = pred();
      } catch (err) {
        return reject(err);
      }
      if (ok) return resolve();
      if (Date.now() - started >= timeoutMs) return reject(new Error('tempo esgotado'));
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}
