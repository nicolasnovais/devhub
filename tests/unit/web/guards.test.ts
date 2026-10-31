// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { requestClose, setCloseGuard } from '../../../web/src/wm/guards.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

beforeEach(() => resetWm());

describe('setProps', () => {
  it('merges props', () => {
    const id = useWm.getState().open('terminal', { props: { a: 1 } });
    useWm.getState().setProps(id, { b: 2 });
    expect(useWm.getState().wins[id].props).toEqual({ a: 1, b: 2 });
    useWm.getState().setProps('missing', { x: 1 });
  });
});

describe('close guards', () => {
  it('closes when there is no guard or the guard agrees', async () => {
    const a = useWm.getState().open('about');
    expect(await requestClose(a)).toBe(true);
    const b = useWm.getState().open('terminal');
    setCloseGuard(b, async () => true);
    expect(await requestClose(b)).toBe(true);
    expect(useWm.getState().wins[b]).toBeUndefined();
  });

  it('keeps the window when the guard refuses, and unregisters cleanly', async () => {
    const id = useWm.getState().open('terminal');
    const off = setCloseGuard(id, () => false);
    expect(await requestClose(id)).toBe(false);
    expect(useWm.getState().wins[id]).toBeDefined();
    off();
    expect(await requestClose(id)).toBe(true);
  });
});
