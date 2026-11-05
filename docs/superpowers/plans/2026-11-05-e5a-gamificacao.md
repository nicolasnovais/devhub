# E5a Gamificação Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn real commits, finished missions and production deploys into XP, levels, ranks, a heatmap, streaks and achievements, shown in a new Perfil app.

**Architecture:** One append-only SQLite ledger (`xp_events`) with a unique `source_key` makes every source idempotent. A pull-based engine reads git, missions and the deploy poller, then inserts new events and evaluates achievements. The web app reloads one profile payload on `gamification:updated`.

**Tech Stack:** Node 24 native TS, Fastify 5, node:sqlite, React 19, Zustand, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-05-e5a-gamificacao-design.md`

## Global Constraints

- All values and rules come from the spec; `shared/gamification.ts` is their only home.
- Nothing writes to a project repository. Git reads use `--no-optional-locks`.
- No email leaves the machine. `xp_events` never stores an email; it only feeds the hash.
- XP is never removed. A `source_key` enters once.
- Interface text is pt-BR, at least 13px, in the approved palette. Never convey heatmap intensity by color alone.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No push and no merge.
- Windows path literals in tests: check double backslashes on disk after editing.

## File map

| File | Responsibility |
|---|---|
| `shared/gamification.ts` | XP values, caps, levels, ranks, achievements, streak and day helpers |
| `shared/types.ts` | `GamificationProfile`, `gamification:updated`, `gamificationEmails` |
| `server/db.ts`, `server/repo.ts` | Migration and SQL |
| `server/gamification/scan.ts` | Read-only commit reader |
| `server/gamification/engine.ts` | Sync, caps, achievements, notifications, profile |
| `server/gamification/routes.ts` | HTTP routes |
| `web/src/profile/store.ts`, `Heatmap.tsx`, `LevelChip.tsx` | Client state and widgets |
| `web/src/apps/Profile.tsx` | Perfil app |

---

### Task 1: Rules, types, migration and repository

**Files:**
- Create: `shared/gamification.ts`, `tests/unit/shared/gamification.test.ts`, `tests/unit/server/gamification/repo.test.ts`
- Modify: `shared/types.ts`, `server/db.ts`, `server/repo.ts`, `server/routes.ts` (settings schema), `tests/unit/server/db.test.ts` (schema version expectation)

**Interfaces:**
- Produces: everything exported below, used by Tasks 2 to 4.

- [ ] **Step 1: Write failing tests** for `tests/unit/shared/gamification.test.ts`:

```ts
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
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/shared/gamification.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Create `shared/gamification.ts`:**

```ts
import type { MissionDifficulty } from './types.ts';

export type XpKind = 'commit' | 'mission' | 'deploy';

export const XP_COMMIT = 10;
export const XP_DEPLOY = 30;
export const XP_MISSION: Record<MissionDifficulty, number> = { easy: 20, medium: 40, hard: 80, boss: 200 };
export const DAILY_CAP: Record<XpKind, number> = { commit: 100, mission: 300, deploy: 90 };

export const xpForLevel = (level: number): number => 50 * level * (level - 1);
export function levelFor(xp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  return level;
}

export const RANKS: { level: number; name: string }[] = [
  { level: 1, name: 'Novato' }, { level: 5, name: 'Aprendiz de Rua' }, { level: 10, name: 'Corre Certo' }, { level: 15, name: 'Cria da Quebrada' },
  { level: 20, name: 'Veterano' }, { level: 30, name: 'Braço Direito' }, { level: 40, name: 'Chefe do Bairro' }, { level: 50, name: 'Dono da Rua' },
];
export const rankFor = (level: number): string => RANKS.filter((r) => r.level <= level).at(-1)!.name;

/** The machine's local calendar day. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** `days` may be unsorted. Today without an event does not break the run until the day ends. */
export function currentStreak(days: string[], today: string): number {
  const set = new Set(days);
  let cursor = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return n;
}
export function bestStreak(days: string[]): number {
  const set = new Set(days);
  let best = 0;
  for (const day of set) {
    if (set.has(addDays(day, -1))) continue;
    let n = 1;
    while (set.has(addDays(day, n))) n++;
    best = Math.max(best, n);
  }
  return best;
}

export type AchievementMetric = 'commits' | 'missions' | 'bossMissions' | 'deploys' | 'bestStreak' | 'nightCommits' | 'earlyCommits' | 'commitProjects' | 'level';
export type AchievementStats = Record<AchievementMetric, number>;
export type AchievementDef = { id: string; name: string; description: string; metric: AchievementMetric; target: number };

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'commit-1', name: 'Primeiro Commit', description: '1 commit', metric: 'commits', target: 1 },
  { id: 'commit-100', name: 'Cem Commits', description: '100 commits', metric: 'commits', target: 100 },
  { id: 'commit-1000', name: 'Mil Commits', description: '1.000 commits', metric: 'commits', target: 1000 },
  { id: 'mission-1', name: 'Primeira Missão', description: '1 missão', metric: 'missions', target: 1 },
  { id: 'mission-25', name: 'Vinte e Cinco Missões', description: '25 missões', metric: 'missions', target: 25 },
  { id: 'mission-100', name: 'Cem Missões', description: '100 missões', metric: 'missions', target: 100 },
  { id: 'mission-boss', name: 'Primeiro Chefão', description: '1 missão boss', metric: 'bossMissions', target: 1 },
  { id: 'deploy-1', name: 'No Ar', description: '1 deploy', metric: 'deploys', target: 1 },
  { id: 'deploy-25', name: 'Vinte e Cinco Deploys', description: '25 deploys', metric: 'deploys', target: 25 },
  { id: 'streak-7', name: 'Uma Semana', description: 'Sequência de 7 dias', metric: 'bestStreak', target: 7 },
  { id: 'streak-30', name: 'Um Mês', description: 'Sequência de 30 dias', metric: 'bestStreak', target: 30 },
  { id: 'streak-100', name: 'Cem Dias', description: 'Sequência de 100 dias', metric: 'bestStreak', target: 100 },
  { id: 'night-owl', name: 'Coruja', description: 'Commit entre 0h e 4h59', metric: 'nightCommits', target: 1 },
  { id: 'early-bird', name: 'Madrugador', description: 'Commit entre 5h e 6h59', metric: 'earlyCommits', target: 1 },
  { id: 'projects-5', name: 'Cinco Frentes', description: 'Commits em 5 projetos', metric: 'commitProjects', target: 5 },
  { id: 'level-10', name: 'Corre Certo', description: 'Nível 10', metric: 'level', target: 10 },
  { id: 'level-50', name: 'Dono da Rua', description: 'Nível 50', metric: 'level', target: 50 },
];
```

