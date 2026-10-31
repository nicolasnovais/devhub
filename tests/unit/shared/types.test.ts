import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, emptyTelemetry } from '../../../shared/types.ts';

describe('E2 shared defaults', () => {
  it('adds the E2 settings with safe defaults', () => {
    expect(DEFAULT_SETTINGS.projectRoots).toEqual([]);
    expect(DEFAULT_SETTINGS.defaultShell).toBeNull();
    expect(DEFAULT_SETTINGS.keepAwake).toBe('auto');
  });

  it('builds an empty telemetry value for fixtures', () => {
    expect(emptyTelemetry({ cpu: 5 })).toEqual({
      cpu: 5, ramUsed: 0, ramTotal: 1, ts: 0, cores: [], netRx: null, netTx: null, disks: null, tempC: null, uptime: 0,
    });
  });
});
