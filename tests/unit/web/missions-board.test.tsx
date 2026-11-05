// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '../../../shared/types.ts';

const api = vi.hoisted(() => ({ missions: vi.fn(), createMission: vi.fn(), moveMission: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/notify/store.ts', async (orig) => ({ ...(await orig<object>()), notify }));

import { MissionsApp } from '../../../web/src/apps/Missions.tsx';
import { isOverdue, visibleMissions } from '../../../web/src/missions/format.ts';
import { useMissions } from '../../../web/src/missions/store.ts';
import { useProjects } from '../../../web/src/projects/store.ts';

const mk = (id: number, title: string, o: Partial<Mission> = {}): Mission => ({
  id, title, description: '', column: 'backlog', position: id, priority: 'medium', difficulty: 'medium', dueDate: null, projectPath: null, docPath: null,
  sourceHash: null, createdAt: 1, updatedAt: 1, doneAt: null, archivedAt: null, subtasks: [], ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  useMissions.setState({ missions: [], archived: [], loaded: false, error: null, project: null, priority: null, query: '', showArchived: false, showTodos: false, selected: null });
  useProjects.setState({ projects: [] });
  api.missions.mockImplementation(async (archived: boolean) => (archived ? [] : [mk(1, 'Um'), mk(2, 'Dois', { column: 'doing', priority: 'high' })]));
});
afterEach(cleanup);

describe('filters', () => {
  const list = [mk(1, 'Login', { projectPath: 'C:/a', priority: 'high' }), mk(2, 'Deploy', { projectPath: 'C:/b' })];
  it('filters by project, priority, title and code', () => {
    const base = { project: null, priority: null, query: '' };
    expect(visibleMissions(list, { ...base, project: 'C:/A' }).map((m) => m.id)).toEqual([1]);
    expect(visibleMissions(list, { ...base, priority: 'high' }).map((m) => m.id)).toEqual([1]);
    expect(visibleMissions(list, { ...base, query: 'depl' }).map((m) => m.id)).toEqual([2]);
    expect(visibleMissions(list, { ...base, query: 'M-1' }).map((m) => m.id)).toEqual([1]);
  });
  it('never marks a finished mission as late', () => {
    expect(isOverdue(mk(1, 'a', { dueDate: '2026-01-01' }), '2026-02-01')).toBe(true);
    expect(isOverdue(mk(1, 'a', { dueDate: '2026-01-01', column: 'done' }), '2026-02-01')).toBe(false);
    expect(isOverdue(mk(1, 'a', { dueDate: '2026-02-01' }), '2026-02-01')).toBe(false);
  });
});

describe('unavailable filter', () => {
  const visible = { path: 'C:/v', name: 'visivel', hidden: false, missing: false };
  it('shows a hidden project in the filter and lets the user clear it', async () => {
    useProjects.setState({ projects: [visible, { path: 'C:/h', name: 'oculto', hidden: true, missing: false }] as never });
    useMissions.setState({ project: 'C:/h' });
    render(<MissionsApp winId="w" />);
    const filter = await screen.findByLabelText('Filtrar por projeto') as HTMLSelectElement;
    expect(filter.value).toBe('C:/h');
    expect(filter.selectedOptions[0].textContent).toBe('h (indisponível)');
    fireEvent.change(filter, { target: { value: '' } });
    expect(useMissions.getState().project).toBeNull();
  });

  it('shows a removed project the same way', async () => {
    useMissions.setState({ project: 'C:/x/sumiu' });
    render(<MissionsApp winId="w" />);
    const filter = await screen.findByLabelText('Filtrar por projeto') as HTMLSelectElement;
    expect(filter.selectedOptions[0].textContent).toBe('sumiu (indisponível)');
  });

  it('selects a listed project whatever the case of the path', async () => {
    useProjects.setState({ projects: [visible] as never });
    useMissions.setState({ project: 'c:/V' });
    render(<MissionsApp winId="w" />);
    const filter = await screen.findByLabelText('Filtrar por projeto') as HTMLSelectElement;
    expect(filter.selectedOptions[0].textContent).toBe('visivel');
    expect(filter.options).toHaveLength(2);
  });
});

describe('board', () => {
  it('shows four columns with the cards in place', async () => {
    render(<MissionsApp winId="w" />);
    const doing = await screen.findByRole('region', { name: 'Em curso' });
    expect(within(doing).getByText('Dois')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Backlog' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'A fazer' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Feito' })).toBeTruthy();
  });

  it('creates on Enter with the active project', async () => {
    api.createMission.mockResolvedValue(mk(3, 'Nova'));
    useMissions.setState({ project: 'C:/a' });
    render(<MissionsApp winId="w" />);
    const input = await screen.findByLabelText('Nova missão em Backlog');
    fireEvent.change(input, { target: { value: ' Nova ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.createMission).toHaveBeenCalledWith({ title: 'Nova', column: 'backlog', projectPath: 'C:/a' }));
  });

  it('moves through the menu', async () => {
    api.moveMission.mockResolvedValue(mk(1, 'Um', { column: 'todo' }));
    render(<MissionsApp winId="w" />);
    fireEvent.change(await screen.findByLabelText('Mover M-1 para'), { target: { value: 'todo' } });
    await waitFor(() => expect(api.moveMission).toHaveBeenCalledWith(1, 'todo', null));
  });

  it('keeps the card and warns when the move fails', async () => {
    api.moveMission.mockRejectedValue(new Error('falhou'));
    render(<MissionsApp winId="w" />);
    fireEvent.change(await screen.findByLabelText('Mover M-1 para'), { target: { value: 'todo' } });
    await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'Não foi possível mover a missão', 'falhou'));
    expect(within(screen.getByRole('region', { name: 'Backlog' })).getByText('Um')).toBeTruthy();
  });

  it('moves by drag and drop, before the card under the cursor', async () => {
    api.moveMission.mockResolvedValue(mk(1, 'Um', { column: 'doing' }));
    render(<MissionsApp winId="w" />);
    const card = (await screen.findByText('Um')).closest('[data-testid="mission-card"]')!;
    const target = screen.getByText('Dois').closest('[data-testid="mission-card"]')!;
    const data = new Map<string, string>();
    const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '', effectAllowed: '', dropEffect: '' };
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });
    await waitFor(() => expect(api.moveMission).toHaveBeenCalledWith(1, 'doing', 2));
  });

  it('warns on the card when the project is unavailable', async () => {
    api.missions.mockImplementation(async (archived: boolean) => (archived ? [] : [mk(1, 'Um', { projectPath: 'C:/x/sumiu' }), mk(2, 'Dois', { projectPath: 'C:/ok' })]));
    useProjects.setState({ projects: [{ path: 'C:/ok', name: 'ok', hidden: false, missing: false }] as never });
    render(<MissionsApp winId="w" />);
    expect(await screen.findByText('sumiu · projeto indisponível')).toBeTruthy();
    expect(screen.getByText('ok')).toBeTruthy();
    expect(screen.getAllByText(/indisponível/)).toHaveLength(1);
  });

  it('shows the error of a failed load', async () => {
    api.missions.mockRejectedValue(new Error('sem banco'));
    render(<MissionsApp winId="w" />);
    expect(await screen.findByText('sem banco')).toBeTruthy();
  });
});