- [ ] **Step 4: Add to `shared/types.ts`.** Add `| { type: 'gamification:updated'; data: Record<string, never> }` to `WsEvent`, add `gamificationEmails: string[]` to `Settings` and `gamificationEmails: []` to `DEFAULT_SETTINGS`, then add:

```ts
export type XpEvent = { id: number; kind: 'commit' | 'mission' | 'deploy'; tag: string | null; label: string; projectPath: string | null; occurredAt: number; amount: number };
export type HeatmapDay = { day: string; commit: number; mission: number; deploy: number; total: number };
export type AchievementView = { id: string; name: string; description: string; progress: number; target: number; unlockedAt: number | null };
export type GamificationProfile = {
  xp: number; level: number; rank: string; levelStartXp: number; nextLevelXp: number;
  streak: number; bestStreak: number; heatmap: HeatmapDay[]; recent: XpEvent[]; achievements: AchievementView[];
  startedAt: number | null; lastScanAt: number | null; emailsConfigured: number;
  scanErrors: { project: string; message: string }[];
};
```

Add `gamificationEmails: { type: 'array', maxItems: 10, items: { type: 'string', minLength: 3, maxLength: 254 } }` to `settingsSchema` in `server/routes.ts`.

- [ ] **Step 5: Write failing `tests/unit/server/gamification/repo.test.ts`.** Use `openDb(':memory:')`. Cover: `insertXpEvent` returns true once and false for a repeated `source_key`; `xpAwardedOn(db, 'commit', day)` sums amounts; `xpTotal`; `xpHeatmap` groups by day and kind; `xpRecent` skips `counted = 0` and orders newest first; `xpCountedDays` is distinct and skips history; `xpCounts` returns commit, mission, boss and deploy counts plus distinct commit projects; `unlockAchievement` returns false the second time; `gamificationState` starts with nulls, and `startGamification(db, now)` never changes an existing `started_at`. Run it: FAIL.

- [ ] **Step 6: Add the migration** as a new last entry of `MIGRATIONS` in `server/db.ts`, then update the version expected by `tests/unit/server/db.test.ts`:

```sql
CREATE TABLE xp_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('commit', 'mission', 'deploy')),
  tag TEXT,
  label TEXT NOT NULL,
  project_key TEXT,
  project_path TEXT,
  occurred_at INTEGER NOT NULL,
  day TEXT NOT NULL,
  counted INTEGER NOT NULL,
  amount INTEGER NOT NULL
);
CREATE INDEX xp_events_day ON xp_events (day);
CREATE INDEX xp_events_kind_day ON xp_events (kind, day);
CREATE TABLE achievements_unlocked (id TEXT PRIMARY KEY, unlocked_at INTEGER NOT NULL);
CREATE TABLE gamification_state (id INTEGER PRIMARY KEY CHECK (id = 1), started_at INTEGER, last_scan_at INTEGER);
INSERT INTO gamification_state (id) VALUES (1);
```

- [ ] **Step 7: Add to `server/repo.ts`:**

