import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createEngine } from '../../../../server/gamification/engine.ts';
import type { ScannedCommit } from '../../../../server/gamification/scan.ts';
import { openDb, type Db } from '../../../../server/db.ts';
import * as repo from '../../../../server/repo.ts';
import { localDay } from '../../../../shared/gamification.ts';
import { DEFAULT_SETTINGS, type Deployment, type MissionDifficulty, type Project, type WsEvent } from '../../../../shared/types.ts';

const DAY = 86_400_000;
const NOW = new Date(2026, 10, 5, 12, 0, 0).getTime();
const proj = (name: string, o: Partial<Project> = {}): Project => ({ path: `C:/p/${name}`, name, stack: 'node', tags: [], hasGit: true, isProject: true, scripts: {}, readme: '', hidden: false, pinned: false, extra: false, missing: false, workspaceId: null, git: null, gitError: null, ...o }) as Project;
const dep = (id: string, o: Partial<Deployment> = {}): Deployment => ({ id, url: `https://${id}.app`, state: 'READY', production: true, branch: 'main', sha: null, message: `deploy ${id}`, createdAt: NOW + 1000, readyAt: NOW + 2000, ...o });

type Setup = { db?: Db; projects?: Project[]; commits?: Record<string, ScannedCommit[] | Error>; deployments?: { path: string; deployment: Deployment }[]; emails?: string[]; read?: (p: string, since: number, extra: string[]) => Promise<ScannedCommit[]> };

function setup(o: Setup = {}) {
  const db = o.db ?? openDb(':memory:');
  const s = { now: NOW, projects: o.projects ?? [proj('a')], commits: o.commits ?? {}, deployments: o.deployments ?? [], emails: o.emails ?? [] };
  const events: WsEvent[] = [];
  const notes: { kind: string; title: string }[] = [];
  const reads: { path: string; since: number; extra: string[] }[] = [];
  const engine = createEngine({
    db,
    emit: (e) => events.push(e),
    on: () => () => {},
    projects: () => s.projects,
    settings: () => ({ ...DEFAULT_SETTINGS, gamificationEmails: s.emails }),
    deployments: () => s.deployments,
    notify: (kind, title) => notes.push({ kind, title }),
    readCommits: async (path, since, extra) => {
      reads.push({ path, since, extra });
      if (o.read) return o.read(path, since, extra);
      const v = s.commits[path];
      if (v instanceof Error) throw v;
      return v ?? [];
    },
    now: () => s.now,
  });
  return { db, s, engine, events, notes, reads };
}
const commit = (key: string, at: number): ScannedCommit => ({ key, subject: `c ${key}`, at });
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
    expect(t.events.length).toBe(before + 1); // a scan always refreshes the client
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
    expect(p.scanErrors).toEqual([{ project: 'a', message: 'boom' }]);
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
    await Promise.all([t.engine.sync({ commits: true }), t.engine.sync({ commits: true })]);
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
