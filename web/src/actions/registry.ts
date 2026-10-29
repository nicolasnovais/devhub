import { create } from 'zustand';
import { fuzzyScore } from './fuzzy.ts';

export type Action = { id: string; title: string; group: string; keywords?: string; run: () => void | Promise<void> };

type Registry = { actions: Action[]; register(list: Action[]): () => void };

export const useActions = create<Registry>((set) => ({
  actions: [],
  register(list) {
    const ids = new Set(list.map((a) => a.id));
    set((s) => ({ actions: [...s.actions.filter((a) => !ids.has(a.id)), ...list] }));
    return () => set((s) => ({ actions: s.actions.filter((a) => !ids.has(a.id)) }));
  },
}));

export function filterActions(actions: Action[], query: string): Action[] {
  return actions
    .map((a) => ({ a, score: fuzzyScore(query, `${a.title} ${a.keywords ?? ''}`) }))
    .filter((x): x is { a: Action; score: number } => x.score !== null)
    .sort((x, y) => y.score - x.score)
    .map((x) => x.a);
}
