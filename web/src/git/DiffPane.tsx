import { MergeView } from '@codemirror/merge';
import { useEffect, useRef } from 'react';
import { viewerExtensions } from '../files/editor/setup.ts';
import { extOf } from '../files/paths.ts';

export default function DiffPane({ oldText, newText, file }: { oldText: string; newText: string; file: string }) {
  const host = useRef<HTMLDivElement>(null);
  const ext = extOf(file); // viewerExtensions wants the dotted, lowercase form
  useEffect(() => {
    if (!host.current) return;
    const mv = new MergeView({
      a: { doc: oldText, extensions: viewerExtensions(ext) },
      b: { doc: newText, extensions: viewerExtensions(ext) },
      parent: host.current, highlightChanges: true, gutter: true,
    });
    return () => mv.destroy();
  }, [oldText, newText, ext]);
  return <div className="diff-body" ref={host} />;
}
