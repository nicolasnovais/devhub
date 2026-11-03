import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decorate, findRepo } from '../../../../server/files/decorate.ts';
import type { FileEntry } from '../../../../shared/types.ts';

const repo = 'C:\\Code\\app';
const e = (name: string, dir = false): FileEntry => ({ name, path: join(repo, 'src', name), dir, size: 0, mtime: 0, hidden: false, ignored: false, git: null, dirty: false });

describe('findRepo', () => {
  it('walks up to the nearest folder with .git without leaving the root', () => {
    const has = new Set([join(repo, '.git').toLowerCase()]);
    const exists = (p: string) => has.has(p.toLowerCase());
    expect(findRepo(join(repo, 'src', 'lib'), 'C:\\Code', exists)).toBe(repo);
    expect(findRepo('C:\\Code\\other', 'C:\\Code', exists)).toBeNull();
  });
});

describe('decorate', () => {
  it('sets file marks, folder dirty flags and ignored items (also below an ignored folder)', () => {
    const marks = new Map<string, 'M' | 'U' | 'A' | 'D' | '!'>([
      ['src/a.ts', 'M'], ['src/lib/deep.ts', 'A'], ['src/new', 'U'], ['src/dist', '!'], ['src/gen/x.ts', 'M'], ['src', 'M'],
    ]);
    const out = decorate([e('a.ts'), e('b.ts'), e('lib', true), e('new', true), e('dist', true)], repo, marks);
    expect(out.map((x) => [x.name, x.git, x.dirty, x.ignored])).toEqual([
      ['a.ts', 'M', false, false],
      ['b.ts', null, false, false],
      ['lib', null, true, false],
      ['new', 'U', true, false],
      ['dist', null, false, true],
    ]);
  });
});
