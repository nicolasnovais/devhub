import { describe, expect, it, vi } from 'vitest';
import { emptyTelemetry, type PtySessionInfo } from '../../../../shared/types.ts';
import { createAlerts } from '../../../../server/telemetry/alerts.ts';

const GB = 1024 ** 3;
function setup() {
  let t = 0;
  const notify = vi.fn();
  const a = createAlerts({ notify, now: () => t, projectName: (p) => (p === 'C:\\vp' ? 'varzeapro' : 'x') });
  return { a, notify, at: (ms: number) => { t = ms; } };
}

describe('RAM alert', () => {
  it('fires after 30 s above 90% and then waits 15 min', () => {
    const { a, notify, at } = setup();
    const high = emptyTelemetry({ ramUsed: 93, ramTotal: 100 });
    at(0); a.onTelemetry(high);
    at(29_000); a.onTelemetry(high);
    expect(notify).not.toHaveBeenCalled();
    at(30_000); a.onTelemetry(high);
    expect(notify).toHaveBeenCalledWith('warn', 'Memória quase cheia', 'RAM em 93% há mais de 30 s.');
    at(60_000); a.onTelemetry(high);
    expect(notify).toHaveBeenCalledTimes(1);
    at(15 * 60_000 + 30_000); a.onTelemetry(high);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('restarts the 30 s window when RAM drops', () => {
    const { a, notify, at } = setup();
    at(0); a.onTelemetry(emptyTelemetry({ ramUsed: 95, ramTotal: 100 }));
    at(20_000); a.onTelemetry(emptyTelemetry({ ramUsed: 50, ramTotal: 100 }));
    at(40_000); a.onTelemetry(emptyTelemetry({ ramUsed: 95, ramTotal: 100 }));
    at(60_000); a.onTelemetry(emptyTelemetry({ ramUsed: 95, ramTotal: 100 }));
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('disk alert', () => {
  it('fires per drive at most every 6 h', () => {
    const { a, notify, at } = setup();
    const t = emptyTelemetry({ ramTotal: 100, disks: [{ mount: 'C:', total: 150 * GB, used: 137.7 * GB }, { mount: 'D:', total: 100, used: 10 }] });
    at(0); a.onTelemetry(t);
    at(1000); a.onTelemetry(t);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('warn', 'Disco quase cheio', 'C: com 8% livre (12.3 GB).');
    at(6 * 3_600_000); a.onTelemetry(t);
    expect(notify).toHaveBeenCalledTimes(2);
  });
});

describe('script exit alert', () => {
  const s = (p: Partial<PtySessionInfo>): PtySessionInfo => ({ id: '1', projectPath: 'C:\\vp', cwd: 'C:\\vp', shell: 'powershell', title: 'dev', script: 'dev', state: 'exited', exitCode: 1, hasChildren: false, clients: 0, createdAt: 0, ...p });
  it('fires for scripts that fail, not for success, Ctrl+C or plain shells', () => {
    const { a, notify } = setup();
    a.onSessionExit(s({}));
    a.onSessionExit(s({ exitCode: 0 }));
    a.onSessionExit(s({ exitCode: 3221225786 }));
    a.onSessionExit(s({ exitCode: -1073741510 }));
    a.onSessionExit(s({ script: null }));
    expect(notify.mock.calls).toEqual([['error', 'dev do varzeapro caiu', 'Código de saída 1.']]);
  });
});

describe('keep-awake alert', () => {
  it('forwards the message', () => {
    const { a, notify } = setup();
    a.onKeepAwakeError('parou');
    expect(notify).toHaveBeenCalledWith('error', 'Manter ligado falhou', 'parou');
  });
});
