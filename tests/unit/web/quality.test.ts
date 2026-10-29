import { describe, expect, it } from 'vitest';
import { BOOT_CAMERA, cameraForIndex } from '../../../web/src/scene/camera.ts';
import { decideQuality, IDLE_ECO_MS, type QualityInput } from '../../../web/src/scene/quality.ts';

const base: QualityInput = { setting: 'auto', probed: null, webgl: true, hidden: false, idleMs: 0, maximized: false };

describe('decideQuality', () => {
  it('turns off without WebGL or when the setting is off', () => {
    expect(decideQuality({ ...base, webgl: false })).toEqual({ level: 'off', fps: 0, paused: true });
    expect(decideQuality({ ...base, setting: 'off' })).toEqual({ level: 'off', fps: 0, paused: true });
  });
  it('pauses whenever the page is hidden', () => {
    expect(decideQuality({ ...base, setting: 'full', hidden: true }).paused).toBe(true);
  });
  it('auto uses the probe result, defaulting to full', () => {
    expect(decideQuality(base)).toEqual({ level: 'full', fps: 60, paused: false });
    expect(decideQuality({ ...base, probed: 'eco' })).toEqual({ level: 'eco', fps: 30, paused: false });
  });
  it('auto drops to eco when idle and caps fps when a window is maximized', () => {
    expect(decideQuality({ ...base, idleMs: IDLE_ECO_MS }).level).toBe('eco');
    expect(decideQuality({ ...base, maximized: true }).fps).toBe(15);
  });
  it('manual settings ignore idle and maximize', () => {
    expect(decideQuality({ ...base, setting: 'full', idleMs: IDLE_ECO_MS * 2, maximized: true })).toEqual({ level: 'full', fps: 60, paused: false });
    expect(decideQuality({ ...base, setting: 'eco' })).toEqual({ level: 'eco', fps: 30, paused: false });
  });
});

describe('cameraForIndex', () => {
  it('starts in front of the core and wraps every 6 workspaces', () => {
    const c0 = cameraForIndex(0);
    expect(c0.pos[0]).toBeCloseTo(0);
    expect(c0.pos[2]).toBeCloseTo(10);
    expect(cameraForIndex(6)).toEqual(c0);
  });
  it('gives each of the first 6 workspaces its own angle', () => {
    const keys = new Set([0, 1, 2, 3, 4, 5].map((i) => cameraForIndex(i).pos.map((n) => n.toFixed(2)).join()));
    expect(keys.size).toBe(6);
  });
  it('treats negative indexes as the boot camera', () => {
    expect(cameraForIndex(-1)).toEqual(BOOT_CAMERA);
  });
});
