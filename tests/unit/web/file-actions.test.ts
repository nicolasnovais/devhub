// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    recentFiles: vi.fn(async () => [{ path: 'C:\\R\\recent.md', openedAt: 1 }]),
    names: vi.fn(async () => ({ hits: [{ path: 'C:\\R\\src\\Button.tsx', root: 'C:\\R', rel: 'src/Button.tsx', name: 'Button.tsx', score: 9 }], partial: false })),
    openFileExternal: vi.fn(async () => {}),
  },
}));
vi.mock('../../../web/src/files/open.ts', () => ({ openFile: vi.fn(), openSearch: vi.fn(), openFolder: vi.fn(), filesWindow: vi.fn(() => null) }));

import { fileProvider } from '../../../web/src/files/actions.ts';
import { openFile, openSearch } from '../../../web/src/files/open.ts';
import { api } from '../../../web/src/lib/api.ts';

beforeEach(() => vi.clearAllMocks());

describe('fileProvider', () => {
  it('shows recent files for an empty query', async () => {
    const list = await fileProvider.run('', new AbortController().signal);
    expect(list.map((a) => a.title)).toEqual(['recent.md']);
  });

  it('shows name hits plus a content search action', async () => {
    const list = await fileProvider.run('butt', new AbortController().signal);
    expect(api.names).toHaveBeenCalledWith('butt', { limit: 8 });
    expect(list.map((a) => [a.title, a.group])).toEqual([['Button.tsx', 'src'], ['Buscar "butt" no conteúdo', 'busca']]);
    await list[0].run();
    expect(openFile).toHaveBeenCalledWith('C:\\R\\src\\Button.tsx');
    await list[0].alt!();
    expect(api.openFileExternal).toHaveBeenCalledWith('C:\\R\\src\\Button.tsx', 'vscode');
    await list[1].run();
    expect(openSearch).toHaveBeenCalledWith('butt');
  });

  it('returns nothing when search is unavailable', async () => {
    vi.mocked(api.names).mockRejectedValueOnce(new Error('rg_unavailable'));
    expect((await fileProvider.run('x', new AbortController().signal)).map((a) => a.id)).toEqual(['files:content']);
  });
});
