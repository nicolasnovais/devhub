// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    listWorkspaces: vi.fn(),
    getWindows: vi.fn(),
    putWindows: vi.fn(),
    createWorkspace: vi.fn(),
    patchWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
  },
}));

import { api } from '../../../web/src/lib/api.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';
import { ACTIVE_KEY, initPersistence, useWorkspaces } from '../../../web/src/workspaces/store.ts';

const A = { id: 'a', name: 'Geral', position: 0 };
const B = { id: 'b', name: 'VP', position: 1 };
const row = { id: 'w1', appId: 'about', x: 0.1, y: 0.1, w: 0.4, h: 0.5, z: 0, state: 'normal' as const, snap: null, props: {} };

beforeEach(() => {
  resetWm();
  localStorage.clear();
  useWorkspaces.setState({ list: [], activeId: null, switching: false });
  vi.mocked(api.listWorkspaces).mockResolvedValue([A, B]);
  vi.mocked(api.getWindows).mockImplementation(async (id) => (id === 'b' ? [row] : []));
  vi.mocked(api.putWindows).mockResolvedValue(undefined);
  vi.mocked(api.deleteWorkspace).mockResolvedValue(undefined);
});

describe('workspaces store', () => {
  it('loads the remembered workspace and its windows', async () => {
    localStorage.setItem(ACTIVE_KEY, 'b');
    await useWorkspaces.getState().load();
    expect(useWorkspaces.getState().activeId).toBe('b');
    expect(useWm.getState().order).toEqual(['w1']);
  });

  it('falls back to the first workspace', async () => {
    localStorage.setItem(ACTIVE_KEY, 'gone');
    await useWorkspaces.getState().load();
    expect(useWorkspaces.getState().activeId).toBe('a');
  });

  it('saves the current layout before switching', async () => {
    const stop = initPersistence(vi.fn());
    await useWorkspaces.getState().load();
    useWm.getState().open('settings');
    await useWorkspaces.getState().switchTo('b');
    expect(api.putWindows).toHaveBeenCalledWith('a', expect.arrayContaining([expect.objectContaining({ appId: 'settings' })]));
    expect(localStorage.getItem(ACTIVE_KEY)).toBe('b');
    stop();
  });

  it('switches away before deleting the active workspace and refuses the last one', async () => {
    await useWorkspaces.getState().load();
    expect(await useWorkspaces.getState().remove('a')).toBe('ok');
    expect(useWorkspaces.getState().activeId).toBe('b');
    expect(useWorkspaces.getState().list).toEqual([B]);
    expect(await useWorkspaces.getState().remove('b')).toBe('last');
    expect(api.deleteWorkspace).toHaveBeenCalledTimes(1);
  });

  it('moves a workspace and persists changed positions', async () => {
    vi.mocked(api.patchWorkspace).mockImplementation(async (id, p) => ({ ...(id === 'a' ? A : B), ...p }));
    await useWorkspaces.getState().load();
    await useWorkspaces.getState().move('b', 0);
    expect(useWorkspaces.getState().list.map((w) => w.id)).toEqual(['b', 'a']);
    expect(api.patchWorkspace).toHaveBeenCalledWith('b', { position: 0 });
    expect(api.patchWorkspace).toHaveBeenCalledWith('a', { position: 1 });
  });

  it('concurrent switches never overwrite the layout of an intermediate workspace', async () => {
    const C = { id: 'c', name: 'Extra', position: 2 };
    vi.mocked(api.listWorkspaces).mockResolvedValue([A, B, C]);
    const stop = initPersistence(vi.fn());
    await useWorkspaces.getState().load();
    const first = useWorkspaces.getState().switchTo('b');
    const second = useWorkspaces.getState().switchTo('c');
    await Promise.all([first, second]);
    await new Promise((r) => setTimeout(r, 700));
    expect(useWorkspaces.getState().activeId).toBe('c');
    expect(useWorkspaces.getState().switching).toBe(false);
    const savedToB = vi.mocked(api.putWindows).mock.calls.filter(([id]) => id === 'b');
    expect(savedToB).toEqual([]);
    stop();
  });
});
