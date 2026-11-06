import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../../../../server/db.ts';
import * as repo from '../../../../server/repo.ts';
import type { QuestMetric } from '../../../../shared/gamification.ts';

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
    expect(repo.xpCounts(db)).toEqual({ bossKills: 0, quests: 0, commits: 3, missions: 2, bossMissions: 1, deploys: 1, commitProjects: 2 });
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

describe('E5b ledger', () => {
  it('keeps quest and boss rows out of activity but inside the total', () => {
    repo.insertXpEvent(db, ev({ sourceKey: 'q', kind: 'quest', amount: 25, projectPath: null, day: '2026-11-04' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'b', kind: 'boss', amount: 100, projectPath: null, day: '2026-11-04' }));
    expect(repo.xpHeatmap(db, '2026-01-01')).toEqual([]);
    expect(repo.xpCountedDays(db)).toEqual([]);
    expect(repo.xpTotal(db)).toBe(125);
    expect(repo.xpRecent(db, 10).map((e) => e.kind).sort()).toEqual(['boss', 'quest']);
    expect(repo.xpCounts(db)).toMatchObject({ quests: 1, bossKills: 1 });
  });

  it('measures every quest metric inside the date range', () => {
    const d = '2026-11-05';
    repo.insertXpEvent(db, ev({ sourceKey: 'c1', day: d }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c2', day: '2026-11-06', projectPath: 'C:/p/b' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c3', day: '2026-11-09' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c4', day: d, counted: false }));
    repo.insertXpEvent(db, ev({ sourceKey: 'm1', kind: 'mission', tag: 'hard', day: d }));
    repo.insertXpEvent(db, ev({ sourceKey: 'm2', kind: 'mission', tag: 'easy', day: d }));
    repo.insertXpEvent(db, ev({ sourceKey: 'd1', kind: 'deploy', day: d }));
    repo.insertXpEvent(db, ev({ sourceKey: 'q1', kind: 'quest', day: '2026-11-07' }));
    const p = (m: QuestMetric) => repo.questProgress(db, m, d, '2026-11-08');
    expect([p('commits'), p('missions'), p('hardMissions'), p('deploys'), p('commitProjects'), p('activeDays')]).toEqual([2, 2, 1, 1, 2, 2]);
  });

  it('stores a quest once and marks it complete', () => {
    const q: repo.QuestRow = { periodKey: 'd:2026-11-05', questId: 'd-commit-3', period: 'day', title: 'T', metric: 'commits', target: 3, xp: 25, fromDay: '2026-11-05', toDay: '2026-11-05', completedAt: null };
    expect(repo.insertQuest(db, q)).toBe(true);
    expect(repo.insertQuest(db, q)).toBe(false);
    repo.completeQuest(db, q.periodKey, q.questId, 7);
    expect(repo.questsFrom(db, '2026-11-05')).toEqual([{ ...q, completedAt: 7 }]);
    expect(repo.questsFrom(db, '2026-11-06')).toEqual([]);
  });

  it('counts boss activity by project and time; null means any project', () => {
    repo.insertXpEvent(db, ev({ sourceKey: 'c1', occurredAt: 100 }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c2', occurredAt: 200, projectPath: 'C:/p/b' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c3', occurredAt: 900 }));
    repo.insertXpEvent(db, ev({ sourceKey: 'c4', occurredAt: 150, counted: false }));
    repo.insertXpEvent(db, ev({ sourceKey: 'd1', kind: 'deploy', occurredAt: 300 }));
    expect(repo.bossActivity(db, 'C:/p/a', 50, 500)).toEqual({ commits: 1, deploys: 1 });
    expect(repo.bossActivity(db, null, 50, 500)).toEqual({ commits: 2, deploys: 1 });
  });

  it('fills missing commit skills once and counts points', () => {
    repo.insertXpEvent(db, ev({ sourceKey: 'a' }));
    repo.insertXpEvent(db, ev({ sourceKey: 'b', counted: false, skills: '["docs"]' }));
    repo.fillCommitSkills(db, 'a', '["docs","frontend"]');
    repo.fillCommitSkills(db, 'a', '["backend"]');
    expect(repo.skillPoints(db)).toEqual({ docs: 2, frontend: 1 });
  });

  it('remembers skill tiers', () => {
    expect(repo.skillTiers(db)).toEqual({});
    repo.setSkillTier(db, 'docs', 2);
    repo.setSkillTier(db, 'docs', 3);
    expect(repo.skillTiers(db)).toEqual({ docs: 3 });
  });

  it('keeps E5a rows when the ledger table is rebuilt', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-mig-'));
    const file = join(dir, 'x.db');
    const old = openDb(file);
    repo.insertXpEvent(old, ev({ sourceKey: 'keep' }));
    old.exec('ALTER TABLE xp_events RENAME TO xp_events_e5b; CREATE TABLE xp_events AS SELECT id, source_key, kind, tag, label, project_key, project_path, occurred_at, day, counted, amount FROM xp_events_e5b; DROP TABLE xp_events_e5b; DROP TABLE quests; DROP TABLE skill_tiers; DROP TABLE claude_messages; DROP TABLE claude_chats;');
    old.prepare('UPDATE schema_version SET version = 6').run();
    old.close();
    const next = openDb(file);
    expect(repo.hasXpEvent(next, 'keep')).toBe(true);
    expect(repo.insertXpEvent(next, ev({ sourceKey: 'q', kind: 'quest' }))).toBe(true);
    next.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
