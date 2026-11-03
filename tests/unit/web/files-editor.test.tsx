// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON() {} }) as DOMRect;

vi.mock('../../../web/src/lib/api.ts', () => ({
  ApiError: class extends Error {},
  api: { writeFile: vi.fn(async () => ({ mtime: 2, size: 3 })), putDraft: vi.fn(async () => {}), deleteDraft: vi.fn(async () => {}), readFile: vi.fn(), createNotification: vi.fn() },
}));

import Editor from '../../../web/src/files/editor/Editor.tsx';
import { languageFor } from '../../../web/src/files/editor/setup.ts';
import { docOf, useDocs, type Doc } from '../../../web/src/files/docs.ts';
import { api } from '../../../web/src/lib/api.ts';

const P = 'C:\\R\\a.ts';
const doc = (o: Partial<Doc> = {}): Doc => ({
  path: P, state: 'ready', error: null, text: 'const a = 1;\nconst b = 2;\n', saved: 'const a = 1;\nconst b = 2;\n', version: 1, base: { mtime: 1, size: 26 },
  eol: 'lf', bom: false, readOnly: false, reason: null, dirty: false, restored: false, disk: 'same', diskText: null, reveal: null, ...o,
});
beforeEach(() => {
  vi.clearAllMocks();
  useDocs.setState({ docs: { 'c:\\r\\a.ts': doc() } });
});
afterEach(cleanup);

const viewOf = () => EditorView.findFromDOM(screen.getByTestId('editor').querySelector('.cm-editor') as HTMLElement)!;

describe('Editor', () => {
  it('picks languages by extension', () => {
    expect(languageFor('.ts')).not.toBeNull();
    expect(languageFor('.ps1')).not.toBeNull();
    expect(languageFor('.xyz')).toBeNull();
  });

  it('reports edits to the docs store and saves with Ctrl+S', async () => {
    render(<Editor path={P} />);
    const v = viewOf();
    act(() => { v.dispatch({ changes: { from: 0, insert: '// hi\n' } }); });
    expect(docOf(P)!.dirty).toBe(true);
    expect(docOf(P)!.text.startsWith('// hi\n')).toBe(true);
    await act(async () => {
      v.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
      await Promise.resolve();
    });
    expect(api.writeFile).toHaveBeenCalledWith(expect.objectContaining({ path: P, content: docOf(P)!.text }));
  });

  it('replaces its content when the doc version changes and honors read-only', () => {
    render(<Editor path={P} />);
    act(() => { useDocs.setState({ docs: { 'c:\\r\\a.ts': doc({ text: 'reloaded\n', saved: 'reloaded\n', version: 2, readOnly: true }) } }); });
    const v = viewOf();
    expect(v.state.doc.toString()).toBe('reloaded\n');
    expect(v.state.readOnly).toBe(true);
    expect(docOf(P)!.dirty).toBe(false);
  });

  it('keeps external replacements out of the undo history', () => {
    render(<Editor path={P} />);
    act(() => { useDocs.setState({ docs: { 'c:\\r\\a.ts': doc({ text: 'reloaded\n', saved: 'reloaded\n', version: 2 }) } }); });
    const v = viewOf();
    expect(v.state.doc.toString()).toBe('reloaded\n');
    undo(v);
    expect(v.state.doc.toString()).toBe('reloaded\n');
  });

  it('moves the cursor to a revealed position and clears it', () => {
    const onCursor = vi.fn();
    render(<Editor path={P} onCursor={onCursor} />);
    act(() => { useDocs.getState().reveal(P, { line: 2, col: 7 }); });
    const v = viewOf();
    expect(v.state.selection.main.head).toBe(v.state.doc.line(2).from + 6);
    expect(onCursor).toHaveBeenLastCalledWith(2, 7);
    expect(docOf(P)!.reveal).toBeNull();
  });
});
