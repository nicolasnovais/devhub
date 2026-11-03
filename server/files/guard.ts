import { lstat, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isInside, pathKey, realDir } from '../paths.ts';

export const MAX_PATH = 260;
export type GuardError = 'outside' | 'bad_name' | 'too_long' | 'not_found';
export type Guarded = { ok: true; path: string; root: string } | { ok: false; error: GuardError };

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[<>:"|?*\\/\u0000-\u001f]/;

/** A single file or folder name that Windows accepts and that cannot climb out of its folder. */
export function validName(name: string): boolean {
  if (!name || name === '.' || name === '..' || name.length > 255) return false;
  if (BAD_CHARS.test(name) || RESERVED.test(name)) return false;
  return !name.endsWith('.') && !name.endsWith(' ');
}

/** Segments after the drive (or UNC share). `..` and `.` are reported as invalid instead of being collapsed. */
function segments(p: string): string[] | null {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  const tail = /^[a-zA-Z]:$/.test(parts[0] ?? '') ? parts.slice(1) : parts;
  return tail.every((s) => s !== '.' && s !== '..') ? tail : null;
}

async function realRoots(roots: string[]): Promise<{ given: string; real: string }[]> {
  const out: { given: string; real: string }[] = [];
  for (const r of roots) {
    const real = await realDir(r);
    if (real) out.push({ given: r, real });
  }
  return out;
}

function owner(real: string, roots: { given: string; real: string }[]): string | null {
  // The longest matching root wins, so a project inside Desktop\Codigos reports the project.
  let best: { given: string; real: string } | null = null;
  for (const r of roots) if (isInside(real, r.real) && (!best || r.real.length > best.real.length)) best = r;
  return best?.real ?? null;
}

function precheck(p: string): GuardError | null {
  if (p.length > MAX_PATH) return 'too_long';
  return segments(p) ? null : 'bad_name';
}

export async function guardExisting(p: string, roots: string[]): Promise<Guarded> {
  const bad = precheck(p);
  if (bad) return { ok: false, error: bad };
  let real: string;
  try {
    real = await realpath(resolve(p));
  } catch {
    return { ok: false, error: 'not_found' };
  }
  const root = owner(real, await realRoots(roots));
  return root ? { ok: true, path: real, root } : { ok: false, error: 'outside' };
}

export async function guardTarget(p: string, roots: string[]): Promise<Guarded> {
  const bad = precheck(p);
  if (bad) return { ok: false, error: bad };
  const abs = resolve(p);
  const rest: string[] = [];
  let cur = abs;
  // Walk up to the nearest folder that exists, then resolve it with realpath so junctions cannot escape.
  for (;;) {
    try {
      const real = await realpath(cur);
      const full = rest.length ? join(real, ...rest.reverse()) : real;
      if (!rest.every(validName)) return { ok: false, error: 'bad_name' };
      const root = owner(full, await realRoots(roots));
      return root ? { ok: true, path: full, root } : { ok: false, error: 'outside' };
    } catch {
      // A dangling junction or symlink fails realpath but still exists: following it could leave the root.
      try {
        await lstat(cur);
        return { ok: false, error: 'outside' };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return { ok: false, error: 'outside' };
      }
      const up = dirname(cur);
      if (up === cur) return { ok: false, error: 'outside' };
      rest.push(cur.slice(up.length).replace(/^[\\/]+/, ''));
      cur = up;
    }
  }
}

/** `root` must be the real path returned by the guard. The root itself and anything inside a `.git` folder cannot be written, moved, renamed or trashed. */
export function isProtected(path: string, root: string): boolean {
  if (pathKey(path) === pathKey(root)) return true;
  return pathKey(relative(root, path)).split(sep).includes('.git');
}

const MESSAGES: Record<GuardError, string> = {
  outside: 'Caminho fora das pastas permitidas',
  bad_name: 'Nome de arquivo inválido',
  too_long: `Caminho com mais de ${MAX_PATH} caracteres`,
  not_found: 'Arquivo ou pasta não encontrado',
};
const STATUS: Record<GuardError, number> = { outside: 403, bad_name: 400, too_long: 400, not_found: 404 };

export function guardReply(error: GuardError): { status: number; body: { error: string; message: string } } {
  return { status: STATUS[error], body: { error, message: MESSAGES[error] } };
}
