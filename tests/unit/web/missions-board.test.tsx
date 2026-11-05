// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

  it('gives the text back when the creation fails', async () => {
    api.createMission.mockRejectedValue(new Error('falhou'));
    render(<MissionsApp winId="w" />);
    const input = await screen.findByLabelText('Nova missão em Backlog') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Nova' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('');
    await waitFor(() => expect(notify).toHaveBeenCalled());
    await waitFor(() => expect(input.value).toBe('Nova'));
  });

  it('keeps what was typed after a failed creation', async () => {
    let fail!: (e: Error) => void;
    api.createMission.mockImplementation(() => new Promise((_, no) => { fail = no; }));
    render(<MissionsApp winId="w" />);
    const input = await screen.findByLabelText('Nova missão em Backlog') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Nova' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'Outra' } });
    fail(new Error('falhou'));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(input.value).toBe('Outra');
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
    const fine = screen.getByText('Dois').closest('[data-testid="mission-card"]') as HTMLElement;
    expect(within(fine).getByText('ok')).toBeTruthy();
    expect(within(fine).queryByText(/indisponível/)).toBeNull();
  });

  describe('drop position', () => {
    const cardOf = (title: string) => screen.getByText(title).closest('[data-testid="mission-card"]') as HTMLElement;
    /** Mid height of the target is y = 120. */
    const pointer = (target: HTMLElement, type: 'dragOver' | 'drop', clientY: number, dataTransfer: object) => {
      vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 40 } as DOMRect);
      const e = createEvent[type](target, { dataTransfer });
      Object.defineProperty(e, 'clientY', { value: clientY });
      fireEvent(target, e);
    };
    const dragDrop = (from: string, to: string, clientY: number) => {
      const data = new Map<string, string>();
      const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '', effectAllowed: '', dropEffect: '' };
      fireEvent.dragStart(cardOf(from), { dataTransfer });
      pointer(cardOf(to), 'drop', clientY, dataTransfer);
    };
    beforeEach(() => {
      api.moveMission.mockResolvedValue(mk(1, 'Um'));
      api.missions.mockImplementation(async (archived: boolean) => (archived ? [] : [mk(1, 'Um'), mk(2, 'Dois'), mk(3, 'Tres'), mk(4, 'Outra', { column: 'doing' })]));
    });

    it('places the card before the target on the upper half', async () => {
      render(<MissionsApp winId="w" />);
      await screen.findByText('Um');
      dragDrop('Tres', 'Um', 110);
      await waitFor(() => expect(api.moveMission).toHaveBeenCalledWith(3, 'backlog', 1));
    });

    it('places the card after the target on the lower half', async () => {
      render(<MissionsApp winId="w" />);
      await screen.findByText('Um');
      dragDrop('Um', 'Dois', 130);
      await waitFor(() => expect(api.moveMission).toHaveBeenCalledWith(1, 'backlog', 3));
    });

    it('sends the card to the end on the lower half of the last card', async () => {
      render(<MissionsApp winId="w" />);
      await screen.findByText('Um');
      dragDrop('Um', 'Outra', 130);
      await waitFor(() => expect(api.moveMission).toHaveBeenCalledWith(1, 'doing', null));
    });

    it('uses the next visible card under a filter', async () => {
      useMissions.setState({ query: 'o' });
      api.missions.mockImplementation(async (archived: boolean) => (archived ? [] : [mk(1, 'Um o'), mk(2, 'Dois'), mk(3, 'Xyz'), mk(5, 'Cinco')]));
      render(<MissionsApp winId="w" />);
      await screen.findByText('Um o');
      dragDrop('Um o', 'Dois', 130);
      await waitFor(() => expect(api.moveMission).toHaveBeenCalledWith(1, 'backlog', 5));
    });

    it('does nothing when the card lands where it already is', async () => {
      render(<MissionsApp winId="w" />);
      await screen.findByText('Um');
      dragDrop('Dois', 'Um', 130);
      dragDrop('Dois', 'Dois', 110);
      expect(api.moveMission).not.toHaveBeenCalled();
    });

    it('marks where the card will land', async () => {
      render(<MissionsApp winId="w" />);
      await screen.findByText('Um');
      const target = cardOf('Dois');
      pointer(target, 'dragOver', 110, {});
      expect(target.className).toContain('drop-before');
      pointer(target, 'dragOver', 130, {});
      expect(target.className).toContain('drop-after');
      fireEvent.dragLeave(target);
      expect(target.className).not.toContain('drop-');
    });
  });

  it('shows the error of a failed load', async () => {
    api.missions.mockRejectedValue(new Error('sem banco'));
    render(<MissionsApp winId="w" />);
    expect(await screen.findByText('sem banco')).toBeTruthy();
  });
});
