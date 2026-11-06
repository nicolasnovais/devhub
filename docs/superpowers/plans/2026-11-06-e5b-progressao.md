# E5b Progressão Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add quests, boss HP, an automatic skill tree and an 8-stage evolving 3D core on top of the E5a ledger.

**Architecture:** Pure rules live in `shared/gamification.ts`. A new `server/gamification/progress.ts` settles quests, bosses and skill tiers inside the engine transaction. The profile payload carries the new views; the Perfil app gets tabs, and the scene reads `rankIndex` through `useScene`.

**Tech Stack:** Node 24 native TS, node:sqlite, Fastify 5, React 19, Zustand, Three.js, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-06-e5b-progressao-design.md`

## Global Constraints

- Branch `e5b-progressao`, stacked on `e5a-gamificacao`. Never merge or push without the user's approval.
- UI text in pt-BR, body text at least 13 px, Cyberpunk palette unchanged.
- Quest and boss events never count as activity: no heatmap, streak or daily cap.
- XP is never removed. Git reads stay read-only.
- Windows path literals in tests: verify double backslashes on disk.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Shared rules

**Files:**
- Modify: `shared/gamification.ts`, `shared/types.ts`
- Test: `tests/unit/shared/gamification.test.ts`

**Interfaces:**
- Produces: `ActivityKind`, `XpKind`, `weekStart(day)`, `pickQuests(key, pool, n)`, `DAILY_QUESTS`, `WEEKLY_QUESTS`, `XP_QUEST`, `XP_BOSS_BONUS`, `bossHp(i)`, `SkillId`, `SKILLS`, `classifyPath(path)`, `skillsOf(paths)`, `SKILL_TIERS`, `tierFor(points)`, `rankIndex(level)`; types `QuestView`, `BossView`, `SkillView`; `GamificationProfile` gains `rankIndex`, `quests`, `bosses`, `skills`; `XpEvent.kind` gains `quest`, `boss`.

- [ ] **Step 1: Write failing tests**

```ts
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
```

- [ ] **Step 2: Run `npx vitest run tests/unit/shared/gamification.test.ts`.** Expected: FAIL, missing exports.

- [ ] **Step 3: Implement**

```ts
export type ActivityKind = 'commit' | 'mission' | 'deploy';
export type XpKind = ActivityKind | 'quest' | 'boss';
export const DAILY_CAP: Record<ActivityKind, number> = { commit: 100, mission: 300, deploy: 90 };
export const XP_QUEST = { day: 25, week: 100 } as const;
export const XP_BOSS_BONUS = 100;

export type QuestPeriod = 'day' | 'week';
export type QuestMetric = 'commits' | 'missions' | 'hardMissions' | 'deploys' | 'commitProjects' | 'activeDays';
export type QuestDef = { id: string; title: string; metric: QuestMetric; target: number };
export const DAILY_QUESTS: QuestDef[] = [ /* 5 rows of spec 4.1 */ ];
export const WEEKLY_QUESTS: QuestDef[] = [ /* 6 rows of spec 4.1 */ ];

