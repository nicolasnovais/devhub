import { describe, expect, it } from 'vitest';
import { expiredLogs, findBrowser, logFileName, shouldRestart } from '../../../scripts/restart-policy.ts';

describe('shouldRestart', () => {
  it('allows up to 5 restarts per minute', () => {
    const now = 100_000;
    expect(shouldRestart([], now)).toBe(true);
    expect(shouldRestart([now - 1, now - 2, now - 3, now - 4], now)).toBe(true);
    expect(shouldRestart([now - 1, now - 2, now - 3, now - 4, now - 5], now)).toBe(false);
    expect(shouldRestart([now - 61_000, now - 62_000, now - 63_000, now - 64_000, now - 65_000], now)).toBe(true);
  });
});

describe('logs', () => {
  it('names daily files and expires those older than 7 days', () => {
    expect(logFileName(new Date(2026, 9, 29))).toBe('devhub-2026-10-29.log');
    const files = ['devhub-2026-10-29.log', 'devhub-2026-10-22.log', 'devhub-2026-10-21.log', 'other.txt'];
    expect(expiredLogs(files, new Date(2026, 9, 29))).toEqual(['devhub-2026-10-21.log']);
  });
});

describe('findBrowser', () => {
  it('returns the first existing candidate', () => {
    expect(findBrowser(['a', 'b', 'c'], (p) => p !== 'a')).toBe('b');
    expect(findBrowser(['a'], () => false)).toBeNull();
  });
});
