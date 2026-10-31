import { describe, expect, it, vi } from 'vitest';
import type { PtySessionInfo, WsEvent } from '../../../../shared/types.ts';
import { createBus } from '../../../../server/bus.ts';
import { createPtyManager, createScrollback, shellEnv, type PtyProcess, type SpawnPty } from '../../../../server/pty/sessions.ts';
import type { ShellSpec } from '../../../../server/pty/shells.ts';

const PS: ShellSpec = { id: 'powershell', label: 'Windows PowerShell', file: 'powershell.exe', args: ['-NoLogo'] };

type Fake = PtyProcess & { emit(d: string): void; exit(code: number): void; written: string[]; size: [number, number] };
function fakeSpawn() {
  const procs: Fake[] = [];
  const spawn: SpawnPty = vi.fn((_file, _args, o) => {
    let onData: (d: string) => void = () => {};
    let onExit: (e: { exitCode: number }) => void = () => {};
    const p: Fake = {
      pid: 1000 + procs.length,
      written: [],
      size: [o.cols, o.rows],
      onData: (fn) => { onData = fn; },
      onExit: (fn) => { onExit = fn; },
      write: (d) => { p.written.push(d); },
      resize: (c, r) => { p.size = [c, r]; },
      kill: vi.fn(),
      emit: (d) => onData(d),
      exit: (code) => onExit({ exitCode: code }),
    };
    procs.push(p);
    return p;
  });
  return { spawn, procs };
}

function setup(o: { max?: number; bufferChars?: number; onExit?: (s: PtySessionInfo) => void } = {}) {
  const bus = createBus();
  const lists: PtySessionInfo[][] = [];
  bus.on((e: WsEvent) => { if (e.type === 'pty:list') lists.push(e.data); });
  const { spawn, procs } = fakeSpawn();
  const killTree = vi.fn(async () => {});
  const m = createPtyManager({ spawn, bus, killTree, now: () => 42, ...o });
  return { m, procs, lists, killTree, spawn };
}

describe('createScrollback', () => {
  it('keeps the newest characters only', () => {
    const s = createScrollback(10);
    s.push('abcdef');
    s.push('ghijkl');
    expect(s.text()).toBe('cdefghijkl');
    s.push('0123456789XYZ');
    expect(s.text()).toBe('3456789XYZ');
  });
});

describe('shellEnv', () => {
  it('drops the DEVHUB token and sets the terminal type', () => {
    const env = shellEnv({ PATH: 'x', DEVHUB_TOKEN: 'secret', EMPTY: undefined });
    expect(env).toEqual({ PATH: 'x', TERM: 'xterm-256color', COLORTERM: 'truecolor' });
  });
});

describe('createPtyManager', () => {
  it('creates a session, announces it and types the script line', () => {
    const { m, procs, lists, spawn } = setup();
    const s = m.create({ cwd: 'C:\\P', shell: PS, projectPath: 'C:\\P', script: 'dev' });
    expect(s).toMatchObject({ cwd: 'C:\\P', shell: 'powershell', title: 'dev', script: 'dev', state: 'running', exitCode: null, hasChildren: false, clients: 0, createdAt: 42 });
    expect(vi.mocked(spawn).mock.calls[0][2]).toMatchObject({ cwd: 'C:\\P', cols: 100, rows: 30 });
    expect(vi.mocked(spawn).mock.calls[0][2].env.DEVHUB_TOKEN).toBeUndefined();
    expect(procs[0].written).toEqual(['npm run dev; exit $LASTEXITCODE\r']);
    expect(lists.at(-1)!.map((x) => x.id)).toEqual([s !== 'limit' && s.id]);
    const plain = m.create({ cwd: 'C:\\P', shell: PS, projectPath: null, script: null });
    expect(plain !== 'limit' && plain.title).toBe('Windows PowerShell');
  });

  it('enforces the session limit', () => {
    const { m } = setup({ max: 2 });
    m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null });
    m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null });
    expect(m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null })).toBe('limit');
  });

  it('replays the scrollback to new clients and streams to all of them', () => {
    const { m, procs, lists } = setup();
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null }) as PtySessionInfo;
    procs[0].emit('hello ');
    const a = { data: vi.fn(), exit: vi.fn() };
    const b = { data: vi.fn(), exit: vi.fn() };
    const att = m.attach(s.id, a)!;
    expect(att.replay).toBe('hello ');
    expect(att.exited).toBeNull();
    m.attach(s.id, b);
    expect(lists.at(-1)![0].clients).toBe(2);
    procs[0].emit('world');
    expect(a.data).toHaveBeenCalledWith('world');
    expect(b.data).toHaveBeenCalledWith('world');
    att.detach();
    att.detach();
    expect(m.get(s.id)!.clients).toBe(1);
    expect(m.attach('nope', a)).toBeNull();
  });

  it('writes and clamps resizes while running', () => {
    const { m, procs } = setup();
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null }) as PtySessionInfo;
    m.write(s.id, 'ls\r');
    m.resize(s.id, 9999, 0);
    expect(procs[0].written).toEqual(['ls\r']);
    expect(procs[0].size).toEqual([500, 1]);
  });

  it('marks exited sessions, tells clients and calls onExit', () => {
    const onExit = vi.fn();
    const { m, procs } = setup({ onExit });
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: 'C:\\P', script: 'build' }) as PtySessionInfo;
    const sink = { data: vi.fn(), exit: vi.fn() };
    m.attach(s.id, sink);
    m.setChildren(s.id, true);
    procs[0].exit(1);
    expect(sink.exit).toHaveBeenCalledWith(1);
    expect(m.get(s.id)).toMatchObject({ state: 'exited', exitCode: 1, hasChildren: false });
    expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ id: s.id, exitCode: 1, script: 'build' }));
    m.write(s.id, 'x');
    expect(procs[0].written).toEqual(['npm run build; exit $LASTEXITCODE\r']);
    expect(m.attach(s.id, sink)!.exited).toBe(1);
  });

  it('announces child-process changes only when they change', () => {
    const { m, lists } = setup();
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null }) as PtySessionInfo;
    const before = lists.length;
    m.setChildren(s.id, true);
    m.setChildren(s.id, true);
    expect(lists.length).toBe(before + 1);
    expect(m.pid(s.id)).toBe(1000);
  });

  it('kills the process tree, forgets the session and skips onExit', async () => {
    const onExit = vi.fn();
    const { m, procs, killTree } = setup({ onExit });
    const s = m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null }) as PtySessionInfo;
    expect(await m.kill(s.id)).toBe(true);
    expect(killTree).toHaveBeenCalledWith(1000);
    expect(procs[0].kill).toHaveBeenCalled();
    procs[0].exit(1);
    expect(onExit).not.toHaveBeenCalled();
    expect(m.list()).toEqual([]);
    expect(await m.kill(s.id)).toBe(false);
  });

  it('shuts everything down', async () => {
    const { m, killTree } = setup();
    m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null });
    m.create({ cwd: 'C:\\', shell: PS, projectPath: null, script: null });
    await m.shutdown();
    expect(killTree).toHaveBeenCalledTimes(2);
    expect(m.list()).toEqual([]);
  });
});