export function weekStart(day: string): string {
  const offset = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -offset);
}
const fnv1a = (s: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
};
/** Deterministic: the same key always yields the same quests. */
export function pickQuests(key: string, pool: QuestDef[], n: number): QuestDef[] {
  const list = [...pool];
  let h = fnv1a(key);
  for (let i = list.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    const j = h % (i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list.slice(0, n);
}

export function bossHp(i: { subtasks: number; subtasksDone: number; commits: number; deploys: number }) {
  const maxHp = 100 + 25 * i.subtasks;
  const hp = Math.max(0, maxHp - (25 * i.subtasksDone + 5 * i.commits + 15 * i.deploys));
  return { hp, maxHp, vulnerable: hp === 0 };
}

export type SkillId = 'tests' | 'docs' | 'infra' | 'data' | 'backend' | 'frontend';
export const SKILLS: { id: SkillId; name: string; tiers: [string, string, string, string, string] }[] = [ /* six branches, five names each */ ];
export const SKILL_TIERS = [10, 50, 150, 400, 1000];
export const tierFor = (points: number): number => SKILL_TIERS.filter((t) => points >= t).length;
export function classifyPath(path: string): SkillId | null { /* spec 6.1, first rule wins, on lower-cased forward-slash segments */ }
export const skillsOf = (paths: string[]): SkillId[] => [...new Set(paths.map(classifyPath).filter((s): s is SkillId => s !== null))];
export const rankIndex = (level: number): number => RANKS.filter((r) => r.level <= level).length - 1;
```

`shared/types.ts` gains:

```ts
export type QuestView = { id: string; period: 'day' | 'week'; title: string; progress: number; target: number; xp: number; endsOn: string; completedAt: number | null };
export type BossView = { missionId: number; title: string; projectPath: string | null; hp: number; maxHp: number; vulnerable: boolean };
export type SkillView = { id: string; name: string; points: number; tier: number; tierName: string | null; nextAt: number | null; tiers: string[] };
```

- [ ] **Step 4: Run the test, then `npm run typecheck`.** Expected: PASS for tests; typecheck reports only the profile fields, fixed in Task 3.

- [ ] **Step 5: Commit** `feat(gamification): add quest, boss, skill and rank rules`.

### Task 2: Migration, repo and scan

**Files:**
- Modify: `server/db.ts`, `server/repo.ts`, `server/gamification/scan.ts`
- Test: `tests/unit/server/gamification/repo.test.ts`, `scan.test.ts`

**Interfaces:**
- Produces: `repo.insertQuest(db, q)`, `repo.questsFrom(db, day)`, `repo.completeQuest(db, key, id, now)`, `repo.questProgress(db, metric, from, to)`, `repo.bossActivity(db, projectPath, from, to)`, `repo.fillCommitSkills(db, key, json)`, `repo.skillPoints(db)`, `repo.skillTiers(db)`, `repo.setSkillTier(db, id, tier)`; `NewXpEvent.skills?: string | null`; `ScannedCommit.skills: SkillId[]`; `xpCounts` gains `bossKills`, `quests`, and `hardMissions` is not part of it.

- [ ] **Step 1: Write failing tests.** Migration: a DB at the previous version with one row keeps it after `openDb` and accepts `kind = 'quest'`. `xpHeatmap`, `xpCountedDays` ignore quest and boss rows; `xpTotal` and `xpRecent` include them. `questProgress` covers each metric inside the date range. `bossActivity` filters by project and time, and `null` means any project. `readCommits` on a real repo returns `skills` for a commit touching `a.css` and `README.md`.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement.** Append this migration:

```sql
CREATE TABLE xp_events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT, source_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('commit', 'mission', 'deploy', 'quest', 'boss')),
  tag TEXT, label TEXT NOT NULL, project_key TEXT, project_path TEXT,
  occurred_at INTEGER NOT NULL, day TEXT NOT NULL, counted INTEGER NOT NULL, amount INTEGER NOT NULL, skills TEXT
);
INSERT INTO xp_events_new (id, source_key, kind, tag, label, project_key, project_path, occurred_at, day, counted, amount)
  SELECT id, source_key, kind, tag, label, project_key, project_path, occurred_at, day, counted, amount FROM xp_events;
DROP TABLE xp_events;
ALTER TABLE xp_events_new RENAME TO xp_events;
CREATE INDEX xp_events_day ON xp_events (day);
CREATE INDEX xp_events_kind_day ON xp_events (kind, day);
CREATE TABLE quests (
  period_key TEXT NOT NULL, quest_id TEXT NOT NULL, period TEXT NOT NULL, title TEXT NOT NULL, metric TEXT NOT NULL,
  target INTEGER NOT NULL, xp INTEGER NOT NULL, from_day TEXT NOT NULL, to_day TEXT NOT NULL, completed_at INTEGER,
  PRIMARY KEY (period_key, quest_id)
);
CREATE TABLE skill_tiers (skill TEXT PRIMARY KEY, tier INTEGER NOT NULL);
```

Activity queries add `kind IN ('commit','mission','deploy')`. `readCommits` runs `git -c core.quotepath=off --no-optional-locks log … --name-only --format=%x1e%ae%x1f%at%x1f%s%x1f --`; each `\x1e` record splits on `\x1f`, and the fourth field holds the file lines passed to `skillsOf`.

- [ ] **Step 4: Run the tests.** Expected: PASS, including existing scan tests.

- [ ] **Step 5: Commit** `feat(gamification): migrate ledger and read commit files`.

### Task 3: Settling progress in the engine

**Files:**
- Create: `server/gamification/progress.ts`
- Modify: `server/gamification/engine.ts`, `shared/gamification.ts` (4 achievements, metrics `bossKills`, `quests`)
- Test: `tests/unit/server/gamification/progress.test.ts`, `engine.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces: `settleQuests(db, now): QuestDone[]`, `settleBosses(db, missions, startedAt, now): string[]`, `settleSkills(db): { name: string; tierName: string }[]`, `questViews(db, today)`, `bossViews(db, missions, now)`, `skillViews(db)`.

- [ ] **Step 1: Write failing tests** for: three daily and two weekly quests exist after a sync; a quest completes once and pays its XP; a commit dated yesterday and read today completes yesterday's quest; quest XP stays out of the heatmap; boss HP falls with subtasks and project commits; other projects do not count, and a boss without project takes any commit; a boss done at HP zero pays 100 XP once; a boss done with HP left pays nothing; damage stops at `doneAt`; a subtask toggle emits `gamification:updated`; commit rows with null `skills` are filled on re-read; the first skill pass is silent and a later tier notifies; a sync without commits does not touch tiers; achievements `boss-kill-1` and `quest-10` unlock.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement.** In `run`, inside the transaction, after `insert`:

