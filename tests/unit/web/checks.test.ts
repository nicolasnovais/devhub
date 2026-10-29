import { describe, expect, it } from 'vitest';
import { runChecks, type CheckStatus } from '../../../web/src/boot/checks.ts';

const last = (updates: CheckStatus[][]) => updates[updates.length - 1];

describe('runChecks', () => {
  it('runs every check in order and reports ok', async () => {
    const order: string[] = [];
    const updates: CheckStatus[][] = [];
    const ok = await runChecks(
      [
        { id: 'a', label: 'A', run: async () => { order.push('a'); } },
        { id: 'b', label: 'B', run: async () => { order.push('b'); } },
      ],
      (s) => updates.push(s),
    );
    expect(ok).toBe(true);
    expect(order).toEqual(['a', 'b']);
    expect(last(updates).map((s) => s.state)).toEqual(['ok', 'ok']);
  });

  it('stops at the first failure and keeps the rest pending', async () => {
    const updates: CheckStatus[][] = [];
    const ok = await runChecks(
      [
        { id: 'a', label: 'A', run: async () => { throw new Error('banco indisponível'); } },
        { id: 'b', label: 'B', run: async () => {} },
      ],
      (s) => updates.push(s),
    );
    expect(ok).toBe(false);
    expect(last(updates)).toEqual([
      { id: 'a', label: 'A', state: 'fail', error: 'banco indisponível' },
      { id: 'b', label: 'B', state: 'pending' },
    ]);
  });

  it('fails a check that exceeds the timeout', async () => {
    const updates: CheckStatus[][] = [];
    const ok = await runChecks([{ id: 'a', label: 'A', run: () => new Promise(() => {}) }], (s) => updates.push(s), { timeoutMs: 30 });
    expect(ok).toBe(false);
    expect(last(updates)[0].error).toBe('tempo esgotado');
  });

  it('does not start checks after cancellation', async () => {
    const order: string[] = [];
    let cancelled = false;
    const ok = await runChecks(
      [
        { id: 'a', label: 'A', run: async () => { order.push('a'); cancelled = true; } },
        { id: 'b', label: 'B', run: async () => { order.push('b'); } },
      ],
      () => {},
      { isCancelled: () => cancelled },
    );
    expect(ok).toBe(false);
    expect(order).toEqual(['a']);
  });
});
