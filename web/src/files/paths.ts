const trimEnd = (p: string) => (/^[a-zA-Z]:[\\/]?$/.test(p) ? `${p.slice(0, 2)}\\` : p.replace(/[\\/]+$/, ''));

export const keyOf = (p: string): string => trimEnd(p.replace(/\//g, '\\')).toLowerCase();
export const samePathKey = (a: string, b: string): boolean => keyOf(a) === keyOf(b);

export function parentOf(p: string): string {
  const t = trimEnd(p.replace(/\//g, '\\'));
  const i = t.lastIndexOf('\\');
  if (i < 0) return t;
  const up = t.slice(0, i);
  return /^[a-zA-Z]:$/.test(up) ? `${up}\\` : up;
}

export const baseName = (p: string): string => trimEnd(p.replace(/\//g, '\\')).split('\\').pop() ?? p;
export const joinPath = (dir: string, name: string): string => `${dir.replace(/[\\/]+$/, '')}\\${name}`;

export function extOf(p: string): string {
  const b = baseName(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i).toLowerCase() : '';
}

export function isUnder(child: string, parent: string): boolean {
  const c = keyOf(child);
  const p = keyOf(parent);
  return c === p || c.startsWith(p.endsWith('\\') ? p : `${p}\\`);
}

export const relTo = (root: string, p: string): string =>
  isUnder(p, root) ? p.replace(/\//g, '\\').slice(trimEnd(root.replace(/\//g, '\\')).length).replace(/^\\/, '').replace(/\\/g, '/') : p;
