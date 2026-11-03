// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/search/stream.ts', () => ({
  streamSearch: vi.fn(async (_q: unknown, onLine: (l: unknown) => void) => {
    onLine({ type: 'match', path: 'C:\\R\\src\\a.ts', line: 2, col: 14, text: 'export const needle = 1;', ranges: [[13, 19]] });
    onLine({ type: 'match', path: 'C:\\R\\src\\a.ts', line: 9, col: 1, text: 'needle()', ranges: [[0, 6]] });
    onLine({ type: 'match', path: 'C:\\R\\b.md', line: 1, col: 3, text: '# needle', ranges: [[2, 8]] });
    onLine({ type: 'done', matches: 3, files: 2, ms: 12, truncated: false });
  }),
}));
vi.mock('../../../web/src/files/open.ts', () => ({ openFile: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', () => ({ api: { filesInfo: vi.fn(async () => ({ roots: [{ path: 'C:\\R', name: 'R', kind: 'root', missing: false, indexed: true }], index: [], rgError: null })) } }));

import { SearchApp } from '../../../web/src/apps/Search.tsx';
import { openFile } from '../../../web/src/files/open.ts';
import { useFiles } from '../../../web/src/files/store.ts';
import { SEARCH_DELAY_MS } from '../../../web/src/search/useSearch.ts';
import { streamSearch } from '../../../web/src/search/stream.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

let win: string;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetWm();
  useFiles.setState({ info: { roots: [{ path: 'C:\\R', name: 'R', kind: 'root', missing: false, indexed: true }], index: [], rgError: null }, dirs: {} });
  win = useWm.getState().open('busca', { props: { query: '' } });
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('SearchApp', () => {
  it('searches after the delay with the toggles, groups by file and opens a line', async () => {
    render(<SearchApp winId={win} />);
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'needle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Diferenciar maiúsculas' }));
    fireEvent.change(screen.getByLabelText('Incluir'), { target: { value: '*.ts, src/**' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS + 10); });
    expect(streamSearch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(streamSearch).mock.calls[0][0]).toEqual({ query: 'needle', regex: false, caseSensitive: true, wholeWord: false, include: ['*.ts', 'src/**'] });
    expect(screen.getAllByTestId('result-line')).toHaveLength(3);
    expect(screen.getByText('3 resultados em 2 arquivos')).toBeTruthy();
    expect(screen.getAllByText('needle')[0].tagName).toBe('MARK');
    fireEvent.click(screen.getAllByTestId('result-line')[1]);
    expect(openFile).toHaveBeenCalledWith('C:\\R\\src\\a.ts', { line: 9, col: 1 });
  });

  it('starts from the window props (query and scope from Ctrl+K or Arquivos)', async () => {
    useWm.getState().setProps(win, { query: 'needle', scope: 'C:\\R\\src' });
    render(<SearchApp winId={win} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS + 10); });
    expect(vi.mocked(streamSearch).mock.calls[0][0]).toMatchObject({ query: 'needle', scope: 'C:\\R\\src' });
  });
});
