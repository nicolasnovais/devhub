import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { missionHarness } from './harness.ts';

let h: Awaited<ReturnType<typeof missionHarness>>;
beforeEach(async () => { h = await missionHarness(); });
afterEach(() => h.close());
const create = async (body: object) => (await h.call('POST', '/api/missions', body));

describe('mission routes', () => {
  it('creates, lists and emits missions:updated', async () => {
    const res = await create({ title: '  Primeira  ' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ title: 'Primeira', column: 'backlog' });
    expect(h.events).toContain('missions:updated');
    expect((await h.call('GET', '/api/missions?archived=0')).json()).toHaveLength(1);
  });

  it.each([
    [{ title: '   ' }],
    [{ title: 'x'.repeat(201) }],
    [{ title: 'a', priority: 'urgent' }],
    [{ title: 'a', dueDate: '2026-02-31' }],
    [{ title: 'a', extra: 1 }],
    [{ title: 'a', projectPath: 'C:/nada/aqui' }],
    [{ title: 'a', docPath: 'x.md' }],
  ])('refuses %j', async (body) => {
    expect((await create(body)).statusCode).toBe(400);
  });

  it('patches and answers 404 for a missing mission', async () => {
    const { id } = (await create({ title: 'a' })).json();
    expect((await h.call('PATCH', `/api/missions/${id}`, { description: 'd', dueDate: null })).json()).toMatchObject({ description: 'd' });
    expect((await h.call('PATCH', '/api/missions/999', { title: 'x' })).statusCode).toBe(404);
  });

  it('moves, and answers 409 for an archived mission', async () => {
    const { id } = (await create({ title: 'a' })).json();
    expect((await h.call('POST', `/api/missions/${id}/move`, { column: 'done', beforeId: null })).json()).toMatchObject({ column: 'done' });
    await h.call('POST', `/api/missions/${id}/archive`, { archived: true });
    expect((await h.call('POST', `/api/missions/${id}/move`, { column: 'todo', beforeId: null })).statusCode).toBe(409);
    expect((await h.call('POST', '/api/missions/999/move', { column: 'todo', beforeId: null })).statusCode).toBe(404);
  });

  it('deletes only archived missions', async () => {
    const { id } = (await create({ title: 'a' })).json();
    expect((await h.call('DELETE', `/api/missions/${id}`)).statusCode).toBe(409);
    await h.call('POST', `/api/missions/${id}/archive`, { archived: true });
    expect((await h.call('DELETE', `/api/missions/${id}`)).statusCode).toBe(204);
    expect((await h.call('GET', '/api/missions?archived=1')).json()).toEqual([]);
  });

  it('replaces subtasks and limits them to 100', async () => {
    const { id } = (await create({ title: 'a' })).json();
    const url = `/api/missions/${id}/subtasks`;
    expect((await h.call('PUT', url, { subtasks: [{ text: 'x', done: false }] })).json().subtasks).toHaveLength(1);
    expect((await h.call('PUT', url, { subtasks: Array.from({ length: 101 }, () => ({ text: 'x', done: false })) })).statusCode).toBe(400);
  });

  it('accepts a document inside the project and refuses one outside', async () => {
    mkdirSync(join(h.r.dir, 'docs'));
    writeFileSync(join(h.r.dir, 'docs', 'spec.md'), '# x');
    const { id } = (await create({ title: 'a', projectPath: h.r.dir })).json();
    expect((await h.call('PATCH', `/api/missions/${id}`, { docPath: 'docs/spec.md' })).json().docPath).toBe(join('docs', 'spec.md'));
    expect((await h.call('PATCH', `/api/missions/${id}`, { docPath: '../remote.git/HEAD' })).statusCode).toBe(400);
  });

  it('refuses a document that is a folder or the project itself', async () => {
    mkdirSync(join(h.r.dir, 'pasta'));
    const { id } = (await create({ title: 'a', projectPath: h.r.dir })).json();
    expect((await h.call('PATCH', `/api/missions/${id}`, { docPath: 'pasta' })).statusCode).toBe(400);
    expect((await h.call('PATCH', `/api/missions/${id}`, { docPath: '.' })).statusCode).toBe(400);
  });

  describe('error messages', () => {
    const patch = async (id: number, body: object) => (await h.call('PATCH', `/api/missions/${id}`, body));
    const inProject = async () => (await create({ title: 'a', projectPath: h.r.dir })).json().id as number;

    it('says a missing document was not found', async () => {
      const res = await patch(await inProject(), { docPath: 'nao-existe.md' });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'doc_not_found', message: 'Documento não encontrado no projeto.' });
    });

    it('explains a document outside the project', async () => {
      const res = await patch(await inProject(), { docPath: '../remote.git/HEAD' });
      expect(res.json()).toEqual({ error: 'doc_outside_project', message: 'O documento precisa ficar dentro do projeto.' });
    });

    it('explains a folder used as document', async () => {
      mkdirSync(join(h.r.dir, 'pasta'));
      const res = await patch(await inProject(), { docPath: 'pasta' });
      expect(res.json()).toEqual({ error: 'doc_not_a_file', message: 'O documento precisa ser um arquivo.' });
    });

    it('explains a document on a mission without a project', async () => {
      const { id } = (await create({ title: 'a' })).json();
      const res = await patch(id, { docPath: 'x.md' });
      expect(res.json()).toEqual({ error: 'doc_without_project', message: 'Escolha um projeto antes de ligar um documento.' });
    });

    it.each([
      [{ title: '   ' }, 'bad_title', 'O título precisa ter de 1 a 200 caracteres.'],
      [{ dueDate: '2026-02-31' }, 'bad_date', 'Data inválida.'],
      [{ projectPath: 'C:/nada/aqui' }, 'unknown_project', 'Projeto indisponível.'],
    ])('explains %j', async (body, error, message) => {
      const { id } = (await create({ title: 'a' })).json();
      expect((await patch(id, body)).json()).toEqual({ error, message });
    });

    it('answers schema failures in pt-BR', async () => {
      const { id } = (await create({ title: 'a' })).json();
      const res = await patch(id, { dueDate: '12026-01-01' });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_input', message: 'Dados inválidos. Confira os campos.' });
      expect((await create({ title: 'a', priority: 'urgent' })).json().message).toBe('Dados inválidos. Confira os campos.');
    });

    it('explains a missing mission', async () => {
      expect((await patch(999, { title: 'x' })).json()).toEqual({ error: 'not_found', message: 'Missão não encontrada.' });
    });
  });

  it('keeps the project and the document when a removed project gets another field saved', async () => {
    writeFileSync(join(h.r.dir, 'n.md'), 'x');
    const { id } = (await create({ title: 'a', projectPath: h.r.dir, docPath: 'n.md' })).json();
    h.db.prepare('UPDATE missions SET project_path = ?, project_key = ? WHERE id = ?').run('C:/sumiu', 'c:/sumiu', id);
    expect((await h.call('PATCH', `/api/missions/${id}`, { title: 'b' })).json()).toMatchObject({ title: 'b', projectPath: 'C:/sumiu', docPath: 'n.md' });
  });

  it('clears the document when the project changes', async () => {
    writeFileSync(join(h.r.dir, 'n.md'), 'x');
    const { id } = (await create({ title: 'a', projectPath: h.r.dir, docPath: 'n.md' })).json();
    expect((await h.call('PATCH', `/api/missions/${id}`, { projectPath: null })).json()).toMatchObject({ projectPath: null, docPath: null });
  });
});
