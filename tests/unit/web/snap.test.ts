import { describe, expect, it } from 'vitest';
import { clampPx, toFrac, toPx } from '../../../web/src/wm/geometry.ts';
import { detectZone, keySnap, zoneRect } from '../../../web/src/wm/snap.ts';

const area = { width: 1000, height: 600 };

describe('geometry', () => {
  it('converts between fractions and pixels', () => {
    const px = toPx({ x: 0.1, y: 0.5, w: 0.5, h: 0.25 }, area);
    expect(px).toEqual({ x: 100, y: 300, w: 500, h: 150 });
    expect(toFrac(px, area)).toEqual({ x: 0.1, y: 0.5, w: 0.5, h: 0.25 });
  });
  it('enforces minimum size and keeps the title bar reachable', () => {
    expect(clampPx({ x: 10, y: -50, w: 100, h: 50 }, area)).toEqual({ x: 10, y: 0, w: 320, h: 200 });
    expect(clampPx({ x: 990, y: 590, w: 400, h: 300 }, area)).toEqual({ x: 920, y: 568, w: 400, h: 300 });
    expect(clampPx({ x: -1000, y: 0, w: 400, h: 300 }, area).x).toBe(-320);
  });
});

describe('detectZone', () => {
  it('finds corners before edges', () => {
    expect(detectZone(5, 5, area)).toBe('tl');
    expect(detectZone(995, 5, area)).toBe('tr');
    expect(detectZone(5, 595, area)).toBe('bl');
    expect(detectZone(995, 595, area)).toBe('br');
  });
  it('maps edges to halves and top to maximize', () => {
    expect(detectZone(500, 3, area)).toBe('max');
    expect(detectZone(2, 300, area)).toBe('left');
    expect(detectZone(999, 300, area)).toBe('right');
    expect(detectZone(500, 300, area)).toBeNull();
  });
  it('treats pointers outside the area as edges', () => {
    expect(detectZone(-30, 300, area)).toBe('left');
    expect(detectZone(500, -10, area)).toBe('max');
  });
});

describe('zoneRect and keySnap', () => {
  it('returns half and quarter rectangles', () => {
    expect(zoneRect('left')).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(zoneRect('br')).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expect(zoneRect('max')).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it('maps Alt+arrows', () => {
    expect(keySnap(null, 'ArrowLeft')).toBe('left');
    expect(keySnap('left', 'ArrowRight')).toBe('right');
    expect(keySnap(null, 'ArrowUp')).toBe('max');
    expect(keySnap('max', 'ArrowDown')).toBe('restore');
    expect(keySnap(null, 'ArrowDown')).toBe('minimize');
  });
});
