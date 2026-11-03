// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    createFile: vi.fn(async (path: string) => ({ path })),
    renameFile: vi.fn(async (path: string, name: string) => ({ path: `${path.slice(0, path.lastIndexOf('\\'))}\\${name}` })),
    moveFiles: vi.fn(async (paths: string[], dest: string) => ({ done: paths.map((p) => ({ from: p, to: `${dest}\\${p.split('\\').pop()}` })), failed: [] })),
    copyFiles: vi.fn(async () => ({ done: [], failed: [{ path: 'C:\\R\\x', error: 'Sem permissão' }] })),
    trashFiles: vi.fn(async (paths: string[]) => ({ done: paths.map((p) => ({ from: p, to: null })), failed: [] })),
    listDir: vi.fn(async () => []),
    createNotification: vi.fn(async (n: object) => ({ id: crypto.randomUUID(), read: false, createdAt: '', ...n })),
    deleteDraft: vi.fn(async () => {}),
  },
}));
vi.mock('../../../web/src/files/open.ts', async (orig) => ({ ...(await orig<object>()), openFile: vi.fn() }));

import { useDocs } from '../../../web/src/files/docs.ts';
import { filesProps, openFile } from '../../../web/src/files/open.ts';
import { copyItems, createAt, getClip, moveItems, paste, renameItem, setClip, trashItems } from '../../../web/src/files/ops.ts';
import { api } from '../../../web/src/lib/api.ts';
import { useNotify } from '../../../web/src/notify/store.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

let win: string;
beforeEach(() => {
  vi.clearAllMocks();
  resetWm();
  useDocs.setState({ docs: {} });
  win = useWm.getState().open('arquivos', { props: { root: 'C:\\R', cwd: 'C:\\R', expanded: ['C:\\R', 'C:\\R\\src'], tabs: [{ path: 'C:\\R\\src\\a.ts', mode: 'preview' }], active: 'C:\\R\\src\\a.ts' } });
  vi.stubGlobal('confirm', vi.fn(() => true));
});

describe('file operations', () => {
  it('creates a file (with subfolders) and opens it', async () => {
    expect(await createAt('C:\\R', 'file', 'lib/new.ts')).toBe('C:\\R\\lib\\new.ts');
    expect(api.createFile).toHaveBeenCalledWith('C:\\R\\lib\\new.ts', 'file');
    expect(openFile).toHaveBeenCalledWith('C:\\R\\lib\\new.ts');
    expect(await createAt('C:\\R', 'dir', ' ')).toBeNull();
  });

  it('renames and moves keep tabs and expanded folders pointing at the new paths', async () => {
    await renameItem('C:\\R\\src', 'lib');
    let p = filesProps(useWm.getState().wins[win]);
    expect(p.tabs[0].path).toBe('C:\\R\\lib\\a.ts');
    expect(p.active).toBe('C:\\R\\lib\\a.ts');
    expect(p.expanded).toEqual(['C:\\R', 'C:\\R\\lib']);
    await moveItems(['C:\\R\\lib\\a.ts'], 'C:\\R\\dest');
    p = filesProps(useWm.getState().wins[win]);
    expect(p.tabs[0].path).toBe('C:\\R\\dest\\a.ts');
  });

  it('reports partial failures in a toast', async () => {
    await copyItems(['C:\\R\\x'], 'C:\\R\\d');
    expect(useNotify.getState().toasts.at(-1)?.title).toMatch(/falh/i);
  });

  it('asks before trashing, closes trashed tabs and does nothing when cancelled', async () => {
    vi.mocked(confirm).mockReturnValueOnce(false);
    await trashItems(['C:\\R\\src\\a.ts']);
    expect(api.trashFiles).not.toHaveBeenCalled();
    await trashItems(['C:\\R\\src']);
    expect(api.trashFiles).toHaveBeenCalledWith(['C:\\R\\src']);
    expect(filesProps(useWm.getState().wins[win]).tabs).toEqual([]);
  });

  it('pastes a cut as a move and clears the clipboard, a copy stays', async () => {
    setClip({ op: 'cut', paths: ['C:\\R\\src\\a.ts'] });
    await paste('C:\\R\\other');
    expect(api.moveFiles).toHaveBeenCalledWith(['C:\\R\\src\\a.ts'], 'C:\\R\\other');
    expect(getClip()).toBeNull();
    setClip({ op: 'copy', paths: ['C:\\R\\x'] });
    await paste('C:\\R');
    expect(api.copyFiles).toHaveBeenCalledWith(['C:\\R\\x'], 'C:\\R');
    expect(getClip()).not.toBeNull();
  });
});
