import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { listFiles, rgBinary, runSearch } from '../../../../server/files/rg.ts';
import type { SearchMatch } from '../../../../shared/types.ts';

const root = mkdtempSync(join(tmpdir(), 'dh-rg-'));
mkdirSync(join(root, 'src'));
mkdirSync(join(root, 'node_modules', 'x'), { recursive: true });
writeFileSync(join(root, '.gitignore'), 'node_modules\n');
writeFileSync(join(root, 'src', 'a.ts'), 'const a = 1;\nexport const needle = "olá";\n');
writeFileSync(join(root, 'node_modules', 'x', 'i.js'), 'needle');
execFileSync('git', ['init', '-q'], { cwd: root });
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('ripgrep (real)', () => {
  it('lists files respecting .gitignore and finds matches with line and column', async () => {
    const { path: rg, error } = await rgBinary();
    expect(error).toBeNull();
    expect((await listFiles(rg!, root)).sort()).toEqual(['.gitignore', 'src/a.ts']);
    const found: SearchMatch[] = [];
    const r = await runSearch({ rg: rg!, query: { query: 'needle', regex: false, caseSensitive: false, wholeWord: false }, roots: [root], onMatch: (m) => found.push(m) });
    expect(r).toMatchObject({ matches: 1, files: 1, truncated: false });
    expect(found[0]).toMatchObject({ path: join(root, 'src', 'a.ts'), line: 2, col: 14, text: 'export const needle = "olá";' });
  });
});
