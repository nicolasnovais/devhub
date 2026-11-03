import { extOf } from './paths.ts';

export type ViewKind = 'text' | 'markdown' | 'image' | 'pdf' | 'json' | 'csv';
export const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp']);
/** Kinds whose tab can switch between the preview and the source editor. */
export const PREVIEW_KINDS = new Set<ViewKind>(['markdown', 'json', 'csv']);

export function viewKind(path: string): ViewKind {
  const ext = extOf(path);
  if (ext === '.md' || ext === '.mdx') return 'markdown';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (ext === '.pdf') return 'pdf';
  if (ext === '.json') return 'json';
  if (ext === '.csv' || ext === '.tsv') return 'csv';
  return 'text';
}

const LANGS: Record<string, string> = {
  '.ts': 'TypeScript', '.mts': 'TypeScript', '.cts': 'TypeScript', '.tsx': 'TypeScript React',
  '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JavaScript React',
  '.json': 'JSON', '.jsonc': 'JSON', '.css': 'CSS', '.scss': 'SCSS', '.html': 'HTML', '.htm': 'HTML',
  '.md': 'Markdown', '.mdx': 'MDX', '.py': 'Python', '.sql': 'SQL', '.yml': 'YAML', '.yaml': 'YAML',
  '.ps1': 'PowerShell', '.psm1': 'PowerShell', '.toml': 'TOML', '.sh': 'Shell', '.bash': 'Shell', '.csv': 'CSV', '.tsv': 'TSV',
};
export const langLabel = (path: string): string => LANGS[extOf(path)] ?? 'Texto';
