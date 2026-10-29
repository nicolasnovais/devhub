import { create } from 'zustand';

type SceneState = {
  status: 'loading' | 'ready' | 'fallback';
  pulses: number;
  cameraIndex: number;
  booted: boolean;
  pulse(): void;
  setCameraIndex(i: number): void;
  setStatus(s: SceneState['status']): void;
  setBooted(): void;
};

export const useScene = create<SceneState>((set) => ({
  status: 'loading',
  pulses: 0,
  cameraIndex: -1,
  booted: false,
  pulse: () => set((s) => ({ pulses: s.pulses + 1 })),
  setCameraIndex: (cameraIndex) => set({ cameraIndex }),
  setStatus: (status) => set({ status }),
  setBooted: () => set({ booted: true }),
}));
