import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSaver } from '../../../web/src/workspaces/persist.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `w${i}` })) as never[];

describe('createSaver', () => {
  it('debounces to the last layout after 500ms', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = createSaver(save, vi.fn());
    saver.schedule('a', rows(1));
    saver.schedule('a', rows(2));
    await vi.advanceTimersByTimeAsync(499);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledExactlyOnceWith('a', rows(2));
  });

  it('flush saves immediately', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = createSaver(save, vi.fn());
    saver.schedule('a', rows(1));
    await saver.flush();
    expect(save).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledOnce();
  });

  it('saves the previous workspace before switching targets', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = createSaver(save, vi.fn());
    saver.schedule('a', rows(1));
    saver.schedule('b', rows(3));
    await vi.advanceTimersByTimeAsync(500);
    expect(save.mock.calls.map((c) => c[0])).toEqual(['a', 'b']);
  });

  it('reports errors and retries on the next schedule', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const onError = vi.fn();
    const saver = createSaver(save, onError);
    saver.schedule('a', rows(1));
    await vi.advanceTimersByTimeAsync(500);
    expect(onError).toHaveBeenCalledOnce();
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });
});
