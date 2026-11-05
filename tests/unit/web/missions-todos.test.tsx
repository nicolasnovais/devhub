// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ missionTodos: vi.fn(), convertTodo: vi.fn(), dismissTodo: vi.fn(), missions: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/notify/store.ts', async (orig) => ({ ...(await orig<object>()), notify }));
const openFile = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/files/open.ts', async (orig) => ({ ...(await orig<object>()), openFile }));

import { useMissions } from '../../../web/src/missions/store.ts';
import { Todos } from '../../../web/src/missions/Todos.tsx';
import { useProjects } from '../../../web/src/projects/store.ts';

const hash = 'a'.repeat(64);
const list = { todos: [{ hash, file: 'src/a.ts', line: 3, col: 4, text: '// TODO: um' }], truncated: false };

beforeEach(() => {
  vi.clearAllMocks();
  api.missions.mockResolvedValue([]);
  api.missionTodos.mockResolvedValue(list);
  api.convertTodo.mockResolvedValue({});
  api.dismissTodo.mockResolvedValue(undefined);
  useMissions.setState({ project: 'C:/p', showTodos: true });
  useProjects.setState({ projects: [], loaded: false });
});
afterEach(cleanup);

describe('TODO panel', () => {
  it('warns and does not scan an unavailable project', async () => {
    useProjects.setState({ projects: [{ path: 'C:/p', name: 'p', hidden: true, missing: false }] as never, loaded: true });
    render(<Todos />);
    expect(screen.getByText('Projeto indisponível. Os TODOs ficam desativados.')).toBeTruthy();
    expect(api.missionTodos).not.toHaveBeenCalled();
  });

  it('asks for a project first', () => {
    useMissions.setState({ project: null });
    render(<Todos />);
    expect(screen.getByText('Escolha um projeto no filtro.')).toBeTruthy();
    expect(api.missionTodos).not.toHaveBeenCalled();
  });

  it('lists by file and opens the line', async () => {
    render(<Todos />);
    expect(await screen.findByText('src/a.ts')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '3: // TODO: um' }));
    expect(openFile).toHaveBeenCalledWith(expect.stringMatching(/src[\\/]a\.ts$/), { line: 3, col: 4 });
  });

  it('converts and reloads the list', async () => {
    render(<Todos />);
    fireEvent.click(await screen.findByRole('button', { name: 'Virar missão' }));
    await waitFor(() => expect(api.convertTodo).toHaveBeenCalledWith('C:/p', 'src/a.ts', hash));
    await waitFor(() => expect(api.missionTodos).toHaveBeenCalledTimes(2));
  });

  it('disables the row while its action runs', async () => {
    let finish!: (v: unknown) => void;
    api.convertTodo.mockImplementation(() => new Promise((r) => { finish = r; }));
    render(<Todos />);
    const convert = await screen.findByRole('button', { name: 'Virar missão' }) as HTMLButtonElement;
    fireEvent.click(convert);
    fireEvent.click(convert);
    expect(convert.disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Dispensar' }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.convertTodo).toHaveBeenCalledTimes(1);
    await act(async () => { finish({}); });
    await waitFor(() => expect(convert.disabled).toBe(false));
  });

  it('dismisses and reloads the list', async () => {
    render(<Todos />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dispensar' }));
    await waitFor(() => expect(api.dismissTodo).toHaveBeenCalledWith('C:/p', hash));
    await waitFor(() => expect(api.missionTodos).toHaveBeenCalledTimes(2));
  });

  it('reloads and warns when the TODO is gone', async () => {
    api.convertTodo.mockRejectedValue(new Error('Este TODO mudou.'));
    render(<Todos />);
    fireEvent.click(await screen.findByRole('button', { name: 'Virar missão' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'Não foi possível criar a missão', 'Este TODO mudou.'));
    await waitFor(() => expect(api.missionTodos).toHaveBeenCalledTimes(2));
  });

  it('ignores a slow scan of the project selected before', async () => {
    let finish!: (v: unknown) => void;
    api.missionTodos.mockImplementation((p: string) => (p === 'C:/a' ? new Promise((r) => { finish = r; }) : Promise.resolve({ todos: [{ ...list.todos[0], text: 'TODO b' , line: 1 }], truncated: false })));
    useMissions.setState({ project: 'C:/a' });
    render(<Todos />);
    act(() => useMissions.setState({ project: 'C:/b' }));
    expect(await screen.findByRole('button', { name: '1: TODO b' })).toBeTruthy();
    await act(async () => { finish({ todos: [{ ...list.todos[0], text: 'TODO a', line: 2 }], truncated: false }); });
    expect(screen.queryByRole('button', { name: '2: TODO a' })).toBeNull();
    expect(screen.getByRole('button', { name: '1: TODO b' })).toBeTruthy();
  });

  it('clears the old error when the project changes', async () => {
    api.missionTodos.mockRejectedValueOnce(new Error('falha em a'));
    useMissions.setState({ project: 'C:/a' });
    render(<Todos />);
    expect(await screen.findByText('falha em a')).toBeTruthy();
    let finish!: (v: unknown) => void;
    api.missionTodos.mockImplementation(() => new Promise((r) => { finish = r; }));
    act(() => useMissions.setState({ project: 'C:/b' }));
    expect(screen.queryByText('falha em a')).toBeNull();
    await act(async () => { finish(list); });
  });

  it('does not reload the old project when an action ends after a switch', async () => {
    let finish!: (v: unknown) => void;
    api.convertTodo.mockImplementation(() => new Promise((r) => { finish = r; }));
    useMissions.setState({ project: 'C:/a' });
    render(<Todos />);
    fireEvent.click(await screen.findByRole('button', { name: 'Virar missão' }));
    act(() => useMissions.setState({ project: 'C:/b' }));
    await screen.findByRole('button', { name: 'Virar missão' });
    api.missionTodos.mockClear();
    await act(async () => { finish({}); });
    expect(api.missionTodos).not.toHaveBeenCalledWith('C:/a');
  });

  it('reports truncation and scan errors', async () => {
    api.missionTodos.mockResolvedValue({ ...list, truncated: true });
    render(<Todos />);
    expect(await screen.findByText('Mostrando os 500 primeiros resultados.')).toBeTruthy();
    cleanup();
    api.missionTodos.mockRejectedValue(new Error('sem rg'));
    render(<Todos />);
    expect(await screen.findByText('sem rg')).toBeTruthy();
  });
});
