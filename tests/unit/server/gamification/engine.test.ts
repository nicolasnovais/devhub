import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBus } from '../../../../server/bus.ts';
import { createEngine } from '../../../../server/gamification/engine.ts';
import { GitError } from '../../../../server/git/run.ts';
import type { ScannedCommit } from '../../../../server/gamification/scan.ts';
import { openDb, type Db } from '../../../../server/db.ts';
import * as repo from '../../../../server/repo.ts';
import { ACHIEVEMENTS, localDay, type QuestDef } from '../../../../shared/gamification.ts';
import { QUEST_POOLS, type QuestPools } from '../../../../server/gamification/progress.ts';
import { DEFAULT_SETTINGS, type Deployment, type MissionCreate, type MissionDifficulty, type Project, type WsEvent } from '../../../../shared/types.ts';

const DAY = 86_400_000;
const NOW = new Date(2026, 10, 5, 12, 0, 0).getTime();
const proj = (name: string, o: Partial<Project> = {}): Project => ({ path: `C:/p/${name}`, name, stack: 'node', tags: [], hasGit: true, isProject: true, scripts: {}, readme: '', hidden: false, pinned: false, extra: false, missing: false, workspaceId: null, git: null, gitError: null, ...o }) as Project;
const dep = (id: string, o: Partial<Deployment> = {}): Deployment => ({ id, url: `https://${id}.app`, state: 'READY', production: true, branch: 'main', sha: null, message: `deploy ${id}`, createdAt: NOW + 1000, readyAt: NOW + 2000, ...o });

type Setup = { bus?: ReturnType<typeof createBus>; notify?: (title: string) => void; db?: Db; projects?: Project[]; commits?: Record<string, ScannedCommit[] | Error>; deployments?: { path: string; deployment: Deployment }[]; emails?: string[]; read?: (p: string, since: number, extra: string[]) => Promise<ScannedCommit[]>; quests?: QuestPools };

