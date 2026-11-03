import { statSync } from 'node:fs';
import { relative } from 'node:path';
import type { FileRoot, IndexState, NamesResult } from '../../shared/types.ts';
import type { Bus } from '../bus.ts';
import { pathKey } from '../paths.ts';
import { makeIndex, rankNames, type RootIndex } from './name-index.ts';
import { createRootWatcher, type FsWatch } from './watch.ts';

export type FilesService = {
  roots(): FileRoot[];
  allowed(): string[];
  indexedRoots(): string[];
  index(): IndexState[];
  names(q: string, o?: { root?: string; under?: string; limit?: number }): NamesResult;
  rebuild(root: string): boolean;
  sync(): void;
  stop(): void;
};

const statKind = (p: string): 'file' | 'dir' | null => {
  try {
    return statSync(p).isDirectory() ? 'dir' : 'file';
  } catch {
    return null;
  }
};

export function createFilesService(d: {
  bus: Bus;
  getRoots: () => FileRoot[];
  listFiles: ((root: string) => Promise<string[]>) | null;
  watch?: FsWatch;
  rebuildMs?: number;
  fullRebuildMs?: number;
  batchMs?: number;
  kind?: (p: string) => 'file' | 'dir' | null;
}): FilesService {
  const kind = d.kind ?? statKind;
  let roots: FileRoot[] = [];
  const watchers = new Map<string, { root: string; close(): void }>();
  const indexes = new Map<string, RootIndex>();
  const states = new Map<string, IndexState>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const gens = new Map<string, number>();

  const setState = (s: IndexState) => {
    states.set(pathKey(s.root), s);
    d.bus.emit({ type: 'files:index', data: s });
  };

  const build = async (root: string) => {
    if (!d.listFiles) return;
    const k = pathKey(root);
    const gen = (gens.get(k) ?? 0) + 1;
    gens.set(k, gen);
    setState({ root, state: 'building', count: indexes.get(k)?.files.length ?? 0, error: null });
    try {
      const files = await d.listFiles(root);
      if (gens.get(k) !== gen || !watchers.has(k)) return;
      indexes.set(k, makeIndex(root, files));
      setState({ root, state: 'ready', count: files.length, error: null });
    } catch (err) {
      if (gens.get(k) !== gen || !watchers.has(k)) return;
      setState({ root, state: 'error', count: 0, error: err instanceof Error ? err.message : String(err) });
    }
  };

  const schedule = (root: string, ms: number) => {
    const k = pathKey(root);
    clearTimeout(timers.get(k));
    timers.set(k, setTimeout(() => {
      timers.delete(k);
      void build(root);
    }, ms));
  };

  /** True when a batch may have added, removed or renamed indexed files. */
  const needsRebuild = (root: string, paths: string[]) => {
    const idx = indexes.get(pathKey(root));
    return paths.some((p) => {
      const rel = relative(root, p).replace(/\\/g, '/').toLowerCase();
      const segs = rel.split('/');
      if (segs.includes('node_modules') || segs.includes('.git')) return false;
      const k = kind(p);
      if (k === 'dir') return false;
      if (k === 'file') return !idx?.keys.has(rel);
      // Gone: an indexed file, or a folder that held indexed files.
      if (!idx) return true;
      if (idx.keys.has(rel)) return true;
      return idx.files.some((f) => f.toLowerCase().startsWith(`${rel}/`));
    });
  };

  const close = (k: string) => {
    watchers.get(k)?.close();
    watchers.delete(k);
    indexes.delete(k);
    states.delete(k);
    clearTimeout(timers.get(k));
    timers.delete(k);
    gens.set(k, (gens.get(k) ?? 0) + 1);
  };

  return {
    roots: () => roots,
    allowed: () => roots.filter((r) => !r.missing).map((r) => r.path),
    indexedRoots: () => roots.filter((r) => r.indexed).map((r) => r.path),
    index: () => [...states.values()],
    names(q, o = {}) {
      const partial = !d.listFiles || [...states.values()].some((s) => s.state === 'building');
      return { hits: rankNames([...indexes.values()], q, { root: o.root, under: o.under, limit: Math.min(o.limit ?? 50, 50) }), partial };
    },
    rebuild(root) {
      const k = pathKey(root);
      const w = watchers.get(k);
      if (!w) return false;
      void build(w.root);
      return true;
    },
    sync() {
      roots = d.getRoots();
      const wanted = new Map(roots.filter((r) => r.indexed).map((r) => [pathKey(r.path), r.path]));
      for (const k of [...watchers.keys()]) if (!wanted.has(k)) close(k);
      for (const [k, root] of wanted) {
        if (watchers.has(k)) continue;
        const w = createRootWatcher({
          root,
          watch: d.watch,
          batchMs: d.batchMs,
          onBatch: (b) => {
            if ('full' in b) {
              d.bus.emit({ type: 'files:changed', data: { root, paths: [], full: true } });
              schedule(root, d.fullRebuildMs ?? 2000);
            } else if (b.paths.length) {
              d.bus.emit({ type: 'files:changed', data: { root, paths: b.paths } });
              if (needsRebuild(root, b.paths)) schedule(root, d.rebuildMs ?? 1000);
            }
          },
        });
        watchers.set(k, { root, close: () => w.close() });
        void build(root);
      }
    },
    stop() {
      for (const k of [...watchers.keys()]) close(k);
    },
  };
}
