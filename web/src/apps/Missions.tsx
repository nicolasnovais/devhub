import { useEffect, useMemo } from 'react';
import type { MissionPriority } from '../../../shared/types.ts';
import { availableProject, folderName, PRIORITIES } from '../missions/format.ts';
import { Board } from '../missions/Board.tsx';
import { Detail } from '../missions/Detail.tsx';
import { useMissions } from '../missions/store.ts';
import { Todos } from '../missions/Todos.tsx';
import { useProjects } from '../projects/store.ts';

export function MissionsApp(_: { winId: string }) {
  const { loaded, error, project, priority, query, showArchived, showTodos, archived, load, set } = useMissions();
  const all = useProjects((s) => s.projects);
  const projects = useMemo(() => all.filter((p) => !p.hidden && !p.missing).sort((a, b) => a.name.localeCompare(b.name)), [all]);
  const active = availableProject(project, projects);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="app missions">
      <div className="mission-bar">
        <select aria-label="Filtrar por projeto" value={active?.path ?? project ?? ''} onChange={(e) => set({ project: e.target.value || null })}>
          <option value="">Todos os projetos</option>
          {project && !active && <option value={project}>{folderName(project)} (indisponível)</option>}
          {projects.map((p) => <option key={p.path} value={p.path}>{p.name}</option>)}
        </select>
        <select aria-label="Filtrar por prioridade" value={priority ?? ''} onChange={(e) => set({ priority: (e.target.value || null) as MissionPriority | null })}>
          <option value="">Todas as prioridades</option>
          {PRIORITIES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
        <input aria-label="Buscar missão" placeholder="Título ou M-12" value={query} onChange={(e) => set({ query: e.target.value })} />
        <button className="btn ghost" aria-pressed={showArchived} onClick={() => set({ showArchived: !showArchived, showTodos: false })}>Arquivadas ({archived.length})</button>
        <button className="btn ghost" aria-pressed={showTodos} onClick={() => set({ showTodos: !showTodos, showArchived: false })}>TODOs</button>
      </div>
      {error && <p className="mission-error" role="alert">{error}</p>}
      {!loaded ? <p className="sub">Carregando…</p> : showTodos ? <Todos /> : showArchived ? (
        <ul className="mission-archive" aria-label="Missões arquivadas">
          {archived.length === 0 && <li className="sub">Nada arquivado.</li>}
          {archived.map((m) => <li key={m.id}><button onClick={() => set({ selected: m.id })}>M-{m.id} · {m.title}</button></li>)}
        </ul>
      ) : <Board />}
      <Detail />
    </div>
  );
}
