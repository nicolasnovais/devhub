import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, addDays, bestStreak, currentStreak, levelFor, rankFor, xpForLevel } from '../../../shared/gamification.ts';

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
  expect(ACHIEVEMENTS).toHaveLength(17);
  expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(17);
});
