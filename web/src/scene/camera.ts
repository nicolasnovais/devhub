export type CamPreset = { pos: [number, number, number]; look: [number, number, number] };

export const BOOT_CAMERA: CamPreset = { pos: [0, 7, 32], look: [0, 0, 0] };

const RADIUS = 10;
const ANGLES = [0, -0.6, 0.6, -1.1, 1.1, 2.6];
const HEIGHTS = [1.4, 2.4, 2.0, 3.2, 1.0, 1.8];

export function cameraForIndex(i: number): CamPreset {
  if (i < 0) return BOOT_CAMERA;
  const k = i % ANGLES.length;
  const a = ANGLES[k];
  return { pos: [Math.sin(a) * RADIUS, HEIGHTS[k], Math.cos(a) * RADIUS], look: [0, -0.2, 0] };
}
