// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '../../../shared/types.ts';

const api = vi.hoisted(() => ({ patchMission: vi.fn(), setSubtasks: vi.fn(), archiveMission: vi.fn(), deleteMission: vi.fn(), missionCommits: vi.fn(), missions: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/notify/store.ts', async (orig) => ({ ...(await orig<object>()), notify }));
const openGitCommit = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/git/open.ts', () => ({ openGitCommit, openGit: vi.fn() }));
const openFile = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/files/open.ts', async (orig) => ({ ...(await orig<object>()), openFile }));

import { ApiError } from '../../../web/src/lib/api.ts';
import { Detail } from '../../../web/src/missions/Detail.tsx';
import { useMissions } from '../../../web/src/missions/store.ts';
import { useProjects } from '../../../web/src/projects/store.ts';

const m: Mission = {
  id: 7, title: 'Sete', description: 'd', column: 'todo', position: 0, priority: 'medium', difficulty: 'medium', dueDate: null, projectPath: 'C:/p', docPath: 'docs/a.md',
  sourceHash: null, createdAt: 1, updatedAt: 1, doneAt: null, archivedAt: null, subtasks: [{ id: 1, text: 'x', done: false }],
};
const project = { path: 'C:/p', name: 'p', hidden: false, missing: false };
const commit = { hash: 'abc', short: 'abc', subject: 'feat: M-7', author: 'a', date: 1 };

beforeEach(() => {
  vi.clearAllMocks();
  // A reload hands back what the store already holds, so the open panel stays open.
  api.missions.mockImplementation(async (archived: boolean) => (archived ? useMissions.getState().archived : useMissions.getState().missions));
  api.missionCommits.mockResolvedValue([commit]);
  api.patchMission.mockResolvedValue(m);
  api.setSubtasks.mockResolvedValue(m);
  api.archiveMission.mockResolvedValue(m);
  api.deleteMission.mockResolvedValue(undefined);
  useMissions.setState({ missions: [m], archived: [], selected: 7, showArchived: false });
  useProjects.setState({ projects: [project] as never });
  vi.stubGlobal('confirm', vi.fn(() => true));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('mission detail', () => {
  it('saves a field when it loses focus and only if it changed', async () => {
    render(<Detail />);
    const title = screen.getByLabelText('Título');
    fireEvent.blur(title);
    expect(api.patchMission).not.toHaveBeenCalled();
    fireEvent.change(title, { target: { value: 'Novo' } });
    fireEvent.blur(title);
    await waitFor(() => expect(api.patchMission).toHaveBeenCalledWith(7, { title: 'Novo' }));
  });

  it('does not send a title made only of spaces', () => {
    render(<Detail />);
    const title = screen.getByLabelText('Título');
    fireEvent.change(title, { target: { value: '   ' } });
    fireEvent.blur(title);
    expect(api.patchMission).not.toHaveBeenCalled();
  });

  it('shows the server message in the toast', async () => {
    api.patchMission.mockRejectedValue(new ApiError(400, 'Documento não encontrado no projeto.', { error: 'doc_not_found' }));
    render(<Detail />);
    const doc = screen.getByLabelText('Documento');
    fireEvent.change(doc, { target: { value: 'x.md' } });
    fireEvent.blur(doc);
    await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'Não foi possível salvar a missão', 'Documento não encontrado no projeto.'));
  });

  it('saves selects and clears the date with null', async () => {
    useMissions.setState({ missions: [{ ...m, dueDate: '2026-12-01' }] });
    render(<Detail />);
    fireEvent.change(screen.getByLabelText('Prioridade'), { target: { value: 'high' } });
    await waitFor(() => expect(api.patchMission).toHaveBeenCalledWith(7, { priority: 'high' }));
    const date = screen.getByLabelText('Prazo');
    fireEvent.change(date, { target: { value: '' } });
    fireEvent.blur(date);
    await waitFor(() => expect(api.patchMission).toHaveBeenCalledWith(7, { dueDate: null }));
  });

  it('adds, checks, removes and reorders subtasks', async () => {
    render(<Detail />);
    const list = (n: number) => api.setSubtasks.mock.calls[n][1];
    fireEvent.click(screen.getByLabelText('Concluir x'));
    await waitFor(() => expect(list(0)).toEqual([{ text: 'x', done: true }]));
    const input = screen.getByLabelText('Nova subtarefa');
    fireEvent.change(input, { target: { value: 'y' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(list(1)).toEqual([{ text: 'x', done: false }, { text: 'y', done: false }]));
    fireEvent.click(screen.getByLabelText('Remover x'));
    await waitFor(() => expect(list(2)).toEqual([]));
  });

  describe('quick checklist actions', () => {
    const two = { ...m, subtasks: [{ id: 1, text: 'a', done: false }, { id: 2, text: 'b', done: false }] };
    /** Holds every PUT until the test releases it, as a slow server would. */
    const held = () => {
      const release: (() => void)[] = [];
      api.setSubtasks.mockImplementation(() => new Promise((r) => { release.push(() => r(m)); }));
      return release;
    };

    it('keeps both toggles made before the reload', async () => {
      const release = held();
      useMissions.setState({ missions: [two] });
      render(<Detail />);
      fireEvent.click(screen.getByLabelText('Concluir a'));
      fireEvent.click(screen.getByLabelText('Concluir b'));
      await waitFor(() => expect(api.setSubtasks).toHaveBeenCalledTimes(1));
      release[0]();
      await waitFor(() => expect(api.setSubtasks).toHaveBeenCalledTimes(2));
      expect(api.setSubtasks).toHaveBeenLastCalledWith(7, [{ text: 'a', done: true }, { text: 'b', done: true }]);
      release[1]();
    });

    it('keeps a new subtask when a toggle follows at once', async () => {
      const release = held();
      useMissions.setState({ missions: [two] });
      render(<Detail />);
      const input = screen.getByLabelText('Nova subtarefa');
      fireEvent.change(input, { target: { value: 'c' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.click(screen.getByLabelText('Concluir c'));
      await waitFor(() => expect(api.setSubtasks).toHaveBeenCalledTimes(1));
      release[0]();
      await waitFor(() => expect(api.setSubtasks).toHaveBeenCalledTimes(2));
      expect(api.setSubtasks).toHaveBeenLastCalledWith(7, [{ text: 'a', done: false }, { text: 'b', done: false }, { text: 'c', done: true }]);
      release[1]();
    });

    it('goes back to the stored list when the save fails', async () => {
      api.setSubtasks.mockRejectedValue(new Error('falhou'));
      useMissions.setState({ missions: [two] });
      render(<Detail />);
      fireEvent.click(screen.getByLabelText('Concluir a'));
      await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'Não foi possível salvar a checklist', 'falhou'));
      await waitFor(() => expect((screen.getByLabelText('Concluir a') as HTMLInputElement).checked).toBe(false));
    });
  });

  it('moves a subtask up', async () => {
    useMissions.setState({ missions: [{ ...m, subtasks: [{ id: 1, text: 'x', done: false }, { id: 2, text: 'y', done: true }] }] });
    render(<Detail />);
    fireEvent.click(screen.getByLabelText('Subir y'));
    await waitFor(() => expect(api.setSubtasks).toHaveBeenCalledWith(7, [{ text: 'y', done: true }, { text: 'x', done: false }]));
  });

  it('lists commits, opens one and opens the document', async () => {
    render(<Detail />);
    fireEvent.click(await screen.findByRole('button', { name: 'feat: M-7' }));
    expect(openGitCommit).toHaveBeenCalledWith('C:/p', 'abc');
    fireEvent.click(screen.getByRole('button', { name: 'Abrir documento' }));
    expect(openFile).toHaveBeenCalledWith(expect.stringMatching(/docs[\\/]a\.md$/));
  });

  it('shows a commit failure only in its section', async () => {
    api.missionCommits.mockRejectedValue(new Error('git caiu'));
    render(<Detail />);
    expect(await screen.findByText('git caiu')).toBeTruthy();
    expect(screen.getByLabelText('Título')).toBeTruthy();
  });

  it('disables project features when the project is unavailable', async () => {
    useProjects.setState({ projects: [] });
    render(<Detail />);
    expect(screen.getByText('projeto indisponível')).toBeTruthy();
    expect(api.missionCommits).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Abrir documento' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('drops the subtask draft when another mission opens', async () => {
    const other: Mission = { ...m, id: 8, title: 'Oito', subtasks: [] };
    useMissions.setState({ missions: [m, other] });
    render(<Detail />);
    fireEvent.change(screen.getByLabelText('Nova subtarefa'), { target: { value: 'rascunho' } });
    act(() => useMissions.setState({ selected: 8 }));
    const input = screen.getByLabelText('Nova subtarefa') as HTMLInputElement;
    expect(input.value).toBe('');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(api.setSubtasks).not.toHaveBeenCalled();
  });

  it('never carries a failed edit to a mission with the same empty value', async () => {
    api.patchMission.mockRejectedValue(new Error('falhou'));
    const a: Mission = { ...m, description: '' };
    const b: Mission = { ...m, id: 8, title: 'Oito', description: '' };
    useMissions.setState({ missions: [a, b] });
    render(<Detail />);
    const desc = screen.getByLabelText('Descrição');
    fireEvent.change(desc, { target: { value: 'notas de A' } });
    fireEvent.blur(desc);
    await waitFor(() => expect(notify).toHaveBeenCalled());
    act(() => useMissions.setState({ selected: 8 }));
    const next = screen.getByLabelText('Descrição') as HTMLTextAreaElement;
    expect(next.value).toBe('');
    fireEvent.blur(next);
    expect(api.patchMission).toHaveBeenCalledTimes(1);
  });

  it('keeps text being typed when the same field changes elsewhere', async () => {
    render(<Detail />);
    const desc = screen.getByLabelText('Descrição') as HTMLTextAreaElement;
    fireEvent.change(desc, { target: { value: 'digitando' } });
    act(() => useMissions.setState({ missions: [{ ...m, description: 'de outra aba' }] }));
    expect(desc.value).toBe('digitando');
    fireEvent.blur(desc);
    await waitFor(() => expect(api.patchMission).toHaveBeenCalledWith(7, { description: 'digitando' }));
  });

  it('still follows outside changes when nothing was typed', () => {
    render(<Detail />);
    act(() => useMissions.setState({ missions: [{ ...m, description: 'de outra aba' }] }));
    expect((screen.getByLabelText('Descrição') as HTMLTextAreaElement).value).toBe('de outra aba');
  });

  it('shows the stored project in the select when it is unavailable', () => {
    useProjects.setState({ projects: [{ ...project, hidden: true }] as never });
    render(<Detail />);
    const select = screen.getByLabelText(/^Projeto/) as HTMLSelectElement;
    expect(select.value).toBe('C:/p');
    expect(select.selectedOptions[0].textContent).toBe('p (indisponível)');
  });

  it('keeps the link to a hidden project when another field is saved', async () => {
    useProjects.setState({ projects: [{ ...project, hidden: true }] as never });
    render(<Detail />);
    const title = screen.getByLabelText('Título');
    fireEvent.change(title, { target: { value: 'Novo' } });
    fireEvent.blur(title);
    fireEvent.change(screen.getByLabelText(/^Prioridade/), { target: { value: 'high' } });
    await waitFor(() => expect(api.patchMission).toHaveBeenCalledTimes(2));
    for (const [, patch] of api.patchMission.mock.calls) expect(patch).not.toHaveProperty('projectPath');
  });

  it('unlinks an unavailable project only when the user picks Sem projeto', async () => {
    useProjects.setState({ projects: [] });
    render(<Detail />);
    fireEvent.change(screen.getByLabelText(/^Projeto/), { target: { value: '' } });
    await waitFor(() => expect(api.patchMission).toHaveBeenCalledWith(7, { projectPath: null }));
  });

  it('disables the document without an available project', () => {
    useProjects.setState({ projects: [] });
    render(<Detail />);
    expect((screen.getByLabelText('Documento') as HTMLInputElement).disabled).toBe(true);
    cleanup();
    useMissions.setState({ missions: [{ ...m, projectPath: null, docPath: null }] });
    render(<Detail />);
    expect((screen.getByLabelText('Documento') as HTMLInputElement).disabled).toBe(true);
  });

  it('archives, then restores or deletes from the archive', async () => {
    render(<Detail />);
    fireEvent.click(screen.getByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(api.archiveMission).toHaveBeenCalledWith(7, true));
    cleanup();
    useMissions.setState({ missions: [], archived: [{ ...m, archivedAt: 5 }], selected: 7 });
    render(<Detail />);
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar' }));
    await waitFor(() => expect(api.archiveMission).toHaveBeenCalledWith(7, false));
    useMissions.setState({ missions: [], archived: [{ ...m, archivedAt: 5 }], selected: 7 });
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar' }));
    await waitFor(() => expect(api.deleteMission).toHaveBeenCalledWith(7));
  });

  it('does not delete without confirmation', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false));
    useMissions.setState({ missions: [], archived: [{ ...m, archivedAt: 5 }], selected: 7 });
    render(<Detail />);
    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    expect(api.deleteMission).not.toHaveBeenCalled();
  });
});
