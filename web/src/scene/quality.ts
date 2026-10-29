import type { Quality } from '../../../shared/types.ts';

export type Level = 'full' | 'eco' | 'off';
export type QualityInput = { setting: Quality; probed: 'full' | 'eco' | null; webgl: boolean; hidden: boolean; idleMs: number; maximized: boolean };
export type QualityOut = { level: Level; fps: number; paused: boolean };

export const IDLE_ECO_MS = 120_000;

export function decideQuality(i: QualityInput): QualityOut {
  if (!i.webgl || i.setting === 'off') return { level: 'off', fps: 0, paused: true };
  const auto = i.setting === 'auto';
  const setting = i.setting;
  let level: Level = setting === 'auto' ? (i.probed ?? 'full') : setting;
  if (auto && i.idleMs >= IDLE_ECO_MS) level = 'eco';
  let fps = level === 'eco' ? 30 : 60;
  if (auto && i.maximized) fps = 15;
  return { level, fps, paused: i.hidden };
}
