import { useEffect, useMemo, useRef } from 'react';
import type { SearchQuery } from '../../../shared/types.ts';
import { openFile } from '../files/open.ts';
import { useFiles } from '../files/store.ts';
import { Results } from '../search/Results.tsx';
import { useSearch } from '../search/useSearch.ts';
import { useWm } from '../wm/store.ts';

type SearchProps = { query: string; regex: boolean; caseSensitive: boolean; wholeWord: boolean; scope: string; include: string; exclude: string };

function searchProps(raw: Record<string, unknown> | undefined): SearchProps {
  const p = raw ?? {};
  return {
    query: typeof p.query === 'string' ? p.query : '',
    regex: p.regex === true,
    caseSensitive: p.caseSensitive === true,
    wholeWord: p.wholeWord === true,
    scope: typeof p.scope === 'string' ? p.scope : '',
    include: typeof p.include === 'string' ? p.include : '',
    exclude: typeof p.exclude === 'string' ? p.exclude : '',
  };
}

const globs = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function SearchApp({ winId }: { winId: string }) {
  const p = searchProps(useWm((s) => s.wins[winId]?.props));
  const set = (patch: Partial<SearchProps>) => useWm.getState().setProps(winId, patch);
  const info = useFiles((s) => s.info);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!useFiles.getState().info) void useFiles.getState().load().catch(() => {});
    input.current?.focus();
  }, []);

  const q = useMemo((): SearchQuery | null => {
    if (!p.query.trim()) return null;
    const out: SearchQuery = { query: p.query, regex: p.regex, caseSensitive: p.caseSensitive, wholeWord: p.wholeWord };
    if (p.scope) out.scope = p.scope;
    if (globs(p.include).length) out.include = globs(p.include);
    if (globs(p.exclude).length) out.exclude = globs(p.exclude);
    return out;
  }, [p.query, p.regex, p.caseSensitive, p.wholeWord, p.scope, p.include, p.exclude]);
  const r = useSearch(q);
  const roots = (info?.roots ?? []).filter((x) => !x.missing);
  const toggle = (key: 'regex' | 'caseSensitive' | 'wholeWord', label: string, text: string) => (
    <button className={`tgl ${p[key] ? 'on' : ''}`} aria-label={label} aria-pressed={p[key]} title={label} onClick={() => set({ [key]: !p[key] })}>{text}</button>
  );

  return (
    <div className="search-app">
      <div className="search-bar">
        <input ref={input} aria-label="Buscar" placeholder="Buscar no conteúdo dos arquivos…" value={p.query} className={r.error ? 'bad' : ''} onChange={(e) => set({ query: e.target.value })} />
        {toggle('caseSensitive', 'Diferenciar maiúsculas', 'Aa')}
        {toggle('wholeWord', 'Palavra inteira', 'ab|')}
        {toggle('regex', 'Expressão regular', '.*')}
      </div>
      <div className="search-filters">
        <select aria-label="Escopo" value={p.scope} onChange={(e) => set({ scope: e.target.value })}>
          <option value="">Todas as pastas</option>
          {roots.map((x) => <option key={x.path} value={x.path}>{x.kind === 'project' ? `projeto ${x.name}` : x.name}</option>)}
          {p.scope && !roots.some((x) => x.path === p.scope) && <option value={p.scope}>{p.scope}</option>}
        </select>
        <input aria-label="Incluir" placeholder="incluir: *.ts, src/**" value={p.include} onChange={(e) => set({ include: e.target.value })} />
        <input aria-label="Excluir" placeholder="excluir: dist, *.min.js" value={p.exclude} onChange={(e) => set({ exclude: e.target.value })} />
      </div>
      {r.error && <div className="band bad" role="alert"><span>{r.error}</span></div>}
      <Results matches={r.matches} roots={roots.map((x) => x.path)} onOpen={(m) => openFile(m.path, { line: m.line, col: m.col })} />
      <div className="files-status">
        {r.running && <span>buscando…</span>}
        {r.done && <span>{r.done.matches} resultados em {r.done.files} arquivos</span>}
        {r.done && <span>{r.done.ms} ms</span>}
        {r.done?.truncated && <span className="warn">limite atingido: refine a busca</span>}
        {!q && <span>Digite para buscar. Respeita o .gitignore de cada projeto.</span>}
      </div>
    </div>
  );
}
