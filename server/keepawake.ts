import { spawn } from 'node:child_process';
import type { KeepAwakeMode, KeepAwakeState } from '../shared/types.ts';
import type { Bus } from './bus.ts';

export type Holder = { kill(): void; onExit(fn: () => void): void };

const FAILED = 'O processo que mantém o PC ligado parou de funcionar.';

/** ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED, held until this process ends.
 * The loop exits when the DEVHUB server is gone, because Windows does not end orphaned children. */
export const holdScript = (ppid: number): string =>
  `Add-Type -Name K -Namespace W -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; ` +
  `[void][W.K]::SetThreadExecutionState([uint32]'0x80000003'); ` +
  `while ($true) { Start-Sleep -Seconds 5; if (-not (Get-Process -Id ${Math.trunc(ppid)} -ErrorAction SilentlyContinue)) { exit } }`;

export function spawnHolder(ppid = process.pid): Holder {
  const encoded = Buffer.from(holdScript(ppid), 'utf16le').toString('base64');
  const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], { windowsHide: true, stdio: 'ignore' });
  let done = false;
  return {
    kill() {
      try {
        child.kill();
      } catch {
        // already gone
      }
    },
    onExit(fn) {
      const once = () => {
        if (done) return;
        done = true;
        fn();
      };
      child.once('exit', once);
      child.once('error', once);
    },
  };
}

export type KeepAwake = { setMode(m: KeepAwakeMode): void; setProcs(n: number): void; state(): KeepAwakeState; stop(): void };

export function createKeepAwake(d: {
  bus: Bus;
  mode: KeepAwakeMode;
  spawn?: () => Holder;
  onError?: (msg: string) => void;
  graceMs?: number;
  stableMs?: number;
  now?: () => number;
}): KeepAwake {
  const spawnIt = d.spawn ?? (() => spawnHolder());
  const graceMs = d.graceMs ?? 120_000;
  const stableMs = d.stableMs ?? 60_000;
  const now = d.now ?? Date.now;
  let mode = d.mode;
  let procs = 0;
  let graceUntil = 0;
  let holder: Holder | null = null;
  let startedAt = 0;
  let retried = false;
  let error: string | null = null;
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let last = '';

  const wanted = () => mode === 'on' || (mode === 'auto' && (procs > 0 || now() < graceUntil));
  const reason = (): KeepAwakeState['reason'] => (!holder ? null : mode === 'on' ? 'manual' : procs > 0 ? 'procs' : 'grace');
  const snapshot = (): KeepAwakeState => ({ mode, active: holder !== null, reason: reason(), procs, error });
  const publish = () => {
    const s = snapshot();
    const json = JSON.stringify(s);
    if (json === last) return;
    last = json;
    d.bus.emit({ type: 'keepawake', data: s });
  };

  const launch = () => {
    const h = spawnIt();
    holder = h;
    startedAt = now();
    h.onExit(() => {
      if (holder !== h) return; // killed on purpose
      holder = null;
      const lived = now() - startedAt;
      if (!retried || lived > stableMs) {
        retried = true;
        if (wanted() && !stopped) launch();
      } else {
        error = FAILED;
        d.onError?.(FAILED);
      }
      publish();
    });
  };

  const evaluate = () => {
    if (stopped) return;
    if (wanted()) {
      if (!holder && !error) launch();
    } else {
      if (holder) {
        const h = holder;
        holder = null;
        h.kill();
      }
      error = null;
      retried = false;
    }
    publish();
  };

  evaluate();
  return {
    setMode(m) {
      mode = m;
      error = null;
      retried = false;
      evaluate();
    },
    setProcs(n) {
      if (mode === 'auto' && procs > 0 && n === 0) {
        graceUntil = now() + graceMs;
        if (graceTimer) clearTimeout(graceTimer);
        graceTimer = setTimeout(evaluate, graceMs + 10);
      }
      procs = n;
      evaluate();
    },
    state: snapshot,
    stop() {
      stopped = true;
      if (graceTimer) clearTimeout(graceTimer);
      if (holder) {
        const h = holder;
        holder = null;
        h.kill();
      }
    },
  };
}
