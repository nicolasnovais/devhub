import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPsHost, parseReply, queryLine, type ChildLike } from '../../../../server/telemetry/ps-host.ts';

type Fake = ChildLike & { stdout: PassThrough; written: string[]; reply(line: string): void; die(): void };
function fakeChild(): Fake {
  const ee = new EventEmitter();
  const stdout = new PassThrough();
  const written: string[] = [];
  const stdin = new Writable({ write(c, _e, cb) { written.push(String(c)); cb(); } });
  const kill = vi.fn(() => { ee.emit('exit'); });
  return Object.assign(ee, { stdin, stdout, written, kill, reply: (l: string) => stdout.write(`${l}\n`), die: () => ee.emit('exit') }) as unknown as Fake;
}
const tick = () => new Promise((r) => setImmediate(r));
afterEach(() => vi.useRealTimers());

describe('parseReply and queryLine', () => {
  it('parses data, errors and ignores noise', () => {
    expect(parseReply('@@DH 3 [{"a":1}]')).toEqual({ id: 3, ok: true, data: [{ a: 1 }] });
    expect(parseReply('@@DH 4 {"a":1}\r')).toEqual({ id: 4, ok: true, data: [{ a: 1 }] });
    expect(parseReply('@@DH 5 !Sem suporte')).toEqual({ id: 5, ok: false, error: 'Sem suporte' });
    expect(parseReply('@@DH 6 [oops')).toEqual({ id: 6, ok: false, error: 'bad_json' });
    expect(parseReply('PS C:\\>')).toBeNull();
  });
  it('builds a single-line query that always returns an array', () => {
    const l = queryLine(7, 'disks');
    expect(l).not.toContain('\n');
    expect(l).toContain("'@@DH 7 '");
    expect(l).toContain('ConvertTo-Json -InputObject $r -Compress');
  });
});

describe('createPsHost', () => {
  it('sends the prelude, then resolves queries by id', async () => {
    const c = fakeChild();
    const host = createPsHost({ spawn: () => c });
    expect(c.written[0]).toContain("$ErrorActionPreference='Stop'");
    const a = host.query('disks');
    const b = host.query('thermal');
    c.reply('@@DH 2 !Sem suporte');
    c.reply('@@DH 1 [{"DeviceID":"C:"}]');
    await expect(a).resolves.toEqual([{ DeviceID: 'C:' }]);
    await expect(b).rejects.toThrow('Sem suporte');
    host.stop();
  });

  it('times out, and recycles the process after three timeouts in a row', async () => {
    vi.useFakeTimers();
    const children: Fake[] = [];
    const host = createPsHost({ spawn: () => { const c = fakeChild(); children.push(c); return c; }, timeoutMs: 100 });
    const qs = [host.query('procs'), host.query('procs'), host.query('procs')];
    for (const q of qs) q.catch(() => {});
    await vi.advanceTimersByTimeAsync(101);
    await expect(qs[0]).rejects.toThrow('ps_timeout');
    expect(children[0].kill).toHaveBeenCalled();
    expect(host.up()).toBe(false);
    await expect(host.query('net')).rejects.toThrow('ps_host_down');
    await vi.advanceTimersByTimeAsync(1000);
    expect(children).toHaveLength(2);
    expect(host.up()).toBe(true);
    host.stop();
  });

  it('restarts with growing waits after the process dies', async () => {
    vi.useFakeTimers();
    const children: Fake[] = [];
    const host = createPsHost({ spawn: () => { const c = fakeChild(); children.push(c); return c; } });
    const q = host.query('net');
    children[0].die();
    await expect(q).rejects.toThrow('ps_host_exited');
    await vi.advanceTimersByTimeAsync(1000);
    expect(children).toHaveLength(2);
    children[1].die();
    await vi.advanceTimersByTimeAsync(1999);
    expect(children).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(children).toHaveLength(3);
    host.stop();
    children[2].die();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(children).toHaveLength(3);
  });

  it('treats a child error as a death and restarts after 1 s', async () => {
    vi.useFakeTimers();
    const children: Fake[] = [];
    const host = createPsHost({ spawn: () => { const c = fakeChild(); children.push(c); return c; } });
    const q = host.query('net');
    (children[0] as unknown as EventEmitter).emit('error', new Error('boom'));
    await expect(q).rejects.toThrow('ps_host_exited');
    expect(host.up()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(children).toHaveLength(2);
    expect(host.up()).toBe(true);
    host.stop();
  });

  it('survives a spawn that throws and retries after 1 s', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const host = createPsHost({
      spawn: () => {
        if (++calls === 1) throw new Error('ENOENT');
        return fakeChild();
      },
    });
    expect(host.up()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(2);
    expect(host.up()).toBe(true);
    host.stop();
  });

  it('splits replies that arrive in pieces', async () => {
    const c = fakeChild();
    const host = createPsHost({ spawn: () => c });
    const q = host.query('ports');
    c.stdout.write('@@DH 1 [{"LocalPort"');
    await tick();
    c.stdout.write(':3000}]\r\n');
    await expect(q).resolves.toEqual([{ LocalPort: 3000 }]);
    host.stop();
  });
});
