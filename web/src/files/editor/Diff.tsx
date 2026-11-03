import { MergeView } from '@codemirror/merge';
import { useEffect, useRef } from 'react';
import { viewerExtensions } from './setup.ts';

type Props = { disk: string; mine: string; ext: string; onClose(): void; onReload?(): void; onKeepMine?(): void };

export default function Diff({ disk, mine, ext, onClose, onReload, onKeepMine }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const closeCb = useRef(onClose);
  closeCb.current = onClose;
  useEffect(() => {
    if (!host.current) return;
    const mv = new MergeView({
      a: { doc: disk, extensions: viewerExtensions(ext) },
      b: { doc: mine, extensions: viewerExtensions(ext) },
      parent: host.current,
      highlightChanges: true,
      gutter: true,
    });
    return () => mv.destroy();
  }, [disk, mine, ext]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeCb.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="diff" role="dialog" aria-label="Comparar com o disco">
      <div className="diff-head">
        <span>No disco</span>
        <span>Minhas alterações</span>
        {onReload && <button className="btn ghost" onClick={onReload}>Recarregar</button>}
        {onKeepMine && <button className="btn" onClick={onKeepMine}>Manter o meu</button>}
        <button className="btn ghost" onClick={onClose}>Fechar</button>
      </div>
      <div className="diff-body" ref={host} />
    </div>
  );
}