function setup(o: Setup = {}) {
  const db = o.db ?? openDb(':memory:');
  const s = { now: NOW, projects: o.projects ?? [proj('a')], commits: o.commits ?? {}, deployments: o.deployments ?? [], emails: o.emails ?? [] };
  const events: WsEvent[] = [];
  const notes: { kind: string; title: string }[] = [];
  const logged: unknown[] = [];
  const reads: { path: string; since: number; extra: string[] }[] = [];
  const engine = createEngine({
    db,
    emit: (e) => events.push(e),
    on: o.bus ? o.bus.on : () => () => {},
    projects: () => s.projects,
    settings: () => ({ ...DEFAULT_SETTINGS, gamificationEmails: s.emails }),
    deployments: () => s.deployments,
    notify: (kind, title) => {
      o.notify?.(title);
      notes.push({ kind, title });
    },
    log: (e) => logged.push(e),
    readCommits: async (path, since, extra) => {
      reads.push({ path, since, extra });
      if (o.read) return o.read(path, since, extra);
      const v = s.commits[path];
      if (v instanceof Error) throw v;
      return v ?? [];
    },
    now: () => s.now,
    questPools: o.quests ?? { day: [], week: [] },
  });
  return { db, s, engine, events, notes, reads, logged };
}
const commit = (key: string, at: number): ScannedCommit => ({ key, subject: `c ${key}`, at, skills: [] });
const many = (n: number, at = NOW + 1000) => Array.from({ length: n }, (_, i) => commit(`k${i}`, at + i * 1000));

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('commits', () => {
  it('treats commits before the first sync as history', async () => {
    const t = setup({ commits: { 'C:/p/a': [commit('old', NOW - DAY)] } });
    await t.engine.sync({ commits: true });
    const p = t.engine.profile();
    expect(p.xp).toBe(0);
    expect(p.startedAt).toBe(NOW);
    expect(p.heatmap.at(-2)).toMatchObject({ commit: 1 });
    expect(p.recent).toEqual([]);
  });

  it('awards 10 XP once per commit', async () => {
    const t = setup();
    await t.engine.sync({ commits: true });
    t.s.commits['C:/p/a'] = [commit('x', NOW + 1000)];
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().xp).toBe(10);
    const before = t.events.length;
    t.notes.length = 0;
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().xp).toBe(10);
    expect(t.notes).toEqual([]);
    expect(t.events.length).toBe(before); // nothing changed: no refresh
  });

  it('caps commit XP at 100 a day but keeps the commit counted', async () => {
    const t = setup();
    await t.engine.sync({ commits: true });
    t.s.commits['C:/p/a'] = many(11);
    await t.engine.sync({ commits: true });
    const p = t.engine.profile();
    expect(p.xp).toBe(100);
    expect(p.recent).toHaveLength(11);
    expect(p.recent.filter((e) => e.amount === 0)).toHaveLength(1);
  });

  it('ignores a commit dated more than a day ahead', async () => {
    const t = setup();
    await t.engine.sync({ commits: true });
    t.s.commits['C:/p/a'] = [commit('future', NOW + DAY + 60_000)];
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().recent).toEqual([]);
  });

  it('reports a failing project and still reads the next one', async () => {
    const t = setup({ projects: [proj('a'), proj('b')], commits: { 'C:/p/a': new Error('boom'), 'C:/p/b': [commit('b1', NOW + 1000)] } });
    await t.engine.sync({ commits: true });
    t.s.now = NOW + 1;
    await t.engine.sync({ commits: true });
    const p = t.engine.profile();
    expect(p.scanErrors).toEqual([{ project: 'a', message: 'Não foi possível ler o histórico deste projeto.' }]);
    expect(t.logged).toHaveLength(2); // the original error stays in the log
    expect(p.xp).toBe(10);
  });

  it('skips hidden, missing and non-git projects', async () => {
    const t = setup({ projects: [proj('h', { hidden: true }), proj('m', { missing: true }), proj('n', { hasGit: false }), proj('ok')] });
    await t.engine.sync({ commits: true });
    expect(t.reads.map((r) => r.path)).toEqual(['C:/p/ok']);
  });

  it('never overlaps two simultaneous syncs', async () => {
    let active = 0;
    let max = 0;
    const t = setup({
      projects: [proj('a'), proj('b')],
      read: async () => {
        active++;
        max = Math.max(max, active);
        await new Promise((r) => setTimeout(r, 15));
        active--;
        return [];
      },
    });
    const first = t.engine.sync({ commits: true });
    await new Promise((r) => setTimeout(r, 5));
    await Promise.all([first, t.engine.sync({ commits: true })]);
    expect(max).toBe(1);
    expect(t.reads).toHaveLength(4);
  });

  it('uses a 365 day window first, then lastScanAt minus 14 days', async () => {
    const t = setup();
    await t.engine.sync({ commits: true });
    t.s.now = NOW + 3_600_000;
    await t.engine.sync({ commits: true });
    expect(t.reads[0].since).toBe(NOW - 365 * DAY);
    expect(t.reads[1].since).toBe(NOW - 14 * DAY);
  });

  it('passes the configured emails and skips git without commits: true', async () => {
    const t = setup({ emails: ['me@x.y'] });
    await t.engine.sync();
    expect(t.reads).toEqual([]);
    await t.engine.sync({ commits: true });
    expect(t.reads[0].extra).toEqual(['me@x.y']);
    expect(t.engine.profile().emailsConfigured).toBe(1);
  });
});

describe('missions', () => {
  it('gives mission XP once, even after leaving and re-entering done', async () => {
    const t = setup();
    await t.engine.sync();
    const m = repo.createMission(t.db, { title: 'm', difficulty: 'hard', column: 'done' }, NOW + 1000);
    await t.engine.sync();
    expect(t.engine.profile().xp).toBe(80);
    repo.moveMission(t.db, m.id, 'todo', null, NOW + 2000);
    await t.engine.sync();
    repo.moveMission(t.db, m.id, 'done', null, NOW + 3000);
    await t.engine.sync();
    expect(t.engine.profile().xp).toBe(80);
    repo.deleteMission(t.db, m.id);
    await t.engine.sync();
    expect(t.engine.profile().xp).toBe(80);
  });

  it('treats missions finished before the start as history', async () => {
    const t = setup();
    repo.createMission(t.db, { title: 'old', difficulty: 'boss', column: 'done' }, NOW - DAY);
    await t.engine.sync();
    expect(t.engine.profile().xp).toBe(0);
  });

  it('awards the remainder when the daily cap is near', async () => {
    const t = setup();
    await t.engine.sync();
    for (let i = 0; i < 3; i++) repo.createMission(t.db, { title: `h${i}`, difficulty: 'hard', column: 'done' }, NOW + 1000 + i); // 240
    repo.createMission(t.db, { title: 'e', difficulty: 'easy', column: 'done' }, NOW + 2000); // 20 -> 260
    repo.createMission(t.db, { title: 'e2', difficulty: 'easy', column: 'done' }, NOW + 2001); // 20 -> 280
    await t.engine.sync();
    expect(t.engine.profile().xp).toBe(280);
    repo.createMission(t.db, { title: 'm', difficulty: 'medium' as MissionDifficulty, column: 'done' }, NOW + 3000);
    await t.engine.sync();
    expect(t.engine.profile().xp).toBe(300);
  });
});

