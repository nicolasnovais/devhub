// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const entry = (dir: string, name: string, isDir = false, extra = {}) => ({ name, path: `${dir}\\${name}`, dir: isDir, size: 3, mtime: 1, hidden: name.startsWith('.'), ignored: false, git: null, dirty: false, ...extra });
const tree: Record<string, unknown[]> = {
  'C:\\R': [entry('C:\\R', 'src', true, { dirty: true }), entry('C:\\R', '.env'), entry('C:\\R', 'README.md', false, { git: 'M' })],
  'C:\\R\\src': [entry('C:\\R\\src', 'a.ts')],
};
vi.mock('../../../web/src/lib/api.ts', async (orig) => {
  const actual = await orig<typeof import('../../../web/src/lib/api.ts')>();
  return {
  ApiError: actual.ApiError,
  rawUrl: (p: string) => `/raw?${p}`,
  api: {
    filesInfo: vi.fn(async () => ({ roots: [{ path: 'C:\\R', name: 'R', kind: 'root', missing: false, indexed: true }], index: [{ root: 'C:\\R', state: 'ready', count: 3, error: null }], rgError: null })),
    listDir: vi.fn(async (p: string) => tree[p] ?? []),
    readFile: vi.fn(async (path: string) => ({ path, content: 'hello', mtime: 1, size: 5, bom: false, eol: 'lf', readOnly: false, reason: null })),
    getDraft: vi.fn(async () => { throw new actual.ApiError(404, 'not found'); }),
    recentFiles: vi.fn(async () => []),
    renameFile: vi.fn(async (path: string, name: string) => ({ path: `C:\\R\\${name}` })),
    trashFiles: vi.fn(async (paths: string[]) => ({ done: paths.map((p) => ({ from: p, to: null })), failed: [] })),
    createFile: vi.fn(async (path: string) => ({ path })),
    moveFiles: vi.fn(async (paths: string[]) => ({ done: paths.map((p) => ({ from: p, to: p })), failed: [] })),
    createNotification: vi.fn(async (n: object) => ({ id: crypto.randomUUID(), read: false, createdAt: '', ...n })),
  },
  };
});
vi.mock('../../../web/src/files/editor/Editor.tsx', async () => {
  const { useDocs } = await import('../../../web/src/files/docs.ts');
  const { keyOf } = await import('../../../web/src/files/paths.ts');
  return { default: ({ path }: { path: string }) => <pre data-testid="file-text">{useDocs((s) => s.docs[keyOf(path)]?.text)}</pre> };
});
vi.mock('../../../web/src/terminal/actions.ts', () => ({ newTerminalTab: vi.fn(async () => {}) }));

import { FilesApp } from '../../../web/src/apps/Files.tsx';
import { useDocs } from '../../../web/src/files/docs.ts';
import { filesProps } from '../../../web/src/files/open.ts';
import { useFiles } from '../../../web/src/files/store.ts';
import { api } from '../../../web/src/lib/api.ts';
import { requestClose } from '../../../web/src/wm/guards.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

