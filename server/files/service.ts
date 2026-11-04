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

/** What rebuilds taught about paths rg leaves out, so that writes to them stop causing rebuilds. */
type Memo = { paths: Set<string>; dirs: Set<string>; pending: Map<string, { path: string; kind: 'file' | 'dir' }> };

const holds = (files: string[], dir: string) => files.some((f) => f.toLowerCase().startsWith(`${dir}/`));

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
  const memos = new Map<string, Memo>();
  const memoOf = (k: string): Memo => {
    let m = memos.get(k);
    if (!m) memos.set(k, (m = { paths: new Set(), dirs: new Set(), pending: new Map() }));
    return m;
  };

  const setState = (s: IndexState) => {
    states.set(pathKey(s.root), s);
    d.bus.emit({ type: 'files:index', data: s });
  };

  /** Paths that survived a rebuild without entering the index are ignored. A file alone in its folder marks the whole folder. */
  const learn = (m: Memo, idx: RootIndex, asked: Memo['pending']) => {
    for (const [rel, c] of asked) {
      if (idx.keys.has(rel) || kind(c.path) !== c.kind) continue;
      const cut = rel.lastIndexOf('/');
      if (c.kind === 'dir') {
        if (!holds(idx.files, rel)) m.paths.add(rel);
      } else if (cut > 0 && !holds(idx.files, rel.slice(0, cut))) m.dirs.add(rel.slice(0, cut));
      else m.paths.add(rel);
    }
  };

  const build = async (root: string) => {
    if (!d.listFiles) return;
    const k = pathKey(root);
    const gen = (gens.get(k) ?? 0) + 1;
    gens.set(k, gen);
    const memo = memoOf(k);
    const asked = memo.pending;
    memo.pending = new Map();
    setState({ root, state: 'building', count: indexes.get(k)?.files.length ?? 0, error: null });
    try {
      const files = await d.listFiles(root);
      if (gens.get(k) !== gen || !watchers.has(k)) return;
      const idx = makeIndex(root, files);
      indexes.set(k, idx);
      learn(memo, idx, asked);
      setState({ root, state: 'ready', count: files.length, error: null });
    } catch (err) {
      if (gens.get(k) !== gen || !watchers.has(k)) return;
      setState({ root, state: 'error', count: 0, error: err instanceof Error ? err.message : String(err) });
    }
  };

  /** `debounce` waits for the events to stop. Without it an earlier timer stands, so a steady stream cannot postpone the rebuild. */
  const schedule = (root: string, ms: number, debounce = false) => {
    const k = pathKey(root);
    if (!debounce && timers.has(k)) return;
    clearTimeout(timers.get(k));
    timers.set(k, setTimeout(() => {
      timers.delete(k);
      void build(root);
    }, ms));
  };

  /** True when a batch may have added, removed or renamed indexed files. */
  const needsRebuild = (root: string, paths: string[]) => {
    const idx = indexes.get(pathKey(root));
    const memo = memoOf(pathKey(root));
    return paths.some((p) => {
      const rel = relative(root, p).replace(/\\/g, '/').toLowerCase();
      const segs = rel.split('/');
      if (segs.includes('node_modules') || segs.includes('.git')) return false;
      const k = kind(p);
      // Gone: an indexed file, or a folder that held indexed files.
      if (k === null) return !idx || idx.keys.has(rel) || holds(idx.files, rel);
      if (!idx) return true;
      if (k === 'file' ? idx.keys.has(rel) : holds(idx.files, rel)) return false;
      if (memo.paths.has(rel) || segs.some((_, i) => memo.dirs.has(segs.slice(0, i + 1).join('/')))) return false;
      // New to the index. A folder counts too: one moved in fires a single event for itself.
      memo.pending.set(rel, { path: p, kind: k });
      return true;
    });
  };

  const close = (k: string) => {
    watchers.get(k)?.close();
    watchers.delete(k);
    indexes.delete(k);
    memos.delete(k);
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
      memos.delete(k);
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
              memos.delete(pathKey(root));
              schedule(root, d.fullRebuildMs ?? 2000, true);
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
