import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { filterActions, useActions } from './registry.ts';

type PaletteState = { open: boolean; setOpen(open: boolean): void; toggle(): void };
export const usePalette = create<PaletteState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}));

export function CommandPalette() {
  const { open, setOpen } = usePalette();
  const actions = useActions((s) => s.actions);
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => filterActions(actions, query).slice(0, 12), [actions, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSel(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);

  if (!open) return null;

  const run = (i: number) => {
    const a = results[i];
    if (!a) return;
    setOpen(false);
    void a.run();
  };

  return (
    <div className="pal" role="dialog" aria-label="Paleta de comandos" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="pal-box">
        <input
          ref={input}
          value={query}
          placeholder="Digite um comando, app ou espaço…"
          aria-label="Comando"
          onChange={(e) => {
            setQuery(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            if (e.key === 'Enter') run(sel);
            if (e.key === 'Escape') setOpen(false);
          }}
        />
        <ul role="listbox">
          {results.map((a, i) => (
            <li key={a.id} role="option" aria-selected={i === sel} className={i === sel ? 'sel' : ''} onMouseEnter={() => setSel(i)} onClick={() => run(i)}>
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
