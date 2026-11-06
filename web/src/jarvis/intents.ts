export type Intent =
  | { type: 'app'; id: string }
  | { type: 'project'; path: string }
  | { type: 'sync' | 'level' | 'quests' | 'system' | 'stop' | 'ambiguous' }
  | { type: 'ask'; text: string };
export type IntentContext = { apps: { id: string; title: string }[]; projects: { path: string; name: string }[] };

/** Lower case, no accents and no punctuation, as speech results vary in all three. */
export const normalize = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const OPEN = /^(?:abrir|abre|abra)\s+(?:(?:o|a)\s+)?(projeto\s+)?(?:(?:o|a)\s+)?(?:app\s+)?(.+)$/;

function matchProject(name: string, projects: IntentContext['projects']): Intent {
  const list = projects.map((p) => ({ path: p.path, name: normalize(p.name) }));
  const exact = list.filter((p) => p.name === name);
  const near = exact.length ? exact : list.filter((p) => p.name.includes(name) || name.includes(p.name));
  return near.length === 1 ? { type: 'project', path: near[0].path } : { type: 'ambiguous' };
}

export function parseIntent(text: string, ctx: IntentContext): Intent {
  const t = normalize(text);
  if (/^(parar|pare|para|cancelar|cancela|silencio)$/.test(t)) return { type: 'stop' };
  if (/^sincroniza(r)?( o)?( meu)?( perfil)?$/.test(t)) return { type: 'sync' };
  if (/^qual (e )?(o )?meu (nivel|rank)$|^meu (nivel|rank)$/.test(t)) return { type: 'level' };
  if (/^(quais )?(sao )?(as )?minhas quests$/.test(t)) return { type: 'quests' };
  if (/^como (esta|ta) o sistema$|^status do sistema$/.test(t)) return { type: 'system' };
  const open = OPEN.exec(t);
  if (open) {
    const [, project, name] = open;
    if (project) return matchProject(name, ctx.projects);
    const app = ctx.apps.find((a) => normalize(a.title) === name || a.id === name);
    if (app) return { type: 'app', id: app.id };
  }
  return { type: 'ask', text: text.trim() };
}

const SPOKEN_LIMIT = 400;

/** Text for the voice: no code, no Markdown marks, cut at a word. */
export function speakable(md: string): string {
  const plain = md
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/[*_~>|#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= SPOKEN_LIMIT) return plain;
  const cut = plain.slice(0, SPOKEN_LIMIT);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 1))}…`;
}
