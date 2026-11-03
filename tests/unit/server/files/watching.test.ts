import { describe, expect, it } from 'vitest';
import { emptyWatching, filterChanged, parseWatching } from '../../../../server/files/watching.ts';

describe('watching', () => {
  it('parses a valid message into case-folded sets', () => {
    const w = parseWatching(JSON.stringify({ type: 'files:watching', dirs: ['C:\\Code\\App'], files: ['C:\\Code\\App\\a.ts'] }))!;
    expect([...w.dirs]).toEqual(['c:\\code\\app']);
    expect([...w.files]).toEqual(['c:\\code\\app\\a.ts']);
  });

  it('refuses malformed or oversized messages', () => {
    expect(parseWatching('nope')).toBeNull();
    expect(parseWatching(JSON.stringify({ type: 'other', dirs: [], files: [] }))).toBeNull();
    expect(parseWatching(JSON.stringify({ type: 'files:watching', dirs: [1], files: [] }))).toBeNull();
    expect(parseWatching(JSON.stringify({ type: 'files:watching', dirs: Array(301).fill('C:\\x'), files: [] }))).toBeNull();
  });

  it('keeps only paths in watched folders or watched files, and always passes full', () => {
    const w = parseWatching(JSON.stringify({ type: 'files:watching', dirs: ['C:\\R\\src'], files: ['C:\\R\\README.md'] }))!;
    expect(filterChanged({ root: 'C:\\R', paths: ['C:\\R\\src\\a.ts', 'C:\\R\\src\\deep\\b.ts', 'C:\\R\\readme.md', 'C:\\R\\x.ts'] }, w))
      .toEqual({ root: 'C:\\R', paths: ['C:\\R\\src\\a.ts', 'C:\\R\\readme.md'] });
    expect(filterChanged({ root: 'C:\\R', paths: ['C:\\R\\x.ts'] }, w)).toBeNull();
    expect(filterChanged({ root: 'C:\\R', paths: [], full: true }, emptyWatching())).toEqual({ root: 'C:\\R', paths: [], full: true });
  });
});
