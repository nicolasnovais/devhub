import { create } from 'zustand';
import type { Workspace } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useScene } from '../scene/store.ts';
import { useWm } from '../wm/store.ts';
import { createSaver, type Saver } from './persist.ts';

export const ACTIVE_KEY = 'devhub.activeWorkspace';

const remember = (id: string) => {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {
    // storage may be blocked; the first workspace is used next time
  }
};
const recall = (): string | null => {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
};

let saver: Saver | null = null;
let switchSeq = 0;
// Number of switches in progress; the persistence subscriber ignores layout changes while it is above zero.
let loading = 0;

type WsStore = {
  list: Workspace[];
  activeId: string | null;
  switching: boolean;
  load(): Promise<void>;
  switchTo(id: string): Promise<void>;
  create(name: string): Promise<Workspace>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<'ok' | 'last'>;
  move(id: string, toIndex: number): Promise<void>;
  activeIndex(): number;
};

export const useWorkspaces = create<WsStore>((set, get) => ({
  list: [],
  activeId: null,
  switching: false,

  async load() {
    const list = await api.listWorkspaces();
    set({ list });
    const remembered = recall();
    const target = list.find((w) => w.id === remembered) ?? list[0];
    await get().switchTo(target.id);
  },

  async switchTo(id) {
    if (id === get().activeId) return;
    const seq = ++switchSeq;
    loading++;
    set({ switching: true });
    try {
      await flushLayout();
      const rows = await api.getWindows(id);
      if (seq !== switchSeq) return; // a newer switch took over
      useWm.getState().load(rows);
      set({ activeId: id });
      remember(id);
    } finally {
      loading--;
      if (seq === switchSeq) set({ switching: false });
    }
  },

  async create(name) {
    const ws = await api.createWorkspace(name);
    set((s) => ({ list: [...s.list, ws] }));
    return ws;
  },

  async rename(id, name) {
    const ws = await api.patchWorkspace(id, { name });
    set((s) => ({ list: s.list.map((w) => (w.id === id ? ws : w)) }));
  },

  async remove(id) {
    const { list, activeId } = get();
    if (list.length <= 1) return 'last';
    if (activeId === id) {
      const other = list.find((w) => w.id !== id)!;
      await get().switchTo(other.id);
    }
    await api.deleteWorkspace(id);
    set((s) => ({ list: s.list.filter((w) => w.id !== id) }));
    useScene.getState().setCameraIndex(get().activeIndex());
    return 'ok';
  },

  async move(id, toIndex) {
    const original = get().list;
    const list = [...original];
    const from = list.findIndex((w) => w.id === id);
    if (from < 0) return;
    const [ws] = list.splice(from, 1);
    list.splice(toIndex, 0, ws);
    const next = list.map((w, position) => ({ ...w, position }));
    set({ list: next });
    useScene.getState().setCameraIndex(get().activeIndex());
    for (const w of next) {
      const old = original.find((x) => x.id === w.id)!;
      if (old.position !== w.position) await api.patchWorkspace(w.id, { position: w.position });
    }
  },

  activeIndex: () => get().list.findIndex((w) => w.id === get().activeId),
}));

export function initPersistence(onError: (e: unknown) => void): () => void {
  saver = createSaver((wsId, rows) => api.putWindows(wsId, rows), onError);
  const unsub = useWm.subscribe((s, prev) => {
    if (s.wins === prev.wins && s.order === prev.order) return;
    const { activeId, switching } = useWorkspaces.getState();
    if (activeId && !switching && loading === 0) saver?.schedule(activeId, useWm.getState().serialize());
  });
  return () => {
    unsub();
    saver = null;
  };
}

export const flushLayout = (): Promise<void> => saver?.flush() ?? Promise.resolve();
