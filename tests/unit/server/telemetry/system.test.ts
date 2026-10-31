import { describe, expect, it, vi } from 'vitest';
import { createBus } from '../../../../server/bus.ts';
import type { PsHost, QueryName } from '../../../../server/telemetry/ps-host.ts';
import { cpuPercent, startSystemTelemetry, startTelemetry, sumTimes, toDisks, toNet, toTempC } from '../../../../server/telemetry/system.ts';
import type { Telemetry, WsEvent } from '../../../../shared/types.ts';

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

describe('parsers', () => {
  it('converts CIM rows', () => {
    expect(toDisks([{ DeviceID: 'C:', Size: 1000, FreeSpace: 250 }, { DeviceID: 'D:' }])).toEqual([{ mount: 'C:', total: 1000, used: 750 }]);
    expect(toNet([{ BytesReceivedPersec: 10, BytesSentPersec: 1 }, { BytesReceivedPersec: 5, BytesSentPersec: 2 }])).toEqual({ rx: 15, tx: 3 });
    expect(toTempC([{ CurrentTemperature: 3132 }])).toBe(40);
    expect(toTempC([])).toBeNull();
    expect(sumTimes([{ idle: 1, total: 2 }, { idle: 3, total: 4 }])).toEqual({ idle: 4, total: 6 });
  });
});

describe('startSystemTelemetry', () => {
  it('emits the extended telemetry with cached network and disks', async () => {
    vi.useFakeTimers();
    const bus = createBus();
    const got: Telemetry[] = [];
    bus.on((e: WsEvent) => { if (e.type === 'telemetry') got.push(e.data); });
    const answers: Record<QueryName, unknown[]> = {
      net: [{ BytesReceivedPersec: 100, BytesSentPersec: 7 }],
      disks: [{ DeviceID: 'C:', Size: 100, FreeSpace: 40 }],
      thermal: [],
      procs: [],
      ports: [],
    };
    const ps: PsHost = { query: vi.fn(async (n: QueryName) => answers[n]), up: () => true, stop: () => {} };
    const samples: Telemetry[] = [];
    const stop = startSystemTelemetry({ bus, ps, onSample: (t) => samples.push(t) });
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ netRx: 100, netTx: 7, disks: [{ mount: 'C:', total: 100, used: 60 }], tempC: null });
    expect(got[0].cores.length).toBeGreaterThan(0);
    expect(got[0].uptime).toBeGreaterThan(0);
    expect(samples).toHaveLength(1);
    expect(vi.mocked(ps.query).mock.calls.filter(([n]) => n === 'thermal')).toHaveLength(1);
    vi.useRealTimers();
  });

  it('reports null while the PowerShell host fails', async () => {
    vi.useFakeTimers();
    const bus = createBus();
    const got: Telemetry[] = [];
    bus.on((e: WsEvent) => { if (e.type === 'telemetry') got.push(e.data); });
    const ps: PsHost = { query: async () => { throw new Error('ps_host_down'); }, up: () => false, stop: () => {} };
    const stop = startSystemTelemetry({ bus, ps });
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    expect(got[0]).toMatchObject({ netRx: null, netTx: null, disks: null, tempC: null });
    vi.useRealTimers();
  });
});
