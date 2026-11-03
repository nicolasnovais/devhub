import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { yaml } from '@codemirror/lang-yaml';
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { gotoLine, highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import type { Extension } from '@codemirror/state';
import { crosshairCursor, drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, rectangularSelection } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

export function languageFor(ext: string): Extension | null {
  switch (ext) {
    case '.js': case '.mjs': case '.cjs': return javascript();
    case '.jsx': return javascript({ jsx: true });
    case '.ts': case '.mts': case '.cts': return javascript({ typescript: true });
    case '.tsx': return javascript({ jsx: true, typescript: true });
    case '.json': case '.jsonc': return json();
    case '.css': case '.scss': return css();
    case '.html': case '.htm': return html();
    case '.md': case '.mdx': return markdown();
    case '.py': return python();
    case '.sql': return sql();
    case '.yml': case '.yaml': return yaml();
    case '.ps1': case '.psm1': return StreamLanguage.define(powerShell);
    case '.toml': return StreamLanguage.define(toml);
    case '.sh': case '.bash': return StreamLanguage.define(shell);
    default: return null;
  }
}

export const devhubTheme = EditorView.theme(
  {
    '&': { color: '#f1ecee', backgroundColor: '#050205', height: '100%' },
    '.cm-scroller': { fontFamily: "'JetBrains Mono', monospace", lineHeight: '1.55' },
    '.cm-content': { caretColor: '#fcee0a' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#fcee0a', borderLeftWidth: '2px' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'rgba(0, 229, 245, 0.22)' },
    '.cm-gutters': { backgroundColor: '#050205', color: '#8a8086', border: 'none' },
    '.cm-activeLine': { backgroundColor: 'rgba(252, 238, 10, 0.05)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#fcee0a' },
    '.cm-selectionMatch': { backgroundColor: 'rgba(0, 229, 245, 0.12)' },
    '.cm-searchMatch': { backgroundColor: 'rgba(252, 238, 10, 0.25)', outline: '1px solid rgba(252, 238, 10, 0.5)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(252, 238, 10, 0.5)' },
    '.cm-matchingBracket': { color: '#fcee0a !important', outline: '1px solid rgba(252, 238, 10, 0.5)' },
    '.cm-panels': { backgroundColor: '#0e0a0e', color: '#f1ecee', borderTop: '1px solid rgba(255,255,255,0.1)' },
    '.cm-panel input, .cm-panel button': { fontFamily: "'JetBrains Mono', monospace", fontSize: '13px' },
    '.cm-foldPlaceholder': { backgroundColor: 'rgba(252, 238, 10, 0.15)', border: 'none', color: '#fcee0a' },
  },
  { dark: true },
);

export const devhubHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword], color: '#fcee0a' },
  { tag: [t.string, t.special(t.string), t.regexp], color: '#7bd88f' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#ff9f43' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#8a8086', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#00e5f5' },
  { tag: [t.typeName, t.className, t.namespace, t.tagName], color: '#ff4d6d' },
  { tag: [t.propertyName, t.attributeName], color: '#b3e5fc' },
  { tag: t.heading, color: '#fcee0a', fontWeight: 'bold' },
  { tag: [t.link, t.url], color: '#00e5f5', textDecoration: 'underline' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: 'bold' },
  { tag: t.invalid, color: '#ff4d6d' },
]);

/** Everything except the parts that change at runtime (read-only, wrap, font size, indentation), which use compartments in Editor.tsx. */
export function baseExtensions(o: { ext: string; onSave(): void; onSaveAll(): void }): Extension[] {
  const lang = languageFor(o.ext);
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    foldGutter(),
    history(),
    drawSelection(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true }),
    syntaxHighlighting(devhubHighlight),
    devhubTheme,
    ...(lang ? [lang] : []),
    keymap.of([
      { key: 'Mod-s', preventDefault: true, run: () => { o.onSave(); return true; } },
      { key: 'Mod-Shift-s', preventDefault: true, run: () => { o.onSaveAll(); return true; } },
      { key: 'Mod-g', preventDefault: true, run: gotoLine },
      { key: 'Mod-h', preventDefault: true, run: openSearchPanel },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      indentWithTab,
    ]),
  ];
}

/** Read-only setup for the conflict diff. */
export const viewerExtensions = (ext: string): Extension[] => {
  const lang = languageFor(ext);
  return [lineNumbers(), syntaxHighlighting(devhubHighlight), devhubTheme, EditorView.editable.of(false), ...(lang ? [lang] : [])];
};
