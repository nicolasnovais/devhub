// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette, PROVIDER_DELAY_MS, usePalette } from '../../../web/src/actions/CommandPalette.tsx';
import { useActions } from '../../../web/src/actions/registry.ts';

beforeEach(() => {
  vi.useFakeTimers();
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
});
