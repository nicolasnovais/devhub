import { describe, expect, it } from 'vitest';
import { LOG_FORMAT, parseBranches, parseDiff, parseLog, parseStatusZ, patchFor } from '../../../../server/git/parse.ts';

const z = (...f: string[]) => f.join('\0') + '\0';

describe('parseStatusZ', () => {
  it('reads branch, upstream and every kind of entry', () => {
    const s = parseStatusZ(z(
      '# branch.oid abc', '# branch.head main', '# branch.upstream origin/main', '# branch.ab +2 -1',
      '1 M. N... 100644 100644 100644 a a src/staged file.ts',
      '1 .M N... 100644 100644 100644 a a b.ts',
      '1 MM N... 100644 100644 100644 a a both.ts',
      '2 R. N... 100644 100644 100644 a a R100 new.ts', 'old.ts',
      'u UU N... 100644 100644 100644 100644 a a a clash.ts',
      '? fresh.ts',
    ));
    expect(s).toMatchObject({ branch: 'main', upstream: 'origin/main', ahead: 2, behind: 1 });
    expect(s.staged).toEqual([
      { path: 'src/staged file.ts', oldPath: null, status: 'M' },
      { path: 'both.ts', oldPath: null, status: 'M' },
      { path: 'new.ts', oldPath: 'old.ts', status: 'R' },
    ]);
    expect(s.unstaged.map((f) => f.path)).toEqual(['b.ts', 'both.ts']);
    expect(s.conflicted).toEqual([{ path: 'clash.ts', oldPath: null, status: 'U' }]);
    expect(s.untracked).toEqual([{ path: 'fresh.ts', oldPath: null, status: '?' }]);
  });

  it('treats a detached head as no branch', () => {
    expect(parseStatusZ(z('# branch.head (detached)')).branch).toBeNull();
  });
});

const DIFF = 'diff --git a/a.txt b/a.txt\nindex 1..2 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@ fn\n-one\r\n+uno\r\n two\n@@ -9 +9 @@\n-x\n+y\n\\ No newline at end of file\n';

describe('parseDiff', () => {
  it('splits hunks and keeps carriage returns', () => {
    const d = parseDiff(DIFF);
    expect(d.hunks.map((h) => h.header)).toEqual(['@@ -1,2 +1,2 @@ fn', '@@ -9 +9 @@']);
    expect(patchFor(d, 0)).toBe('diff --git a/a.txt b/a.txt\nindex 1..2 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@ fn\n-one\r\n+uno\r\n two\n');
    expect(patchFor(d, 1).endsWith('\\ No newline at end of file\n')).toBe(true);
  });

  it('flags binary and rename diffs', () => {
    expect(parseDiff('diff --git a/x b/x\nBinary files a/x and b/x differ\n').binary).toBe(true);
    expect(parseDiff('diff --git a/x b/y\nsimilarity index 100%\nrename from x\nrename to y\n').rename).toBe(true);
  });

  it('rejects an index that does not exist', () => {
    expect(() => patchFor(parseDiff(DIFF), 5)).toThrow();
  });
});

describe('parseLog and parseBranches', () => {
  it('reads commits', () => {
    expect(LOG_FORMAT).toContain('%H');
    expect(parseLog('abc\x1fa\x1ffix: x\x1fAna\x1f100\x1e\ndef\x1fd\x1fsub\x1fBia\x1f200\x1e\n')).toEqual([
      { hash: 'abc', short: 'a', subject: 'fix: x', author: 'Ana', date: 100000 },
      { hash: 'def', short: 'd', subject: 'sub', author: 'Bia', date: 200000 },
    ]);
  });

  it('reads branches and skips remote HEAD', () => {
    const b = parseBranches('refs/heads/main\x1forigin/main\x1f10\x1f*\nrefs/remotes/origin/HEAD\x1f\x1f10\x1f \nrefs/remotes/origin/dev\x1f\x1f20\x1f \n');
    expect(b).toEqual([
      { name: 'main', remote: false, current: true, upstream: 'origin/main', date: 10000 },
      { name: 'origin/dev', remote: true, current: false, upstream: null, date: 20000 },
    ]);
  });
});
