import { MergeView } from '@codemirror/merge';
import { useEffect, useRef } from 'react';
import { viewerExtensions } from './setup.ts';

export default function Diff({ disk, mine, ext, onClose }: { disk: string; mine: string; ext: string; onClose(): void }) {
  const host = useRef<HTMLDivElement>(null);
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
  return (
    <div className="diff" role="dialog" aria-label="Comparar com o disco">
      <div className="diff-head">
        <span>No disco</span>
        <span>Minhas alterações</span>
        <button className="btn ghost" onClick={onClose}>Fechar</button>
      </div>
      <div className="diff-body" ref={host} />
    </div>
  );
}
