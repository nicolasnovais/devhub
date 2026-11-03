import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { notify } from '../notify/store.ts';
import { filterActions, useActions, type Action } from './registry.ts';

type PaletteState = { open: boolean; setOpen(open: boolean): void; toggle(): void };
export const usePalette = create<PaletteState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}));

export const PROVIDER_DELAY_MS = 150;

export function CommandPalette() {
  const { open, setOpen } = usePalette();
  const actions = useActions((s) => s.actions);
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const providers = useActions((s) => s.providers);
  const [extra, setExtra] = useState<{ query: string; list: Action[] }>({ query: '', list: [] });
  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    const t = setTimeout(async () => {
      const lists = await Promise.all(providers.map((p) => p.run(query, ac.signal).catch(() => [] as Action[])));
      if (!ac.signal.aborted) setExtra({ query, list: lists.flat() });
    }, PROVIDER_DELAY_MS);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [query, open, providers]);
  const results = useMemo(() => [...filterActions(actions, query).slice(0, 12), ...(extra.query === query ? extra.list : [])].slice(0, 20), [actions, query, extra]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSel(0);
      setExtra({ query: '', list: [] });
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);

  const cur = Math.max(0, Math.min(sel, results.length - 1));

  if (!open) return null;

  const run = (i: number, alt = false) => {
    const a = results[Math.min(i, results.length - 1)];
    if (!a) return;
    setOpen(false);
    const fail = (e: unknown) => void notify('error', 'Não foi possível executar o comando', e instanceof Error ? e.message : String(e));
    try {
      Promise.resolve(alt && a.alt ? a.alt() : a.run()).catch(fail);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="pal" role="dialog" aria-label="Paleta de comandos" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="pal-box">
        <input
          ref={input}
          value={query}
          placeholder="Digite um comando, app, espaço ou arquivo…"
          aria-label="Comando"
          onChange={(e) => {
            setQuery(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel(Math.min(cur + 1, results.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel(Math.max(cur - 1, 0)); }
            if (e.key === 'Enter') run(cur, e.ctrlKey);
            if (e.key === 'Escape') setOpen(false);
          }}
        />
        <ul role="listbox">
          {results.map((a, i) => (
            <li key={a.id} role="option" aria-selected={i === cur} className={i === cur ? 'sel' : ''} onMouseEnter={() => setSel(i)} onClick={() => run(i)}>
              <b>{a.title}</b>
              <span>{a.group}</span>
            </li>
          ))}
          {results.length === 0 && <li className="empty">Nenhum comando encontrado</li>}
        </ul>
      </div>
    </div>
  );
}
