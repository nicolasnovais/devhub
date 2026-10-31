import type { Project, PtySessionInfo, ShellId } from '../../../shared/types.ts';
import { appById } from '../apps/registry.tsx';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { samePath } from '../projects/store.ts';
import { usePty } from '../pty/store.ts';
import { useWm, type Win } from '../wm/store.ts';

export type TabMeta = { id: string; title: string; cwd: string; projectPath: string | null; script: string | null; shell: ShellId };
export type TermProps = { cwd: string | null; projectPath: string | null; tabs: TabMeta[]; active: string | null };

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function termProps(w: Win | undefined): TermProps {
  const p = (w?.props ?? {}) as Partial<TermProps>;
  return { cwd: p.cwd ?? null, projectPath: p.projectPath ?? null, tabs: Array.isArray(p.tabs) ? p.tabs : [], active: p.active ?? null };
}

export const metaOf = (s: PtySessionInfo): TabMeta => ({ id: s.id, title: s.title, cwd: s.cwd, projectPath: s.projectPath, script: s.script, shell: s.shell });

export function terminalWindow(): string | null {
  const s = useWm.getState();
  return [...s.order].reverse().find((id) => s.wins[id]?.appId === 'terminal') ?? null;
}

export function ensureTerminalWindow(o: { cwd?: string | null; projectPath?: string | null } = {}): string {
  const existing = terminalWindow();
  if (existing) return existing;
  return useWm.getState().open('terminal', {
    singleton: true,
    size: appById('terminal')?.size,
    props: { cwd: o.cwd ?? null, projectPath: o.projectPath ?? null, tabs: [], active: null },
  });
}

export function focusWin(id: string): void {
  const wm = useWm.getState();
  const w = wm.wins[id];
  if (!w) return;
  if (w.state === 'minimized') wm.restore(id);
  else wm.focus(id);
}

export function addTab(winId: string, s: PtySessionInfo): void {
  const wm = useWm.getState();
  if (!wm.wins[winId]) return;
  const p = termProps(wm.wins[winId]);
  const tabs = p.tabs.some((t) => t.id === s.id) ? p.tabs : [...p.tabs, metaOf(s)];
  wm.setProps(winId, { tabs, active: s.id });
}

export const setActive = (winId: string, id: string): void => useWm.getState().setProps(winId, { active: id });

export async function newTerminalTab(o: { winId?: string; cwd?: string | null; projectPath?: string | null; shell?: ShellId } = {}): Promise<void> {
  try {
    const s = await api.createPty({ cwd: o.cwd ?? undefined, projectPath: o.projectPath ?? undefined, shell: o.shell });
    const winId = o.winId && useWm.getState().wins[o.winId] ? o.winId : ensureTerminalWindow(o);
    addTab(winId, s);
    focusWin(winId);
  } catch (e) {
    await notify('error', 'Não foi possível abrir o terminal', errMsg(e));
  }
}

export async function runScript(p: Project, script: string): Promise<void> {
  const running = usePty.getState().sessions.find((s) => samePath(s.projectPath, p.path) && s.script === script && s.state === 'running');
  try {
    const s = running ?? (await api.createPty({ projectPath: p.path, script }));
    const winId = ensureTerminalWindow({ cwd: p.path, projectPath: p.path });
    addTab(winId, s);
    focusWin(winId);
  } catch (e) {
    await notify('error', `Não foi possível rodar ${script}`, errMsg(e));
  }
}

export async function closeTab(winId: string, id: string): Promise<void> {
  const s = usePty.getState().sessions.find((x) => x.id === id);
  if (s?.state === 'running' && s.hasChildren && !confirm('Há um processo rodando nesta aba. Encerrar mesmo assim?')) return;
  await api.killPty(id).catch(() => {});
  const wm = useWm.getState();
  const p = termProps(wm.wins[winId]);
  const tabs = p.tabs.filter((t) => t.id !== id);
  wm.setProps(winId, { tabs, active: p.active === id ? (tabs.at(-1)?.id ?? null) : p.active });
}

export async function restartTab(winId: string, old: TabMeta): Promise<void> {
  await api.killPty(old.id).catch(() => {});
  try {
    const s = await api.createPty(
      old.script && old.projectPath
        ? { projectPath: old.projectPath, script: old.script, shell: old.shell }
        : { cwd: old.cwd, projectPath: old.projectPath ?? undefined, shell: old.shell },
    );
    const wm = useWm.getState();
    const p = termProps(wm.wins[winId]);
    wm.setProps(winId, { tabs: p.tabs.map((t) => (t.id === old.id ? metaOf(s) : t)), active: s.id });
  } catch (e) {
    await notify('error', 'Não foi possível reiniciar o terminal', errMsg(e));
  }
}

/** Sessions with no connected client and no tab in this window. */
export const backgroundOf = (tabs: TabMeta[], sessions: PtySessionInfo[]): PtySessionInfo[] =>
  sessions.filter((s) => s.clients === 0 && !tabs.some((t) => t.id === s.id));
