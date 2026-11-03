import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBus } from '../../../../server/bus.ts';
import { createFilesService } from '../../../../server/files/service.ts';
import type { FsWatch } from '../../../../server/files/watch.ts';
import type { FileRoot, WsEvent } from '../../../../shared/types.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const root = (path: string, o: Partial<FileRoot> = {}): FileRoot => ({ path, name: path, kind: 'root', missing: false, indexed: true, ...o });

function setup(roots: FileRoot[]) {
  const bus = createBus();
  const events: WsEvent[] = [];
  bus.on((e) => events.push(e));
  const handles = new Map<string, { onEvent: (f: string | null) => void; closed: boolean }>();
  const watch: FsWatch = (r, onEvent) => {
    const h = { onEvent, closed: false };
    handles.set(r, h);
    return { close: () => { h.closed = true; } };
  };
  const files: Record<string, string[]> = { 'C:\\Code': ['app/src/a.ts', 'app/README.md'], 'C:\\Docs': ['x.txt'] };
  const listFiles = vi.fn(async (r: string) => files[r] ?? []);
  const kinds: Record<string, 'file' | 'dir' | null> = {};
  let current = roots;
  const svc = createFilesService({ bus, getRoots: () => current, listFiles, watch, kind: (p) => kinds[p] ?? null });
  return { svc, events, handles, listFiles, files, kinds, setRoots: (r: FileRoot[]) => { current = r; } };
}

describe('files service', () => {
  it('watches and indexes only indexed roots, and answers names', async () => {
    const t = setup([root('C:\\Code'), root('C:\\Code\\app', { kind: 'project', indexed: false })]);
    t.svc.sync();
    await vi.runAllTimersAsync();
    expect([...t.handles.keys()]).toEqual(['C:\\Code']);
    expect(t.svc.index()).toEqual([{ root: 'C:\\Code', state: 'ready', count: 2, error: null }]);
    expect(t.svc.names('read').hits[0].path).toBe(join('C:\\Code', 'app', 'README.md'));
    expect(t.svc.names('a', { root: 'C:\\Code\\app' }).hits.every((h) => h.rel.startsWith('app/'))).toBe(true);
    expect(t.svc.allowed()).toEqual(['C:\\Code', 'C:\\Code\\app']);
    expect(t.events.filter((e) => e.type === 'files:index').map((e) => (e.data as { state: string }).state)).toEqual(['building', 'ready']);
  });

  it('emits files:changed and rebuilds only for new or removed indexed paths', async () => {
    const t = setup([root('C:\\Code')]);
    t.svc.sync();
    await vi.runAllTimersAsync();
    t.listFiles.mockClear();
    const a = join('C:\\Code', 'app', 'src', 'a.ts');
    t.kinds[a] = 'file';
    t.handles.get('C:\\Code')!.onEvent('app\\src\\a.ts'); // edit of an indexed file
    t.handles.get('C:\\Code')!.onEvent('node_modules\\x\\y.js'); // ignored folder
    await vi.advanceTimersByTimeAsync(150);
    expect(t.events.at(-1)).toEqual({ type: 'files:changed', data: { root: 'C:\\Code', paths: [a, join('C:\\Code', 'node_modules', 'x', 'y.js')] } });
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.listFiles).not.toHaveBeenCalled();
    const b = join('C:\\Code', 'app', 'b.ts');
    t.kinds[b] = 'file';
    t.handles.get('C:\\Code')!.onEvent('app\\b.ts'); // new file
    await vi.advanceTimersByTimeAsync(150 + 1000);
    expect(t.listFiles).toHaveBeenCalledTimes(1);
  });

  it('rebuilds 2 s after a full batch and drops roots that went away', async () => {
    const t = setup([root('C:\\Code'), root('C:\\Docs', { kind: 'extra' })]);
    t.svc.sync();
    await vi.runAllTimersAsync();
    t.listFiles.mockClear();
    t.handles.get('C:\\Code')!.onEvent(null);
    await vi.advanceTimersByTimeAsync(150);
    expect(t.events.at(-1)).toEqual({ type: 'files:changed', data: { root: 'C:\\Code', paths: [], full: true } });
    await vi.advanceTimersByTimeAsync(1999);
    expect(t.listFiles).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(t.listFiles).toHaveBeenCalledWith('C:\\Code');
    t.setRoots([root('C:\\Code')]);
    t.svc.sync();
    expect(t.handles.get('C:\\Docs')!.closed).toBe(true);
    expect(t.svc.index().map((s) => s.root)).toEqual(['C:\\Code']);
  });

  it('works without ripgrep: no index, names report partial', () => {
    const bus = createBus();
    const svc = createFilesService({ bus, getRoots: () => [root('C:\\Code')], listFiles: null, watch: () => ({ close() {} }) });
    svc.sync();
    expect(svc.names('x')).toEqual({ hits: [], partial: true });
    svc.stop();
  });
});
