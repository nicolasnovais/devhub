import { describe, expect, it } from 'vitest';
import { computeRoots } from '../../../../server/files/roots.ts';

describe('computeRoots', () => {
  it('merges roots, extras and projects, drops duplicates and marks nested ones as not indexed', () => {
    const roots = computeRoots({
      projectRoots: ['C:\\Code'],
      fileRoots: ['C:\\Docs', 'c:\\code'],
      projects: [{ path: 'C:\\Code\\app', name: 'app' }, { path: 'D:\\Other\\tool', name: 'tool' }],
      exists: (p) => !p.startsWith('D:\\Gone'),
    });
    expect(roots).toEqual([
      { path: 'C:\\Code', name: 'Code', kind: 'root', missing: false, indexed: true },
      { path: 'C:\\Docs', name: 'Docs', kind: 'extra', missing: false, indexed: true },
      { path: 'C:\\Code\\app', name: 'app', kind: 'project', missing: false, indexed: false },
      { path: 'D:\\Other\\tool', name: 'tool', kind: 'project', missing: false, indexed: true },
    ]);
  });

  it('flags missing roots and never indexes them', () => {
    const [r] = computeRoots({ projectRoots: [], fileRoots: ['D:\\Gone'], projects: [], exists: () => false });
    expect(r).toMatchObject({ missing: true, indexed: false });
  });
});
