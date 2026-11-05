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

/** Scans `root`, or only `file` when given. `file` is absolute. Repeated lines of one file share a hash and appear once. */
export async function scanTodos(rg: string, root: string, file?: string): Promise<TodoList> {
  const seen = new Map<string, TodoItem>();
  // Matches come back as real paths; the project path may differ in case or short names.
  const base = await realpath(root).catch(() => root);
  const r = await runSearch({
    rg,
    query: { query: '\\b(TODO|FIXME)\\b', regex: true, caseSensitive: true, wholeWord: false },
    roots: [file ?? root],
    maxMatches: LIMIT,
    onMatch: (m) => {
      const rel = posix(relative(base, m.path));
      const hash = todoHash(rel, m.text);
      if (!seen.has(hash)) seen.set(hash, { hash, file: rel, line: m.line, col: m.col, text: m.text.trim() });
    },
  });
  const todos = [...seen.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { todos, truncated: r.truncated };
}
