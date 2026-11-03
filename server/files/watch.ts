import { watch as fsWatch } from 'node:fs';
import { join } from 'node:path';

export type FsWatch = (root: string, onEvent: (file: string | null) => void, onError: (err: unknown) => void) => { close(): void };
export type Batch = { paths: string[] } | { full: true };

export const nodeWatch: FsWatch = (root, onEvent, onError) => {
  const w = fsWatch(root, { recursive: true }, (_event, file) => onEvent(file ? String(file) : null));
  w.on('error', onError);
  return w;
};

export function createRootWatcher(o: { root: string; onBatch: (b: Batch) => void; watch?: FsWatch; batchMs?: number; maxBatch?: number; retryMs?: number }): { ok(): boolean; close(): void } {
  const watch = o.watch ?? nodeWatch;
  const batchMs = o.batchMs ?? 150;
  const maxBatch = o.maxBatch ?? 500;
  const retryMs = o.retryMs ?? 30_000;
  let pending = new Set<string>();
  let full = false;
  let batchTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let handle: { close(): void } | null = null;
  let failed = false;
  let closed = false;

  const flush = () => {
    batchTimer = null;
    const b: Batch = full ? { full: true } : { paths: [...pending] };
    pending = new Set();
    full = false;
    o.onBatch(b);
  };
  const onEvent = (file: string | null) => {
    if (closed) return;
    if (file === null) full = true;
    else if (!full) {
      pending.add(join(o.root, file));
      if (pending.size > maxBatch) {
        full = true;
        pending.clear();
      }
    }
    batchTimer ??= setTimeout(flush, batchMs);
  };
  const fail = () => {
    try {
      handle?.close();
    } catch {
      // already closed
    }
    handle = null;
    failed = true;
    if (!closed && !retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        start();
      }, retryMs);
    }
  };
  function start() {
    if (closed) return;
    try {
      handle = watch(o.root, onEvent, fail);
    } catch {
      fail();
      return;
    }
    if (failed) {
      failed = false;
      o.onBatch({ full: true }); // events were missed while the watcher was down
    }
  }

  start();
  return {
    ok: () => handle !== null,
    close() {
      closed = true;
      if (batchTimer) clearTimeout(batchTimer);
      if (retryTimer) clearTimeout(retryTimer);
      handle?.close();
      handle = null;
    },
  };
}