describe('deploys', () => {
  it('counts only production READY deployments, at readyAt or createdAt', async () => {
    const t = setup();
    await t.engine.sync();
    t.s.deployments = [
      { path: 'C:/p/a', deployment: dep('ok') },
      { path: 'C:/p/a', deployment: dep('preview', { production: false }) },
      { path: 'C:/p/a', deployment: dep('err', { state: 'ERROR' }) },
      { path: 'C:/p/a', deployment: dep('noready', { readyAt: null, createdAt: NOW + 5000 }) },
      { path: 'C:/p/a', deployment: dep('old', { readyAt: NOW - DAY }) },
    ];
    await t.engine.sync();
    const p = t.engine.profile();
    expect(p.xp).toBe(60);
    expect(p.recent.map((e) => e.occurredAt).sort()).toEqual([NOW + 2000, NOW + 5000]);
  });
});

describe('notifications and events', () => {
  it('notifies level-ups and achievements once, never on the first sync', async () => {
    const t = setup({ commits: { 'C:/p/a': many(10) } });
    await t.engine.sync({ commits: true });
    expect(t.notes).toEqual([]);
    expect(t.engine.profile().xp).toBe(100);
    const u = setup();
    await u.engine.sync();
    u.s.commits['C:/p/a'] = many(10);
    await u.engine.sync({ commits: true });
    expect(u.notes.map((n) => n.title).sort()).toEqual(['Conquista: Primeiro Commit', 'Nível 2']);
    u.notes.length = 0;
    await u.engine.sync({ commits: true });
    expect(u.notes).toEqual([]);
  });

  it('emits gamification:updated only when something changed (no scan)', async () => {
    const t = setup();
    await t.engine.sync();
    expect(t.events).toEqual([]);
    repo.createMission(t.db, { title: 'm', column: 'done' }, NOW + 1000);
    await t.engine.sync();
    expect(t.events).toEqual([{ type: 'gamification:updated', data: {} }]);
    await t.engine.sync();
    expect(t.events).toHaveLength(1);
  });
});

describe('profile', () => {
  it('has 365 heatmap days ending today, zero where empty', async () => {
    const t = setup();
    await t.engine.sync();
    const h = t.engine.profile().heatmap;
    expect(h).toHaveLength(365);
    expect(h.at(-1)!.day).toBe(localDay(NOW));
    expect(h.every((d) => d.total === 0)).toBe(true);
  });

  it('reports level data and streak', async () => {
    const t = setup({ commits: { 'C:/p/a': many(10) } });
    await t.engine.sync({ commits: true });
    t.s.commits['C:/p/a'] = many(10);
    const p = t.engine.profile();
    expect(p).toMatchObject({ xp: 100, level: 2, rank: 'Novato', levelStartXp: 100, nextLevelXp: 300, streak: 1, bestStreak: 1 });
    expect(p.achievements.find((a) => a.id === 'commit-1')!.unlockedAt).toBe(NOW);
    expect(p.achievements.find((a) => a.id === 'commit-100')).toMatchObject({ progress: 10, target: 100, unlockedAt: null });
  });

  it('keeps everything after reopening a file database', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-gam-'));
    dirs.push(dir);
    const file = join(dir, 'x.db');
    const db1 = openDb(file);
    const t1 = setup({ db: db1, commits: { 'C:/p/a': many(3) } });
    await t1.engine.sync({ commits: true });
    t1.s.commits['C:/p/a'] = many(3);
    await t1.engine.sync({ commits: true });
    const before = t1.engine.profile();
    db1.close();
    const t2 = setup({ db: openDb(file) });
    const after = t2.engine.profile();
    expect(after.xp).toBe(before.xp);
    expect(after.recent).toEqual(before.recent);
    expect(after.achievements).toEqual(before.achievements);
    t2.db.close();
  });
});

