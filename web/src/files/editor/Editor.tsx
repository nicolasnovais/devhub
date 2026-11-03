import { indentUnit } from '@codemirror/language';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { useSettings } from '../../settings/store.ts';
import { docOf, useDocs } from '../docs.ts';
import { detectIndent } from '../indent.ts';
import { extOf, keyOf } from '../paths.ts';
import { baseExtensions } from './setup.ts';

type Props = { path: string; onCursor?(line: number, col: number): void; onSaveAll?(): void };

export default function Editor({ path, onCursor, onSaveAll }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const version = useRef(0);
  const applying = useRef(false);
  const cursorCb = useRef(onCursor);
  const saveAllCb = useRef(onSaveAll);
  cursorCb.current = onCursor;
  saveAllCb.current = onSaveAll;
  const comps = useRef({ readOnly: new Compartment(), wrap: new Compartment(), font: new Compartment(), indent: new Compartment() });
  const doc = useDocs((s) => s.docs[keyOf(path)]);
  const { editorFontSize, editorWrap, editorTabSize } = useSettings((s) => s.settings);

  const report = (v: EditorView) => {
    const head = v.state.selection.main.head;
    const line = v.state.doc.lineAt(head);
    cursorCb.current?.(line.number, head - line.from + 1);
  };

  useEffect(() => {
    const d = docOf(path);
    if (!d || !host.current) return;
    const ind = detectIndent(d.text, editorTabSize);
    const c = comps.current;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: d.text,
        extensions: [
          ...baseExtensions({ ext: extOf(path), onSave: () => void useDocs.getState().save(path), onSaveAll: () => saveAllCb.current?.() }),
          c.readOnly.of(EditorState.readOnly.of(d.readOnly)),
          c.wrap.of(editorWrap ? EditorView.lineWrapping : []),
          c.font.of(EditorView.theme({ '.cm-scroller': { fontSize: `${editorFontSize}px` } })),
          c.indent.of([indentUnit.of(ind.tabs ? '\t' : ' '.repeat(ind.size)), EditorState.tabSize.of(ind.size)]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !applying.current) useDocs.getState().edit(path, u.state.doc.toString());
            if (u.docChanged || u.selectionSet) report(u.view);
          }),
        ],
      }),
    });
    view.current = v;
    version.current = d.version;
    report(v);
    return () => {
      v.destroy();
      view.current = null;
    };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Text replaced from outside (reload, restore, silent sync): swap the document, keep the cursor where it fits.
  useEffect(() => {
    const v = view.current;
    if (!v || !doc || doc.version === version.current) return;
    version.current = doc.version;
    if (v.state.doc.toString() === doc.text) return;
    const anchor = Math.min(v.state.selection.main.anchor, doc.text.length);
    applying.current = true;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: doc.text }, selection: { anchor }, annotations: Transaction.addToHistory.of(false) });
    applying.current = false;
  }, [doc?.version]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = view.current;
    if (!v || !doc) return;
    const c = comps.current;
    v.dispatch({
      effects: [
        c.readOnly.reconfigure(EditorState.readOnly.of(doc.readOnly)),
        c.wrap.reconfigure(editorWrap ? EditorView.lineWrapping : []),
        c.font.reconfigure(EditorView.theme({ '.cm-scroller': { fontSize: `${editorFontSize}px` } })),
      ],
    });
  }, [doc?.readOnly, editorWrap, editorFontSize]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = view.current;
    const r = doc?.reveal;
    if (!v || !r) return;
    const line = v.state.doc.line(Math.max(1, Math.min(r.line, v.state.doc.lines)));
    const pos = line.from + Math.max(0, Math.min(r.col - 1, line.length));
    v.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    v.focus();
    useDocs.getState().reveal(path, null);
  }, [doc?.reveal]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="cm-host" ref={host} data-testid="editor" />;
}
