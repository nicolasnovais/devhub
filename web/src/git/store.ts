import { create } from 'zustand';
import type { GitDiff, GitStatus } from '../../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';

export type GitTab = 'changes' | 'history' | 'branches' | 'deploy';
export const FETCH_EVERY = 300_000;
type Selected = { file: string; staged: boolean };
type GitErr = { title: string; message: string; output: string };

type GitStore = {
  path: string | null;
  tab: GitTab;
  status: GitStatus | null;
  error: GitErr | null;
  busy: string | null;
  progress: string | null;
  selected: Selected | null;
  diff: GitDiff | null;
  clear(): void;
  select(path: string): Promise<void>;
  setTab(t: GitTab): void;
  refresh(): Promise<void>;
  pick(file: string, staged: boolean): Promise<void>;
  /** Runs a write with the busy state, then refreshes. Resolves true when it worked. */
  run(label: string, fn: () => Promise<unknown>): Promise<boolean>;
  dismiss(): void;
};

const lastFetch = new Map<string, number>();
const blank = { path: null, status: null, error: null, busy: null, progress: null, selected: null, diff: null };

export const useGit = create<GitStore>((set, get) => ({
  ...blank,
  tab: 'changes',
  clear() {
    lastFetch.clear();
    set({ ...blank, tab: 'changes' });
  },
  async select(path) {
    set({ path, status: null, selected: null, diff: null, error: null, progress: null });
    await get().refresh();
    const s = get().status;
    const key = path.toLowerCase();
    if (get().path === path && s?.hasOrigin && Date.now() - (lastFetch.get(key) ?? 0) >= FETCH_EVERY) {
      lastFetch.set(key, Date.now());
      await api.gitFetch(path).then(() => get().refresh(), () => {}); // offline is fine; the buttons report errors
    }
  },
  setTab: (tab) => set({ tab }),
  async refresh() {
    const path = get().path;
    if (!path) return;
    let status: GitStatus;
    try {
      status = await api.gitStatus(path);
    } catch (e) {
      if (get().path === path) set({ status: null, error: { title: 'Status', message: e instanceof Error ? e.message : String(e), output: '' } });
      return;
    }
    if (get().path !== path) return; // the selection moved on while this read ran
    set({ status });
    const sel = get().selected;
    if (!sel) return;
    const list = sel.staged ? status.staged : [...status.unstaged, ...status.untracked];
    if (list.some((f) => f.path === sel.file)) await get().pick(sel.file, sel.staged);
    else set({ selected: null, diff: null });
  },
  async pick(file, staged) {
    const path = get().path;
    if (!path) return;
    set({ selected: { file, staged } });
    const diff = await api.gitDiff(path, file, staged).catch(() => null);
    const sel = get().selected;
    if (get().path === path && sel?.file === file && sel.staged === staged) {
      // A refresh must not rebuild the merge view when nothing changed.
      if (!diff || diff.diffHash !== get().diff?.diffHash || diff.newText !== get().diff?.newText) set({ diff });
    }
  },
  async run(label, fn) {
    set({ busy: label, error: null, progress: null });
    try {
      await fn();
      return true;
    } catch (e) {
      const output = e instanceof ApiError ? ((e.data as { output?: string } | null)?.output ?? '') : '';
      set({ error: { title: label, message: e instanceof Error ? e.message : String(e), output } });
      return false;
    } finally {
      set({ busy: null });
      await get().refresh();
    }
  },
  dismiss: () => set({ error: null }),
}));
