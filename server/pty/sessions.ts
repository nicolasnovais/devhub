import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { PtySessionInfo } from '../../shared/types.ts';
import type { Bus } from '../bus.ts';
import { scriptLine, type ShellSpec } from './shells.ts';

export type PtyProcess = {
  pid: number;
  onData(fn: (d: string) => void): unknown;
  onExit(fn: (e: { exitCode: number }) => void): unknown;
  write(d: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
};
export type SpawnPty = (file: string, args: string[], o: { cwd: string; cols: number; rows: number; env: Record<string, string> }) => PtyProcess;
export type Sink = { data(d: string): void; exit(code: number): void };
export type CreateOpts = { cwd: string; shell: ShellSpec; projectPath: string | null; script: string | null };
export type Attachment = { replay: string; exited: number | null; detach(): void };

export const MAX_SESSIONS = 16;
export const BUFFER_CHARS = 512 * 1024;

export function createScrollback(max = BUFFER_CHARS) {
  const chunks: string[] = [];
  let size = 0;
  return {
    push(d: string) {
      chunks.push(d);
      size += d.length;
      while (chunks.length > 1 && size - chunks[0].length >= max) size -= chunks.shift()!.length;
      if (size > max) {
        chunks[0] = chunks[0].slice(size - max);
        size = max;
      }
    },
    text: () => chunks.join(''),
  };
}

export function shellEnv(env: Record<string, string | undefined> = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string' && k !== 'DEVHUB_TOKEN') out[k] = v;
  out.TERM = 'xterm-256color';
  out.COLORTERM = 'truecolor';
  return out;
}

export const taskkillTree = (pid: number): Promise<void> =>
  new Promise((resolve) => execFile('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true }, () => resolve()));

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(Number.isFinite(n) ? n : lo)));

export type PtyManager = {
  create(o: CreateOpts): PtySessionInfo | 'limit';
  list(): PtySessionInfo[];
  get(id: string): PtySessionInfo | undefined;
  pid(id: string): number | undefined;
  attach(id: string, sink: Sink): Attachment | null;
  write(id: string, d: string): void;
  resize(id: string, cols: number, rows: number): void;
  setChildren(id: string, has: boolean): void;
  kill(id: string): Promise<boolean>;
  shutdown(): Promise<void>;
};

type Session = { info: PtySessionInfo; proc: PtyProcess; scroll: ReturnType<typeof createScrollback>; sinks: Set<Sink> };

export function createPtyManager(d: {
  spawn: SpawnPty;
  bus: Bus;
  killTree?: (pid: number) => Promise<void>;
  onExit?: (s: PtySessionInfo) => void;
  max?: number;
  bufferChars?: number;
  now?: () => number;
}): PtyManager {
  const sessions = new Map<string, Session>();
  const killTree = d.killTree ?? taskkillTree;
  const max = d.max ?? MAX_SESSIONS;
  const now = d.now ?? Date.now;
  const list = () => [...sessions.values()].map((s) => ({ ...s.info }));
  const announce = () => d.bus.emit({ type: 'pty:list', data: list() });

  return {
    create(o) {
      if (sessions.size >= max) return 'limit';
      const id = randomUUID();
      const proc = d.spawn(o.shell.file, o.shell.args, { cwd: o.cwd, cols: 100, rows: 30, env: shellEnv() });
      const info: PtySessionInfo = {
        id, projectPath: o.projectPath, cwd: o.cwd, shell: o.shell.id, title: o.script ?? o.shell.label, script: o.script,
        state: 'running', exitCode: null, hasChildren: false, clients: 0, createdAt: now(),
      };
      const s: Session = { info, proc, scroll: createScrollback(d.bufferChars), sinks: new Set() };
      sessions.set(id, s);
      proc.onData((data) => {
        s.scroll.push(data);
        for (const sink of s.sinks) sink.data(data);
      });
      proc.onExit(({ exitCode }) => {
        if (sessions.get(id) !== s) return; // killed on purpose
        info.state = 'exited';
        info.exitCode = exitCode;
        info.hasChildren = false;
        for (const sink of s.sinks) sink.exit(exitCode);
        announce();
        d.onExit?.({ ...info });
      });
      if (o.script) proc.write(scriptLine(o.shell.id, o.script));
      announce();
      return { ...info };
    },
    list,
    get: (id) => {
      const s = sessions.get(id);
      return s ? { ...s.info } : undefined;
    },
    pid: (id) => sessions.get(id)?.proc.pid,
    attach(id, sink) {
      const s = sessions.get(id);
      if (!s) return null;
      s.sinks.add(sink);
      s.info.clients++;
      announce();
      return {
        replay: s.scroll.text(),
        exited: s.info.state === 'exited' ? s.info.exitCode : null,
        detach() {
          if (!s.sinks.delete(sink)) return;
          s.info.clients--;
          if (sessions.get(id) === s) announce();
        },
      };
    },
    write(id, data) {
      const s = sessions.get(id);
      if (s?.info.state === 'running') s.proc.write(data);
    },
    resize(id, cols, rows) {
      const s = sessions.get(id);
      if (s?.info.state === 'running') s.proc.resize(clamp(cols, 1, 500), clamp(rows, 1, 200));
    },
    setChildren(id, has) {
      const s = sessions.get(id);
      if (!s || s.info.state !== 'running' || s.info.hasChildren === has) return;
      s.info.hasChildren = has;
      announce();
    },
    async kill(id) {
      const s = sessions.get(id);
      if (!s) return false;
      sessions.delete(id);
      if (s.info.state === 'running') await killTree(s.proc.pid).catch(() => {});
      try {
        s.proc.kill();
      } catch {
        // already gone
      }
      announce();
      return true;
    },
    async shutdown() {
      await Promise.all([...sessions.keys()].map((id) => this.kill(id)));
    },
  };
}
