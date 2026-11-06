import { ACHIEVEMENTS, addDays, bestStreak, currentStreak, DAILY_CAP, levelFor, localDay, rankFor, rankIndex, XP_COMMIT, XP_DEPLOY, XP_MISSION, xpForLevel, type AchievementStats, type ActivityKind } from '../../shared/gamification.ts';
import type { Deployment, GamificationProfile, HeatmapDay, Mission, NotificationKind, Project, Settings, WsEvent } from '../../shared/types.ts';
import type { Db } from '../db.ts';
import { pathKey } from '../paths.ts';
import * as repo from '../repo.ts';
import { bossViews, QUEST_POOLS, questViews, settleBosses, settleQuests, settleSkills, skillViews, type QuestPools } from './progress.ts';
import { scanMessage, type ScannedCommit } from './scan.ts';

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
  /** Tests replace the lists that quests are drawn from. */
  questPools?: QuestPools;
  /** Receives failures of background syncs and of notifications. */
  log?(e: unknown): void;
};
export type Engine = { sync(o?: { commits?: boolean }): Promise<void>; profile(): GamificationProfile; start(): () => void };

type Candidate = { sourceKey: string; kind: ActivityKind; tag: string | null; label: string; projectPath: string | null; occurredAt: number; base: number; skills?: string };

