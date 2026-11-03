// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    filesInfo: vi.fn(async () => ({ roots: [{ path: 'C:\\R', name: 'R', kind: 'root', missing: false, indexed: true }], index: [], rgError: null })),
    listDir: vi.fn(async (p: string) => [{ name: 'a.ts', path: `${p}\\a.ts`, dir: false, size: 1, mtime: 1, hidden: false, ignored: false, git: null, dirty: false }]),
  },
}));

import { api } from '../../../web/src/lib/api.ts';
import { onDiskChange, setFilesSender, useFiles } from '../../../web/src/files/store.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  useFiles.setState({ info: null, dirs: {} });
});
afterEach(() => {
  // watch owners live at module level; drop the ones the tests registered
  for (const o of ['w', 'w1', 'w2']) useFiles.getState().unwatch(o);
  vi.clearAllTimers();
  vi.useRealTimers();
  setFilesSender(null);
});

describe('useFiles', () => {
  it('loads roots and folders keyed without case', async () => {
    await useFiles.getState().load();
    expect(useFiles.getState().info?.roots[0].path).toBe('C:\\R');
    await useFiles.getState().loadDir('C:\\R\\Src');
    expect(useFiles.getState().dirs['c:\\r\\src'].entries[0].name).toBe('a.ts');
  });

  it('sends the union of watched paths, debounced, and resends on demand', () => {
    const sent: unknown[] = [];
    setFilesSender((m) => sent.push(m));
    useFiles.getState().watch('w1', ['C:\\R'], ['C:\\R\\a.ts']);
    useFiles.getState().watch('w2', ['C:\\R', 'C:\\R\\src'], []);
    vi.advanceTimersByTime(100);
    expect(sent).toEqual([{ type: 'files:watching', dirs: ['C:\\R', 'C:\\R\\src'], files: ['C:\\R\\a.ts'] }]);
    useFiles.getState().unwatch('w2');
    vi.advanceTimersByTime(100);
    expect(sent.at(-1)).toEqual({ type: 'files:watching', dirs: ['C:\\R'], files: ['C:\\R\\a.ts'] });
    useFiles.getState().resend();
    expect(sent).toHaveLength(3);
  });

  it('caps the watched list at 300 paths, files first', () => {
    const sent: { dirs: string[]; files: string[] }[] = [];
    setFilesSender((m) => sent.push(m as { dirs: string[]; files: string[] }));
    useFiles.getState().watch('w', Array.from({ length: 400 }, (_, i) => `C:\\d${i}`), ['C:\\f1', 'C:\\f2']);
    vi.advanceTimersByTime(100);
    expect(sent[0].files).toEqual(['C:\\f1', 'C:\\f2']);
    expect(sent[0].dirs).toHaveLength(298);
  });

  it('reloads cached folders touched by a change and tells disk listeners', async () => {
    await useFiles.getState().loadDir('C:\\R');
    await useFiles.getState().loadDir('C:\\R\\other');
    vi.mocked(api.listDir).mockClear();
    const seen = vi.fn();
    const off = onDiskChange(seen);
    useFiles.getState().changed({ root: 'C:\\R', paths: ['C:\\R\\b.ts'] });
    await vi.runAllTimersAsync();
    expect(api.listDir).toHaveBeenCalledTimes(1);
    expect(api.listDir).toHaveBeenCalledWith('C:\\R');
    expect(seen).toHaveBeenCalledWith({ root: 'C:\\R', paths: ['C:\\R\\b.ts'] });
    useFiles.getState().changed({ root: 'C:\\R', paths: [], full: true });
    await vi.runAllTimersAsync();
    expect(api.listDir).toHaveBeenCalledTimes(3);
    off();
  });

  it('updates one index state', async () => {
    await useFiles.getState().load();
    useFiles.getState().setIndex({ root: 'C:\\R', state: 'ready', count: 9, error: null });
    expect(useFiles.getState().info?.index).toEqual([{ root: 'C:\\R', state: 'ready', count: 9, error: null }]);
  });
});
