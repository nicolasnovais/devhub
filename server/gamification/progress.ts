import { addDays, bossHp, DAILY_QUESTS, localDay, pickQuests, SKILL_TIERS, SKILLS, tierFor, weekStart, WEEKLY_QUESTS, XP_BOSS_BONUS, XP_QUEST, type QuestDef } from '../../shared/gamification.ts';
import type { BossView, Mission, QuestView, SkillView } from '../../shared/types.ts';
import type { Db } from '../db.ts';
import * as repo from '../repo.ts';

export type QuestPools = { day: QuestDef[]; week: QuestDef[] };
export const QUEST_POOLS: QuestPools = { day: DAILY_QUESTS, week: WEEKLY_QUESTS };
const DAILY_COUNT = 3;
const WEEKLY_COUNT = 2;
/** A commit read late can still finish a quest of a recent period. */
const LATE_DAYS = 8;

const periodKeys = (today: string) => ({ day: `d:${today}`, week: `w:${weekStart(today)}` });

/** Creates the current quests and pays those that reached their target. */
export function settleQuests(db: Db, now: number, pools: QuestPools): { created: boolean; done: repo.QuestRow[] } {
  const today = localDay(now);
  const keys = periodKeys(today);
  const week = weekStart(today);
  let created = false;
  for (const q of pickQuests(keys.day, pools.day, DAILY_COUNT)) {
    created = repo.insertQuest(db, { periodKey: keys.day, questId: q.id, period: 'day', title: q.title, metric: q.metric, target: q.target, xp: XP_QUEST.day, fromDay: today, toDay: today, completedAt: null }) || created;
  }
  for (const q of pickQuests(keys.week, pools.week, WEEKLY_COUNT)) {
    created = repo.insertQuest(db, { periodKey: keys.week, questId: q.id, period: 'week', title: q.title, metric: q.metric, target: q.target, xp: XP_QUEST.week, fromDay: week, toDay: addDays(week, 6), completedAt: null }) || created;
  }
  const done: repo.QuestRow[] = [];
  for (const q of repo.questsFrom(db, addDays(today, -LATE_DAYS))) {
    if (q.completedAt !== null || repo.questProgress(db, q.metric, q.fromDay, q.toDay) < q.target) continue;
    repo.completeQuest(db, q.periodKey, q.questId, now);
    repo.insertXpEvent(db, { sourceKey: `quest:${q.periodKey}:${q.questId}`, kind: 'quest', tag: q.period, label: q.title, projectPath: null, occurredAt: now, day: today, counted: true, amount: q.xp });
    done.push(q);
  }
  return { created, done };
}

export function questViews(db: Db, today: string): QuestView[] {
  const keys = periodKeys(today);
  return repo.questsFrom(db, today)
    .filter((q) => q.periodKey === keys.day || q.periodKey === keys.week)
    .map((q) => ({
      id: q.questId, period: q.period, title: q.title, target: q.target, xp: q.xp, endsOn: q.toDay, completedAt: q.completedAt,
      progress: q.completedAt !== null ? q.target : Math.min(q.target, repo.questProgress(db, q.metric, q.fromDay, q.toDay)),
    }));
}

/** Damage stops when the mission ends, so a finished fight never changes. */
function bossState(db: Db, m: Mission, now: number) {
  const { commits, deploys } = repo.bossActivity(db, m.projectPath, m.createdAt, m.doneAt ?? now);
  return bossHp({ subtasks: m.subtasks.length, subtasksDone: m.subtasks.filter((s) => s.done).length, commits, deploys });
}

/** Pays the bonus for bosses finished at zero HP. Returns their titles. */
export function settleBosses(db: Db, missions: Mission[], startedAt: number, now: number): string[] {
  const slain: string[] = [];
  for (const m of missions) {
    if (m.difficulty !== 'boss' || m.doneAt === null || m.doneAt < startedAt) continue;
    const sourceKey = `boss:${m.id}`;
    if (repo.hasXpEvent(db, sourceKey) || !bossState(db, m, now).vulnerable) continue;
    repo.insertXpEvent(db, { sourceKey, kind: 'boss', tag: null, label: m.title, projectPath: m.projectPath, occurredAt: m.doneAt, day: localDay(m.doneAt), counted: true, amount: XP_BOSS_BONUS });
    slain.push(m.title);
  }
  return slain;
}

export const bossViews = (db: Db, missions: Mission[], now: number): BossView[] => missions
  .filter((m) => m.difficulty === 'boss' && m.doneAt === null && m.archivedAt === null)
  .map((m) => ({ missionId: m.id, title: m.title, projectPath: m.projectPath, ...bossState(db, m, now) }));

/** The first pass records tiers in silence, so old history does not flood the notifications. */
export function settleSkills(db: Db): { name: string; tierName: string }[] {
  const points = repo.skillPoints(db);
  const seen = repo.skillTiers(db);
  const silent = Object.keys(seen).length === 0;
  const rose: { name: string; tierName: string }[] = [];
  for (const s of SKILLS) {
    const tier = tierFor(points[s.id] ?? 0);
    if (tier === seen[s.id]) continue;
    repo.setSkillTier(db, s.id, tier);
    if (!silent && tier > (seen[s.id] ?? 0)) rose.push({ name: s.name, tierName: s.tiers[tier - 1] });
  }
  return rose;
}

export function skillViews(db: Db): SkillView[] {
  const points = repo.skillPoints(db);
  return SKILLS.map((s) => {
    const n = points[s.id] ?? 0;
    const tier = tierFor(n);
    return { id: s.id, name: s.name, points: n, tier, tierName: tier > 0 ? s.tiers[tier - 1] : null, nextAt: SKILL_TIERS[tier] ?? null, tiers: s.tiers };
  });
}
