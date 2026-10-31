// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ api: { history: vi.fn(async () => [{ ts: 1, cpu: 20, ramUsed: 5, ramTotal: 10, netRx: 0, netTx: 0 }]) } }));

import { emptyTelemetry } from '../../../shared/types.ts';
import { diskLevel, TelemetryApp } from '../../../web/src/apps/Telemetry.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { useProjects } from '../../../web/src/projects/store.ts';
import { toPoints } from '../../../web/src/telemetry/Chart.tsx';
import { useTelemetry } from '../../../web/src/telemetry/store.ts';

const GB = 1024 ** 3;
beforeEach(() => {
  vi.clearAllMocks();
  useProjects.getState().set({ roots: [], projects: [{ path: 'C:\\vp', name: 'varzeapro' } as never] });
  useTelemetry.setState({
    data: emptyTelemetry({ cpu: 23, ramUsed: 9.1 * GB, ramTotal: 16 * GB, cores: [10, 50], netRx: 1.2 * 1024 ** 2, netTx: 0.1 * 1024 ** 2, disks: [{ mount: 'C:', total: 100 * GB, used: 88 * GB }] }),
    procs: { available: true, sessions: { s: { projectPath: 'C:\\vp', cpu: 4, ram: 412 * 1024 ** 2, procs: [{ pid: 1, name: 'node.exe', cpu: 4, ram: 412 * 1024 ** 2, ports: [3000] }] } } },
  });
});
afterEach(cleanup);

describe('toPoints and diskLevel', () => {
  it('maps values to the canvas', () => {
    expect(toPoints([0, 50, 100], 100, 50)).toEqual([[0, 50], [50, 25], [100, 0]]);
    expect(toPoints([150], 100, 50)).toEqual([[0, 0]]);
    expect(toPoints([], 100, 50)).toEqual([]);
    expect([diskLevel(50), diskLevel(85), diskLevel(96)]).toEqual(['', 'warn', 'bad']);
  });
});

describe('TelemetryApp', () => {
  it('shows live cards, cores and project processes', async () => {
    render(<TelemetryApp winId="w" />);
    await act(async () => {});
    expect(screen.getByText('23%')).toBeTruthy();
    expect(screen.getByText('9.1 / 16.0 GB')).toBeTruthy();
    expect(screen.getByText('DISCO C:')).toBeTruthy();
    expect(screen.getByText('88%').closest('.k')!.className).toContain('warn');
    expect(screen.getByText('↓1.2')).toBeTruthy();
    expect(screen.getByLabelText('Uso por núcleo').children).toHaveLength(2);
    expect(screen.getByText('varzeapro')).toBeTruthy();
    expect(screen.getByRole('link', { name: ':3000' }).getAttribute('href')).toBe('http://localhost:3000');
    expect(screen.queryByText('TEMPERATURA')).toBeNull();
  });

  it('loads history per range', async () => {
    render(<TelemetryApp winId="w" />);
    await act(async () => {});
    expect(api.history).toHaveBeenCalledWith('1h');
    fireEvent.click(screen.getByRole('button', { name: '24 h' }));
    await act(async () => {});
    expect(api.history).toHaveBeenLastCalledWith('24h');
  });

  it('says when processes are unavailable', () => {
    useTelemetry.setState({ procs: { available: false, sessions: {} } });
    render(<TelemetryApp winId="w" />);
    expect(screen.getByText(/Processos indisponíveis/)).toBeTruthy();
  });
});