```ts
export type NewXpEvent = { sourceKey: string; kind: XpKind; tag: string | null; label: string; projectPath: string | null; occurredAt: number; day: string; counted: boolean; amount: number };
type XpRow = { id: number; kind: XpKind; tag: string | null; label: string; project_path: string | null; occurred_at: number; amount: number };

export const hasXpEvent = (db: Db, key: string): boolean => !!db.prepare('SELECT 1 FROM xp_events WHERE source_key = ?').get(key);
export function insertXpEvent(db: Db, e: NewXpEvent): boolean {
  const r = db.prepare('INSERT OR IGNORE INTO xp_events (source_key, kind, tag, label, project_key, project_path, occurred_at, day, counted, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(e.sourceKey, e.kind, e.tag, e.label.slice(0, 200), e.projectPath ? pathKey(e.projectPath) : null, e.projectPath, e.occurredAt, e.day, e.counted ? 1 : 0, e.amount);
  return Number(r.changes) > 0;
}
export const xpAwardedOn = (db: Db, kind: XpKind, day: string): number =>
  (db.prepare('SELECT COALESCE(SUM(amount), 0) AS n FROM xp_events WHERE kind = ? AND day = ?').get(kind, day) as { n: number }).n;
export const xpTotal = (db: Db): number => (db.prepare('SELECT COALESCE(SUM(amount), 0) AS n FROM xp_events').get() as { n: number }).n;
export const xpHeatmap = (db: Db, from: string) => db.prepare('SELECT day, kind, COUNT(*) AS n FROM xp_events WHERE day >= ? GROUP BY day, kind').all(from) as { day: string; kind: XpKind; n: number }[];
export const xpRecent = (db: Db, limit: number): XpEvent[] =>
  (db.prepare('SELECT id, kind, tag, label, project_path, occurred_at, amount FROM xp_events WHERE counted = 1 ORDER BY occurred_at DESC, id DESC LIMIT ?').all(limit) as XpRow[])
    .map((r) => ({ id: r.id, kind: r.kind, tag: r.tag, label: r.label, projectPath: r.project_path, occurredAt: r.occurred_at, amount: r.amount }));
export const xpCountedDays = (db: Db): string[] => (db.prepare('SELECT DISTINCT day FROM xp_events WHERE counted = 1').all() as { day: string }[]).map((r) => r.day);
export const xpCommitTimes = (db: Db): number[] => (db.prepare("SELECT occurred_at FROM xp_events WHERE counted = 1 AND kind = 'commit'").all() as { occurred_at: number }[]).map((r) => r.occurred_at);
export function xpCounts(db: Db) {
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  return {
    commits: n("SELECT COUNT(*) AS n FROM xp_events WHERE counted = 1 AND kind = 'commit'"),
    missions: n("SELECT COUNT(*) AS n FROM xp_events WHERE counted = 1 AND kind = 'mission'"),
    bossMissions: n("SELECT COUNT(*) AS n FROM xp_events WHERE counted = 1 AND kind = 'mission' AND tag = 'boss'"),
    deploys: n("SELECT COUNT(*) AS n FROM xp_events WHERE counted = 1 AND kind = 'deploy'"),
    commitProjects: n("SELECT COUNT(DISTINCT project_key) AS n FROM xp_events WHERE counted = 1 AND kind = 'commit'"),
  };
}
export const listAchievements = (db: Db) => db.prepare('SELECT id, unlocked_at FROM achievements_unlocked').all() as { id: string; unlocked_at: number }[];
export const unlockAchievement = (db: Db, id: string, now: number): boolean => Number(db.prepare('INSERT OR IGNORE INTO achievements_unlocked (id, unlocked_at) VALUES (?, ?)').run(id, now).changes) > 0;
export const gamificationState = (db: Db) => {
  const r = db.prepare('SELECT started_at, last_scan_at FROM gamification_state WHERE id = 1').get() as { started_at: number | null; last_scan_at: number | null };
  return { startedAt: r.started_at, lastScanAt: r.last_scan_at };
};
export const startGamification = (db: Db, now: number): void => void db.prepare('UPDATE gamification_state SET started_at = COALESCE(started_at, ?) WHERE id = 1').run(now);
export const setLastScan = (db: Db, now: number): void => void db.prepare('UPDATE gamification_state SET last_scan_at = ? WHERE id = 1').run(now);
```

- [ ] **Step 8: Run** `npx vitest run tests/unit/shared tests/unit/server/gamification tests/unit/server/db.test.ts` and `npx tsc --noEmit -p .`. Expected: PASS. Fix any web or test literal of `Settings` that now lacks `gamificationEmails`.

- [ ] **Step 9: Commit** with `feat(gamification): add rules, ledger and queries`.

---

### Task 2: Commit reader and engine

**Files:**
- Create: `server/gamification/scan.ts`, `server/gamification/engine.ts`, `tests/unit/server/gamification/scan.test.ts`, `tests/unit/server/gamification/engine.test.ts`

**Interfaces:**
- Consumes: Task 1 exports; `git`, `GitError` from `server/git/run.ts`; `makeRepo` from `tests/unit/server/git/fixture.ts`.
- Produces: `readCommits(path, since, emails)` and `createEngine(deps)` returning `{ sync(o?): Promise<void>; profile(): GamificationProfile; start(): () => void }`.

