import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import type { SearchMatch, SearchQuery } from '../../shared/types.ts';

export const MAX_LINE = 300;
const MAX_MATCHES = 2000;
const TIMEOUT_MS = 15_000;

export async function rgBinary(): Promise<{ path: string | null; error: string | null }> {
  try {
    const { rgPath } = await import('@vscode/ripgrep');
    return existsSync(rgPath) ? { path: rgPath, error: null } : { path: null, error: 'Binário do ripgrep não encontrado. Rode "npm rebuild @vscode/ripgrep".' };
  } catch (err) {
    return { path: null, error: `ripgrep indisponível: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// rg gets absolute roots and no cwd, so a glob with a slash would otherwise anchor to the server's folder.
const anyDepth = (g: string) => (!g.includes('/') || g.startsWith('**/') ? g : `**/${g.replace(/^\/+/, '')}`);

export function searchArgs(q: SearchQuery, roots: string[], maxPerFile = 200): string[] {
  const a = ['--json', '--max-filesize', '5M', '--max-count', String(maxPerFile), '--hidden'];
  if (!q.regex) a.push('-F');
  a.push(q.caseSensitive ? '-s' : '-i');
  if (q.wholeWord) a.push('-w');
  for (const g of q.include ?? []) a.push('--glob', anyDepth(g));
  for (const g of q.exclude ?? []) a.push('--glob', `!${anyDepth(g)}`);
  // Last, because a later glob wins: an include of "*" must not bring .git back.
  a.push('--glob', '!.git', '-e', q.query, '--', ...roots);
  return a;
}

type RgText = { text?: string; bytes?: string } | undefined;
const textOf = (t: RgText): string => t?.text ?? (t?.bytes ? Buffer.from(t.bytes, 'base64').toString('utf8') : '');

export function parseRgLine(line: string): SearchMatch | null {
  let msg: { type?: string; data?: { path?: RgText; lines?: RgText; line_number?: number; submatches?: { start: number; end: number }[] } };
  try {
    msg = JSON.parse(line);
  } catch {
    return null;
  }
  if (msg?.type !== 'match' || !msg.data) return null;
  const d = msg.data;
  const raw = textOf(d.lines).replace(/\r?\n$/, '');
  const bytes = Buffer.from(raw, 'utf8');
  // Submatches arrive in order, so each byte is decoded once. A minified line can hold 100k matches.
  let bytePos = 0;
  let charPos = 0;
  const toChar = (b: number) => {
    const end = Math.min(b, bytes.length);
    if (end > bytePos) {
      charPos += bytes.subarray(bytePos, end).toString('utf8').length;
      bytePos = end;
    }
    return charPos;
  };
  let ranges = (d.submatches ?? []).map((s): [number, number] => [toChar(s.start), toChar(s.end)]);
  const col = (ranges[0]?.[0] ?? 0) + 1;
  let text = raw;
  if (raw.length > MAX_LINE) {
    const first = ranges[0] ?? [0, 0];
    const start = first[1] > MAX_LINE ? Math.max(0, Math.min(first[0] - 40, raw.length - MAX_LINE)) : 0;
    text = raw.slice(start, start + MAX_LINE);
    ranges = ranges
      .map(([s, e]): [number, number] => [Math.max(0, s - start), Math.min(MAX_LINE, e - start)])
      .filter(([s, e]) => e > s);
  }
  return { type: 'match', path: resolve(textOf(d.path)), line: d.line_number ?? 0, col, text, ranges };
}

export type RgChild = {
  stdout: Readable;
  stderr: Readable;
  kill(): void;
  on(ev: 'close', fn: (code: number | null) => void): unknown;
  on(ev: 'error', fn: (err: Error) => void): unknown;
};
export type SpawnFn = (cmd: string, args: string[], o: { cwd?: string }) => RgChild;

const defaultSpawn: SpawnFn = (cmd, args, o) => nodeSpawn(cmd, args, { cwd: o.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }) as unknown as RgChild;

export function listFiles(rg: string, root: string, spawn: SpawnFn = defaultSpawn): Promise<string[]> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(rg, ['--files', '--hidden', '--glob', '!.git', '--path-separator', '/', '--no-messages'], { cwd: root });
    const files: string[] = [];
    createInterface({ input: child.stdout }).on('line', (l) => {
      if (l) files.push(l);
    });
    child.stderr.resume();
    child.on('error', reject);
    // Exit 1 means "nothing found" and 2 means "some folders could not be read"; both still return what was listed.
    child.on('close', () => resolvePromise(files));
  });
}

export function runSearch(o: {
  rg: string;
  query: SearchQuery;
  roots: string[];
  onMatch: (m: SearchMatch) => void;
  signal?: AbortSignal;
  maxMatches?: number;
  maxPerFile?: number;
  timeoutMs?: number;
  spawn?: SpawnFn;
}): Promise<{ matches: number; files: number; ms: number; truncated: boolean }> {
  const started = Date.now();
  const max = o.maxMatches ?? MAX_MATCHES;
  return new Promise((resolvePromise, reject) => {
    const child = (o.spawn ?? defaultSpawn)(o.rg, searchArgs(o.query, o.roots, o.maxPerFile), {});
    const files = new Set<string>();
    let matches = 0;
    let truncated = false;
    let stopped = false;
    let stderr = '';
    const stop = () => {
      if (stopped) return;
      stopped = true;
      truncated = true;
      child.kill();
    };
    const timer = setTimeout(stop, o.timeoutMs ?? TIMEOUT_MS);
    const onAbort = () => stop();
    if (o.signal?.aborted) stop();
    else o.signal?.addEventListener('abort', onAbort, { once: true });
    createInterface({ input: child.stdout }).on('line', (l) => {
      if (stopped) return;
      const m = parseRgLine(l);
      if (!m) return;
      matches++;
      files.add(m.path.toLowerCase());
      o.onMatch(m);
      if (matches >= max) stop();
    });
    child.stderr.on('data', (d: Buffer | string) => {
      if (stderr.length < 4000) stderr += String(d);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      if (!stopped && code === 2 && matches === 0 && stderr.trim()) {
        reject(new Error(stderr.replace(/^rg: /, '').replace(/\s+/g, ' ').trim().slice(0, 300)));
        return;
      }
      resolvePromise({ matches, files: files.size, ms: Date.now() - started, truncated });
    });
  });
}
