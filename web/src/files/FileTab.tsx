import { lazy, Suspense, useEffect, useState } from 'react';
import { Banners } from './Banners.tsx';
import { useDocs } from './docs.ts';
import { PREVIEW_KINDS, viewKind } from './kinds.ts';
import type { FilesTab } from './open.ts';
import { extOf, keyOf } from './paths.ts';
import { BinaryCard } from './previews/Binary.tsx';
import { CsvTable } from './previews/CsvTable.tsx';
import { ImageView } from './previews/Image.tsx';
import { JsonTree } from './previews/JsonTree.tsx';
import { MarkdownView } from './previews/Markdown.tsx';
import { PdfView } from './previews/Pdf.tsx';

const Editor = lazy(() => import('./editor/Editor.tsx'));
const Diff = lazy(() => import('./editor/Diff.tsx'));

type Props = { tab: FilesTab; onMode(mode: FilesTab['mode']): void; onCursor(line: number, col: number): void; onSaveAll(): void };

export function FileTab({ tab, onMode, onCursor, onSaveAll }: Props) {
  const kind = viewKind(tab.path);
  if (kind === 'image') return <ImageView path={tab.path} />;
  if (kind === 'pdf') return <PdfView path={tab.path} />;
  return <TextTab tab={tab} onMode={onMode} onCursor={onCursor} onSaveAll={onSaveAll} />;
}

function TextTab({ tab, onMode, onCursor, onSaveAll }: Props) {
  const kind = viewKind(tab.path);
  const doc = useDocs((s) => s.docs[keyOf(tab.path)]);
  const [comparing, setComparing] = useState(false);
  const disk = doc?.disk;
  useEffect(() => {
    void useDocs.getState().open(tab.path);
  }, [tab.path]);
  // The diff never reopens uninvited: leaving the 'changed' state resets it.
  useEffect(() => {
    if (disk !== 'changed') setComparing(false);
  }, [disk]);
  if (!doc || doc.state === 'loading') return <div className="files-msg">Carregando…</div>;
  if (doc.state === 'error') return <div className="files-msg bad">{doc.error}</div>;
  if (doc.state === 'binary') return <BinaryCard path={doc.path} />;
  const hasPreview = PREVIEW_KINDS.has(kind);
  const preview = hasPreview && tab.mode === 'preview' && !doc.dirty;
  return (
    <div className="file-tab">
      <Banners doc={doc} onCompare={() => setComparing(true)} />
      {hasPreview && (
        <div className="view-toggle">
          <button className={preview ? 'on' : ''} onClick={() => onMode('preview')} disabled={doc.dirty} title={doc.dirty ? 'Salve para ver a pré-visualização' : undefined}>Visualizar</button>
          <button className={!preview ? 'on' : ''} onClick={() => onMode('source')}>Fonte</button>
        </div>
      )}
      {preview && kind === 'markdown' && <MarkdownView path={doc.path} text={doc.text} />}
      {preview && kind === 'json' && <JsonTree text={doc.text} />}
      {preview && kind === 'csv' && <CsvTable path={doc.path} text={doc.text} />}
      {!preview && (
        <Suspense fallback={<div className="files-msg">Carregando editor…</div>}>
          <Editor path={doc.path} onCursor={onCursor} onSaveAll={onSaveAll} />
          {comparing && doc.disk === 'changed' && doc.diskText !== null && (
            <Diff
              disk={doc.diskText}
              mine={doc.text}
              ext={extOf(doc.path)}
              onClose={() => setComparing(false)}
              onReload={() => void useDocs.getState().reload(tab.path)}
              onKeepMine={() => void useDocs.getState().keepMine(tab.path)}
            />
          )}
        </Suspense>
      )}
    </div>
  );
}
