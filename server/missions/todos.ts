import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { relative } from 'node:path';
import type { TodoItem, TodoList } from '../../shared/types.ts';
import { runSearch } from '../files/rg.ts';

const LIMIT = 500;
const posix = (p: string) => p.replaceAll('\\', '/');

export const todoHash = (file: string, text: string): string => createHash('sha256').update(`${posix(file)}\0${text.trim()}`).digest('hex');

export function titleFromTodo(text: string, file: string): string {
  const after = /\b(?:TODO|FIXME)\b(?:\([^)]*\))?(.*)$/.exec(text)?.[1] ?? '';
  const title = after.replace(/\*\/|-->/g, '').replace(/^[\s:\-–—]+/, '').trim().slice(0, 200);
  return title || `TODO em ${posix(file)}`.slice(0, 200);
}

const RAW_CEILING = 20_000;
const PER_FILE = 100_000;

/**
 * Scans `root`, or only `file` (absolute) when given. Repeated lines of one file share a hash and appear once.
 * Hashes in `skip` are omitted and do not count toward `limit`; the scan stops once more than `limit` visible TODOs exist.
 */
export async function scanTodos(rg: string, root: string, skip: Set<string>, file?: string, limit = LIMIT): Promise<TodoList> {
  const seen = new Map<string, TodoItem>();
  // rg echoes the roots it is given, so scan the real path: junctions and short names would otherwise change `rel` and the hash.
  const base = await realpath(root).catch(() => root);
  const abort = new AbortController();
  let visible = 0;
  let over = false;
  const r = await runSearch({
    rg,
    query: { query: '\\b(TODO|FIXME)\\b', regex: true, caseSensitive: true, wholeWord: false },
    roots: [file ?? base],
    maxMatches: RAW_CEILING,
    maxPerFile: PER_FILE,
    signal: abort.signal,
    onMatch: (m) => {
      const rel = posix(relative(base, m.path));
      const hash = todoHash(rel, m.text);
      if (seen.has(hash)) return;
      seen.set(hash, { hash, file: rel, line: m.line, col: m.col, text: m.text.trim() });
      if (!skip.has(hash) && ++visible > limit) {
        over = true;
        abort.abort();
      }
    },
  });
  const todos = [...seen.values()].filter((x) => !skip.has(x.hash)).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line).slice(0, limit);
  return { todos, truncated: over || r.truncated };
}
