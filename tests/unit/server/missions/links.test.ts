import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { missionGrep } from '../../../../server/missions/commits.ts';
import { titleFromTodo, todoHash } from '../../../../server/missions/todos.ts';
import { missionHarness } from './harness.ts';

let h: Awaited<ReturnType<typeof missionHarness>>;
beforeEach(async () => { h = await missionHarness(); });
afterEach(() => h.close());

const commit = (msg: string) => h.r.sh('commit', '-q', '--allow-empty', '-m', msg);
const mission = async (body: object) => (await h.call('POST', '/api/missions', { title: 'a', ...body })).json();
const q = encodeURIComponent;
const todos = async () => (await h.call('GET', `/api/missions/todos?project=${q(h.r.dir)}`));

describe('commit links', () => {
  it('builds the pattern for the id', () => {
    expect(missionGrep(12)).toBe('(^|[^[:alnum:]-])M-12([^[:alnum:]]|$)');
  });

  it('matches the exact code in any case and on any branch', async () => {
    const m = await mission({ projectPath: h.r.dir });
    const id = m.id as number;
    commit(`feat: x (M-${id})`);
    commit(`fix: m-${id} again`);
    commit(`chore: M-${id}0 other`);
    commit(`chore: SUM-${id} other`);
    h.r.sh('switch', '-q', '-c', 'side');
    commit(`M-${id} on a branch`);
    h.r.sh('switch', '-q', 'main');
    const res = await h.call('GET', `/api/missions/${id}/commits`);
    expect(res.json().map((c: { subject: string }) => c.subject).sort()).toEqual([`M-${id} on a branch`, `feat: x (M-${id})`, `fix: m-${id} again`].sort());
  });

  it('answers an empty list without a project and 404 for a missing mission', async () => {
    const m = await mission({});
    expect((await h.call('GET', `/api/missions/${m.id}/commits`)).json()).toEqual([]);
    expect((await h.call('GET', '/api/missions/999/commits')).statusCode).toBe(404);
  });
});

describe('TODO scan', () => {
  it('derives a title', () => {
    expect(titleFromTodo('  // TODO: arrumar isso', 'a.ts')).toBe('arrumar isso');
    expect(titleFromTodo('/* FIXME(nico) - ver */', 'a.ts')).toBe('ver');
    expect(titleFromTodo('# TODO', 'src/a.py')).toBe('TODO em src/a.py');
  });

  it('keeps the hash when a line moves and changes it when the text changes', () => {
    expect(todoHash('a.ts', '  // TODO x')).toBe(todoHash('a.ts', '// TODO x '));
    expect(todoHash('a.ts', '// TODO x')).not.toBe(todoHash('a.ts', '// TODO y'));
    expect(todoHash('a.ts', '// TODO x')).not.toBe(todoHash('b.ts', '// TODO x'));
  });

  it('finds TODO and FIXME in uppercase, honoring .gitignore', async () => {
    writeFileSync(join(h.r.dir, 'a.ts'), '// TODO: um\n// todo: nao\nconst TODOS = 1;\n// FIXME dois\n');
    writeFileSync(join(h.r.dir, '.gitignore'), 'ignored.ts\n');
    writeFileSync(join(h.r.dir, 'ignored.ts'), '// TODO: nao\n');
    const r = (await todos()).json();
    expect(r.truncated).toBe(false);
    expect(r.todos.map((t: { file: string; line: number }) => [t.file, t.line])).toEqual([['a.ts', 1], ['a.ts', 4]]);
  });

  it('answers 404 for an unknown project and 503 without ripgrep', async () => {
    expect((await h.call('GET', `/api/missions/todos?project=${q('C:/nada')}`)).statusCode).toBe(404);
    h.setRg(null);
    expect((await todos()).statusCode).toBe(503);
  });

  it('converts once, then hides the TODO even after archiving', async () => {
    writeFileSync(join(h.r.dir, 'a.ts'), '// TODO: virar missão\n');
    const [t] = (await todos()).json().todos;
    const res = await h.call('POST', '/api/missions/todos/convert', { project: h.r.dir, file: t.file, hash: t.hash });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ title: 'virar missão', description: 'a.ts:1', column: 'backlog', sourceHash: t.hash });
    expect(res.json().projectPath).toBe(h.r.dir);
    expect(h.events).toContain('missions:updated');
    await h.call('POST', `/api/missions/${res.json().id}/archive`, { archived: true });
    expect((await todos()).json().todos).toEqual([]);
    expect((await h.call('POST', '/api/missions/todos/convert', { project: h.r.dir, file: t.file, hash: t.hash })).statusCode).toBe(409);
  });

  it('answers 409 when the TODO left the file, and never edits the file', async () => {
    const file = join(h.r.dir, 'a.ts');
    writeFileSync(file, '// TODO: um\n');
    const [t] = (await todos()).json().todos;
    writeFileSync(file, '// nada\n');
    expect((await h.call('POST', '/api/missions/todos/convert', { project: h.r.dir, file: t.file, hash: t.hash })).statusCode).toBe(409);
  });

  it('dismisses a TODO', async () => {
    writeFileSync(join(h.r.dir, 'a.ts'), '// TODO: um\n');
    const [t] = (await todos()).json().todos;
    expect((await h.call('POST', '/api/missions/todos/dismiss', { project: h.r.dir, hash: t.hash })).statusCode).toBe(204);
    expect((await todos()).json().todos).toEqual([]);
  });
});
