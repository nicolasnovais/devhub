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
