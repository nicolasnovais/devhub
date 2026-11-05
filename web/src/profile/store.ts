import { create } from 'zustand';
import type { GamificationProfile } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
let token = 0;

type ProfileStore = { profile: GamificationProfile | null; error: string | null; syncing: boolean; load(): Promise<void>; sync(): Promise<void> };

export const useProfile = create<ProfileStore>((set) => ({
  profile: null, error: null, syncing: false,
  async load() {
    const mine = ++token;
    try {
      const profile = await api.gamificationProfile();
      if (mine === token) set({ profile, error: null });
    } catch (e) {
      if (mine === token) set({ profile: null, error: message(e) });
    }
  },
  async sync() {
    const mine = ++token;
    set({ syncing: true });
    try {
      const profile = await api.gamificationSync();
      if (mine === token) set({ profile, error: null });
    } catch (e) {
      if (mine === token) set({ error: message(e) });
    } finally {
      set({ syncing: false });
    }
  },
}));
