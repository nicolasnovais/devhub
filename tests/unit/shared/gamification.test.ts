import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, addDays, bestStreak, bossHp, classifyPath, currentStreak, DAILY_QUESTS, levelFor, pickQuests, rankFor, rankIndex, skillsOf, tierFor, weekStart, xpForLevel } from '../../../shared/gamification.ts';

describe('levels', () => {
  it('follows 50 * L * (L - 1)', () => {
    expect([xpForLevel(1), xpForLevel(2), xpForLevel(10), xpForLevel(50)]).toEqual([0, 100, 4500, 122500]);
    expect([levelFor(0), levelFor(99), levelFor(100), levelFor(122500)]).toEqual([1, 1, 2, 50]);
  });
  it('maps levels to ranks', () => {
    expect([rankFor(1), rankFor(4), rankFor(5), rankFor(49), rankFor(50), rankFor(90)]).toEqual(['Novato', 'Novato', 'Aprendiz de Rua', 'Chefe do Bairro', 'Dono da Rua', 'Dono da Rua']);
  });
});

describe('streaks', () => {
  const today = '2026-11-05';
  it('keeps the streak alive until today ends', () => {
    expect(currentStreak(['2026-11-03', '2026-11-04'], today)).toBe(2);
    expect(currentStreak(['2026-11-03', '2026-11-04', today], today)).toBe(3);
  });
  it('breaks after a full day without events', () => {
    expect(currentStreak(['2026-11-02', '2026-11-03'], today)).toBe(0);
  });
  it('finds the best run across month ends', () => {
    expect(bestStreak(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-04'])).toBe(3);
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
  });
});

it('lists the 17 achievements of the spec', () => {
  expect(ACHIEVEMENTS).toHaveLength(21);
  expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(21);
});

describe('quests', () => {
  it('picks the same distinct quests for the same key', () => {
    const a = pickQuests('d:2026-11-06', DAILY_QUESTS, 3);
    expect(a).toEqual(pickQuests('d:2026-11-06', DAILY_QUESTS, 3));
    expect(new Set(a.map((q) => q.id)).size).toBe(3);
  });
  it('varies with the key', () => {
    const keys = Array.from({ length: 20 }, (_, i) => pickQuests(`d:${i}`, DAILY_QUESTS, 3).map((q) => q.id).join());
    expect(new Set(keys).size).toBeGreaterThan(1);
  });
  it('starts the week on Monday', () => {
    expect(weekStart('2026-11-02')).toBe('2026-11-02');
    expect(weekStart('2026-11-08')).toBe('2026-11-02');
  });
});

describe('bossHp', () => {
  it('derives HP from subtasks, commits and deploys', () => {
    expect(bossHp({ subtasks: 4, subtasksDone: 2, commits: 3, deploys: 1 })).toEqual({ hp: 120, maxHp: 200, vulnerable: false });
  });
  it('floors at zero and marks the boss vulnerable', () => {
    expect(bossHp({ subtasks: 0, subtasksDone: 0, commits: 30, deploys: 0 })).toEqual({ hp: 0, maxHp: 100, vulnerable: true });
  });
});

describe('classifyPath', () => {
  it.each([
    ['tests/unit/a.ts', 'tests'], ['web/a.test.tsx', 'tests'], ['README.md', 'docs'], ['docs/a.png', 'docs'],
    ['.github/workflows/ci.yml', 'infra'], ['Dockerfile', 'infra'], ['scripts/x.ps1', 'infra'],
    ['db/q.sql', 'data'], ['supabase/migrations/1.ts', 'data'], ['server/a.ts', 'backend'], ['x.py', 'backend'],
    ['web/src/a.ts', 'frontend'], ['a.css', 'frontend'], ['package-lock.json', null], ['logo.png', null], ['index.ts', null],
  ])('%s', (p, want) => expect(classifyPath(p)).toBe(want));
  it('gives a commit each branch once', () => {
    expect(skillsOf(['a.css', 'b.css', 'README.md', 'logo.png']).sort()).toEqual(['docs', 'frontend']);
  });
});

it('maps points to tiers', () => {
  expect([0, 9, 10, 49, 50, 1000].map(tierFor)).toEqual([0, 0, 1, 1, 2, 5]);
});

it('maps levels to the eight ranks', () => {
  expect([1, 4, 5, 10, 15, 20, 30, 40, 50, 99].map(rankIndex)).toEqual([0, 0, 1, 2, 3, 4, 5, 6, 7, 7]);
});
