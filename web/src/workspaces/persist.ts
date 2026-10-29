import type { WindowRow } from '../../../shared/types.ts';

export type Saver = { schedule(wsId: string, rows: WindowRow[]): void; flush(): Promise<void> };

export function createSaver(save: (wsId: string, rows: WindowRow[]) => Promise<void>, onError: (e: unknown) => void, delay = 500): Saver {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { wsId: string; rows: WindowRow[] } | null = null;

  const run = async () => {
    timer = null;
    const job = pending;
    if (!job) return;
    pending = null;
    try {
      await save(job.wsId, job.rows);
    } catch (err) {
      if (!pending) pending = job;
      onError(err);
    }
  };

  return {
    schedule(wsId, rows) {
      if (pending && pending.wsId !== wsId) void run();
      pending = { wsId, rows };
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, delay);
    },
    async flush() {
      if (timer) clearTimeout(timer);
      await run();
    },
  };
}
