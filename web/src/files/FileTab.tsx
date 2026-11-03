import { useEffect } from 'react';
import { useDocs } from './docs.ts';
import type { FilesTab } from './open.ts';
import { keyOf } from './paths.ts';

export function FileTab({ tab }: { tab: FilesTab; onMode(mode: FilesTab['mode']): void; onCursor(line: number, col: number): void; onSaveAll(): void }) {
  const doc = useDocs((s) => s.docs[keyOf(tab.path)]);
  useEffect(() => {
    void useDocs.getState().open(tab.path);
  }, [tab.path]);
  if (!doc || doc.state === 'loading') return <div className="files-msg">Carregando…</div>;
  if (doc.state === 'error') return <div className="files-msg bad">{doc.error}</div>;
  if (doc.state === 'binary') return <div className="files-msg">Arquivo binário</div>;
  return <pre className="file-pre" data-testid="file-text">{doc.text}</pre>;
}
