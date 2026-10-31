import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../../../server/db.ts';
import * as repo from '../../../server/repo.ts';

let db: Db;
beforeEach(() => { db = openDb(':memory:'); });

describe('project prefs', () => {
  it('upserts with a case-insensitive key and keeps the display path', () => {
    const a = repo.upsertProjectPref(db, 'C:\\Code\\VarzeaPRO', { pinned: true });
    expect(a).toMatchObject({ path: 'C:\\Code\\VarzeaPRO', pinned: true, hidden: null, extra: false });
    const b = repo.upsertProjectPref(db, 'c:\\code\\varzeapro', { hidden: true });
    expect(b).toMatchObject({ pinned: true, hidden: true });
    expect(repo.listProjectPrefs(db)).toHaveLength(1);
    expect(repo.upsertProjectPref(db, 'C:\\Code\\VarzeaPRO', { hidden: null }).hidden).toBeNull();
    expect(repo.deleteProjectPref(db, 'C:\\CODE\\varzeapro')).toBe(true);
    expect(repo.deleteProjectPref(db, 'C:\\Code\\VarzeaPRO')).toBe(false);
  });
});

describe('project workspaces', () => {
  it('links a project to an existing workspace and cascades on delete', () => {
    const ws = repo.createWorkspace(db, 'vp');
    expect(repo.setProjectWorkspace(db, 'C:\\Code\\vp', 'missing')).toBe(false);
    expect(repo.setProjectWorkspace(db, 'C:\\Code\\vp', ws.id)).toBe(true);
    const key = Object.keys(repo.listProjectWorkspaces(db))[0];
    expect(repo.listProjectWorkspaces(db)[key]).toBe(ws.id);
    repo.deleteWorkspace(db, ws.id);
    expect(repo.listProjectWorkspaces(db)).toEqual({});
  });
});

describe('telemetry samples', () => {
  it('inserts, lists since a time and prunes', () => {
    for (const ts of [1000, 2000, 3000]) {
      repo.insertSample(db, { ts, cpu: ts / 100, ramUsed: 1, ramTotal: 2, netRx: 3, netTx: 4, disks: [{ mount: 'C:', used: 1, total: 2 }] });
    }
    expect(repo.listSamples(db, 2000).map((s) => s.ts)).toEqual([2000, 3000]);
    expect(repo.listSamples(db, 0)[0]).toEqual({ ts: 1000, cpu: 10, ramUsed: 1, ramTotal: 2, netRx: 3, netTx: 4 });
    expect(repo.pruneSamples(db, 2500)).toBe(2);
    expect(repo.listSamples(db, 0)).toHaveLength(1);
  });
});
