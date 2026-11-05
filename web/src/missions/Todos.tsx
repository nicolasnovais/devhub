import { useCallback, useEffect, useRef, useState } from 'react';
import type { TodoItem, TodoList } from '../../../shared/types.ts';
import { openFile } from '../files/open.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { useProjects } from '../projects/store.ts';
import { availableProject } from './format.ts';
import { useMissions } from './store.ts';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Todos() {
  const project = useMissions((s) => s.project);
  const off = useProjects((s) => s.loaded && !!project && !availableProject(project, s.projects));
  const [list, setList] = useState<TodoList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scan = useRef(0);
  /** Only the latest scan may touch the panel: a slow one can answer after the filter changed. */
  const load = useCallback(async () => {
    const mine = ++scan.current;
    if (!project || off) return;
    try {
      const found = await api.missionTodos(project);
      if (mine !== scan.current) return;
      setList(found);
      setError(null);
    } catch (e) {
      if (mine === scan.current) setError(message(e));
    }
  }, [project, off]);
  useEffect(() => {
    setList(null);
    setError(null);
    void load();
    return () => { scan.current++; };
  }, [load]);
  if (!project) return <p className="sub">Escolha um projeto no filtro.</p>;
  if (off) return <p className="sub">Projeto indisponível. Os TODOs ficam desativados.</p>;
  const act = (fail: string, fn: () => Promise<unknown>) => void fn().catch((e) => notify('error', fail, message(e))).finally(() => { if (useMissions.getState().project === project) void load(); });
  const groups = new Map<string, TodoItem[]>();
  for (const t of list?.todos ?? []) groups.set(t.file, [...(groups.get(t.file) ?? []), t]);
  return (
    <div className="mission-todos" aria-label="TODOs do projeto">
      {error && <p className="mission-error">{error}</p>}
      {list?.truncated && <p className="sub">Mostrando os 500 primeiros resultados.</p>}
      {list && !list.todos.length && !error && <p className="sub">Nenhum TODO pendente.</p>}
      {[...groups].map(([file, items]) => (
        <section key={file}>
          <h4>{file}</h4>
          {items.map((t) => (
            <div key={t.hash} data-testid="mission-todo" className="mission-todo">
              <button className="mission-todo-line" onClick={() => openFile(`${project}/${t.file}`, { line: t.line, col: t.col })}>{t.line}: {t.text}</button>
              <button className="btn ghost" onClick={() => act('Não foi possível criar a missão', () => api.convertTodo(project, t.file, t.hash))}>Virar missão</button>
              <button className="btn ghost" onClick={() => act('Não foi possível dispensar', () => api.dismissTodo(project, t.hash))}>Dispensar</button>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