describe('scan windows per project', () => {
  const since = (t: ReturnType<typeof setup>, path: string) => t.reads.filter((r) => r.path === path).map((r) => r.since);
  const FULL = NOW - 365 * DAY;
  const INC = NOW - 14 * DAY;

  it('gives a new project the full window while old ones use the short one', async () => {
    const t = setup();
    await t.engine.sync({ commits: true });
    t.s.projects = [proj('a'), proj('b')];
    await t.engine.sync({ commits: true });
    expect(since(t, 'C:/p/a')).toEqual([FULL, INC]);
    expect(since(t, 'C:/p/b')).toEqual([FULL]);
  });

  it('rereads the full year when the email list changes', async () => {
    const t = setup({ emails: ['a@b.c'] });
    await t.engine.sync({ commits: true });
    await t.engine.sync({ commits: true });
    t.s.emails = ['a@b.c', 'second@b.c'];
    await t.engine.sync({ commits: true });
    await t.engine.sync({ commits: true });
    expect(since(t, 'C:/p/a')).toEqual([FULL, INC, FULL, INC]);
  });

  it('retries the full window after a failed first read', async () => {
    const t = setup({ commits: { 'C:/p/a': new Error('timeout') } });
    await t.engine.sync({ commits: true });
    t.s.commits['C:/p/a'] = [];
    await t.engine.sync({ commits: true });
    await t.engine.sync({ commits: true });
    expect(since(t, 'C:/p/a')).toEqual([FULL, FULL, INC]);
  });

  it('shows only authored pt-BR text for scan failures, and logs the original', async () => {
    const dubious = new GitError('failed', 'x', "fatal: detected dubious ownership in repository\n\tgit config --global --add safe.directory C:/p/a");
    const t = setup({ projects: [proj('a'), proj('b'), proj('c')], commits: { 'C:/p/a': dubious, 'C:/p/b': new GitError('timeout', 'O git passou do tempo limite: log.'), 'C:/p/c': new GitError('failed', 'fatal: bad object 123', 'fatal: bad object 123') } });
    await t.engine.sync({ commits: true });
    const msgs = t.engine.profile().scanErrors.map((e) => e.message);
    expect(msgs).toEqual(['O git recusou esta pasta porque ela pertence a outro usuário do Windows.', 'O git passou do tempo limite: log.', 'Não foi possível ler o histórico deste projeto.']);
    for (const m of msgs) expect(m).not.toMatch(/fatal|git config|safe\.directory/);
    expect(t.logged).toHaveLength(3);
  });

  it('falls back to the short window when the full read times out, and still reports it', async () => {
    const T = new GitError('timeout', 'O git passou do tempo limite: log.');
    const t = setup({
      read: async (_p, since) => {
        if (since < NOW - 100 * DAY) throw T;
        return since >= NOW - 14 * DAY - 1 ? [commit('late', NOW + 1000)] : [];
      },
    });
    await t.engine.sync({ commits: true }); // first run: no lastScanAt, nothing to fall back to
    expect(t.reads.map((r) => r.since)).toEqual([NOW - 365 * DAY]);
    t.s.now = NOW + 3_600_000;
    await t.engine.sync({ commits: true });
    expect(t.reads.map((r) => r.since)).toEqual([NOW - 365 * DAY, t.s.now - 365 * DAY, NOW - 14 * DAY]);
    expect(t.engine.profile().xp).toBe(10);
    expect(t.engine.profile().scanErrors).toHaveLength(1);
  });

  it('forgets the full-read mark of a project that left the list', async () => {
    const t = setup();
    await t.engine.sync({ commits: true });
    t.s.projects = [];
    await t.engine.sync({ commits: true });
    t.s.projects = [proj('a')];
    await t.engine.sync({ commits: true });
    expect(t.reads.map((r) => r.since === NOW - 365 * DAY || r.since === t.s.now - 365 * DAY)).toEqual([true, true]);
  });

  it('counts an unhidden project as new, and a first run without projects reads nothing yet', async () => {
    const t = setup({ projects: [] });
    await t.engine.sync({ commits: true });
    t.s.projects = [proj('a')];
    await t.engine.sync({ commits: true });
    t.s.projects = [proj('a', { hidden: true })];
    await t.engine.sync({ commits: true });
    t.s.projects = [proj('a')];
    await t.engine.sync({ commits: true });
    expect(since(t, 'C:/p/a')).toEqual([FULL, FULL]);
  });

  it('does not mark a project as read when the batch failed', async () => {
    const t = setup({ commits: { 'C:/p/a': [commit('commit:boom', NOW + 1000)] } });
    t.db.exec("CREATE TRIGGER boom BEFORE INSERT ON xp_events WHEN NEW.source_key = 'commit:boom' BEGIN SELECT RAISE(ABORT, 'boom'); END");
    await expect(t.engine.sync({ commits: true })).rejects.toThrow('boom');
    t.db.exec('DROP TRIGGER boom');
    await t.engine.sync({ commits: true });
    expect(since(t, 'C:/p/a')).toEqual([FULL, FULL]);
  });
});

