// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ api: {} }));

import { useDocs } from '../../../web/src/files/docs.ts';
import { filesProps, openFile, openFolder, openSearch, rootFor } from '../../../web/src/files/open.ts';
import { onDiskChange, useFiles } from '../../../web/src/files/store.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

beforeEach(() => {
  resetWm();
  useDocs.setState({ docs: {} });
  useFiles.setState({
    info: {
      roots: [
        { path: 'C:\\Code', name: 'Code', kind: 'root', missing: false, indexed: true },
        { path: 'C:\\Code\\app', name: 'app', kind: 'project', missing: false, indexed: false },
      ],
      index: [],
      rgError: null,
    },
    dirs: {},
  });
});

describe('open helpers', () => {
  it('picks the most specific root', () => {
    expect(rootFor('C:\\Code\\app\\src\\a.ts')).toBe('C:\\Code\\app');
    expect(rootFor('C:\\Code\\other\\b.ts')).toBe('C:\\Code');
    expect(rootFor('D:\\x')).toBeNull();
  });

  it('opens a file in a new Arquivos window, expanding its folders', () => {
    const id = openFile('C:\\Code\\app\\src\\lib\\a.ts', { line: 3, col: 2 });
    const p = filesProps(useWm.getState().wins[id]);
    expect(p).toMatchObject({ root: 'C:\\Code\\app', active: 'C:\\Code\\app\\src\\lib\\a.ts', tabs: [{ path: 'C:\\Code\\app\\src\\lib\\a.ts', mode: 'source' }] });
    expect(p.expanded).toEqual(['C:\\Code\\app', 'C:\\Code\\app\\src', 'C:\\Code\\app\\src\\lib']);
  });

  it('shows the source when opening at a position, so the line can be revealed', () => {
    const a = openFile('C:\\Code\\app\\README.md');
    openFile('C:\\Code\\app\\README.md', { line: 9, col: 1 });
    openFile('C:\\Code\\app\\b.md', { line: 2, col: 1 });
    expect(filesProps(useWm.getState().wins[a]).tabs.map((t) => t.mode)).toEqual(['source', 'source']);
  });

  it('treats a reconnect as a full change of every indexed root', () => {
    const seen: string[] = [];
    const off = onDiskChange((c) => { if (c.full) seen.push(c.root); });
    useFiles.getState().resend();
    off();
    expect(seen).toEqual(['C:\\Code']);
  });

  it('reuses the window and does not duplicate tabs', () => {
    const a = openFile('C:\\Code\\app\\a.ts');
    const b = openFile('C:\\Code\\app\\b.ts');
    openFile('c:\\code\\app\\A.TS');
    expect(b).toBe(a);
    const p = filesProps(useWm.getState().wins[a]);
    expect(p.tabs.map((t) => t.path)).toEqual(['C:\\Code\\app\\a.ts', 'C:\\Code\\app\\b.ts']);
    expect(p.active).toBe('C:\\Code\\app\\a.ts');
  });

  it('opens a folder and the search app', () => {
    const id = openFolder('C:\\Code\\other');
    expect(filesProps(useWm.getState().wins[id])).toMatchObject({ root: 'C:\\Code', cwd: 'C:\\Code\\other' });
    const s = openSearch('needle', 'C:\\Code\\app');
    expect(useWm.getState().wins[s]).toMatchObject({ appId: 'busca', props: { query: 'needle', scope: 'C:\\Code\\app' } });
  });
});