```ts
const started = repo.gamificationState(d.db).startedAt!;
const missions = [...repo.listMissions(d.db, false), ...repo.listMissions(d.db, true)];
const quests = settleQuests(d.db, now());
const slain = settleBosses(d.db, missions, started, now());
const tiers = scan ? settleSkills(d.db) : [];
```

These run before achievements so `quests` and `bossKills` are current. `changed` also becomes true when quests were created or completed, a boss paid, or a tier rose. After commit, `bossKey = JSON.stringify(bossViews(...))` is compared with the last value and emits on a change. Notifications follow the existing `!first` rule. `insert` calls `repo.fillCommitSkills` for an existing commit key. Candidates carry `skills`.

Existing engine tests that assert exact XP adapt by reading `repo.xpTotalOf(db, kinds)` or by summing activity kinds, because random quests may now pay a bonus.

- [ ] **Step 4: Run `npx vitest run tests/unit/server tests/unit/shared` and `npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(gamification): settle quests, bosses and skills`.

### Task 4: Perfil tabs and mission HP

**Files:**
- Create: `web/src/profile/QuestsTab.tsx`, `BossesTab.tsx`, `SkillsTab.tsx`
- Modify: `web/src/apps/Profile.tsx`, `web/src/profile/store.ts`, `web/src/missions/Board.tsx`, `web/src/styles.css`
- Test: `tests/unit/web/profile.test.tsx`

**Interfaces:**
- Consumes: `QuestView`, `BossView`, `SkillView`, `profile.rankIndex`.
- Produces: tabs `Resumo`, `Quests`, `Chefes`, `Skills`, `Conquistas` with `role="tab"`; `.hp-bar` on boss cards.

- [ ] **Step 1: Write failing tests:** Sincronizar renders in the header; arrow keys move between tabs; Quests shows progress and XP; Chefes shows HP and "Vulnerável"; Skills shows six branches; events show Quest and Chefe labels; a boss card shows `hp/maxHp` and a board without a profile shows none.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the header, tablist with roving `tabIndex`, the three tabs, and the card bar. Clicking a boss calls `openMissions()` and sets `useMissions.setState({ selected: missionId })`.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(profile): add tabs, quests, bosses and skills`.

### Task 5: Evolving core

**Files:**
- Create: `web/src/scene/stages.ts`
- Modify: `web/src/scene/CoreScene.ts`, `web/src/scene/store.ts`, `web/src/scene/SceneHost.tsx`, `web/src/profile/store.ts`
- Test: `tests/unit/web/stages.test.ts`, `tests/unit/web/profile.test.tsx`

**Interfaces:**
- Produces: `CORE_STAGES: { rings: number; lit: number; light: number; cyanStrip: boolean; secondStrip: boolean; crown: boolean }[]`; `CoreScene.setStage(n)`, `CoreScene.rankUp(n)`; `useScene` gains `stage`, `rankUps`, `setStage(n)`, `rankUp(n)`.

- [ ] **Step 1: Write failing tests:** the table has 8 stages matching the spec and never shrinks; first profile load calls `setStage`; a rank rise calls `rankUp`; XP without a rise pulses; equal XP does nothing.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Ring radii stay 1.45, 1.75, 2.05 and add 1.6, 1.9, 2.2; a larger ring would cut the floor at y ≈ -2.2. Build all rings, 760 lit cells, the second strip and the crown once, then control `visible` and `lit.count`. The lit-color loop uses `lit.count`. `rankUp` holds the pulse for 3 s and scales the new ring from 0; with reduced motion it only applies the stage. `SceneHost` applies `useScene.getState().stage` after creating the scene and subscribes to `stage` and `rankUps`.
- [ ] **Step 4: Run the tests and `npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(scene): evolve the core with the rank`.

### Task 6: E2E, checklist and full gate

**Files:**
- Create: `tests/e2e/e5b.spec.ts`, `docs/e5b-progressao.md`

- [ ] **Step 1: Write E2E:** Perfil shows five quests; a boss mission loses HP when a subtask is ticked; Skills lists six branches; Sincronizar is in the viewport without scrolling.
- [ ] **Step 2: Capture screenshots of stages 0 and 7** on a demo server with a temporary `DEVHUB_DATA` and `--use-angle=d3d11`, and inspect them.
- [ ] **Step 3: Write the manual checklist** in pt-BR.
- [ ] **Step 4: Run** `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`. Expected: all exit 0.
- [ ] **Step 5: Commit** `test(profile): cover E5b end to end and add checklist`.
