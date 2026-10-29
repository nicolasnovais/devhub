import { describe, expect, it } from 'vitest';
import { waitFor } from '../../../web/src/lib/waitFor.ts';

describe('waitFor', () => {
  it('resolves once the predicate turns true', async () => {
    let ready = false;
    setTimeout(() => { ready = true; }, 30);
    await expect(waitFor(() => ready, 500, 5)).resolves.toBeUndefined();
  });
  it('rejects after the timeout', async () => {
    await expect(waitFor(() => false, 40, 5)).rejects.toThrow('tempo esgotado');
  });
  it('rejects with the predicate error instead of hanging', async () => {
    await expect(waitFor(() => { throw new Error('boom'); }, 500, 5)).rejects.toThrow('boom');
  });
});
