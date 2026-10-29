import { create } from 'zustand';

type Fx = { sweepKey: number; leaving: boolean; sweep(): void; setLeaving(v: boolean): void };
export const useFx = create<Fx>((set) => ({
  sweepKey: 0,
  leaving: false,
  sweep: () => set((s) => ({ sweepKey: s.sweepKey + 1 })),
  setLeaving: (leaving) => set({ leaving }),
}));
