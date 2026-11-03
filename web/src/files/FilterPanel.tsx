import { useEffect, useMemo, useState } from 'react';
import type { NameHit, SearchQuery } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { Results } from '../search/Results.tsx';
import { useSearch } from '../search/useSearch.ts';
import { openFile } from './open.ts';

export function FilterPanel({ root, query, mode }: { root: string; query: string; mode: 'name' | 'content' }) {
  const [hits, setHits] = useState<NameHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (mode !== 'name' || !query.trim()) {
      setHits([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api.names(query, { under: root, limit: 50 }).then(
        (r) => { if (live) { setHits(r.hits); setError(null); } },
        (e: unknown) => { if (live) setError(e instanceof Error ? e.message : String(e)); },
      );
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [root, query, mode]);
  const q = useMemo((): SearchQuery | null => (mode === 'content' && query.trim() ? { query, regex: false, caseSensitive: false, wholeWord: false, scope: root } : null), [mode, query, root]);
  const r = useSearch(q);

  if (mode === 'content') {
    return (
      <div className="filter-panel">
        {r.error && <p className="tree-error">{r.error}</p>}
        <Results matches={r.matches} roots={[root]} onOpen={(m) => openFile(m.path, { line: m.line, col: m.col })} />
        {r.done && <p className="filter-foot">{r.done.matches} resultados{r.done.truncated ? ' (limite atingido)' : ''}</p>}
      </div>
    );
  }
  return (
    <div className="filter-panel">
      {error && <p className="tree-error">{error}</p>}
      <ul className="name-hits">
        {hits.map((h) => (
          <li key={h.path}>
            <button onClick={() => openFile(h.path)} title={h.path}>
              <b>{h.name}</b>
              <span>{h.rel.includes('/') ? h.rel.slice(0, h.rel.lastIndexOf('/')) : ''}</span>
            </button>
          </li>
        ))}
        {query.trim() && hits.length === 0 && !error && <li className="empty">Nada encontrado</li>}
      </ul>
    </div>
  );
}
