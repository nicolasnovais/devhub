// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette, PROVIDER_DELAY_MS, usePalette } from '../../../web/src/actions/CommandPalette.tsx';
import { notify } from '../../../web/src/notify/store.ts';
import { useActions } from '../../../web/src/actions/registry.ts';

vi.mock('../../../web/src/notify/store.ts', () => ({ notify: vi.fn(async () => {}) }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(notify).mockClear();
  useActions.setState({ actions: [], providers: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('palette providers', () => {
  it('appends provider results after the delay, cancels stale queries and runs alt on Ctrl+Enter', async () => {
    const run = vi.fn();
    const alt = vi.fn();
    const seen: string[] = [];
    useActions.getState().register([{ id: 'a', title: 'Configurações', group: 'app', run: vi.fn() }]);
    useActions.getState().registerProvider({
      id: 'p',
      run: async (q, signal) => {
        seen.push(q);
        return signal.aborted ? [] : [{ id: `f:${q}`, title: `arquivo-${q}.ts`, group: 'src', run, alt }];
      },
    });
    usePalette.setState({ open: true });
    render(<CommandPalette />);
    const input = screen.getByLabelText('Comando');
    fireEvent.change(input, { target: { value: 'ab' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(PROVIDER_DELAY_MS - 50); });
    fireEvent.change(input, { target: { value: 'abc' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(PROVIDER_DELAY_MS); });
    expect(seen).toEqual(['abc']);
    expect(screen.getByText('arquivo-abc.ts')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(alt).toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it('drops stale provider results at once when the query changes', async () => {
    const run = vi.fn();
    useActions.getState().registerProvider({ id: 'p', run: async (q) => [{ id: `f:${q}`, title: `arquivo-${q}.ts`, group: 'src', run }] });
    usePalette.setState({ open: true });
    render(<CommandPalette />);
    const input = screen.getByLabelText('Comando');
    fireEvent.change(input, { target: { value: 'abc' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(PROVIDER_DELAY_MS); });
    expect(screen.getByText('arquivo-abc.ts')).toBeTruthy();
    fireEvent.change(input, { target: { value: 'abcx' } });
    expect(screen.queryByText('arquivo-abc.ts')).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(run).not.toHaveBeenCalled();
  });

  it('runs the last result when selection is out of range after results shrink', async () => {
    const run = vi.fn();
    useActions.getState().registerProvider({ id: 'p', run: async (q) => (q === 'abc' ? [{ id: 'f1', title: 'one.ts', group: 'src', run: vi.fn() }, { id: 'f2', title: 'two.ts', group: 'src', run }] : []) });
    usePalette.setState({ open: true });
    render(<CommandPalette />);
    const input = screen.getByLabelText('Comando');
    fireEvent.change(input, { target: { value: 'abc' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(PROVIDER_DELAY_MS); });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByText('two.ts')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(run).toHaveBeenCalled();
  });

  it('reports a failed command through a notification', async () => {
    useActions.getState().register([{ id: 'x', title: 'Falha', group: 'app', run: async () => { throw new Error('boom'); } }]);
    usePalette.setState({ open: true });
    render(<CommandPalette />);
    fireEvent.keyDown(screen.getByLabelText('Comando'), { key: 'Enter' });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(notify).toHaveBeenCalledWith('error', 'Não foi possível executar o comando', 'boom');
  });
});