- [ ] **Step 1: Write failing `scan.test.ts`** with a real repository from `makeRepo`. Read `fixture.ts` first to learn its helpers and author email. Cover:
  - own commits are returned and another author's are not, using `git -c user.email=other@x.y commit --allow-empty`;
  - the email check ignores case;
  - `commitKey` stays equal after `git commit --amend --no-edit` and after a rebase that keeps author, date and subject;
  - a repository with no commits gives `[]`;
  - merge commits are skipped;
  - `extra` emails from settings also match;
  - `git status --porcelain` and the `.git/index` modification time are the same before and after the read.

- [ ] **Step 2: Create `server/gamification/scan.ts`:**

```ts
import { createHash } from 'node:crypto';
import { git, GitError } from '../git/run.ts';

export type ScannedCommit = { key: string; subject: string; at: number };

export const commitKey = (email: string, seconds: number, subject: string): string =>
  `commit:${createHash('sha256').update(`${email.toLowerCase()}\0${seconds}\0${subject}`).digest('hex')}`;

const noHistory = (e: unknown) => e instanceof GitError && /ambiguous argument 'HEAD'|does not have any commits/.test(e.output);

async function ownEmail(path: string): Promise<string | null> {
  try {
    return (await git(path, ['--no-optional-locks', 'config', 'user.email'], { timeoutMs: 5_000 })).trim().toLowerCase() || null;
  } catch (e) {
    if (e instanceof GitError) return null; // exit 1 means the key is not set
    throw e;
  }
}

/** Read-only. Commits by recognised authors with a commit date since `since`, oldest first. */
export async function readCommits(path: string, since: number, extra: string[]): Promise<ScannedCommit[]> {
  const own = await ownEmail(path);
  const emails = new Set(extra.map((e) => e.trim().toLowerCase()));
  if (own) emails.add(own);
  if (!emails.size) return [];
  let out: string;
  try {
    out = await git(path, ['--no-optional-locks', 'log', 'HEAD', '--branches', '--tags', '--remotes', '--no-merges', `--since=${new Date(since).toISOString()}`, '--format=%ae%x1f%at%x1f%s%x1e'], { timeoutMs: 30_000 });
  } catch (e) {
    if (noHistory(e)) return [];
    throw e;
  }
  const list: ScannedCommit[] = [];
  for (const row of out.split('\x1e')) {
    const [email, at, subject] = row.trim().split('\x1f');
    if (!email || !at || !emails.has(email.toLowerCase())) continue;
    list.push({ key: commitKey(email, Number(at), subject ?? ''), subject: subject ?? '', at: Number(at) * 1000 });
  }
  return list.sort((a, b) => a.at - b.at);
}
```

If `GitError` exposes the failing output under another name, or `git()` takes another option name, match `server/missions/commits.ts`.

- [ ] **Step 3: Run** `npx vitest run tests/unit/server/gamification/scan.test.ts`. Expected: PASS.

- [ ] **Step 4: Write failing `engine.test.ts`.** Build the engine with `openDb(':memory:')`, a fake `readCommits`, a fixed clock and recorded notifications. Each case below is one test:
  - first sync sets `startedAt`; a commit dated before it gets `counted = 0`, `amount = 0`, appears in the heatmap and adds no XP;
  - a later commit gives 10 XP; a repeated sync adds nothing and creates no notification;
  - the 11th commit of a day gives 0 XP, keeps `counted = 1`, and shows in `recent`;
  - a partial cap: with 280 mission XP that day, a `medium` mission gets 20;
  - a mission that leaves `done` and returns gives XP once; a deleted mission keeps its XP;
  - missions before `startedAt` are history;
  - only production `READY` deployments count, using `readyAt ?? createdAt`;
  - a commit dated over 1 day in the future is ignored;
  - level-up and each achievement notify once; the first sync never notifies;
  - one failing project lands in `profile().scanErrors`, and the next project is still read;
  - hidden, missing and non-git projects are not read;
  - two simultaneous `sync()` calls never overlap (`readCommits` tracks concurrent calls);
  - scan windows: the first scan of a process uses 365 days; the next uses `lastScanAt` minus 14 days;
  - `sync()` without `commits: true` does not read git;
  - `gamification:updated` fires only when something changed;
  - `profile().heatmap` has 365 entries ending today; dates without events are zero;
  - reopening a temporary file database with `openDb(path)` keeps XP, events and achievements.

- [ ] **Step 5: Create `server/gamification/engine.ts`:**

