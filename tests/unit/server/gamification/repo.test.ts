import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../../../../server/db.ts';
import * as repo from '../../../../server/repo.ts';

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

const ev = (o: Partial<repo.NewXpEvent> = {}): repo.NewXpEvent => ({ sourceKey: 'k1', kind: 'commit', tag: null, label: 'x', projectPath: 'C:/p/a', occurredAt: 1000, day: '2026-11-05', counted: true, amount: 10, ...o });

describe('xp ledger', () => {
  it('inserts once per source key', () => {
    expect(repo.insertXpEvent(db, ev())).toBe(true);
    expect(repo.insertXpEvent(db, ev())).toBe(false);
    expect(repo.hasXpEvent(db, 'k1')).toBe(true);
    expect(repo.hasXpEvent(db, 'zz')).toBe(false);
  });

  it('sums by kind and day, and in total', () => {
    repo.insertXpEvent(db, ev({ sourceKey: 'a' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'b', amount: 5 }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c', day: '2026-11-04' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'd', kind: 'deploy', amount: 30 }));
    expect(repo.xpAwardedOn(db, 'commit', '2026-11-05')).toBe(15);
    expect(repo.xpAwardedOn(db, 'deploy', '2026-11-05')).toBe(30);
    expect(repo.xpAwardedOn(db, 'mission', '2026-11-05')).toBe(0);
    expect(repo.xpTotal(db)).toBe(55);
  });

  it('groups the heatmap by day and kind', () => {
    repo.insertXpEvent(db, ev({ sourceKey: 'a' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'b' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c', kind: 'mission' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'd', day: '2026-01-01' }));
    const rows = repo.xpHeatmap(db, '2026-11-01');
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(expect.arrayContaining([{ day: '2026-11-05', kind: 'commit', n: 2 }, { day: '2026-11-05', kind: 'mission', n: 1 }]));
  });

  it('lists recent events newest first and skips history', () => {
    repo.insertXpEvent(db, ev({ sourceKey: 'old', occurredAt: 1 }));
    repo.insertXpEvent(db, ev({ sourceKey: 'new', occurredAt: 3 }));
    repo.insertXpEvent(db, ev({ sourceKey: 'hist', occurredAt: 9, counted: false, amount: 0 }));
    expect(repo.xpRecent(db, 10).map((e) => e.occurredAt)).toEqual([3, 1]);
    expect(repo.xpRecent(db, 1)).toHaveLength(1);
  });

  it('returns distinct counted days', () => {
    repo.insertXpEvent(db, ev({ sourceKey: 'a' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'b' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c', day: '2026-11-01', counted: false, amount: 0 }));
    expect(repo.xpCountedDays(db)).toEqual(['2026-11-05']);
  });

  it('counts per kind, bosses and commit projects', () => {
    repo.insertXpEvent(db, ev({ sourceKey: 'a', projectPath: 'C:/p/a' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'b', projectPath: 'C:/p/b' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c', projectPath: 'C:/p/b' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'd', kind: 'mission', tag: 'boss' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'e', kind: 'mission', tag: 'easy' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'f', kind: 'deploy' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'g', counted: false, amount: 0, projectPath: 'C:/p/z' }));
    expect(repo.xpCounts(db)).toEqual({ commits: 3, missions: 2, bossMissions: 1, deploys: 1, commitProjects: 2 });
    expect(repo.xpCommitTimes(db)).toHaveLength(3);
  });
});

describe('achievements and state', () => {
  it('unlocks once', () => {
    expect(repo.unlockAchievement(db, 'commit-1', 5)).toBe(true);
    expect(repo.unlockAchievement(db, 'commit-1', 9)).toBe(false);
    expect(repo.listAchievements(db)).toEqual([{ id: 'commit-1', unlocked_at: 5 }]);
  });

  it('starts empty and never moves started_at', () => {
    expect(repo.gamificationState(db)).toEqual({ startedAt: null, lastScanAt: null });
    repo.startGamification(db, 10);
    repo.startGamification(db, 20);
    repo.setLastScan(db, 30);
    expect(repo.gamificationState(db)).toEqual({ startedAt: 10, lastScanAt: 30 });
  });
});
