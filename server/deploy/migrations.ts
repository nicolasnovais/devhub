import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MigrationRow } from '../../shared/types.ts';

type Mark = { file: string; sha256: string; appliedAt: string };

export async function readMigrations(path: string, marks: Mark[]) {
  const dir = join(path, 'supabase', 'migrations');
  const hashes = new Map<string, string>();
  if (!existsSync(dir)) return { present: false, rows: [] as MigrationRow[], hashes };
  const names = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.sql')).map((e) => e.name).sort();
  const byFile = new Map(marks.map((m) => [m.file, m]));
  const rows: MigrationRow[] = [];
  for (const file of names) {
    const hash = createHash('sha256').update(await readFile(join(dir, file))).digest('hex');
    hashes.set(file, hash);
    const m = byFile.get(file);
    rows.push({ file, path: join(dir, file), state: !m ? 'pending' : m.sha256 === hash ? 'applied' : 'changed', outOfOrder: false, appliedAt: m?.appliedAt ?? null });
  }
  let lastMarked = -1;
  rows.forEach((r, i) => { if (r.state !== 'pending') lastMarked = i; });
  rows.forEach((r, i) => { r.outOfOrder = r.state === 'pending' && i < lastMarked; });
  return { present: true, rows, hashes };
}
