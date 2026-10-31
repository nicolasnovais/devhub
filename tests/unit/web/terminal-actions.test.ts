// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { createPty: vi.fn(), killPty: vi.fn(async () => {}), createNotification: vi.fn(async (n: { kind: string; title: string; body: string }) => ({ id: 'n', ...n, createdAt: '', read: false })) },
}));

import type { Project, PtySessionInfo } from '../../../shared/types.ts';
import { api } from '../../../web/src/lib/api.ts';
import { useNotify } from '../../../web/src/notify/store.ts';
import { usePty } from '../../../web/src/pty/store.ts';
import { addTab, backgroundOf, closeTab, newTerminalTab, restartTab, runScript, termProps } from '../../../web/src/terminal/actions.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

const sess = (id: string, p: Partial<PtySessionInfo> = {}): PtySessionInfo => ({ id, projectPath: 'C:\\vp', cwd: 'C:\\vp', shell: 'powershell', title: id, script: null, state: 'running', exitCode: null, hasChildren: false, clients: 0, createdAt: 0, ...p });
const proj = { path: 'C:\\vp', name: 'vp', scripts: { dev: 'vite' } } as unknown as Project;
const win = () => Object.values(useWm.getState().wins).find((w) => w.appId === 'terminal')!;

beforeEach(() => {
  vi.clearAllMocks();
  resetWm();
  usePty.setState({ sessions: [] });
  useNotify.setState({ items: [], toasts: [] });
});

describe('terminal actions', () => {
  it('opens a terminal window on demand and adds the tab', async () => {
    vi.mocked(api.createPty).mockResolvedValueOnce(sess('a'));
    await newTerminalTab({ cwd: 'C:\\vp', projectPath: 'C:\\vp' });
    expect(api.createPty).toHaveBeenCalledWith({ cwd: 'C:\\vp', projectPath: 'C:\\vp', shell: undefined });
    expect(termProps(win())).toMatchObject({ active: 'a', tabs: [{ id: 'a', cwd: 'C:\\vp', shell: 'powershell' }] });
  });

  it('runs a script once and focuses the running tab on the second call', async () => {
    vi.mocked(api.createPty).mockResolvedValueOnce(sess('d', { script: 'dev', title: 'dev' }));
    await runScript(proj, 'dev');
    expect(api.createPty).toHaveBeenCalledWith({ projectPath: 'C:\\vp', script: 'dev' });
    usePty.setState({ sessions: [sess('d', { script: 'dev', title: 'dev', projectPath: 'c:\\VP' })] });
    useWm.getState().setProps(win().id, { active: null });
    await runScript(proj, 'dev');
    expect(api.createPty).toHaveBeenCalledTimes(1);
    expect(termProps(win()).active).toBe('d');
    expect(termProps(win()).tabs).toHaveLength(1);
  });

  it('asks before closing a tab with a running process', async () => {
    const id = useWm.getState().open('terminal', { props: { tabs: [] } });
    addTab(id, sess('a'));
    addTab(id, sess('b'));
    usePty.setState({ sessions: [sess('a', { hasChildren: true }), sess('b')] });
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await closeTab(id, 'a');
    expect(api.killPty).not.toHaveBeenCalled();
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    await closeTab(id, 'a');
    expect(api.killPty).toHaveBeenCalledWith('a');
    expect(termProps(useWm.getState().wins[id])).toMatchObject({ tabs: [{ id: 'b' }], active: 'b' });
  });

  it('restarts a tab with the same script or folder', async () => {
    const id = useWm.getState().open('terminal', { props: { tabs: [] } });
    addTab(id, sess('old', { script: 'build' }));
    vi.mocked(api.createPty).mockResolvedValueOnce(sess('new', { script: 'build' }));
    await restartTab(id, termProps(useWm.getState().wins[id]).tabs[0]);
    expect(api.createPty).toHaveBeenCalledWith({ projectPath: 'C:\\vp', script: 'build', shell: 'powershell' });
    expect(termProps(useWm.getState().wins[id])).toMatchObject({ tabs: [{ id: 'new' }], active: 'new' });
  });

  it('lists background sessions and reports failures', async () => {
    expect(backgroundOf([{ id: 'a' } as never], [sess('a'), sess('b'), sess('c', { clients: 1 })]).map((s) => s.id)).toEqual(['b']);
    vi.mocked(api.createPty).mockRejectedValueOnce(new Error('Limite de 16 terminais abertos'));
    await newTerminalTab({});
    expect(useNotify.getState().items[0]).toMatchObject({ title: 'Não foi possível abrir o terminal' });
  });
});
