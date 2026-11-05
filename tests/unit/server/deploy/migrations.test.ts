import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readMigrations } from '../../../../server/deploy/migrations.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
let d: string;
beforeEach(() => { d = mkdtempSync(join(tmpdir(), 'dh-mig-')); });
afterEach(() => rmSync(d, { recursive: true, force: true }));

describe('readMigrations', () => {
  it('reports absence', async () => {
    expect((await readMigrations(d, [])).present).toBe(false);
  });

  it('classifies pending, applied, changed and out of order, sorted by name', async () => {
    const m = join(d, 'supabase', 'migrations');
    mkdirSync(m, { recursive: true });
    writeFileSync(join(m, '0003_c.sql'), 'c');
    writeFileSync(join(m, '0001_a.sql'), 'a');
    writeFileSync(join(m, '0002_b.sql'), 'b');
    writeFileSync(join(m, '0004_d.sql'), 'd');
    writeFileSync(join(m, 'notes.txt'), 'x');
    const r = await readMigrations(d, [
      { file: '0001_a.sql', sha256: sha('a'), appliedAt: 't' },
      { file: '0003_c.sql', sha256: 'stale', appliedAt: 't' },
    ]);
    expect(r.rows.map((x) => [x.file, x.state, x.outOfOrder])).toEqual([
      ['0001_a.sql', 'applied', false],
      ['0002_b.sql', 'pending', true],
      ['0003_c.sql', 'changed', false],
      ['0004_d.sql', 'pending', false],
    ]);
    expect(r.rows[0].path).toBe(join(m, '0001_a.sql'));
  });

  it('ignores a directory named like a migration', async () => {
    const m = join(d, 'supabase', 'migrations');
    mkdirSync(join(m, 'x.sql'), { recursive: true });
    writeFileSync(join(m, '0001_a.sql'), 'a');
    expect((await readMigrations(d, [])).rows.map((x) => x.file)).toEqual(['0001_a.sql']);
  });
});
