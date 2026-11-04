import { create } from 'zustand';
import type { FileEntry, FilesChanged, FilesInfo, IndexState, WsClientMessage } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { isUnder, keyOf, parentOf } from './paths.ts';

export type DirState = { path: string; entries: FileEntry[]; loading: boolean; error: string | null };

type FilesStore = {
  info: FilesInfo | null;
  dirs: Record<string, DirState>;
  load(): Promise<void>;
  loadDir(path: string): Promise<void>;
  setIndex(s: IndexState): void;
  changed(c: FilesChanged): void;
  watch(owner: string, dirs: string[], files: string[]): void;
  unwatch(owner: string): void;
  resend(): void;
};

const MAX_WATCHING = 300;
const owners = new Map<string, { dirs: string[]; files: string[] }>();
const diskListeners = new Set<(c: FilesChanged) => void>();
let sender: ((m: WsClientMessage) => void) | null = null;
let sendTimer: ReturnType<typeof setTimeout> | null = null;

export const setFilesSender = (fn: ((m: WsClientMessage) => void) | null): void => {
  sender = fn;
};
export function onDiskChange(fn: (c: FilesChanged) => void): () => void {
  diskListeners.add(fn);
  return () => diskListeners.delete(fn);
}

function union(pick: 'dirs' | 'files'): string[] {
  const seen = new Map<string, string>();
  for (const o of owners.values()) for (const p of o[pick]) if (!seen.has(keyOf(p))) seen.set(keyOf(p), p);
  return [...seen.values()];
}

function message(): WsClientMessage {
  const files = union('files').slice(0, MAX_WATCHING);
  const dirs = union('dirs').slice(0, MAX_WATCHING - files.length);
  return { type: 'files:watching', dirs, files };
}

function scheduleSend() {
  if (sendTimer) clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    sendTimer = null;
    sender?.(message());
  }, 100);
}

export const useFiles = create<FilesStore>((set, get) => ({
  info: null,
  dirs: {},
  async load() {
    set({ info: await api.filesInfo() });
  },
  async loadDir(path) {
    const k = keyOf(path);
    const prev = get().dirs[k];
    set((s) => ({ dirs: { ...s.dirs, [k]: { path, entries: prev?.entries ?? [], loading: true, error: null } } }));
    try {
      const entries = await api.listDir(path);
      set((s) => ({ dirs: { ...s.dirs, [k]: { path, entries, loading: false, error: null } } }));
    } catch (e) {
      set((s) => ({ dirs: { ...s.dirs, [k]: { path, entries: [], loading: false, error: e instanceof Error ? e.message : String(e) } } }));
    }
  },
  setIndex(st) {
    const info = get().info;
    if (!info) return;
    const index = [...info.index.filter((i) => keyOf(i.root) !== keyOf(st.root)), st];
    set({ info: { ...info, index } });
  },
  changed(c) {
    // Reload every cached folder that the batch touched (or every folder under the root for a full batch).
    const touched = new Set(c.paths.map((p) => keyOf(parentOf(p))));
    for (const p of c.paths) touched.add(keyOf(p)); // a changed folder itself (renamed, emptied)
    const reload = Object.keys(get().dirs).filter((k) => (c.full ? isUnder(k, c.root) : touched.has(k)));
    for (const k of reload) void get().loadDir(get().dirs[k].path);
    for (const fn of diskListeners) fn(c);
  },
  watch(owner, dirs, files) {
    owners.set(owner, { dirs, files });
    scheduleSend();
  },
  unwatch(owner) {
    owners.delete(owner);
    scheduleSend();
  },
  resend() {
    sender?.(message());
    // Events sent while the channel was down are lost, so every indexed root counts as changed.
    for (const r of get().info?.roots ?? []) if (r.indexed) get().changed({ root: r.path, paths: [], full: true });
  },
}));
