import type { SnapZone } from '../../../shared/types.ts';
import type { Area, Rect } from './geometry.ts';

export type DropZone = SnapZone | 'max';

export function detectZone(px: number, py: number, a: Area, edge = 16): DropZone | null {
  const left = px <= edge;
  const right = px >= a.width - edge;
  const top = py <= edge;
  const bottom = py >= a.height - edge;
  if (left && top) return 'tl';
  if (right && top) return 'tr';
  if (left && bottom) return 'bl';
  if (right && bottom) return 'br';
  if (top) return 'max';
  if (left) return 'left';
  if (right) return 'right';
  return null;
}

const ZONES: Record<DropZone, Rect> = {
  left: { x: 0, y: 0, w: 0.5, h: 1 },
  right: { x: 0.5, y: 0, w: 0.5, h: 1 },
  tl: { x: 0, y: 0, w: 0.5, h: 0.5 },
  tr: { x: 0.5, y: 0, w: 0.5, h: 0.5 },
  bl: { x: 0, y: 0.5, w: 0.5, h: 0.5 },
  br: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
  max: { x: 0, y: 0, w: 1, h: 1 },
};

export const zoneRect = (z: DropZone): Rect => ({ ...ZONES[z] });

export function keySnap(current: DropZone | null, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): DropZone | 'restore' | 'minimize' {
  if (key === 'ArrowLeft') return 'left';
  if (key === 'ArrowRight') return 'right';
  if (key === 'ArrowUp') return 'max';
  return current ? 'restore' : 'minimize';
}