export function createEngine(d: EngineDeps): Engine {
  const now = d.now ?? Date.now;
  const log = d.log ?? ((e: unknown) => console.error('DEVHUB: gamificação', e));
  let tail: Promise<void> = Promise.resolve();
  let queuedScan: Promise<void> | null = null;
  let stopped = false;
  let scanErrors: GamificationProfile['scanErrors'] = [];
  /** Projects whose last year was read without error under the current email list. */
  const fullyRead = new Set<string>();
  let emailsKey = '';
  /** Ticking a subtask changes a boss without adding an event, so the views are compared. */
  let bossKey = '[]';
  const missions = () => [...repo.listMissions(d.db, false), ...repo.listMissions(d.db, true)];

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
      if (repo.hasXpEvent(d.db, c.sourceKey)) {
        // Rows written before E5b have no skills. The yearly re-read fills them.
        if (c.skills) changed = repo.fillCommitSkills(d.db, c.sourceKey, c.skills) || changed;
        continue;
      }
      const day = localDay(c.occurredAt);
      const counted = c.occurredAt >= startedAt;
      const amount = counted ? Math.max(0, Math.min(c.base, DAILY_CAP[c.kind] - repo.xpAwardedOn(d.db, c.kind, day))) : 0;
      changed = repo.insertXpEvent(d.db, { sourceKey: c.sourceKey, kind: c.kind, tag: c.tag, label: c.label, projectPath: c.projectPath, occurredAt: c.occurredAt, day, counted, amount, skills: c.skills }) || changed;
    }
    return changed;
  };

  /** A project gets the full window until a read of it succeeds, and again when the email list changes or it was skipped. */
  const readGit = async (lastScanAt: number | null): Promise<{ list: Candidate[]; full: string[]; errors: GamificationProfile['scanErrors'] }> => {
    const list: Candidate[] = [];
    const full: string[] = [];
    const errors: GamificationProfile['scanErrors'] = [];
    const extra = d.settings().gamificationEmails;
    const key = JSON.stringify(extra.map((e) => e.trim().toLowerCase()).sort());
    if (key !== emailsKey) {
      emailsKey = key;
      fullyRead.clear();
    }
    const limit = now() + DAY;
    const seen = new Set<string>();
    for (const p of d.projects()) {
      const pk = pathKey(p.path);
      seen.add(pk);
      if (p.hidden || p.missing || !p.hasGit) {
        fullyRead.delete(pk);
        continue;
      }
      if (stopped) break;
      const isFull = !fullyRead.has(pk) || lastScanAt === null;
      const read = async (since: number) => {
        for (const c of await d.readCommits(p.path, since, extra)) {
          if (c.at <= limit) list.push({ sourceKey: c.key, kind: 'commit', tag: null, label: c.subject, projectPath: p.path, occurredAt: c.at, base: XP_COMMIT, skills: JSON.stringify(c.skills) });
        }
      };
      try {
        await read(isFull ? now() - FULL_WINDOW : lastScanAt! - OVERLAP);
        if (isFull) full.push(pk);
      } catch (e) {
        log(e);
        errors.push({ project: p.name, message: scanMessage(e) });
        // A year that always times out must not hide new commits: read the short window too. The project stays unmarked.
        if (isFull && lastScanAt !== null && (e as { kind?: string }).kind === 'timeout') {
          try {
            await read(lastScanAt - OVERLAP);
          } catch (e2) {
            log(e2);
          }
        }
      }
    }
    for (const k of [...fullyRead]) if (!seen.has(k)) fullyRead.delete(k);
    return { list, full, errors };
  };

  const readMissions = (): Candidate[] => missions()
    .filter((m): m is Mission & { doneAt: number } => m.doneAt !== null)
    .map((m) => ({ sourceKey: `mission:${m.id}`, kind: 'mission', tag: m.difficulty, label: m.title, projectPath: m.projectPath, occurredAt: m.doneAt, base: XP_MISSION[m.difficulty] }));

  const readDeploys = (): Candidate[] => d.deployments()
    .filter(({ deployment: x }) => x.production && x.state === 'READY')
    .map(({ path, deployment: x }) => ({ sourceKey: `deploy:${x.id}`, kind: 'deploy', tag: null, label: x.message ?? x.url, projectPath: path, occurredAt: x.readyAt ?? x.createdAt, base: XP_DEPLOY }));

  const run = async (commits: boolean) => {
    if (stopped) return;
    const levelBefore = levelFor(repo.xpTotal(d.db));
    const first = repo.gamificationState(d.db).startedAt === null;
    const { lastScanAt } = repo.gamificationState(d.db);
    const candidates = [...readMissions(), ...readDeploys()];
    let scan: Awaited<ReturnType<typeof readGit>> | null = null;
    if (commits) {
      scan = await readGit(lastScanAt);
      if (stopped) return;
      candidates.push(...scan.list);
    }
    let changed = false;
    let fresh: typeof ACHIEVEMENTS = [];
    let quests: ReturnType<typeof settleQuests> = { created: false, done: [] };
    let slain: string[] = [];
    let tiers: ReturnType<typeof settleSkills> = [];
    d.db.exec('BEGIN');
    try {
      // The first sync fixes the start of counting. A commit dated in the same second floors to history (git dates have 1 s resolution).
      repo.startGamification(d.db, now());
      const { startedAt } = repo.gamificationState(d.db);
      changed = insert(candidates, startedAt!);
      quests = settleQuests(d.db, now(), d.questPools ?? QUEST_POOLS);
      slain = settleBosses(d.db, missions(), startedAt!, now());
      // Only a commit read has new points, and the first one must see the whole year.
      if (scan) tiers = settleSkills(d.db);
      const s = stats();
      fresh = ACHIEVEMENTS.filter((a) => s[a.metric] >= a.target && repo.unlockAchievement(d.db, a.id, now()));
      if (scan) repo.setLastScan(d.db, now());
      d.db.exec('COMMIT');
    } catch (e) {
      d.db.exec('ROLLBACK');
      throw e;
    }
    changed ||= fresh.length > 0 || quests.created || quests.done.length > 0 || slain.length > 0 || tiers.length > 0;
    const nextBossKey = JSON.stringify(bossViews(d.db, missions(), now()));
    changed ||= nextBossKey !== bossKey;
    bossKey = nextBossKey;
    let errorsChanged = false;
    if (scan) {
      for (const k of scan.full) fullyRead.add(k);
      errorsChanged = JSON.stringify(scan.errors) !== JSON.stringify(scanErrors);
      scanErrors = scan.errors;
    }
    if (!first) {
      const notify = (title: string, body: string) => {
        try {
          d.notify('info', title, body);
        } catch (e) {
          log(e);
        }
      };
      const level = levelFor(repo.xpTotal(d.db));
      if (level > levelBefore) notify(`Nível ${level}`, `Rank atual: ${rankFor(level)}.`);
      for (const q of quests.done) notify(`Quest concluída: ${q.title}`, `+${q.xp} XP.`);
      for (const title of slain) notify(`Chefe derrotado: ${title}`, 'Bônus de chefe recebido.');
      for (const t of tiers) notify(`${t.name}: ${t.tierName}`, 'Novo nível na skill tree.');
      for (const a of fresh) notify(`Conquista: ${a.name}`, a.description);
    }
    if (changed || errorsChanged) d.emit({ type: 'gamification:updated', data: {} });
  };

  const sync: Engine['sync'] = (o) => {
    const commits = o?.commits ?? false;
    // One pending commit scan is enough: later callers share it.
    if (commits && queuedScan) return queuedScan;
    const next = tail.then(() => {
      if (commits) queuedScan = null;
      return run(commits);
    });
    if (commits) queuedScan = next;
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
      xp, level, rank: rankFor(level), rankIndex: rankIndex(level), quests: questViews(d.db, today), bosses: bossViews(d.db, missions(), now()), skills: skillViews(d.db), levelStartXp: xpForLevel(level), nextLevelXp: xpForLevel(level + 1),
      streak: currentStreak(days, today), bestStreak: s.bestStreak,
      heatmap: [...byDay.values()], recent: repo.xpRecent(d.db, 30),
      achievements: ACHIEVEMENTS.map((a) => ({ id: a.id, name: a.name, description: a.description, progress: Math.min(s[a.metric], a.target), target: a.target, unlockedAt: unlocked.get(a.id) ?? null })),
      startedAt: state.startedAt, lastScanAt: state.lastScanAt, emailsConfigured: d.settings().gamificationEmails.length, scanErrors,
    };
  };

  const start = () => {
    stopped = false;
    void sync({ commits: true }).catch(log);
    const timer = setInterval(() => void sync({ commits: true }).catch(log), SCAN_EVERY);
    const off = d.on((e) => {
      if (e.type === 'missions:updated' || e.type === 'deploy:updated') void sync().catch(log);
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      off();
    };
  };

  return { sync, profile, start };
}
