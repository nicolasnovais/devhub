// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { names: vi.fn(async () => ({ hits: [{ path: 'C:\\R\\src\\Button.tsx', root: 'C:\\R', rel: 'src/Button.tsx', name: 'Button.tsx', score: 1 }], partial: false })) },
}));
vi.mock('../../../web/src/search/stream.ts', () => ({ streamSearch: vi.fn(async () => {}) }));
vi.mock('../../../web/src/files/open.ts', () => ({ openFile: vi.fn() }));

import { FilterPanel } from '../../../web/src/files/FilterPanel.tsx';
import { openFile } from '../../../web/src/files/open.ts';
import { api } from '../../../web/src/lib/api.ts';
import { streamSearch } from '../../../web/src/search/stream.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('FilterPanel', () => {
  it('filters by name under the current folder and opens a hit', async () => {
    render(<FilterPanel root={'C:\\R'} query="butt" mode="name" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(api.names).toHaveBeenCalledWith('butt', { under: 'C:\\R', limit: 50 });
    fireEvent.click(screen.getByText('Button.tsx'));
    expect(openFile).toHaveBeenCalledWith('C:\\R\\src\\Button.tsx');
  });

  it('searches content limited to the folder', async () => {
    render(<FilterPanel root={'C:\\R'} query="needle" mode="content" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(vi.mocked(streamSearch).mock.calls[0][0]).toMatchObject({ query: 'needle', scope: 'C:\\R' });
  });
});
