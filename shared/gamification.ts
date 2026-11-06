import type { MissionDifficulty } from './types.ts';

export type ActivityKind = 'commit' | 'mission' | 'deploy';
export type XpKind = ActivityKind | 'quest' | 'boss';

export const XP_COMMIT = 10;
export const XP_DEPLOY = 30;
export const XP_MISSION: Record<MissionDifficulty, number> = { easy: 20, medium: 40, hard: 80, boss: 200 };
export const DAILY_CAP: Record<ActivityKind, number> = { commit: 100, mission: 300, deploy: 90 };
export const XP_QUEST = { day: 25, week: 100 } as const;
export const XP_BOSS_BONUS = 100;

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
/** 0 for the first rank, 7 for the last. Drives the stage of the 3D core. */
export const rankIndex = (level: number): number => RANKS.filter((r) => r.level <= level).length - 1;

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

export type AchievementMetric = 'commits' | 'missions' | 'bossMissions' | 'bossKills' | 'quests' | 'deploys' | 'bestStreak' | 'nightCommits' | 'earlyCommits' | 'commitProjects' | 'level';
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
  { id: 'boss-kill-1', name: 'Sem Sobrar HP', description: '1 chefe derrotado com HP zero', metric: 'bossKills', target: 1 },
  { id: 'boss-kill-5', name: 'Caçador de Chefes', description: '5 chefes derrotados com HP zero', metric: 'bossKills', target: 5 },
  { id: 'quest-10', name: 'Dez Quests', description: '10 quests concluídas', metric: 'quests', target: 10 },
  { id: 'quest-50', name: 'Cinquenta Quests', description: '50 quests concluídas', metric: 'quests', target: 50 },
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

export type QuestPeriod = 'day' | 'week';
export type QuestMetric = 'commits' | 'missions' | 'hardMissions' | 'deploys' | 'commitProjects' | 'activeDays';
export type QuestDef = { id: string; title: string; metric: QuestMetric; target: number };

export const DAILY_QUESTS: QuestDef[] = [
  { id: 'd-commit-3', title: 'Faça 3 commits', metric: 'commits', target: 3 },
  { id: 'd-commit-5', title: 'Faça 5 commits', metric: 'commits', target: 5 },
  { id: 'd-mission-1', title: 'Conclua 1 missão', metric: 'missions', target: 1 },
  { id: 'd-mission-2', title: 'Conclua 2 missões', metric: 'missions', target: 2 },
  { id: 'd-projects-2', title: 'Faça commits em 2 projetos', metric: 'commitProjects', target: 2 },
];
export const WEEKLY_QUESTS: QuestDef[] = [
  { id: 'w-commit-20', title: 'Faça 20 commits', metric: 'commits', target: 20 },
  { id: 'w-mission-5', title: 'Conclua 5 missões', metric: 'missions', target: 5 },
  { id: 'w-hard-1', title: 'Conclua 1 missão difícil ou boss', metric: 'hardMissions', target: 1 },
  { id: 'w-deploy-2', title: 'Publique 2 deploys de produção', metric: 'deploys', target: 2 },
  { id: 'w-days-5', title: 'Trabalhe em 5 dias da semana', metric: 'activeDays', target: 5 },
  { id: 'w-projects-3', title: 'Faça commits em 3 projetos', metric: 'commitProjects', target: 3 },
];

/** The Monday of the week that holds `day`. */
export function weekStart(day: string): string {
  return addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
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
export const SKILLS: { id: SkillId; name: string; tiers: string[] }[] = [
  { id: 'frontend', name: 'Frontend', tiers: ['Pixel Solto', 'Montador de Tela', 'Mestre do Layout', 'Arquiteto de Interface', 'Lenda do Front'] },
  { id: 'backend', name: 'Backend', tiers: ['Primeira Rota', 'Dono da API', 'Tecelão de Serviços', 'Arquiteto de Sistemas', 'Lenda do Back'] },
  { id: 'data', name: 'Dados', tiers: ['Primeira Query', 'Modelador', 'Migrador', 'Guardião do Banco', 'Lenda dos Dados'] },
  { id: 'infra', name: 'Infra', tiers: ['Primeiro Script', 'Automatizador', 'Maestro de Pipeline', 'Operador de Elite', 'Lenda da Infra'] },
  { id: 'tests', name: 'Testes', tiers: ['Primeiro Assert', 'Caçador de Bug', 'Rede de Segurança', 'Fiscal de Regressão', 'Lenda dos Testes'] },
  { id: 'docs', name: 'Docs', tiers: ['Primeira Nota', 'Escriba', 'Cronista', 'Bibliotecário', 'Lenda da Documentação'] },
];
export const SKILL_TIERS = [10, 50, 150, 400, 1000];
export const tierFor = (points: number): number => SKILL_TIERS.filter((t) => points >= t).length;

const inDir = (dirs: string[], names: string[]): boolean => dirs.some((d) => names.includes(d));
const hasExt = (file: string, exts: string[]): boolean => exts.some((e) => file.endsWith(e));

/** The first matching rule wins, so a test under `server/` counts as a test. */
export function classifyPath(path: string): SkillId | null {
  const parts = path.replace(/\\/g, '/').toLowerCase().split('/');
  const file = parts.pop() ?? '';
  if (inDir(parts, ['test', 'tests', 'e2e', '__tests__']) || /\.(test|spec)\./.test(file)) return 'tests';
  if (parts.includes('docs') || hasExt(file, ['.md', '.mdx', '.txt'])) return 'docs';
  if (parts.includes('.github') || file === 'dockerfile' || file === 'vercel.json' || hasExt(file, ['.yml', '.yaml', '.ps1', '.sh'])) return 'infra';
  if (parts.includes('migrations') || hasExt(file, ['.sql', '.csv', '.ipynb'])) return 'data';
  if (inDir(parts, ['server', 'api', 'functions', 'supabase']) || hasExt(file, ['.py', '.go', '.rs', '.java', '.cs', '.php'])) return 'backend';
  if (hasExt(file, ['.tsx', '.jsx', '.css', '.scss', '.html', '.vue', '.svelte'])) return 'frontend';
  if (hasExt(file, ['.ts', '.js']) && inDir(parts, ['web', 'src', 'app', 'components', 'pages'])) return 'frontend';
  return null;
}
export const skillsOf = (paths: string[]): SkillId[] => [...new Set(paths.map(classifyPath).filter((s): s is SkillId => s !== null))];
