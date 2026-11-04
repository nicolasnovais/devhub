import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { parseRgLine, runSearch, searchArgs, type SpawnFn } from '../../../../server/files/rg.ts';

const q = { query: 'hello', regex: false, caseSensitive: false, wholeWord: false };

describe('searchArgs', () => {
  it('builds a fixed-string, case-insensitive search with the query after -e and roots after --', () => {
    expect(searchArgs(q, ['C:\\A', 'C:\\B'])).toEqual([
      '--json', '--max-filesize', '5M', '--max-count', '200', '--hidden', '-F', '-i', '--glob', '!.git', '-e', 'hello', '--', 'C:\\A', 'C:\\B',
    ]);
  });

  it('adds regex, case, whole word and globs, and keeps a query that starts with -', () => {
    const a = searchArgs({ query: '--files', regex: true, caseSensitive: true, wholeWord: true, include: ['*.ts', 'src/**'], exclude: ['dist'] }, ['C:\\A']);
    expect(a).toEqual(['--json', '--max-filesize', '5M', '--max-count', '200', '--hidden', '-s', '-w', '--glob', '*.ts', '--glob', '**/src/**', '--glob', '!dist', '--glob', '!.git', '-e', '--files', '--', 'C:\\A']);
  });
});

describe('searchArgs globs', () => {
  it('anchors globs with a slash to any folder, since rg runs with absolute roots', () => {
    const a = searchArgs({ ...q, query: 'x', include: ['/src/*.ts', '**/lib/**'], exclude: ['web/dist/**'] }, ['C:\\A']);
    expect(a.filter((_, i) => a[i - 1] === '--glob')).toEqual(['**/src/*.ts', '**/lib/**', '!**/web/dist/**', '!.git']);
  });
});

describe('parseRgLine', () => {
  it('stays linear on a long line with many matches', () => {
    const text = 'é'.repeat(10) + 'e'.repeat(200_000);
    const submatches = Array.from({ length: 50_000 }, (_, i) => ({ match: { text: 'e' }, start: 20 + i * 4, end: 21 + i * 4 }));
    const line = JSON.stringify({ type: 'match', data: { path: { text: 'C:\\a.js' }, lines: { text }, line_number: 1, submatches } });
    const t0 = performance.now();
    const m = parseRgLine(line)!;
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(m.col).toBe(11);
    expect(m.ranges.slice(0, 2)).toEqual([[10, 11], [14, 15]]);
  });

  it('converts byte offsets to text offsets and strips the line break', () => {
    const line = JSON.stringify({ type: 'match', data: { path: { text: 'C:\\A\\a.txt' }, lines: { text: 'olá hello world\r\n' }, line_number: 3, submatches: [{ match: { text: 'hello' }, start: 5, end: 10 }] } });
    expect(parseRgLine(line)).toEqual({ type: 'match', path: 'C:\\A\\a.txt', line: 3, col: 5, text: 'olá hello world', ranges: [[4, 9]] });
  });

  it('ignores other message types and decodes base64 bytes', () => {
    expect(parseRgLine(JSON.stringify({ type: 'begin', data: {} }))).toBeNull();
    expect(parseRgLine('not json')).toBeNull();
    const b64 = Buffer.from('x hit').toString('base64');
    const m = parseRgLine(JSON.stringify({ type: 'match', data: { path: { bytes: Buffer.from('C:\\b.txt').toString('base64') }, lines: { bytes: b64 }, line_number: 1, submatches: [{ start: 2, end: 5 }] } }));
    expect(m).toMatchObject({ path: 'C:\\b.txt', text: 'x hit', ranges: [[2, 5]] });
  });

  it('cuts long lines to 300 characters around the first match', () => {
    const text = `${'a'.repeat(1000)}NEEDLE${'b'.repeat(1000)}`;
    const m = parseRgLine(JSON.stringify({ type: 'match', data: { path: { text: 'C:\\x' }, lines: { text }, line_number: 1, submatches: [{ start: 1000, end: 1006 }] } }))!;
    expect(m.text.length).toBe(300);
    expect(m.text.slice(m.ranges[0][0], m.ranges[0][1])).toBe('NEEDLE');
    expect(m.col).toBe(1001);
  });
});

function fakeSpawn(lines: string[], code: number, stderr = ''): { spawn: SpawnFn; killed: () => boolean } {
  let killed = false;
  const spawn: SpawnFn = () => {
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill(): void };
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {
      killed = true;
      child.stdout.end();
      setImmediate(() => child.emit('close', null));
    };
    setImmediate(() => {
      for (const l of lines) {
        if (killed) return;
        child.stdout.write(`${l}\n`);
      }
      if (killed) return;
      child.stderr.end(stderr);
      child.stdout.end();
      setImmediate(() => child.emit('close', code));
    });
    return child as never;
  };
  return { spawn, killed: () => killed };
}

const match = (path: string, n: number) => JSON.stringify({ type: 'match', data: { path: { text: path }, lines: { text: `hello ${n}\n` }, line_number: n, submatches: [{ start: 0, end: 5 }] } });

describe('runSearch', () => {
  it('streams matches and counts files', async () => {
    const { spawn } = fakeSpawn([match('C:\\a', 1), match('C:\\a', 2), match('C:\\b', 1)], 0);
    const onMatch = vi.fn();
    const r = await runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch, spawn });
    expect(onMatch).toHaveBeenCalledTimes(3);
    expect(r).toMatchObject({ matches: 3, files: 2, truncated: false });
  });

  it('stops at maxMatches and marks the result truncated', async () => {
    const { spawn, killed } = fakeSpawn([match('C:\\a', 1), match('C:\\a', 2), match('C:\\a', 3)], 0);
    const r = await runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch: () => {}, spawn, maxMatches: 2 });
    expect(r).toMatchObject({ matches: 2, truncated: true });
    expect(killed()).toBe(true);
  });

  it('treats exit 1 as no matches and rejects exit 2 without matches with the rg message', async () => {
    expect((await runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch: () => {}, spawn: fakeSpawn([], 1).spawn })).matches).toBe(0);
    await expect(runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch: () => {}, spawn: fakeSpawn([], 2, 'rg: regex parse error:\n    (\n    ^\nerror: unclosed group').spawn }))
      .rejects.toThrow(/regex parse error/);
  });

  it('kills rg when the signal aborts', async () => {
    const { spawn, killed } = fakeSpawn([match('C:\\a', 1)], 0);
    const ac = new AbortController();
    ac.abort();
    const r = await runSearch({ rg: 'rg', query: q, roots: ['C:\\'], onMatch: () => {}, spawn, signal: ac.signal });
    expect(r.truncated).toBe(true);
    expect(killed()).toBe(true);
  });
});
