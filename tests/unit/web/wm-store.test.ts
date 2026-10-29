import { beforeEach, describe, expect, it } from 'vitest';
import { resetWm, useWm, visibleRect } from '../../../web/src/wm/store.ts';

const wm = () => useWm.getState();
beforeEach(() => resetWm());

describe('window store', () => {
  it('opens cascaded windows on top and focused', () => {
    const a = wm().open('settings');
    const b = wm().open('about', { size: { w: 0.3, h: 0.4 } });
    expect(wm().order).toEqual([a, b]);
    expect(wm().focused).toBe(b);
    expect(wm().wins[b].rect).toEqual({ x: 0.11, y: 0.09, w: 0.3, h: 0.4 });
  });

  it('reuses singleton windows and restores them', () => {
    const a = wm().open('settings', { singleton: true });
    wm().minimize(a);
    expect(wm().open('settings', { singleton: true })).toBe(a);
    expect(wm().wins[a].state).toBe('normal');
    expect(wm().order).toHaveLength(1);
  });

  it('focus raises, minimize hands focus to the next visible window', () => {
    const a = wm().open('x');
    const b = wm().open('y');
    wm().focus(a);
    expect(wm().order).toEqual([b, a]);
    wm().minimize(a);
    expect(wm().focused).toBe(b);
    wm().close(b);
    expect(wm().focused).toBeNull();
  });

  it('maximizes and restores the previous rect', () => {
    const a = wm().open('x');
    const before = wm().wins[a].rect;
    wm().toggleMaximize(a);
    expect(visibleRect(wm().wins[a])).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    wm().toggleMaximize(a);
    expect(wm().wins[a]).toMatchObject({ state: 'normal', rect: before });
  });

  it('snaps, restores and unsnaps under the pointer', () => {
    const a = wm().open('x', { size: { w: 0.4, h: 0.5 } });
    wm().snapTo(a, 'left');
    expect(wm().wins[a]).toMatchObject({ state: 'snapped', snap: 'left', rect: { x: 0, y: 0, w: 0.5, h: 1 } });
    wm().unsnapAt(a, 0.6, 0.3);
    expect(wm().wins[a]).toMatchObject({ state: 'normal', snap: null, rect: { x: 0.4, y: 0.28, w: 0.4, h: 0.5 } });
    wm().snapTo(a, 'max');
    expect(wm().wins[a].state).toBe('maximized');
    wm().restore(a);
    expect(wm().wins[a].state).toBe('normal');
  });

  it('minimize then restore returns to the previous state', () => {
    const a = wm().open('x');
    wm().snapTo(a, 'right');
    wm().minimize(a);
    wm().restore(a);
    expect(wm().wins[a]).toMatchObject({ state: 'snapped', snap: 'right' });
  });

  it('serializes and loads with z order', () => {
    const a = wm().open('x', { props: { tab: 1 } });
    const b = wm().open('y');
    wm().minimize(b);
    const rows = wm().serialize();
    expect(rows.map((r) => [r.id, r.z, r.state])).toEqual([[a, 0, 'normal'], [b, 1, 'minimized']]);
    resetWm();
    wm().load([...rows].reverse());
    expect(wm().order).toEqual([a, b]);
    expect(wm().focused).toBe(a);
    expect(wm().wins[a].props).toEqual({ tab: 1 });
  });

  it('load normalizes a minimized snapped row so restore re-snaps', () => {
    const row = { id: 'm1', appId: 'x', x: 0, y: 0, w: 0.5, h: 1, z: 0, state: 'minimized' as const, snap: 'left' as const, props: {} };
    wm().load([row]);
    expect(wm().wins.m1).toMatchObject({ state: 'minimized', snap: 'left', resume: 'snapped' });
    wm().restore('m1');
    expect(wm().wins.m1).toMatchObject({ state: 'snapped', snap: 'left' });
  });

  it('load drops snap from normal rows', () => {
    const row = { id: 'n1', appId: 'x', x: 0.1, y: 0.1, w: 0.4, h: 0.4, z: 0, state: 'normal' as const, snap: 'right' as const, props: {} };
    wm().load([row]);
    expect(wm().wins.n1).toMatchObject({ state: 'normal', snap: null });
  });

  it('snapTo on a minimized window restores it first', () => {
    const a = wm().open('x', { size: { w: 0.4, h: 0.5 } });
    const before = wm().wins[a].rect;
    wm().minimize(a);
    wm().snapTo(a, 'right');
    expect(wm().wins[a]).toMatchObject({ state: 'snapped', snap: 'right' });
    wm().restore(a);
    expect(wm().wins[a]).toMatchObject({ state: 'normal', snap: null, rect: before });
  });
});
