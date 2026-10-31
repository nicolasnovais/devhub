import { basename } from 'node:path';
import type { NotificationKind, PtySessionInfo, Telemetry } from '../../shared/types.ts';

export type Notifier = (kind: NotificationKind, title: string, body: string) => void;

/** STATUS_CONTROL_C_EXIT, unsigned and signed: the user pressed Ctrl+C. */
export const INTERRUPTED = new Set([3221225786, -1073741510]);

const RAM_SUSTAIN = 30_000;
const RAM_COOLDOWN = 15 * 60_000;
const DISK_COOLDOWN = 6 * 3_600_000;
const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);

export function createAlerts(d: { notify: Notifier; now?: () => number; projectName?: (path: string) => string }) {
  const now = d.now ?? Date.now;
  let ramHighSince: number | null = null;
  let lastRam = -Infinity;
  const lastDisk = new Map<string, number>();

  return {
    onTelemetry(t: Telemetry): void {
      const n = now();
      const pct = (t.ramUsed / t.ramTotal) * 100;
      if (pct > 90) {
        ramHighSince ??= n;
        if (n - ramHighSince >= RAM_SUSTAIN && n - lastRam >= RAM_COOLDOWN) {
          lastRam = n;
          d.notify('warn', 'Memória quase cheia', `RAM em ${Math.round(pct)}% há mais de 30 s.`);
        }
      } else {
        ramHighSince = null;
      }
      for (const disk of t.disks ?? []) {
        const free = 1 - disk.used / disk.total;
        if (free >= 0.1 || n - (lastDisk.get(disk.mount) ?? -Infinity) < DISK_COOLDOWN) continue;
        lastDisk.set(disk.mount, n);
        d.notify('warn', 'Disco quase cheio', `${disk.mount} com ${Math.round(free * 100)}% livre (${gb(disk.total - disk.used)} GB).`);
      }
    },
    onSessionExit(s: PtySessionInfo): void {
      if (!s.script || s.exitCode === null || s.exitCode === 0 || INTERRUPTED.has(s.exitCode)) return;
      const name = s.projectPath ? (d.projectName?.(s.projectPath) ?? basename(s.projectPath)) : 'terminal';
      d.notify('error', `${s.script} do ${name} caiu`, `Código de saída ${s.exitCode}.`);
    },
    onKeepAwakeError(msg: string): void {
      d.notify('error', 'Manter ligado falhou', msg);
    },
  };
}
