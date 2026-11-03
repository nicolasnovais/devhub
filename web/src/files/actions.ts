import { useEffect } from 'react';
import { useActions, type Action, type Provider } from '../actions/registry.ts';
import { api } from '../lib/api.ts';
import { activeProject } from '../projects/actions.ts';
import { openApp } from '../shell/transitions.ts';
import { filesWindow, openFile, openFolder, openSearch } from './open.ts';
import { baseName } from './paths.ts';

const fileAction = (path: string, group: string): Action => ({
  id: `file:${path}`,
  title: baseName(path),
  group,
  run: () => {
    openFile(path);
  },
  alt: () => api.openFileExternal(path, 'vscode'),
});

const dirOf = (rel: string) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '·');

export const fileProvider: Provider = {
  id: 'files',
  async run(query, signal) {
    const q = query.trim();
    if (!q) {
      const recent = await api.recentFiles().catch(() => []);
      return recent.slice(0, 8).map((r) => fileAction(r.path, 'recente'));
    }
    const content: Action = { id: 'files:content', title: `Buscar "${q}" no conteúdo`, group: 'busca', run: () => { openSearch(q); } };
    try {
      const res = await api.names(q, { limit: 8 });
      if (signal.aborted) return [];
      return [...res.hits.map((h) => fileAction(h.path, dirOf(h.rel))), content];
    } catch {
      return [content];
    }
  },
};

export function useFileActions(): void {
  useEffect(() => {
    const offProvider = useActions.getState().registerProvider(fileProvider);
    const offActions = useActions.getState().register([
      { id: 'files:search', title: 'Buscar no conteúdo…', group: 'busca', keywords: 'grep procurar texto', run: () => { openSearch(''); } },
      {
        id: 'files:recent', title: 'Arquivos recentes', group: 'arquivos', keywords: 'abertos',
        run: () => {
          const here = activeProject();
          if (filesWindow() || !here) openApp('arquivos');
          else openFolder(here.path);
        },
      },
    ]);
    return () => {
      offProvider();
      offActions();
    };
  }, []);
}
