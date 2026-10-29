import { create } from 'zustand';
import { DEFAULT_SETTINGS, type Settings } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';

type SettingsState = { settings: Settings; loaded: boolean; load(): Promise<void>; update(patch: Partial<Settings>): Promise<void> };

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  async load() {
    set({ settings: await api.getSettings(), loaded: true });
  },
  async update(patch) {
    const before = get().settings;
    set({ settings: { ...before, ...patch } });
    try {
      set({ settings: await api.putSettings(patch) });
    } catch {
      set({ settings: before });
      await notify('error', 'Não foi possível salvar as configurações');
    }
  },
}));