let win: string;
beforeEach(() => {
  vi.clearAllMocks();
  resetWm();
  useDocs.setState({ docs: {} });
  useFiles.setState({ info: null, dirs: {} });
  win = useWm.getState().open('arquivos', { props: { root: 'C:\\R', cwd: 'C:\\R', expanded: ['C:\\R'], tabs: [], active: null } });
  vi.stubGlobal('confirm', vi.fn(() => true));
});
afterEach(cleanup);

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('FilesApp', () => {
  it('renders the tree with folders first, hides dotfiles and shows git marks', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    const rows = screen.getAllByTestId('tree-row').map((r) => r.getAttribute('data-name'));
    expect(rows).toEqual(['src', 'README.md']);
    expect(screen.getByText('M')).toBeTruthy();
  });

  it('expands a folder, opens a file in a tab and shows its text', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    fireEvent.click(screen.getByText('src'));
    await settle();
    fireEvent.click(screen.getByText('a.ts'));
    await settle();
    expect(filesProps(useWm.getState().wins[win]).active).toBe('C:\\R\\src\\a.ts');
    expect(within(screen.getByTestId('files-tabs')).getByText('a.ts')).toBeTruthy();
    expect((await screen.findByTestId('file-text')).textContent).toBe('hello');
  });

  it('rereads a folder each time it is expanded', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    fireEvent.click(screen.getByText('src'));
    await settle();
    fireEvent.click(screen.getByText('src'));
    await settle();
    const before = tree['C:\\R\\src'];
    tree['C:\\R\\src'] = [...before, entry('C:\\R\\src', 'new.ts')];
    fireEvent.click(screen.getByText('src'));
    await settle();
    tree['C:\\R\\src'] = before;
    expect(screen.getByText('new.ts')).toBeTruthy();
  });

  it('dropping on a file moves into the folder of that file, not the root', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    fireEvent.click(screen.getByText('src'));
    await settle();
    const row = screen.getByText('a.ts').closest('[data-testid="tree-row"]')!;
    fireEvent.drop(row, { dataTransfer: { types: ['application/x-devhub-paths'], getData: () => JSON.stringify(['C:\\R\\README.md']) } });
    await settle();
    expect(api.moveFiles).toHaveBeenCalledWith(['C:\\R\\README.md'], 'C:\\R\\src');
  });

  it('renames with F2 and trashes with Del', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    const readme = screen.getByText('README.md');
    fireEvent.click(readme);
    fireEvent.keyDown(screen.getByTestId('tree'), { key: 'F2' });
    const input = screen.getByLabelText('Novo nome') as HTMLInputElement;
    expect(input.value).toBe('README.md');
    fireEvent.change(input, { target: { value: 'LEIAME.md' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(api.renameFile).toHaveBeenCalledWith('C:\\R\\README.md', 'LEIAME.md');
    fireEvent.click(screen.getByText('src'));
    fireEvent.keyDown(screen.getByTestId('tree'), { key: 'Delete' });
    await settle();
    expect(api.trashFiles).toHaveBeenCalledWith(['C:\\R\\src']);
  });

  it('creates a new file from the toolbar', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Novo arquivo' }));
    const input = screen.getByLabelText('Nome do arquivo');
    fireEvent.change(input, { target: { value: 'notes.md' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(api.createFile).toHaveBeenCalledWith('C:\\R\\notes.md', 'file');
  });

  it('asks before closing the window with unsaved changes', async () => {
    useWm.getState().setProps(win, { tabs: [{ path: 'C:\\R\\src\\a.ts', mode: 'preview' }], active: 'C:\\R\\src\\a.ts' });
    render(<FilesApp winId={win} />);
    await settle();
    useDocs.getState().edit('C:\\R\\src\\a.ts', 'changed');
    vi.mocked(confirm).mockReturnValueOnce(false);
    expect(await requestClose(win)).toBe(false);
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/não salvas em 1 arquivo/));
  });

  it('shows the name input for a new item in a collapsed folder and releases the keyboard on Esc', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    fireEvent.click(screen.getByText('src'));
    await settle();
    fireEvent.click(screen.getByText('src'));
    await settle();
    expect(screen.queryByText('a.ts')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Novo arquivo' }));
    await settle();
    const input = screen.getByLabelText('Nome do arquivo');
    fireEvent.keyDown(input, { key: 'Escape' });
    await settle();
    expect(screen.queryByLabelText('Nome do arquivo')).toBeNull();
    fireEvent.keyDown(screen.getByTestId('tree'), { key: 'F2' });
    expect(screen.getByLabelText('Novo nome')).toBeTruthy();
  });

  it('commits a rename on blur and closes the context menu on an outside mousedown', async () => {
    render(<FilesApp winId={win} />);
    await settle();
    fireEvent.click(screen.getByText('README.md'));
    fireEvent.keyDown(screen.getByTestId('tree'), { key: 'F2' });
    const input = screen.getByLabelText('Novo nome');
    fireEvent.change(input, { target: { value: 'B.md' } });
    fireEvent.blur(input);
    await settle();
    expect(api.renameFile).toHaveBeenCalledWith('C:\\R\\README.md', 'B.md');
    fireEvent.contextMenu(screen.getByText('src'));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