describe('failures and queue', () => {
  it('rolls the whole batch back, then recovers on the next sync', async () => {
    const t = setup({ commits: { 'C:/p/a': [commit('ok1', NOW + 1000), commit('commit:boom', NOW + 2000)] } });
    t.db.exec("CREATE TRIGGER boom BEFORE INSERT ON xp_events WHEN NEW.source_key = 'commit:boom' BEGIN SELECT RAISE(ABORT, 'boom'); END");
    await expect(t.engine.sync({ commits: true })).rejects.toThrow('boom');
    expect(t.engine.profile()).toMatchObject({ xp: 0, startedAt: null, lastScanAt: null });
    expect(repo.hasXpEvent(t.db, 'ok1')).toBe(false);
    t.db.exec('DROP TRIGGER boom');
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().xp).toBe(20);
  });

  it('keeps a notification failure from hiding the committed result', async () => {
    const t = setup({ notify: () => { throw new Error('ws down'); } });
    await t.engine.sync();
    t.s.commits['C:/p/a'] = many(10);
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().xp).toBe(100);
    expect(t.logged).toHaveLength(2);
    expect(t.events).toHaveLength(1);
  });

  it('emits after a scan only when events or scan errors changed', async () => {
    const t = setup({ commits: { 'C:/p/a': new Error('boom') } });
    await t.engine.sync({ commits: true });
    expect(t.events).toHaveLength(1); // a new error
    await t.engine.sync({ commits: true });
    expect(t.events).toHaveLength(1); // same error
    t.s.commits['C:/p/a'] = [];
    await t.engine.sync({ commits: true });
    expect(t.events).toHaveLength(2); // error cleared
    await t.engine.sync({ commits: true });
    expect(t.events).toHaveLength(2);
    t.s.commits['C:/p/a'] = [commit('n', NOW + 1000)];
    await t.engine.sync({ commits: true });
    expect(t.events).toHaveLength(3);
  });

  it('shares one pending commit scan between quick callers', async () => {
    const t = setup({ read: async () => { await new Promise((r) => setTimeout(r, 20)); return []; } });
    const first = t.engine.sync({ commits: true });
    await new Promise((r) => setTimeout(r, 5));
    const rest = [1, 2, 3, 4].map(() => t.engine.sync({ commits: true }));
    await Promise.all([first, ...rest]);
    expect(t.reads).toHaveLength(2);
  });

  it('stops between projects and ignores syncs after stop', async () => {
    let stop = () => {};
    const t = setup({
      projects: [proj('a'), proj('b')],
      read: async (path) => {
        stop();
        return path === 'C:/p/a' ? [commit('x', NOW + 1000)] : [];
      },
    });
    stop = t.engine.start();
    await new Promise((r) => setTimeout(r, 40));
    expect(t.reads.map((r) => r.path)).toEqual(['C:/p/a']);
    expect(t.engine.profile().xp).toBe(0);
    await t.engine.sync({ commits: true });
    expect(t.reads).toHaveLength(1);
  });
});

