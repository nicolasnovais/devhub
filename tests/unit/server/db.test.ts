import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDb } from '../../../server/db.ts';

describe('openDb', () => {
  it('creates the schema and seeds the "Geral" workspace', () => {
    const db = openDb(':memory:');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => (r as { name: string }).name);
    expect(tables).toEqual(expect.arrayContaining(['settings', 'workspaces', 'windows', 'notifications', 'schema_version']));
    expect(db.prepare('SELECT name FROM workspaces').all()).toEqual([{ name: 'Geral' }]);
  });

  it('is idempotent when reopened', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'devhub-db-')), 'devhub.db');
    openDb(file).close();
    const db = openDb(file);
    expect(db.prepare('SELECT version FROM schema_version').get()).toEqual({ version: 2 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM workspaces').get()).toEqual({ n: 1 });
  });
});