```ts
import { ACHIEVEMENTS, addDays, bestStreak, currentStreak, DAILY_CAP, levelFor, localDay, rankFor, XP_COMMIT, XP_DEPLOY, XP_MISSION, xpForLevel, type AchievementStats, type XpKind } from '../../shared/gamification.ts';
import type { Deployment, GamificationProfile, HeatmapDay, Mission, NotificationKind, Project, Settings, WsEvent } from '../../shared/types.ts';
import type { Db } from '../db.ts';
import * as repo from '../repo.ts';
import type { ScannedCommit } from './scan.ts';

const DAY = 86_400_000;
const FULL_WINDOW = 365 * DAY;
const OVERLAP = 14 * DAY;
const SCAN_EVERY = 5 * 60_000;

export type EngineDeps = {
  db: Db;
  emit(e: WsEvent): void;
  on(fn: (e: WsEvent) => void): () => void;
  projects(): Project[];
  settings(): Settings;
  deployments(): { path: string; deployment: Deployment }[];
  notify(kind: NotificationKind, title: string, body: string): void;
  readCommits(path: string, since: number, extra: string[]): Promise<ScannedCommit[]>;
  now?(): number;
};
export type Engine = { sync(o?: { commits?: boolean }): Promise<void>; profile(): GamificationProfile; start(): () => void };

type Candidate = { sourceKey: string; kind: XpKind; tag: string | null; label: string; projectPath: string | null; occurredAt: number; base: number };

export function createEngine(d: EngineDeps): Engine {
  const now = d.now ?? Date.now;
  let tail: Promise<void> = Promise.resolve();
  let scanned = false;
  let scanErrors: GamificationProfile['scanErrors'] = [];

  const stats = (): AchievementStats => {
    const c = repo.xpCounts(d.db);
    const hours = repo.xpCommitTimes(d.db).map((t) => new Date(t).getHours());
    return {
      ...c,
      bestStreak: bestStreak(repo.xpCountedDays(d.db)),
      nightCommits: hours.filter((h) => h < 5).length,
      earlyCommits: hours.filter((h) => h === 5 || h === 6).length,
      level: levelFor(repo.xpTotal(d.db)),
    };
  };

  const insert = (list: Candidate[], startedAt: number): boolean => {
    let changed = false;
    for (const c of [...list].sort((a, b) => a.occurredAt - b.occurredAt)) {
      if (repo.hasXpEvent(d.db, c.sourceKey)) continue;
      const day = localDay(c.occurredAt);
      const counted = c.occurredAt >= startedAt;
      const amount = counted ? Math.max(0, Math.min(c.base, DAILY_CAP[c.kind] - repo.xpAwardedOn(d.db, c.kind, day))) : 0;
      changed = repo.insertXpEvent(d.db, { sourceKey: c.sourceKey, kind: c.kind, tag: c.tag, label: c.label, projectPath: c.projectPath, occurredAt: c.occurredAt, day, counted, amount }) || changed;
    }
    return changed;
  };

  const readGit = async (windowStart: number): Promise<Candidate[]> => {
    const list: Candidate[] = [];
    const errors: GamificationProfile['scanErrors'] = [];
    const extra = d.settings().gamificationEmails;
    const limit = now() + DAY;
    for (const p of d.projects()) {
      if (p.hidden || p.missing || !p.hasGit) continue;
      try {
        for (const c of await d.readCommits(p.path, windowStart, extra)) {
          if (c.at <= limit) list.push({ sourceKey: c.key, kind: 'commit', tag: null, label: c.subject, projectPath: p.path, occurredAt: c.at, base: XP_COMMIT });
        }
      } catch (e) {
        errors.push({ project: p.name, message: e instanceof Error ? e.message : String(e) });
      }
    }
    scanErrors = errors;
    return list;
  };

  const readMissions = (): Candidate[] => [...repo.listMissions(d.db, false), ...repo.listMissions(d.db, true)]
    .filter((m): m is Mission & { doneAt: number } => m.doneAt !== null)
    .map((m) => ({ sourceKey: `mission:${m.id}`, kind: 'mission', tag: m.difficulty, label: m.title, projectPath: m.projectPath, occurredAt: m.doneAt, base: XP_MISSION[m.difficulty] }));

  const readDeploys = (): Candidate[] => d.deployments()
    .filter(({ deployment: x }) => x.production && x.state === 'READY')
    .map(({ path, deployment: x }) => ({ sourceKey: `deploy:${x.id}`, kind: 'deploy', tag: null, label: x.message ?? x.url, projectPath: path, occurredAt: x.readyAt ?? x.createdAt, base: XP_DEPLOY }));

  const run = async (commits: boolean) => {
    const first = repo.gamificationState(d.db).startedAt === null;
    repo.startGamification(d.db, now());
    const { startedAt, lastScanAt } = repo.gamificationState(d.db);
    const levelBefore = levelFor(repo.xpTotal(d.db));
    const candidates = [...readMissions(), ...readDeploys()];
    if (commits) {
      const windowStart = scanned && lastScanAt !== null ? lastScanAt - OVERLAP : now() - FULL_WINDOW;
      candidates.push(...await readGit(windowStart));
      scanned = true;
      repo.setLastScan(d.db, now());
    }
    let changed = false;
    d.db.exec('BEGIN');
    try {
      changed = insert(candidates, startedAt!);
      const s = stats();
      const fresh = ACHIEVEMENTS.filter((a) => s[a.metric] >= a.target && repo.unlockAchievement(d.db, a.id, now()));
      d.db.exec('COMMIT');
      changed ||= fresh.length > 0;
      if (!first) {
        const level = levelFor(repo.xpTotal(d.db));
        if (level > levelBefore) d.notify('info', `Nível ${level}`, `Rank atual: ${rankFor(level)}.`);
        for (const a of fresh) d.notify('info', `Conquista: ${a.name}`, a.description);
      }
    } catch (e) {
      d.db.exec('ROLLBACK');
      throw e;
    }
    if (changed || commits) d.emit({ type: 'gamification:updated', data: {} });
  };

  const sync: Engine['sync'] = (o) => {
    const next = tail.then(() => run(o?.commits ?? false));
    tail = next.catch(() => {});
    return next;
  };

  const profile = (): GamificationProfile => {
    const xp = repo.xpTotal(d.db);
    const level = levelFor(xp);
    const today = localDay(now());
    const days = repo.xpCountedDays(d.db);
    const from = addDays(today, -364);
    const byDay = new Map<string, HeatmapDay>();
    for (let i = 0; i < 365; i++) {
      const day = addDays(from, i);
      byDay.set(day, { day, commit: 0, mission: 0, deploy: 0, total: 0 });
    }
    for (const r of repo.xpHeatmap(d.db, from)) {
      const cell = byDay.get(r.day);
      if (cell) {
        cell[r.kind] += r.n;
        cell.total += r.n;
      }
    }
    const s = stats();
    const unlocked = new Map(repo.listAchievements(d.db).map((a) => [a.id, a.unlocked_at]));
    const state = repo.gamificationState(d.db);
    return {
      xp, level, rank: rankFor(level), levelStartXp: xpForLevel(level), nextLevelXp: xpForLevel(level + 1),
      streak: currentStreak(days, today), bestStreak: s.bestStreak,
      heatmap: [...byDay.values()], recent: repo.xpRecent(d.db, 30),
      achievements: ACHIEVEMENTS.map((a) => ({ id: a.id, name: a.name, description: a.description, progress: Math.min(s[a.metric], a.target), target: a.target, unlockedAt: unlocked.get(a.id) ?? null })),
      startedAt: state.startedAt, lastScanAt: state.lastScanAt, emailsConfigured: d.settings().gamificationEmails.length, scanErrors,
    };
  };

  const start = () => {
    void sync({ commits: true }).catch((e) => console.error('DEVHUB: gamificação falhou', e));
    const timer = setInterval(() => void sync({ commits: true }).catch(() => {}), SCAN_EVERY);
    const off = d.on((e) => {
      if (e.type === 'missions:updated' || e.type === 'deploy:updated') void sync().catch(() => {});
    });
    return () => {
      clearInterval(timer);
      off();
    };
  };

  return { sync, profile, start };
}
```

