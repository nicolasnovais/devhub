import { mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createRootWatcher, type Batch } from '../../../../server/files/watch.ts';

const dir = mkdtempSync(join(tmpdir(), 'dh-watch-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('recursive fs.watch (real)', () => {
  it('reports create, rename and delete', async () => {
    const seen = new Set<string>();
    const w = createRootWatcher({ root: dir, onBatch: (b: Batch) => { if ('paths' in b) for (const p of b.paths) seen.add(p.toLowerCase()); } });
    await new Promise((r) => setTimeout(r, 200));
    writeFileSync(join(dir, 'a.txt'), 'a');
    renameSync(join(dir, 'a.txt'), join(dir, 'b.txt'));
    unlinkSync(join(dir, 'b.txt'));
    for (let i = 0; i < 40 && !(seen.has(join(dir, 'a.txt').toLowerCase()) && seen.has(join(dir, 'b.txt').toLowerCase())); i++) await new Promise((r) => setTimeout(r, 100));
    w.close();
    expect(seen.has(join(dir, 'a.txt').toLowerCase())).toBe(true);
    expect(seen.has(join(dir, 'b.txt').toLowerCase())).toBe(true);
  }, 10_000);
});
