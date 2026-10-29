export type Rect = { x: number; y: number; w: number; h: number };
export type Area = { width: number; height: number };

export const MIN_W = 320;
export const MIN_H = 200;
const GRIP = 80; // px of title bar that must stay on screen
const TITLE_H = 32;

export const toPx = (r: Rect, a: Area): Rect => ({ x: r.x * a.width, y: r.y * a.height, w: r.w * a.width, h: r.h * a.height });
export const toFrac = (r: Rect, a: Area): Rect => ({ x: r.x / a.width, y: r.y / a.height, w: r.w / a.width, h: r.h / a.height });

export function clampPx(r: Rect, a: Area): Rect {
  const w = Math.max(r.w, MIN_W);
  const h = Math.max(r.h, MIN_H);
  const x = Math.min(Math.max(r.x, GRIP - w), a.width - GRIP);
  const y = Math.min(Math.max(r.y, 0), a.height - TITLE_H);
  return { x, y, w, h };
}
