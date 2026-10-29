import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fuzzyScore } from '../../../web/src/actions/fuzzy.ts';
import { filterActions, useActions, type Action } from '../../../web/src/actions/registry.ts';

const act = (id: string, title: string, keywords?: string): Action => ({ id, title, group: 'g', keywords, run: vi.fn() });
beforeEach(() => useActions.setState({ actions: [] }));

describe('fuzzyScore', () => {
  it('matches subsequences, ignoring case and accents', () => {
    expect(fuzzyScore('cfg', 'Configurações')).not.toBeNull();
    expect(fuzzyScore('notificacoes', 'Abrir Notificações')).not.toBeNull();
    expect(fuzzyScore('xyz', 'Configurações')).toBeNull();
  });
  it('ranks word starts and streaks higher', () => {
    expect(fuzzyScore('conf', 'Configurações')!).toBeGreaterThan(fuzzyScore('conf', 'abcoxnxf')!);
  });
  it('returns 0 for an empty query', () => {
    expect(fuzzyScore('', 'anything')).toBe(0);
  });
});

describe('registry', () => {
  it('registers, replaces by id and unregisters', () => {
    const off = useActions.getState().register([act('a', 'Abrir Sobre'), act('b', 'Novo espaço')]);
    useActions.getState().register([act('a', 'Abrir Sobre v2')]);
    expect(useActions.getState().actions.map((a) => a.title)).toEqual(['Novo espaço', 'Abrir Sobre v2']);
    off();
    expect(useActions.getState().actions.map((a) => a.id)).toEqual([]);
  });

  it('filters by title and keywords, best first, keeping order for empty queries', () => {
    const list = [act('1', 'Ir para Geral'), act('2', 'Abrir Configurações', 'settings opções'), act('3', 'Qualidade 3D: Eco')];
    expect(filterActions(list, '').map((a) => a.id)).toEqual(['1', '2', '3']);
    expect(filterActions(list, 'config')[0].id).toBe('2');
    expect(filterActions(list, 'settings').map((a) => a.id)).toEqual(['2']);
  });
});
