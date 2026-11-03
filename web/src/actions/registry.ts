import { create } from 'zustand';
import { fuzzyScore } from './fuzzy.ts';

export type Action = { id: string; title: string; group: string; keywords?: string; run: () => void | Promise<void>; alt?: () => void | Promise<void> };
/** Async source of palette results (for example, files). Called after a short delay and cancelled when the query changes. */
export type Provider = { id: string; run(query: string, signal: AbortSignal): Promise<Action[]> };

type Registry = { actions: Action[]; providers: Provider[]; register(list: Action[]): () => void; registerProvider(p: Provider): () => void };

export const useActions = create<Registry>((set) => ({
  actions: [],
  providers: [],
  register(list) {
    const ids = new Set(list.map((a) => a.id));
    set((s) => ({ actions: [...s.actions.filter((a) => !ids.has(a.id)), ...list] }));
    return () => set((s) => ({ actions: s.actions.filter((a) => !ids.has(a.id)) }));
  },
  registerProvider(p) {
    set((s) => ({ providers: [...s.providers.filter((x) => x.id !== p.id), p] }));
    return () => set((s) => ({ providers: s.providers.filter((x) => x !== p) }));
  },
}));

export function filterActions(actions: Action[], query: string): Action[] {
  return actions
    .map((a) => ({ a, score: fuzzyScore(query, `${a.title} ${a.keywords ?? ''}`) }))
    .filter((x): x is { a: Action; score: number } => x.score !== null)
    .sort((x, y) => y.score - x.score)
    .map((x) => x.a);
}
