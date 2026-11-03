import { describe, expect, it } from 'vitest';
import { makeIndex, rankNames, scoreName } from '../../../../server/files/name-index.ts';

const code = makeIndex('C:\\Code', ['app/src/Button.tsx', 'app/src/button.test.tsx', 'app/README.md', 'docs/buttons-guide.md', 'tool/src/main.ts']);
const docs = makeIndex('C:\\Docs', ['notes/button ideas.txt']);

describe('scoreName', () => {
  it('prefers file name matches and name prefixes over path matches', () => {
    expect(scoreName('button', 'app/src/Button.tsx')!).toBeGreaterThan(scoreName('button', 'docs/buttons-guide.md')!);
    expect(scoreName('srcmain', 'tool/src/main.ts')).not.toBeNull();
    expect(scoreName('zzz', 'tool/src/main.ts')).toBeNull();
  });

  it('matches against the whole path when the query has a separator', () => {
    expect(scoreName('tool/main', 'tool/src/main.ts')).not.toBeNull();
    expect(scoreName('tool\\main', 'tool/src/main.ts')).not.toBeNull();
  });
});

describe('rankNames', () => {
  it('ranks across roots, limits and returns absolute paths', () => {
    const hits = rankNames([code, docs], 'button', { limit: 3 });
    expect(hits).toHaveLength(3);
    expect(hits[0]).toMatchObject({ path: 'C:\\Code\\app\\src\\Button.tsx', root: 'C:\\Code', rel: 'app/src/Button.tsx', name: 'Button.tsx' });
  });

  it('filters by a folder below a root and by root', () => {
    expect(rankNames([code, docs], 'main', { under: 'C:\\Code\\tool', limit: 10 }).map((h) => h.rel)).toEqual(['tool/src/main.ts']);
    expect(rankNames([code, docs], 'button', { under: 'C:\\Code\\docs', limit: 10 }).map((h) => h.rel)).toEqual(['docs/buttons-guide.md']);
    expect(rankNames([code, docs], 'button', { root: 'C:\\Docs', limit: 10 }).map((h) => h.root)).toEqual(['C:\\Docs']);
    expect(rankNames([code, docs], '   ', { limit: 10 })).toEqual([]);
  });
});
