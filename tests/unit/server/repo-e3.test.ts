import { describe, expect, it } from 'vitest';
import { openDb } from '../../../server/db.ts';
import * as repo from '../../../server/repo.ts';

describe('recent files', () => {
  it('upserts by case-insensitive key, keeps the original casing and the 50 newest', () => {
    const db = openDb(':memory:');
    repo.touchRecent(db, 'C:\\Code\\A.ts', 1);
    repo.touchRecent(db, 'c:\\code\\a.ts', 5);
    expect(repo.listRecent(db)).toEqual([{ path: 'c:\\code\\a.ts', openedAt: 5 }]);
    for (let i = 0; i < 60; i++) repo.touchRecent(db, `C:\\Code\\f${i}.ts`, 100 + i);
    const list = repo.listRecent(db);
    expect(list).toHaveLength(50);
    expect(list[0].path).toBe('C:\\Code\\f59.ts');
    repo.forgetRecent(db, 'C:\\CODE\\F59.TS');
    expect(repo.listRecent(db, 1)[0].path).toBe('C:\\Code\\f58.ts');
  });
});

describe('drafts', () => {
  it('stores, lists without content, moves and deletes', () => {
    const db = openDb(':memory:');
    expect(repo.putDraft(db, { path: 'C:\\Code\\a.ts', content: 'x', baseMtime: 10, baseSize: 1 }, 7)).toBe('ok');
    expect(repo.getDraft(db, 'c:\\code\\A.TS')).toEqual({ path: 'C:\\Code\\a.ts', content: 'x', baseMtime: 10, baseSize: 1, updatedAt: 7 });
    expect(repo.listDrafts(db)).toEqual([{ path: 'C:\\Code\\a.ts', baseMtime: 10, baseSize: 1, updatedAt: 7 }]);
    repo.moveDraft(db, 'C:\\Code\\a.ts', 'C:\\Code\\b.ts');
    expect(repo.getDraft(db, 'C:\\Code\\a.ts')).toBeNull();
    expect(repo.getDraft(db, 'C:\\Code\\b.ts')?.content).toBe('x');
    repo.deleteDraft(db, 'C:\\Code\\b.ts');
    expect(repo.listDrafts(db)).toEqual([]);
  });

  it('caps new drafts at 20 but always allows updating an existing one', () => {
    const db = openDb(':memory:');
    for (let i = 0; i < 20; i++) expect(repo.putDraft(db, { path: `C:\\d${i}`, content: '', baseMtime: 0, baseSize: 0 })).toBe('ok');
    expect(repo.putDraft(db, { path: 'C:\\d20', content: '', baseMtime: 0, baseSize: 0 })).toBe('too_many');
    expect(repo.putDraft(db, { path: 'C:\\d3', content: 'new', baseMtime: 0, baseSize: 0 })).toBe('ok');
  });
});

describe('folder bookkeeping', () => {
  const put = (db: ReturnType<typeof openDb>, path: string) => repo.putDraft(db, { path, content: 'x', baseMtime: 1, baseSize: 1 });
  it('moves drafts and recents inside a folder, keeping casing of the rest', () => {
    const db = openDb(':memory:');
    put(db, 'C:\\Code\\Dir\\Sub\\A.ts');
    put(db, 'C:\\Code\\Dir2\\b.ts');
    repo.touchRecent(db, 'C:\\Code\\Dir\\Sub\\A.ts', 1);
    repo.moveDraftTree(db, 'c:\\code\\dir', 'C:\\Code\\New');
    repo.moveRecentTree(db, 'c:\\code\\dir', 'C:\\Code\\New');
    expect(repo.getDraft(db, 'C:\\Code\\New\\Sub\\A.ts')?.path).toBe('C:\\Code\\New\\Sub\\A.ts');
    expect(repo.getDraft(db, 'C:\\Code\\Dir2\\b.ts')).not.toBeNull();
    expect(repo.listRecent(db)[0].path).toBe('C:\\Code\\New\\Sub\\A.ts');
  });
  it('deletes drafts and recents inside a folder only', () => {
    const db = openDb(':memory:');
    put(db, 'C:\\Code\\Dir\\a.ts');
    put(db, 'C:\\Code\\Dir2\\b.ts');
    repo.touchRecent(db, 'C:\\Code\\Dir\\a.ts', 1);
    repo.deleteDraftTree(db, 'C:\\Code\\Dir');
    repo.forgetRecentTree(db, 'C:\\Code\\Dir');
    expect(repo.listDrafts(db).map((d) => d.path)).toEqual(['C:\\Code\\Dir2\\b.ts']);
    expect(repo.listRecent(db)).toEqual([]);
  });
});
