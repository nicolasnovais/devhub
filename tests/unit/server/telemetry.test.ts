import { describe, expect, it, vi } from 'vitest';
import { createBus } from '../../../server/bus.ts';
import { cpuPercent, startTelemetry } from '../../../server/telemetry.ts';

describe('cpuPercent', () => {
  it('computes busy share between two samples', () => {
    expect(cpuPercent({ idle: 100, total: 200 }, { idle: 150, total: 400 })).toBe(75);
  });
  it('returns 0 when no time passed', () => {
    expect(cpuPercent({ idle: 1, total: 1 }, { idle: 1, total: 1 })).toBe(0);
  });
});

describe('startTelemetry', () => {
  it('emits telemetry on each interval and stops', () => {
    vi.useFakeTimers();
    const bus = createBus();
    const fn = vi.fn();
    bus.on(fn);
    const stop = startTelemetry(bus, 1000);
    vi.advanceTimersByTime(2000);
    stop();
    vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(2);
    const e = fn.mock.calls[0][0];
    expect(e.type).toBe('telemetry');
    expect(e.data.ramTotal).toBeGreaterThan(0);
    expect(e.data.cpu).toBeGreaterThanOrEqual(0);
    vi.useRealTimers();
  });
});