Check the real name and signature of the mission list function in `server/repo.ts` (around line 271) and use it. The event `changed || commits` always refreshes the client after a scan, so scan errors reach the Perfil.

- [ ] **Step 6: Run** `npx vitest run tests/unit/server/gamification` and `npx tsc --noEmit -p .`. Expected: PASS.

- [ ] **Step 7: Commit** with `feat(gamification): add commit reader and sync engine`.

---

### Task 3: Routes and wiring

**Files:**
- Create: `server/gamification/routes.ts`, `tests/unit/server/gamification/routes.test.ts`
- Modify: `server/services.ts`, `server/routes.ts`, `server/index.ts`

**Interfaces:**
- Consumes: `Engine` from Task 2.
- Produces: `GET /api/gamification/profile`, `POST /api/gamification/sync`, `Services.gamification?: Engine`.

- [ ] **Step 1: Write failing `routes.test.ts`** modelled on `tests/unit/server/missions/harness.ts`. Cover: unauthenticated GET is refused; GET returns a profile; POST runs a commit scan and returns the profile; without `services.gamification` both routes answer 503 with a pt-BR message; a real repository commit made after the first sync gives 10 XP through POST; the JSON body never contains the commit author's email; `PUT /api/settings` accepts `gamificationEmails` and rejects 11 items. Also test that a server without a database answers 503, following how the degraded mode is tested for other routes.

- [ ] **Step 2: Create `server/gamification/routes.ts`:**

```ts
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Services } from '../services.ts';

export function registerGamificationRoutes(app: FastifyInstance, s: Services): void {
  const down = (reply: FastifyReply) => reply.code(503).send({ error: 'unavailable', message: 'Gamificação indisponível.' });
  app.get('/api/gamification/profile', async (_req, reply) => (s.gamification ? s.gamification.profile() : down(reply)));
  app.post('/api/gamification/sync', async (_req, reply) => {
    if (!s.gamification) return down(reply);
    await s.gamification.sync({ commits: true });
    return s.gamification.profile();
  });
}
```

- [ ] **Step 3: Wire it.** Add `gamification?: Engine` to `Services`. Register the routes next to `registerMissionRoutes` in `server/routes.ts`, following the way that call receives services. In `server/index.ts`, after the deploy block and only with a database, build the engine:

```ts
const gamification = createEngine({
  db: store, emit: bus.emit, on: bus.on,
  projects: () => registry.list(),
  settings: () => repo.getSettings(store),
  deployments: () => deploy.poller ? linksForPoller().flatMap((l) => deploy.poller.info(l.projectPath).deployments.map((deployment) => ({ path: l.projectPath, deployment }))) : [],
  notify: (kind, title, body) => bus.emit({ type: 'notification', data: repo.createNotification(store, { kind, title, body }) }),
  readCommits,
});
stops.push(gamification.start());
```

