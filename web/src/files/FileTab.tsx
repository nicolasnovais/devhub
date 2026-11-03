import { lazy, Suspense, useEffect, useState } from 'react';
import { Banners } from './Banners.tsx';
import { useDocs } from './docs.ts';
import type { FilesTab } from './open.ts';
import { extOf, keyOf } from './paths.ts';

const Editor = lazy(() => import('./editor/Editor.tsx'));
const Diff = lazy(() => import('./editor/Diff.tsx'));

type Props = { tab: FilesTab; onMode(mode: FilesTab['mode']): void; onCursor(line: number, col: number): void; onSaveAll(): void };

export function FileTab({ tab, onCursor, onSaveAll }: Props) {
  const doc = useDocs((s) => s.docs[keyOf(tab.path)]);
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    void useDocs.getState().open(tab.path);
  }, [tab.path]);
  if (!doc || doc.state === 'loading') return <div className="files-msg">Carregando…</div>;
  if (doc.state === 'error') return <div className="files-msg bad">{doc.error}</div>;
  if (doc.state === 'binary') return <div className="files-msg">Arquivo binário</div>;
  return (
    <div className="file-tab">
      <Banners doc={doc} onCompare={() => setComparing(true)} />
      <Suspense fallback={<div className="files-msg">Carregando editor…</div>}>
        <Editor path={doc.path} onCursor={onCursor} onSaveAll={onSaveAll} />
        {comparing && doc.diskText !== null && <Diff disk={doc.diskText} mine={doc.text} ext={extOf(doc.path)} onClose={() => setComparing(false)} />}
      </Suspense>
    </div>
  );
}
