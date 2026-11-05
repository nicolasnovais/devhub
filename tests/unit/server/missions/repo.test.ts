import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../../../../server/db.ts';
import * as repo from '../../../../server/repo.ts';

let db: Db;
beforeEach(() => { db = openDb(':memory:'); });
const add = (title: string, column: 'backlog' | 'todo' | 'doing' | 'done' = 'backlog') => repo.createMission(db, { title, column }, 1);
const titles = (column: string) => repo.listMissions(db, false).filter((m) => m.column === column).map((m) => m.title);

describe('missions repo', () => {
  it('creates with defaults at the end of the column', () => {
    add('a');
    expect(add('b')).toMatchObject({ title: 'b', column: 'backlog', position: 1, priority: 'medium', difficulty: 'medium', description: '', subtasks: [] });
  });

  it('never reuses an id', () => {
    const a = add('a');
    repo.archiveMission(db, a.id, true, 2);
    repo.deleteMission(db, a.id);
    expect(add('b').id).toBeGreaterThan(a.id);
  });

  it('moves before a card and to the end', () => {
    const a = add('a'); const b = add('b'); const c = add('c');
    expect(repo.moveMission(db, c.id, 'backlog', a.id, 2)).toBe('ok');
    expect(titles('backlog')).toEqual(['c', 'a', 'b']);
    repo.moveMission(db, c.id, 'backlog', null, 3);
    expect(titles('backlog')).toEqual(['a', 'b', 'c']);
    expect(b.id).toBeGreaterThan(0);
  });

  it('puts a card at the end when beforeId is in another column', () => {
    const a = add('a'); const t = add('t', 'todo'); add('u', 'todo');
    repo.moveMission(db, t.id, 'backlog', 9999, 2);
    expect(titles('backlog')).toEqual(['a', 't']);
    expect(a.id).toBeGreaterThan(0);
  });

  it('sets done_at on entering done and clears it on leaving', () => {
    const a = add('a');
    repo.moveMission(db, a.id, 'done', null, 50);
    expect(repo.getMission(db, a.id)?.doneAt).toBe(50);
    repo.moveMission(db, a.id, 'done', null, 60);
    expect(repo.getMission(db, a.id)?.doneAt).toBe(50);
    repo.moveMission(db, a.id, 'todo', null, 70);
    expect(repo.getMission(db, a.id)?.doneAt).toBeNull();
  });

  it('refuses to move an archived mission and restores at the end', () => {
    const a = add('a'); add('b');
    repo.archiveMission(db, a.id, true, 2);
    expect(repo.moveMission(db, a.id, 'todo', null, 3)).toBe('archived');
    expect(repo.listMissions(db, true).map((m) => m.title)).toEqual(['a']);
    repo.archiveMission(db, a.id, false, 4);
    expect(titles('backlog')).toEqual(['b', 'a']);
  });

  it('replaces subtasks in order and cascades on delete', () => {
    const a = add('a');
    repo.setSubtasks(db, a.id, [{ text: 'x', done: true }, { text: 'y', done: false }], 2);
    expect(repo.getMission(db, a.id)?.subtasks.map((s) => [s.text, s.done])).toEqual([['x', true], ['y', false]]);
    repo.archiveMission(db, a.id, true, 3);
    repo.deleteMission(db, a.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM mission_subtasks').get()).toMatchObject({ n: 0 });
  });

  it('updates only the given fields', () => {
    const a = repo.createMission(db, { title: 'a', description: 'd', projectPath: 'C:/Proj' }, 1);
    expect(repo.updateMission(db, a.id, { title: 'b', dueDate: '2026-12-01' }, 2)).toMatchObject({ title: 'b', description: 'd', dueDate: '2026-12-01', projectPath: 'C:/Proj', updatedAt: 2 });
    expect(repo.updateMission(db, 9999, { title: 'x' }, 2)).toBeNull();
  });

  it('tracks TODO hashes from missions, archived ones included, and dismissals', () => {
    const a = repo.createMission(db, { title: 'a', projectPath: 'C:/Proj', sourceHash: 'h1' }, 1);
    repo.archiveMission(db, a.id, true, 2);
    repo.dismissTodo(db, 'C:/Proj', 'h2');
    repo.dismissTodo(db, 'C:/Proj', 'h2');
    expect([...repo.handledTodos(db, 'C:/Proj')].sort()).toEqual(['h1', 'h2']);
    expect(repo.handledTodos(db, 'C:/Other').size).toBe(0);
  });
});