`linksForPoller` stands for the expression already passed as `links` to `createPoller`; extract it to a local const and reuse it. Use the registry's real list method. `bus.emit` and `bus.on` must stay bound if they use `this`; `createBus` uses closures, so they are safe.

- [ ] **Step 4: Run** `npx vitest run tests/unit/server` and `npx tsc --noEmit -p .`. Expected: PASS.

- [ ] **Step 5: Commit** with `feat(gamification): serve profile and start the engine`.

---

### Task 4: Perfil app, chip and settings

**Files:**
- Create: `web/src/profile/store.ts`, `web/src/profile/Heatmap.tsx`, `web/src/profile/LevelChip.tsx`, `web/src/apps/Profile.tsx`, `tests/unit/web/profile.test.tsx`
- Modify: `web/src/lib/api.ts`, `web/src/lib/live.ts`, `web/src/apps/registry.tsx`, `web/src/shell/Topbar.tsx`, `web/src/apps/Settings.tsx`, `web/src/styles.css`, `tests/unit/web/apps.test.tsx`

**Interfaces:**
- Consumes: `GamificationProfile`, the two routes, `openApp('perfil')`.

- [ ] **Step 1: Write failing `tests/unit/web/profile.test.tsx`** in the style of `tests/unit/web/missions-board.test.tsx`. Cover:
  - rank, level and XP bar values render, and the bar has `role="progressbar"` with min, max and value;
  - streak and record render;
  - the heatmap renders 365 day cells, one tab stop, arrows move focus, and the summary line changes with hover and focus;
  - a cell's accessible name holds date and totals;
  - a `recent` event with `amount: 0` shows "teto diário";
  - a locked achievement shows `37/100`, an unlocked one its date;
  - Sincronizar calls the API and lists `scanErrors`;
  - a load failure shows the error and no profile;
  - with no events, an empty message appears;
  - `LevelChip` shows level and rank and opens the app; it renders nothing when the profile failed to load;
  - `handleEvent({ type: 'gamification:updated', data: {} })` reloads the store;
  - the Settings field saves one email per line and rejects over 10.

- [ ] **Step 2: Add to `api` in `web/src/lib/api.ts`,** following the file's request helper:

```ts
gamificationProfile: () => request<GamificationProfile>('GET', '/api/gamification/profile'),
gamificationSync: () => request<GamificationProfile>('POST', '/api/gamification/sync'),
```

- [ ] **Step 3: Create `web/src/profile/store.ts`:**

```ts
import { create } from 'zustand';
import type { GamificationProfile } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
let token = 0;

type ProfileStore = { profile: GamificationProfile | null; error: string | null; syncing: boolean; load(): Promise<void>; sync(): Promise<void> };

export const useProfile = create<ProfileStore>((set) => ({
  profile: null, error: null, syncing: false,
  async load() {
    const mine = ++token;
    try {
      const profile = await api.gamificationProfile();
      if (mine === token) set({ profile, error: null });
    } catch (e) {
      if (mine === token) set({ profile: null, error: message(e) });
    }
  },
  async sync() {
    const mine = ++token;
    set({ syncing: true });
    try {
      const profile = await api.gamificationSync();
      if (mine === token) set({ profile, error: null });
    } catch (e) {
      if (mine === token) set({ error: message(e) });
    } finally {
      set({ syncing: false });
    }
  },
}));
```

Add `case 'gamification:updated': void useProfile.getState().load(); break;` to `handleEvent`.

- [ ] **Step 4: Create `web/src/profile/Heatmap.tsx`:**

```tsx
import { useRef, useState } from 'react';
import type { HeatmapDay } from '../../../shared/types.ts';

const level = (n: number) => (n === 0 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : n <= 9 ? 3 : 4);
const date = (day: string) => day.split('-').reverse().join('/');
export const describeDay = (d: HeatmapDay) => `${date(d.day)}: ${d.total} eventos, ${d.commit} commits, ${d.mission} missões, ${d.deploy} deploys`;

export function Heatmap({ days }: { days: HeatmapDay[] }) {
  const [active, setActive] = useState(days.length - 1);
  const refs = useRef<(HTMLSpanElement | null)[]>([]);
  const lead = days.length ? new Date(`${days[0].day}T00:00:00Z`).getUTCDay() : 0;
  const go = (i: number) => {
    const next = Math.max(0, Math.min(days.length - 1, i));
    setActive(next);
    refs.current[next]?.focus();
  };
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    go(i + step);
  };
  return (
    <div className="heatmap">
      <div className="heatmap-grid" role="group" aria-label="Atividade do último ano">
        {Array.from({ length: lead }, (_, i) => <span key={`lead-${i}`} aria-hidden="true" />)}
        {days.map((d, i) => (
          <span
            key={d.day}
            ref={(el) => { refs.current[i] = el; }}
            role="img"
            className={`heat-cell heat-${level(d.total)}`}
            aria-label={describeDay(d)}
            tabIndex={i === active ? 0 : -1}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onKeyDown={(e) => onKey(e, i)}
          />
        ))}
      </div>
      {days[active] && <p className="heatmap-summary" aria-live="polite">{describeDay(days[active])}</p>}
    </div>
  );
}
```

