import { useState, type DragEvent } from 'react';
import type { Mission, MissionColumn } from '../../../shared/types.ts';
import { useProjects } from '../projects/store.ts';
import { COLUMNS, DIFFICULTIES, isOverdue, label, PRIORITIES, projectLabel, projectOf, todayLocal, visibleMissions } from './format.ts';
import { useMissions } from './store.ts';

const KEY = 'text/x-devhub-mission';
const dragged = (e: DragEvent) => Number(e.dataTransfer.getData(KEY)) || null;

function Card({ m }: { m: Mission }) {
  const projects = useProjects((s) => s.projects);
  const { move, set } = useMissions.getState();
  const name = projectLabel(m, projects);
  const late = isOverdue(m, todayLocal());
  const done = m.subtasks.filter((s) => s.done).length;
  const off = !!m.projectPath && !projectOf(m, projects);
  return (
    <article
      data-testid="mission-card"
      className={`mission-card p-${m.priority}`}
      draggable
      onDragStart={(e) => { e.dataTransfer.setData(KEY, String(m.id)); e.dataTransfer.effectAllowed = 'move'; }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = dragged(e);
        if (id && id !== m.id) void move(id, m.column, m.id);
      }}
    >
      <button className="mission-open" onClick={() => set({ selected: m.id })}>
        <small>M-{m.id}</small>
        <strong>{m.title}</strong>
      </button>
      <div className="mission-tags">
        {name && <span className={`tag ${off ? 'off' : 'c'}`}>{off ? `${name} · projeto indisponível` : name}</span>}
        <span className="tag">{label(PRIORITIES, m.priority)}</span>
        <span className="tag">{label(DIFFICULTIES, m.difficulty)}</span>
        {m.dueDate && <span className={`tag ${late ? 'late' : ''}`}>{m.dueDate}</span>}
        {m.subtasks.length > 0 && <span className="tag">{done}/{m.subtasks.length}</span>}
      </div>
      <select aria-label={`Mover M-${m.id} para`} value={m.column} onChange={(e) => void move(m.id, e.target.value as MissionColumn, null)}>
        {COLUMNS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </article>
  );
}

function Column({ id, title, list }: { id: MissionColumn; title: string; list: Mission[] }) {
  const [text, setText] = useState('');
  const { add, move } = useMissions.getState();
  return (
    <section
      role="region"
      aria-label={title}
      className="mission-col"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const dropped = dragged(e);
        if (dropped) void move(dropped, id, null);
      }}
    >
      <h3>{title} <small>{list.length}</small></h3>
      <input
        aria-label={`Nova missão em ${title}`}
        placeholder="Nova missão"
        maxLength={200}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !text.trim()) return;
          void add(text, id);
          setText('');
        }}
      />
      <div className="mission-list">{list.map((m) => <Card key={m.id} m={m} />)}</div>
    </section>
  );
}

export function Board() {
  const missions = useMissions((s) => s.missions);
  const project = useMissions((s) => s.project);
  const priority = useMissions((s) => s.priority);
  const query = useMissions((s) => s.query);
  const shown = visibleMissions(missions, { project, priority, query });
  return (
    <div className="mission-board">
      {COLUMNS.map(([id, title]) => <Column key={id} id={id} title={title} list={shown.filter((m) => m.column === id)} />)}
    </div>
  );
}
