import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRootWatcher, type FsWatch } from '../../../../server/files/watch.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function fake() {
  const handles: { onEvent: (f: string | null) => void; onError: (e: unknown) => void; closed: boolean }[] = [];
  const watch: FsWatch = (_root, onEvent, onError) => {
    const h = { onEvent, onError, closed: false };
    handles.push(h);
    return { close: () => { h.closed = true; } };
  };
  return { watch, handles };
}

describe('createRootWatcher', () => {
  it('groups events into one batch of absolute unique paths after 150 ms', () => {
    const { watch, handles } = fake();
    const onBatch = vi.fn();
    createRootWatcher({ root: 'C:\\R', watch, onBatch });
    handles[0].onEvent('src\\a.ts');
    handles[0].onEvent('src\\a.ts');
    handles[0].onEvent('b.md');
    vi.advanceTimersByTime(149);
    expect(onBatch).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onBatch).toHaveBeenCalledWith({ paths: [join('C:\\R', 'src', 'a.ts'), join('C:\\R', 'b.md')] });
  });

  it('turns a batch over the limit or an unnamed event into full', () => {
    const { watch, handles } = fake();
    const onBatch = vi.fn();
    createRootWatcher({ root: 'C:\\R', watch, onBatch, maxBatch: 3 });
    for (let i = 0; i < 5; i++) handles[0].onEvent(`f${i}`);
    vi.advanceTimersByTime(150);
    expect(onBatch).toHaveBeenLastCalledWith({ full: true });
    handles[0].onEvent(null);
    vi.advanceTimersByTime(150);
    expect(onBatch).toHaveBeenLastCalledWith({ full: true });
  });

  it('retries after an error every 30 s and sends full once it is back', () => {
    const { watch, handles } = fake();
    const onBatch = vi.fn();
    const w = createRootWatcher({ root: 'C:\\R', watch, onBatch });
    handles[0].onError(new Error('gone'));
    expect(handles[0].closed).toBe(true);
    expect(w.ok()).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(handles).toHaveLength(2);
    expect(w.ok()).toBe(true);
    expect(onBatch).toHaveBeenCalledWith({ full: true });
    w.close();
    expect(handles[1].closed).toBe(true);
  });
});
