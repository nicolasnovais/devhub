import { useState, type MouseEvent } from 'react';
import type { Project } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { gitBits, hasPending, isRunning, STACK_LABEL } from '../projects/format.ts';
import { openProject } from '../projects/open.ts';
import { useProjects } from '../projects/store.ts';
import { usePty } from '../pty/store.ts';
import { openApp } from '../shell/transitions.ts';

type Filter = 'all' | 'running' | 'pending' | 'hidden';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'running', label: 'Rodando' },
  { id: 'pending', label: 'Pendências' },
  { id: 'hidden', label: 'Escondidos' },
];
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ProjectsApp(_: { winId: string }) {
  const { projects, roots, loaded } = useProjects();
  const sessions = usePty((s) => s.sessions);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState<{ p: Project; x: number; y: number } | null>(null);

  const visible = projects.filter((p) => !p.hidden);
  const counts: Record<Filter, number> = {
    all: visible.length,
    running: visible.filter((p) => isRunning(p, sessions)).length,
    pending: visible.filter(hasPending).length,
    hidden: projects.length - visible.length,
  };
  const byFilter = filter === 'hidden'
    ? projects.filter((p) => p.hidden)
    : visible.filter((p) => filter === 'all' || (filter === 'running' ? isRunning(p, sessions) : hasPending(p)));
  const needle = q.trim().toLowerCase();
  const shown = byFilter.filter((p) => p.name.toLowerCase().includes(needle));

  const act = async (fn: () => Promise<unknown>, fail: string) => {
    setMenu(null);
    try {
      await fn();
    } catch (e) {
      await notify('error', fail, errMsg(e));
    }
  };
  const addFolder = () => {
    const path = prompt('Caminho completo da pasta do projeto:');
    if (path?.trim()) void act(() => api.addExtra(path.trim()), 'Não foi possível adicionar a pasta');
  };
  const onContext = (p: Project) => (e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    const box = (e.currentTarget.closest('.projects') as HTMLElement).getBoundingClientRect();
    setMenu({ p, x: e.clientX - box.left, y: e.clientY - box.top });
  };

  return (
    <div className="app projects" onClick={() => setMenu(null)}>
      {roots.filter((r) => !r.ok).map((r) => (
        <div key={r.path} className="banner warn">
          <span>Pasta raiz não encontrada: {r.path}</span>
          <button className="btn ghost" onClick={() => openApp('settings')}>Ajustar</button>
        </div>
      ))}
      <div className="toolbar">
        <input className="pfilter" placeholder="Filtrar projetos…" aria-label="Filtrar projetos" value={q} onChange={(e) => setQ(e.target.value)} />
        {FILTERS.map((f) => (
          <button key={f.id} className={filter === f.id ? 'chip on' : 'chip'} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label} {counts[f.id]}
          </button>
        ))}
      </div>
      {!loaded && <p className="sub">Procurando projetos…</p>}
      {loaded && shown.length === 0 && <p className="sub">Nenhum projeto aqui.</p>}
      <div className="pgrid">
        {shown.map((p) => {
          const running = isRunning(p, sessions);
          return (
            <button
              key={p.path}
              className={`pcard ${running ? 'run' : ''} ${p.hidden ? 'hid' : ''}`}
              data-testid="project-card"
              data-name={p.name}
              onClick={() => void openProject(p).catch((e) => notify('error', 'Não foi possível abrir o projeto', errMsg(e)))}
              onContextMenu={onContext(p)}
            >
              <span className="ptitle">
                {p.pinned && <span className="star on" aria-label="fixado">★</span>}
                <b>{p.name}</b>
                <span className="pstate">{p.missing ? 'pasta sumiu' : running ? '● rodando' : p.hidden ? 'escondido' : 'parado'}</span>
              </span>
              <span className="tags">
                <span className="tag c">{STACK_LABEL[p.stack]}</span>
                {p.tags.map((t) => <span key={t} className="tag">{t}</span>)}
              </span>
              <span className="meta">
                {gitBits(p).map((b, i) => (
                  <span key={i} className={b.warn ? 'warn' : undefined}>{i > 0 ? ' · ' : ''}{b.text}</span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <div className="pfoot">
        <button className="btn ghost" onClick={addFolder}>+ Adicionar pasta</button>
        <button className="btn ghost" onClick={() => void act(() => api.rescan(), 'Não foi possível atualizar a lista')}>Atualizar</button>
        <span className="sub">Clique abre o espaço do projeto. Clique direito mostra mais opções.</span>
      </div>
      {menu && (
        <ul className="ctx" role="menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <li><button role="menuitem" onClick={() => void act(() => api.patchProject(menu.p.path, { pinned: !menu.p.pinned }), 'Não foi possível salvar')}>{menu.p.pinned ? 'Desafixar' : 'Fixar'}</button></li>
          <li><button role="menuitem" onClick={() => void act(() => api.patchProject(menu.p.path, { hidden: !menu.p.hidden }), 'Não foi possível salvar')}>{menu.p.hidden ? 'Mostrar' : 'Esconder'}</button></li>
          <li><button role="menuitem" onClick={() => void act(() => api.openExternal(menu.p.path, 'vscode'), 'Não foi possível abrir o VSCode')}>Abrir no VSCode</button></li>
          <li><button role="menuitem" onClick={() => void act(() => api.openExternal(menu.p.path, 'explorer'), 'Não foi possível abrir a pasta')}>Abrir pasta</button></li>
          {menu.p.extra && <li><button role="menuitem" onClick={() => void act(() => api.removeExtra(menu.p.path), 'Não foi possível remover')}>Remover da lista</button></li>}
        </ul>
      )}
    </div>
  );
}
