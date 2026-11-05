import { useEffect, useRef, useState } from 'react';
import type { GitCommit, Mission, MissionDifficulty, MissionPatch, MissionPriority } from '../../../shared/types.ts';
import { openFile } from '../files/open.ts';
import { openGitCommit } from '../git/open.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { useProjects } from '../projects/store.ts';
import { DIFFICULTIES, PRIORITIES, projectLabel, projectOf } from './format.ts';
import { useMissions } from './store.ts';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const attempt = (fail: string, fn: () => Promise<unknown>) => fn().then(() => useMissions.getState().load()).catch((e) => notify('error', fail, message(e)));

/** A text field that saves when it loses focus, and only when the value changed. Text being typed wins over a change from elsewhere. */
function Field({ id, name, value, multi, type, maxLength, disabled, save }: { id: string; name: string; value: string; multi?: boolean; type?: string; maxLength: number; disabled?: boolean; save(v: string): void }) {
  const [text, setText] = useState(value);
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setText(value); }, [value]);
  const edit = (v: string) => { typing.current = true; setText(v); };
  const common = { id, value: text, maxLength, disabled, onBlur: () => { typing.current = false; if (text !== value) save(text); } };
  return (
    <label htmlFor={id}>
      {name}
      {multi ? <textarea {...common} rows={5} onChange={(e) => edit(e.target.value)} /> : <input {...common} type={type ?? 'text'} onChange={(e) => edit(e.target.value)} />}
    </label>
  );
}

function Subtasks({ m }: { m: Mission }) {
  const [text, setText] = useState('');
  const stored = m.subtasks.map(({ text: t, done }) => ({ text: t, done }));
  // Each save sends the whole list, so saves run in order and the panel shows the unsaved list: a quick second action builds on the first.
  const [draft, setDraft] = useState<typeof stored | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  const plain = draft ?? stored;
  const save = (list: typeof plain) => {
    setDraft(list);
    waiting.current++;
    queue.current = queue.current
      .then(() => attempt('Não foi possível salvar a checklist', () => api.setSubtasks(m.id, list)))
      .then(() => { if (--waiting.current === 0) setDraft(null); });
  };
  const swap = (i: number) => {
    const list = [...plain];
    [list[i - 1], list[i]] = [list[i], list[i - 1]];
    void save(list);
  };
  return (
    <section>
      <h4>Checklist</h4>
      <ul className="mission-subs">
        {plain.map((s, i) => (
          <li key={i}>
            <input type="checkbox" aria-label={`Concluir ${s.text}`} checked={s.done} onChange={() => void save(plain.map((x, k) => (k === i ? { ...x, done: !x.done } : x)))} />
            <span>{s.text}</span>
            {i > 0 && <button aria-label={`Subir ${s.text}`} onClick={() => swap(i)}>↑</button>}
            <button aria-label={`Remover ${s.text}`} onClick={() => void save(plain.filter((_, k) => k !== i))}>×</button>
          </li>
        ))}
      </ul>
      {plain.length < 100 && (
        <input
          aria-label="Nova subtarefa"
          placeholder="Nova subtarefa"
          maxLength={200}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !text.trim()) return;
            void save([...plain, { text: text.trim(), done: false }]);
            setText('');
          }}
        />
      )}
    </section>
  );
}

function Commits({ m, path }: { m: Mission; path: string }) {
  const [commits, setCommits] = useState<GitCommit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setCommits(null);
    setError(null);
    api.missionCommits(m.id).then((c) => { if (live) setCommits(c); }, (e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [m.id, path]);
  return (
    <section>
      <h4>Commits</h4>
      {error && <p className="mission-error">{error}</p>}
      {commits?.length === 0 && <p className="sub">Nenhum commit cita M-{m.id}.</p>}
      {commits?.map((c) => <button key={c.hash} className="mission-commit" onClick={() => openGitCommit(path, c.hash)}>{c.subject}</button>)}
    </section>
  );
}

export function Detail() {
  const selected = useMissions((s) => s.selected);
  const all = useMissions((s) => s.missions);
  const archived = useMissions((s) => s.archived);
  const projects = useProjects((s) => s.projects);
  const m = [...all, ...archived].find((x) => x.id === selected);
  if (!m) return null;
  const close = () => useMissions.getState().set({ selected: null });
  const patch = (p: MissionPatch) => attempt('Não foi possível salvar a missão', () => api.patchMission(m.id, p));
  const project = projectOf(m, projects);
  const unavailable = !!m.projectPath && !project;
  return (
    <aside key={m.id} className="mission-detail" aria-label={`Missão M-${m.id}`}>
      <header>
        <h3>M-{m.id}</h3>
        <button aria-label="Copiar código" onClick={() => void navigator.clipboard.writeText(`M-${m.id}`)}>Copiar M-{m.id}</button>
        <button aria-label="Fechar detalhe" onClick={close}>×</button>
      </header>
      <Field id="mission-title" name="Título" value={m.title} maxLength={200} save={(title) => { if (title.trim()) void patch({ title }); }} />
      <Field id="mission-desc" name="Descrição" value={m.description} multi maxLength={20000} save={(description) => void patch({ description })} />
      <label>Prioridade
        <select value={m.priority} onChange={(e) => void patch({ priority: e.target.value as MissionPriority })}>
          {PRIORITIES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
      </label>
      <label>Dificuldade
        <select value={m.difficulty} onChange={(e) => void patch({ difficulty: e.target.value as MissionDifficulty })}>
          {DIFFICULTIES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
      </label>
      <Field id="mission-due" name="Prazo" type="date" value={m.dueDate ?? ''} maxLength={10} save={(v) => void patch({ dueDate: v || null })} />
      <label>Projeto
        <select value={project?.path ?? m.projectPath ?? ''} onChange={(e) => void patch({ projectPath: e.target.value || null })}>
          <option value="">Sem projeto</option>
          {unavailable && <option value={m.projectPath!}>{projectLabel(m, projects)} (indisponível)</option>}
          {projects.filter((p) => !p.hidden && !p.missing).map((p) => <option key={p.path} value={p.path}>{p.name}</option>)}
        </select>
      </label>
      {unavailable && <p className="sub">{projectLabel(m, projects)} · <span>projeto indisponível</span></p>}
      <Field id="mission-doc" name="Documento" value={m.docPath ?? ''} maxLength={260} disabled={!project} save={(v) => void patch({ docPath: v || null })} />
      {m.docPath && <button disabled={!project} onClick={() => project && openFile(`${project.path}/${m.docPath}`)}>Abrir documento</button>}
      <Subtasks m={m} />
      {project && <Commits m={m} path={project.path} />}
      <footer>
        {m.archivedAt === null ? (
          <button className="btn ghost" onClick={() => void attempt('Não foi possível arquivar', () => api.archiveMission(m.id, true)).then(close)}>Arquivar</button>
        ) : (
          <>
            <button className="btn ghost" onClick={() => void attempt('Não foi possível restaurar', () => api.archiveMission(m.id, false))}>Restaurar</button>
            <button className="btn danger" onClick={() => {
              if (confirm(`Apagar M-${m.id} para sempre?`)) void attempt('Não foi possível apagar', () => api.deleteMission(m.id)).then(close);
            }}>Apagar</button>
          </>
        )}
      </footer>
    </aside>
  );
}