CSS: `.heatmap-grid` is a CSS grid with `grid-template-rows: repeat(7, 12px)`, `grid-auto-flow: column`, `grid-auto-columns: 12px`, gap 3px, `overflow-x: auto`. `.heat-0` to `.heat-4` go from a dark surface to `var(--c)` (check the cyan token's name in `styles.css`). Focus outline uses the yellow token.

- [ ] **Step 5: Create `web/src/profile/LevelChip.tsx`:**

```tsx
import { useEffect } from 'react';
import { openApp } from '../shell/transitions.ts';
import { useProfile } from './store.ts';

export function LevelChip() {
  const profile = useProfile((s) => s.profile);
  useEffect(() => {
    void useProfile.getState().load();
  }, []);
  if (!profile) return null;
  return <button className="chip" aria-label={`Perfil: nível ${profile.level}, ${profile.rank}`} onClick={() => openApp('perfil')}>NV <b>{profile.level}</b> {profile.rank}</button>;
}
```

Place it in `Topbar.tsx` before `<KeepAwakeChip />`.

- [ ] **Step 6: Create `web/src/apps/Profile.tsx`.** Layout, top to bottom: header with rank as heading, level, `XP total` and a `role="progressbar"` from `levelStartXp` to `nextLevelXp`; streak and record; `<Heatmap days={profile.heatmap} />`; "Eventos recentes"; "Conquistas"; Sincronizar button with `disabled={syncing}`. Rules:
  - Call `load()` on mount.
  - Recent rows show kind in Portuguese (Commit, Missão, Deploy), label, project name from the path's last segment, `toLocaleString('pt-BR')` and `+N XP`, or "teto diário" when `amount === 0`.
  - Achievements show name, description and either `Desbloqueada em <data>` or `progress/target`.
  - Empty state when `recent` is empty: "Nenhum evento ainda. Faça um commit ou conclua uma missão."
  - `scanErrors` list under the button: `<projeto>: <mensagem>`.
  - Load failure: show `error` in the existing app error style, with no profile content.

In `registry.tsx`, replace the `future('perfil', …)` line with `{ id: 'perfil', title: 'Perfil', icon: 'user', stage: 'E5', singleton: true, size: { w: 0.62, h: 0.84 }, component: ProfileApp }` and update `tests/unit/web/apps.test.tsx`.

- [ ] **Step 7: Add a "Perfil" section to `Settings.tsx`** using the textarea pattern of `ProjectsSettings`: label "Outros emails de autor dos seus commits, um por linha.", save on blur with `update({ gamificationEmails })`, trimming and dropping blanks. With over 10 lines, do not save and call `notify('error', 'Muitos emails', 'Use no máximo 10 emails.')`.

- [ ] **Step 8: Run** `npx vitest run tests/unit/web`, `npx tsc --noEmit -p .` and `npm run build`. Expected: PASS.

- [ ] **Step 9: Commit** with `feat(profile): add Perfil app, level chip and author emails`.

---

### Task 5: E2E, checklist and README

**Files:**
- Create: `tests/e2e/e5a.spec.ts`, `docs/e5a-gamificacao.md`
- Modify: `README.md`

- [ ] **Step 1: Write `tests/e2e/e5a.spec.ts`** using `bootToDesktop`, `setupGitRepo` and `win` from `tests/e2e/helpers.ts`. Read `helpers.ts` first. Tests:
  1. POST `/api/gamification/sync` once so the game has started. Commit in the temporary repository with a unique subject, refresh the registry the way `e4b.spec.ts` does, open Perfil with Ctrl+K, click Sincronizar, and expect the subject and `+10 XP` (or "teto diário" if the test data already filled the cap) in the recent list. Expect `Primeiro Commit` unlocked.
  2. Create a mission through the API, move it to `done`, sync, and read the profile. Expect one `mission` event. Move out and back, sync, and expect the same XP.
  3. `page.reload()`, boot again, and expect the Perfil to show the same XP and chip.

  Process restart persistence is covered by the file database test of Task 2.

- [ ] **Step 2: Run** `npx playwright test tests/e2e/e5a.spec.ts`. Expected: PASS.

- [ ] **Step 3: Write `docs/e5a-gamificacao.md`** in pt-BR, in the shape of `docs/e4b-missoes.md`: restart DEVHUB, see level chip, confirm heatmap shows the past year with 0 XP, commit in a real project outside DEVHUB and press Sincronizar, finish a mission, check notification, check that a commit by another author gives no XP, add an alternate email, check keyboard use of the heatmap, restart and confirm data remains.

- [ ] **Step 4: Update `README.md`** to list the Perfil app and E5a in the delivery line.

- [ ] **Step 5: Run** the full gate: `npx tsc --noEmit -p .`, `npx vitest run`, `npm run build`, `npx playwright test`. Expected: all pass.

- [ ] **Step 6: Commit** with `test(profile): cover gamification end to end and add checklist`.
