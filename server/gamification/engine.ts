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
  readCommits(path: string, since: number, emails: string[]): Promise<ScannedCommit[]>;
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
