// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON() {} }) as DOMRect;

vi.mock('../../../web/src/lib/api.ts', () => ({
  ApiError: class extends Error {},
  rawUrl: (p: string) => `/api/files/raw?path=${encodeURIComponent(p)}`,
  api: { openFileExternal: vi.fn(async () => {}), readFile: vi.fn(), putDraft: vi.fn(async () => {}), deleteDraft: vi.fn(async () => {}), createNotification: vi.fn() },
}));
vi.mock('../../../web/src/files/open.ts', () => ({ openFile: vi.fn() }));
vi.mock('../../../web/src/files/editor/Editor.tsx', () => ({ default: () => <div data-testid="editor" /> }));

import { FileTab } from '../../../web/src/files/FileTab.tsx';
import Diff from '../../../web/src/files/editor/Diff.tsx';
import { useDocs, type Doc } from '../../../web/src/files/docs.ts';

const P = 'C:\\R\\a.ts';
const K = 'c:\\r\\a.ts';
const doc = (o: Partial<Doc> = {}): Doc => ({
  path: P, state: 'ready', error: null, text: 'mine\n', saved: 'orig\n', version: 1, base: { mtime: 1, size: 5 },
  eol: 'lf', bom: false, readOnly: false, reason: null, dirty: true, restored: false, disk: 'same', diskText: null, reveal: null, ...o,
});
const props = { onMode: vi.fn(), onCursor: vi.fn(), onSaveAll: vi.fn() };
const setDoc = (o: Partial<Doc>) => act(() => { useDocs.setState({ docs: { [K]: doc(o) } }); });

beforeEach(() => {
  useDocs.setState({ docs: { [K]: doc() }, open: vi.fn(async () => {}) } as never);
});
afterEach(cleanup);

describe('FileTab diff handling', () => {
  it('shows the diff only while the doc is changed, and does not reopen it uninvited', async () => {
    setDoc({ disk: 'changed', diskText: 'disk\n' });
    render(<FileTab tab={{ path: P, mode: 'source' }} {...props} />);
    fireEvent.click(await screen.findByText('Comparar'));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    setDoc({ disk: 'same', diskText: null });
    expect(screen.queryByRole('dialog')).toBeNull();
    setDoc({ disk: 'changed', diskText: 'disk2\n' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Comparar')).toBeTruthy();
  });
});

describe('Diff header actions', () => {
  it('offers Recarregar, Manter o meu and closes with Esc', () => {
    const onClose = vi.fn();
    const onReload = vi.fn();
    const onKeepMine = vi.fn();
    render(<Diff disk={'a\n'} mine={'b\n'} ext=".ts" onClose={onClose} onReload={onReload} onKeepMine={onKeepMine} />);
    fireEvent.click(screen.getByText('Recarregar'));
    fireEvent.click(screen.getByText('Manter o meu'));
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onKeepMine).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
