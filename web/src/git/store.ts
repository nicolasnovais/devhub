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
  diffError: string | null;
  /** Commit messages being written, by lowercase repository path. */
  drafts: Record<string, string>;
  /** Bumped when a `run` ends, so History and Branches know to read again. */
  revision: number;
  /** A commit hash the History tab should open once; cleared when read. */
  focusCommit: string | null;
  clear(): void;
  select(path: string): Promise<void>;
  setTab(t: GitTab): void;
  refresh(): Promise<void>;
  pick(file: string, staged: boolean): Promise<void>;
  /** Runs a write with the busy state, then refreshes. Resolves true when it worked. */
  run(label: string, fn: () => Promise<unknown>): Promise<boolean>;
  dismiss(): void;
  setDraft(path: string, text: string): void;
};

const lastFetch = new Map<string, number>();
const blank = { path: null, status: null, error: null, busy: null, progress: null, selected: null, diff: null, diffError: null, drafts: {}, revision: 0, focusCommit: null };
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useGit = create<GitStore>((set, get) => ({
  ...blank,
  tab: 'changes',
  clear() {
    lastFetch.clear();
    set({ ...blank, tab: 'changes' });
  },
  async select(path) {
    set({ path, status: null, selected: null, diff: null, diffError: null, error: null, progress: null });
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
      // The last status stays on screen: dropping it would unmount the commit box and hide a failure already shown.
      if (get().path === path && !get().error) set({ error: { title: 'Status', message: message(e), output: '' } });
      return;
    }
    if (get().path !== path) return; // the selection moved on while this read ran
    set({ status });
    const sel = get().selected;
    if (!sel) return;
    const list = sel.staged ? status.staged : [...status.unstaged, ...status.untracked];
    if (list.some((f) => f.path === sel.file)) await get().pick(sel.file, sel.staged);
    else set({ selected: null, diff: null, diffError: null });
  },
  async pick(file, staged) {
    const path = get().path;
    if (!path) return;
    set({ selected: { file, staged } });
    let diffError: string | null = null;
    const diff = await api.gitDiff(path, file, staged).catch((e: unknown) => {
      diffError = message(e);
      return null;
    });
    const sel = get().selected;
    if (get().path === path && sel?.file === file && sel.staged === staged) {
      // A refresh must not rebuild the merge view when nothing changed.
      const shown = get().diff;
      if (!diff || !shown || diff.diffHash !== shown.diffHash || diff.newText !== shown.newText) set({ diff, diffError });
    }
  },
  async run(label, fn) {
    set({ busy: label, error: null, progress: null });
    try {
      await fn();
      return true;
    } catch (e) {
      const output = e instanceof ApiError ? ((e.data as { output?: string } | null)?.output ?? '') : '';
      set({ error: { title: label, message: message(e), output } });
      return false;
    } finally {
      set((s) => ({ busy: null, progress: null, revision: s.revision + 1 }));
      await get().refresh();
    }
  },
  dismiss: () => set({ error: null }),
  setDraft: (path, text) => set((s) => ({ drafts: { ...s.drafts, [path.toLowerCase()]: text } })),
}));