describe('start()', () => {
  it('scans at once, every 5 minutes, and on mission and deploy events, until stopped', async () => {
    vi.useFakeTimers();
    try {
      const bus = createBus();
      const t = setup({ bus });
      const stop = t.engine.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(t.reads).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(t.reads).toHaveLength(2);
      repo.createMission(t.db, { title: 'm', difficulty: 'easy', column: 'done' }, NOW + 1000);
      bus.emit({ type: 'missions:updated', data: {} });
      await vi.advanceTimersByTimeAsync(0);
      expect(t.engine.profile().xp).toBe(20);
      t.s.deployments = [{ path: 'C:/p/a', deployment: dep('d1') }];
      bus.emit({ type: 'deploy:updated', data: { path: 'C:/p/a' } });
      await vi.advanceTimersByTimeAsync(0);
      expect(t.engine.profile().xp).toBe(50);
      expect(t.reads).toHaveLength(2); // events do not read git
      stop();
      repo.createMission(t.db, { title: 'm2', difficulty: 'easy', column: 'done' }, NOW + 1000);
      bus.emit({ type: 'missions:updated', data: {} });
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(t.engine.profile().xp).toBe(50);
      expect(t.reads).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('logs a failing background sync', async () => {
    const t = setup();
    t.db.exec("CREATE TRIGGER boom BEFORE INSERT ON achievements_unlocked BEGIN SELECT RAISE(ABORT, 'boom'); END");
    repo.createMission(t.db, { title: 'm', column: 'done' }, NOW + 1000);
    const stop = t.engine.start();
    await new Promise((r) => setTimeout(r, 30));
    stop();
    expect(t.logged.length).toBeGreaterThan(0);
  });
});

describe('achievements', () => {
  const at = (h: number, m: number) => new Date(2026, 10, 5, h, m, 0).getTime();
  type Seed = (db: Db) => void;
  let n = 0;
  const ev = (db: Db, o: Partial<repo.NewXpEvent>) =>
    repo.insertXpEvent(db, { sourceKey: `s${n++}`, kind: 'commit', tag: null, label: 'x', projectPath: 'C:/p/a', occurredAt: NOW, day: localDay(o.occurredAt ?? NOW), counted: true, amount: 0, ...o });
  const times = (k: number, o: Partial<repo.NewXpEvent>, db: Db) => { for (let i = 0; i < k; i++) ev(db, { ...o, occurredAt: (o.occurredAt ?? NOW) + i }); };
  const days = (k: number, db: Db) => { for (let i = 0; i < k; i++) ev(db, { occurredAt: NOW - i * DAY }); };
  const projectsOf = (k: number, db: Db) => { for (let i = 0; i < k; i++) ev(db, { projectPath: `C:/p/p${i}` }); };

  // [id, seed that must unlock it, seed one short of it]
  const table: [string, Seed, Seed][] = [
    ['commit-1', (db) => times(1, {}, db), () => {}],
    ['commit-100', (db) => times(100, {}, db), (db) => times(99, {}, db)],
    ['commit-1000', (db) => times(1000, {}, db), (db) => times(999, {}, db)],
    ['mission-1', (db) => times(1, { kind: 'mission', tag: 'easy' }, db), () => {}],
    ['mission-25', (db) => times(25, { kind: 'mission', tag: 'easy' }, db), (db) => times(24, { kind: 'mission', tag: 'easy' }, db)],
    ['mission-100', (db) => times(100, { kind: 'mission', tag: 'easy' }, db), (db) => times(99, { kind: 'mission', tag: 'easy' }, db)],
    ['mission-boss', (db) => times(1, { kind: 'mission', tag: 'boss' }, db), (db) => times(3, { kind: 'mission', tag: 'hard' }, db)],
    ['boss-kill-1', (db) => times(1, { kind: 'boss' }, db), () => {}],
    ['boss-kill-5', (db) => times(5, { kind: 'boss' }, db), (db) => times(4, { kind: 'boss' }, db)],
    ['quest-10', (db) => times(10, { kind: 'quest' }, db), (db) => times(9, { kind: 'quest' }, db)],
    ['quest-50', (db) => times(50, { kind: 'quest' }, db), (db) => times(49, { kind: 'quest' }, db)],
    ['deploy-1', (db) => times(1, { kind: 'deploy' }, db), () => {}],
    ['deploy-25', (db) => times(25, { kind: 'deploy' }, db), (db) => times(24, { kind: 'deploy' }, db)],
    ['streak-7', (db) => days(7, db), (db) => days(6, db)],
    ['streak-30', (db) => days(30, db), (db) => days(29, db)],
    ['streak-100', (db) => days(100, db), (db) => days(99, db)],
    ['night-owl', (db) => ev(db, { occurredAt: at(4, 59) }), (db) => ev(db, { occurredAt: at(5, 0) })],
    ['early-bird', (db) => ev(db, { occurredAt: at(6, 59) }), (db) => { ev(db, { occurredAt: at(7, 0) }); ev(db, { occurredAt: at(4, 59) }); }],
    ['projects-5', (db) => projectsOf(5, db), (db) => projectsOf(4, db)],
    ['level-10', (db) => ev(db, { kind: 'deploy', amount: 4500 }), (db) => ev(db, { kind: 'deploy', amount: 4499 })],
    ['level-50', (db) => ev(db, { kind: 'deploy', amount: 122500 }), (db) => ev(db, { kind: 'deploy', amount: 122499 })],
  ];

  const unlockedIds = async (seed: Seed) => {
    const t = setup();
    await t.engine.sync();
    seed(t.db);
    await t.engine.sync();
    return { ids: t.engine.profile().achievements.filter((a) => a.unlockedAt !== null).map((a) => a.id), notes: t.notes.map((x) => x.title) };
  };

  it('covers every achievement of the catalog', () => {
    expect(table.map((r) => r[0]).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort());
  });

  it.each(table)('%s unlocks at its target and not one short, notifying once', async (id, yes, no) => {
    const name = ACHIEVEMENTS.find((a) => a.id === id)!.name;
    const hit = await unlockedIds(yes);
    expect(hit.ids).toContain(id);
    expect(hit.notes.filter((x) => x === `Conquista: ${name}`)).toHaveLength(1);
    expect((await unlockedIds(no)).ids).not.toContain(id);
  });

  it('keeps the hour edges apart: 4:59 owl, 5:00 and 6:59 bird, 7:00 neither', async () => {
    const ids = async (h: number, m: number) => (await unlockedIds((db) => ev(db, { occurredAt: at(h, m) }))).ids.filter((i) => i === 'night-owl' || i === 'early-bird');
    expect(await ids(4, 59)).toEqual(['night-owl']);
    expect(await ids(5, 0)).toEqual(['early-bird']);
    expect(await ids(6, 59)).toEqual(['early-bird']);
    expect(await ids(7, 0)).toEqual([]);
  });

  it('unlocks nothing from history', async () => {
    const t = setup({ commits: { 'C:/p/a': [commit('old', NOW - DAY)] } });
    repo.createMission(t.db, { title: 'old', difficulty: 'boss', column: 'done' }, NOW - DAY);
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().achievements.every((a) => a.unlockedAt === null)).toBe(true);
    expect(t.engine.profile().xp).toBe(0);
  });
});

describe('E5b progress', () => {
  const pool = (metric: QuestDef['metric'], target: number): QuestDef[] => [{ id: 'q', title: 'Quest', metric, target }];
  const only = (metric: QuestDef['metric'], target: number) => ({ day: pool(metric, target), week: [] });
  const sk = (key: string, at: number, skills: ScannedCommit['skills'] = []): ScannedCommit => ({ ...commit(key, at), skills });
  const kinds = (db: Db, kind: string) => repo.xpRecent(db, 100).filter((e) => e.kind === kind);

  it('creates three daily and two weekly quests from the real lists', async () => {
    const t = setup({ quests: QUEST_POOLS });
    await t.engine.sync();
    const q = t.engine.profile().quests;
    expect(q.filter((x) => x.period === 'day')).toHaveLength(3);
    expect(q.filter((x) => x.period === 'week')).toHaveLength(2);
    await t.engine.sync();
    expect(t.engine.profile().quests).toHaveLength(5);
  });

  it('pays a quest once and keeps it out of the heatmap', async () => {
    const t = setup({ quests: only('commits', 2) });
    await t.engine.sync({ commits: true });
    t.s.commits['C:/p/a'] = many(2);
    await t.engine.sync({ commits: true });
    await t.engine.sync({ commits: true });
    const p = t.engine.profile();
    expect(p.xp).toBe(20 + 25);
    expect(p.quests[0]).toMatchObject({ progress: 2, target: 2, completedAt: NOW });
    expect(p.heatmap.at(-1)).toMatchObject({ commit: 2, total: 2 });
    expect(t.notes.map((n) => n.title)).toContain('Quest concluída: Quest');
  });

  it('lets a commit read today finish the quest of yesterday', async () => {
    const t = setup({ quests: only('commits', 1) });
    await t.engine.sync({ commits: true });
    t.s.now = NOW + DAY;
    t.s.commits['C:/p/a'] = [commit('late', NOW + 1000)];
    await t.engine.sync({ commits: true });
    expect(kinds(t.db, 'quest')).toHaveLength(1);
    expect(t.engine.profile().quests[0]).toMatchObject({ completedAt: null, progress: 0 });
  });

  it('lets an old quest expire', async () => {
    const t = setup({ quests: only('commits', 1) });
    await t.engine.sync({ commits: true });
    t.s.now = NOW + 20 * DAY;
    t.s.commits['C:/p/a'] = [commit('late', NOW + 1000)];
    await t.engine.sync({ commits: true });
    expect(kinds(t.db, 'quest')).toHaveLength(0);
  });

  const boss = (t: ReturnType<typeof setup>, o: Partial<MissionCreate> = {}) => repo.createMission(t.db, { title: 'Chefe', difficulty: 'boss', projectPath: 'C:/p/a', ...o }, NOW + 500);

  it('lowers boss HP with subtasks and commits of its project only', async () => {
    const t = setup({ projects: [proj('a'), proj('b')] });
    await t.engine.sync({ commits: true });
    const m = boss(t);
    repo.setSubtasks(t.db, m.id, [{ text: 'x', done: true }], NOW);
    t.s.commits['C:/p/a'] = [commit('a1', NOW + 1000)];
    t.s.commits['C:/p/b'] = [commit('b1', NOW + 1000)];
    t.s.now = NOW + 5000;
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().bosses).toEqual([{ missionId: m.id, title: 'Chefe', projectPath: 'C:/p/a', hp: 95, maxHp: 125, vulnerable: false }]);
  });

  it('lets a boss without a project take commits from any project', async () => {
    const t = setup();
    await t.engine.sync({ commits: true });
    boss(t, { projectPath: null });
    t.s.commits['C:/p/a'] = [commit('a1', NOW + 1000)];
    t.s.now = NOW + 5000;
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().bosses[0].hp).toBe(95);
  });

  it('pays the bonus once when a boss falls at zero HP', async () => {
    const t = setup();
    await t.engine.sync({ commits: true });
    const m = boss(t);
    t.s.commits['C:/p/a'] = many(20);
    t.s.now = NOW + 60_000;
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().bosses[0].vulnerable).toBe(true);
    repo.moveMission(t.db, m.id, 'done', null, NOW + 70_000);
    await t.engine.sync();
    await t.engine.sync();
    expect(kinds(t.db, 'boss')).toHaveLength(1);
    expect(kinds(t.db, 'boss')[0].amount).toBe(100);
    expect(t.engine.profile().bosses).toEqual([]);
    expect(t.engine.profile().achievements.find((a) => a.id === 'boss-kill-1')!.unlockedAt).not.toBeNull();
  });

  it('pays nothing when a boss is finished with HP left, even if commits come later', async () => {
    const t = setup();
    await t.engine.sync({ commits: true });
    const m = boss(t);
    repo.moveMission(t.db, m.id, 'done', null, NOW + 1000);
    await t.engine.sync();
    t.s.commits['C:/p/a'] = many(20, NOW + 2000);
    t.s.now = NOW + 60_000;
    await t.engine.sync({ commits: true });
    expect(kinds(t.db, 'boss')).toHaveLength(0);
    expect(kinds(t.db, 'mission')).toHaveLength(1);
  });

  it('emits an update when only a subtask changed', async () => {
    const t = setup();
    await t.engine.sync();
    const m = boss(t);
    repo.setSubtasks(t.db, m.id, [{ text: 'x', done: false }], NOW);
    await t.engine.sync();
    t.events.length = 0;
    await t.engine.sync();
    expect(t.events).toEqual([]);
    repo.setSubtasks(t.db, m.id, [{ text: 'x', done: true }], NOW);
    await t.engine.sync();
    expect(t.events).toEqual([{ type: 'gamification:updated', data: {} }]);
  });

  it('counts skills from history without paying XP', async () => {
    const t = setup({ commits: { 'C:/p/a': [sk('h', NOW - DAY, ['docs', 'frontend'])] } });
    await t.engine.sync({ commits: true });
    const p = t.engine.profile();
    expect(p.xp).toBe(0);
    expect(p.skills.find((s) => s.id === 'docs')).toMatchObject({ points: 1, tier: 0, tierName: null, nextAt: 10 });
    expect(p.skills).toHaveLength(6);
  });

  it('fills skills on rows written before E5b', async () => {
    const t = setup();
    repo.insertXpEvent(t.db, { sourceKey: 'old', kind: 'commit', tag: null, label: 'x', projectPath: 'C:/p/a', occurredAt: NOW - DAY, day: localDay(NOW - DAY), counted: false, amount: 0 });
    t.s.commits['C:/p/a'] = [sk('old', NOW - DAY, ['backend'])];
    await t.engine.sync({ commits: true });
    expect(t.engine.profile().skills.find((s) => s.id === 'backend')!.points).toBe(1);
  });

  it('records first tiers in silence and notifies later rises', async () => {
    const list = (n: number, from = 0) => Array.from({ length: n }, (_, i) => sk(`d${from + i}`, NOW - DAY + from + i, ['docs']));
    const t = setup({ commits: { 'C:/p/a': list(10) } });
    await t.engine.sync({ commits: true });
    expect(repo.skillTiers(t.db).docs).toBe(1);
    expect(t.notes.filter((n) => n.title.startsWith('Docs'))).toEqual([]);
    t.s.commits['C:/p/a'] = list(50);
    await t.engine.sync({ commits: true });
    expect(t.notes.filter((n) => n.title.startsWith('Docs')).map((n) => n.title)).toEqual(['Docs: Escriba']);
  });

  it('leaves tiers alone on a sync without a commit read', async () => {
    const t = setup();
    await t.engine.sync();
    expect(repo.skillTiers(t.db)).toEqual({});
  });

  it('sends the rank index', async () => {
    const t = setup();
    await t.engine.sync();
    expect(t.engine.profile().rankIndex).toBe(0);
  });
});
