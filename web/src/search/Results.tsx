import { useMemo, useState } from 'react';
import type { SearchMatch } from '../../../shared/types.ts';
import { baseName, isUnder, keyOf, relTo } from '../files/paths.ts';

function Line({ m }: { m: SearchMatch }) {
  const parts: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const [s, e] of m.ranges) {
    if (s > at) parts.push({ text: m.text.slice(at, s), hit: false });
    parts.push({ text: m.text.slice(s, e), hit: true });
    at = e;
  }
  if (at < m.text.length) parts.push({ text: m.text.slice(at), hit: false });
  return <>{parts.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
}

export function Results({ matches, roots, onOpen }: { matches: SearchMatch[]; roots: string[]; onOpen(m: SearchMatch): void }) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const groups = useMemo(() => {
    const map = new Map<string, { path: string; items: SearchMatch[] }>();
    for (const m of matches) {
      const k = keyOf(m.path);
      const g = map.get(k) ?? { path: m.path, items: [] };
      g.items.push(m);
      map.set(k, g);
    }
    return [...map.values()];
  }, [matches]);
  const display = (p: string) => {
    const root = roots.filter((r) => isUnder(p, r)).sort((a, b) => b.length - a.length)[0];
    return root ? `${baseName(root)}/${relTo(root, p)}` : p;
  };
  return (
    <div className="results" data-testid="results">
      {groups.map((g) => {
        const k = keyOf(g.path);
        const isClosed = closed.has(k);
        return (
          <section key={k} className="rgroup">
            <header onClick={() => setClosed((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; })}>
              <span className="chev">{isClosed ? '▸' : '▾'}</span>
              <b>{baseName(g.path)}</b>
              <span className="rpath">{display(g.path)}</span>
              <span className="rcount">{g.items.length}</span>
            </header>
            {!isClosed && g.items.map((m, i) => (
              <button key={i} className="rline" data-testid="result-line" onClick={() => onOpen(m)}>
                <span className="ln">{m.line}</span>
                <code><Line m={m} /></code>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}
