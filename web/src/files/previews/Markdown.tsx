import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useMemo, type MouseEvent } from 'react';
import { rawUrl } from '../../lib/api.ts';
import { openFile } from '../open.ts';
import { joinPath, parentOf } from '../paths.ts';

const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const resolveRel = (dir: string, rel: string) => safeDecode(rel.split(/[?#]/)[0]).split('/').filter(Boolean).reduce((acc, seg) => (seg === '..' ? parentOf(acc) : seg === '.' ? acc : joinPath(acc, seg)), dir);

export function renderMarkdown(md: string, dir: string): string {
  const raw = marked.parse(md, { async: false, gfm: true }) as string;
  const clean = DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } });
  const doc = new DOMParser().parseFromString(`<div>${clean}</div>`, 'text/html');
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (src && !ABSOLUTE.test(src)) img.setAttribute('src', rawUrl(resolveRel(dir, src)));
  }
  for (const a of doc.querySelectorAll('a')) {
    const href = a.getAttribute('href') ?? '';
    if (/^(?:https?:|\/\/)/i.test(href)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    }
  }
  return doc.body.firstElementChild!.innerHTML;
}

export function MarkdownView({ path, text }: { path: string; text: string }) {
  const dir = parentOf(path);
  const html = useMemo(() => renderMarkdown(text, dir), [text, dir]);
  const onClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    const href = a?.getAttribute('href') ?? '';
    if (!a || !href) return;
    if (href.startsWith("#")) {
      e.preventDefault();
      const id = safeDecode(href.slice(1));
      if (id) Array.from(e.currentTarget.querySelectorAll("[id]")).find((n) => n.id === id)?.scrollIntoView?.();
      return;
    }
    if (ABSOLUTE.test(href)) return;
    e.preventDefault();
    openFile(resolveRel(dir, href));
  };
  // The HTML went through DOMPurify above.
  return <article className="md" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}
