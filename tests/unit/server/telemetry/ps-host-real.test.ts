import { describe, expect, it } from 'vitest';
import { createPsHost } from '../../../../server/telemetry/ps-host.ts';

describe.runIf(process.platform === 'win32')('ps-host (real PowerShell)', () => {
  it('lists drive C:', async () => {
    const host = createPsHost();
    try {
      const disks = (await host.query('disks')) as { DeviceID: string }[];
      expect(disks.map((d) => d.DeviceID)).toContain('C:');
    } finally {
      host.stop();
    }
  }, 15_000);
});
