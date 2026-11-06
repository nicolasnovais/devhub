import { create } from 'zustand';
import type { GamificationProfile } from '../../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { useScene } from '../scene/store.ts';

/** Fixed pt-BR text. Raw fetch and server messages never reach the screen. */
const message = (e: unknown, fallback: string): string => {
  if (e instanceof TypeError) return 'Sem conexão com o DEVHUB.';
  if (e instanceof ApiError && e.status === 401) return 'Sessão expirada. Recarregue a página.';
  if (e instanceof ApiError && e.status === 503) return 'O Perfil precisa do banco de dados, que não está disponível.';
  return fallback;
};
let token = 0;

/** A restart only restores the stage. The celebration needs a rise seen while the app is open. */
function reactCore(prev: GamificationProfile | null, next: GamificationProfile) {
  const scene = useScene.getState();
  if (prev && next.rankIndex > prev.rankIndex) return scene.rankUp(next.rankIndex);
  scene.setStage(next.rankIndex);
  if (prev && next.xp > prev.xp) scene.pulse();
}

type ProfileStore = { profile: GamificationProfile | null; error: string | null; syncing: boolean; load(): Promise<void>; sync(): Promise<void> };

export const useProfile = create<ProfileStore>((set, get) => ({
  profile: null, error: null, syncing: false,
  async load() {
    const mine = ++token;
    try {
      const profile = await api.gamificationProfile();
      if (mine === token) {
        reactCore(get().profile, profile);
        set({ profile, error: null });
      }
    } catch (e) {
      // Only a missing database hides the profile. Any other failure keeps the last good one.
      if (mine === token) set(e instanceof ApiError && e.status === 503 ? { profile: null, error: message(e, '') } : { error: message(e, 'Não foi possível ler o Perfil.') });
    }
  },
  async sync() {
    const mine = ++token;
    set({ syncing: true });
    try {
      const profile = await api.gamificationSync();
      if (mine === token) {
        reactCore(get().profile, profile);
        set({ profile, error: null });
      }
    } catch (e) {
      set({ error: message(e, 'Não foi possível sincronizar.') });
    } finally {
      set({ syncing: false });
    }
  },
}));
