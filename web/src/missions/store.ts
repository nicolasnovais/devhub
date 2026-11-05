import { create } from 'zustand';
import type { Mission, MissionColumn, MissionPriority } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';

type MissionsStore = {
  missions: Mission[];
  archived: Mission[];
  loaded: boolean;
  error: string | null;
  project: string | null;
  priority: MissionPriority | null;
  query: string;
  showArchived: boolean;
  showTodos: boolean;
  selected: number | null;
  load(): Promise<void>;
  set(p: Partial<Pick<MissionsStore, 'project' | 'priority' | 'query' | 'showArchived' | 'showTodos' | 'selected'>>): void;
  /** False when the server refused, so the caller can give the text back. */
  add(title: string, column: MissionColumn): Promise<boolean>;
  move(id: number, column: MissionColumn, beforeId: number | null): Promise<void>;
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
let token = 0;

export const useMissions = create<MissionsStore>((set, get) => ({
  missions: [], archived: [], loaded: false, error: null, project: null, priority: null, query: '', showArchived: false, showTodos: false, selected: null,
  async load() {
    const mine = ++token;
    try {
      const [missions, archived] = await Promise.all([api.missions(false), api.missions(true)]);
      if (mine === token) set({ missions, archived, loaded: true, error: null });
    } catch (e) {
      if (mine === token) set({ loaded: true, error: message(e) });
    }
  },
  set: (p) => set(p),
  async add(title, column) {
    const clean = title.trim();
    if (!clean) return true;
    try {
      await api.createMission({ title: clean, column, ...(get().project ? { projectPath: get().project } : {}) });
      await get().load();
      return true;
    } catch (e) {
      void notify('error', 'Não foi possível criar a missão', message(e));
      return false;
    }
  },
  /** The card keeps its place until the server answers, so a failure needs no rollback. */
  async move(id, column, beforeId) {
    try {
      await api.moveMission(id, column, beforeId);
      await get().load();
    } catch (e) {
      void notify('error', 'Não foi possível mover a missão', message(e));
    }
  },
}));
