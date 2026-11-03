import { useEffect, useState } from 'react';
import type { SearchLine, SearchMatch, SearchQuery } from '../../../shared/types.ts';
import { streamSearch } from './stream.ts';

export const SEARCH_DELAY_MS = 300;
export type SearchState = { matches: SearchMatch[]; done: Extract<SearchLine, { type: 'done' }> | null; error: string | null; running: boolean };
const EMPTY: SearchState = { matches: [], done: null, error: null, running: false };

/** Runs `q` 300 ms after it stops changing, aborting the previous run. Matches arrive in batches per animation frame. */
export function useSearch(q: SearchQuery | null): SearchState {
  const [state, setState] = useState<SearchState>(EMPTY);
  const key = q ? JSON.stringify(q) : '';
  useEffect(() => {
    if (!q || !q.query.trim()) {
      setState(EMPTY);
      return;
    }
    const ac = new AbortController();
    let pending: SearchMatch[] = [];
    let raf: number | null = null;
    const flush = () => {
      raf = null;
      const add = pending;
      pending = [];
      setState((s) => ({ ...s, matches: [...s.matches, ...add] }));
    };
    const timer = setTimeout(() => {
      setState({ ...EMPTY, running: true });
      streamSearch(
        q,
        (l) => {
          if (ac.signal.aborted) return;
          if (l.type === 'match') {
            pending.push(l);
            raf ??= requestAnimationFrame(flush);
          } else if (l.type === 'done') {
            if (raf !== null) cancelAnimationFrame(raf);
            flush();
            setState((s) => ({ ...s, done: l, running: false }));
          } else setState((s) => ({ ...s, error: l.message, running: false }));
        },
        ac.signal,
      ).catch((e: unknown) => {
        if (!ac.signal.aborted) setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e), running: false }));
      });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      if (raf !== null) cancelAnimationFrame(raf);
      ac.abort();
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
