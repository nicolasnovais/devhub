import { describe, expect, it } from 'vitest';
import { openDb } from '../../../server/db.ts';
import * as repo from '../../../server/repo.ts';

const link = { projectPath: 'C:\\p', vercelProjectId: 'prj', vercelProjectName: 'p', vercelTeamId: null, productionBranch: 'main', supabaseRef: null };

describe('E4 repo', () => {
  it('stores and replaces a deploy link', () => {
    const db = openDb(':memory:');
    expect(repo.getDeployLink(db, 'C:\\p')).toBeNull();
    repo.upsertDeployLink(db, link);
    repo.upsertDeployLink(db, { ...link, supabaseRef: 'abc' });
    expect(repo.getDeployLink(db, 'c:\\P')).toEqual({ ...link, supabaseRef: 'abc' });
    expect(repo.listDeployLinks(db)).toHaveLength(1);
  });

  it('stores, replaces and removes migration marks', () => {
    const db = openDb(':memory:');
    repo.setMigrationMark(db, 'C:\\p', '0001.sql', 'h1', '2026-11-05T00:00:00Z');
    repo.setMigrationMark(db, 'C:\\p', '0001.sql', 'h2', '2026-11-06T00:00:00Z');
    expect(repo.listMigrationMarks(db, 'c:\\p')).toEqual([{ file: '0001.sql', sha256: 'h2', appliedAt: '2026-11-06T00:00:00Z' }]);
    repo.deleteMigrationMark(db, 'C:\\p', '0001.sql');
    expect(repo.listMigrationMarks(db, 'C:\\p')).toEqual([]);
  });
});
