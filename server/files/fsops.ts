import { randomBytes } from 'node:crypto';
import { cp, mkdir, open, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { BatchResult, Eol, FileEntry, FileStat, FileText } from '../../shared/types.ts';
import { isInside, pathKey } from '../paths.ts';
import { decodeText, encodeText, isBinary } from './text.ts';

const MB = 1024 * 1024;
export const LIMITS = { editor: 5 * MB, preview: 1 * MB, raw: 20 * MB } as const;
const ALWAYS_IGNORED = new Set(['node_modules', '.git']);
const SYSTEM_HIDDEN = new Set(['desktop.ini', 'thumbs.db']);

export function fsError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  switch (code) {
    case 'EACCES':
    case 'EPERM':
      return 'Sem permissão';
    case 'EBUSY':
      return 'Arquivo em uso por outro programa';
    case 'ENOENT':
      return 'Não encontrado';
    case 'EEXIST':
      return 'Já existe um item com esse nome no destino';
    case 'ENOTEMPTY':
      return 'A pasta não está vazia';
    default:
      return err instanceof Error ? err.message : String(err);
  }
}

const toStat = (s: { mtimeMs: number; size: number }): FileStat => ({ mtime: Math.trunc(s.mtimeMs), size: s.size });

export async function statFile(path: string): Promise<FileStat | null> {
  try {
    return toStat(await stat(path));
  } catch {
    return null;
  }
}

export async function listDir(dir: string): Promise<FileEntry[]> {
  const names = await readdir(dir);
  const entries: FileEntry[] = [];
  for (const name of names) {
    const path = join(dir, name);
    try {
      const s = await stat(path);
      entries.push({
        name,
        path,
        dir: s.isDirectory(),
        size: s.isDirectory() ? 0 : s.size,
        mtime: Math.trunc(s.mtimeMs),
        hidden: name.startsWith('.') || SYSTEM_HIDDEN.has(name.toLowerCase()),
        ignored: ALWAYS_IGNORED.has(name.toLowerCase()),
        git: null,
        dirty: false,
      });
    } catch {
      // broken link or no permission: leave it out
    }
  }
  const coll = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return entries.sort((a, b) => (a.dir === b.dir ? coll.compare(a.name, b.name) : a.dir ? -1 : 1));
}

async function readHead(path: string, bytes: number): Promise<Buffer> {
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await fh.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

export async function readText(path: string, o: { protected?: boolean } = {}): Promise<FileText | 'binary'> {
  const s = await stat(path);
  const big = s.size > LIMITS.editor;
  let buf = await readHead(path, big ? LIMITS.preview : s.size);
  if (isBinary(buf)) return 'binary';
  if (big) {
    const cut = buf.lastIndexOf(0x0a);
    if (cut > 0) buf = buf.subarray(0, cut + 1);
  }
  const d = decodeText(buf);
  const reason = big
    ? 'Arquivo com mais de 5 MB: mostrando só o primeiro 1 MB, sem edição'
    : !d.valid
      ? 'O arquivo não está em UTF-8: aberto só para leitura'
      : o.protected
        ? 'Arquivo dentro de .git: aberto só para leitura'
        : null;
  return { path, content: d.content, mtime: Math.trunc(s.mtimeMs), size: s.size, bom: d.bom, eol: d.eol, readOnly: reason !== null, reason };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES']);

export async function writeText(
  path: string,
  content: string,
  base: FileStat,
  eol: Eol,
  bom: boolean,
  o: { retries?: number; retryMs?: number } = {},
): Promise<{ ok: true; stat: FileStat } | { ok: false; current: FileStat }> {
  const current = await statFile(path);
  if (current && (current.mtime !== base.mtime || current.size !== base.size)) return { ok: false, current };
  await mkdir(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${basename(path)}.devhub-${randomBytes(4).toString('hex')}.tmp`);
  // The window between the stat check above and the rename is accepted for a local tool.
  try {
    await writeFile(tmp, encodeText(content, eol, bom));
    const retries = o.retries ?? 3;
    for (let i = 0; ; i++) {
      try {
        await rename(tmp, path);
        break;
      } catch (err) {
        if (i >= retries || !BUSY.has((err as { code?: string }).code ?? '')) throw err;
        await sleep(o.retryMs ?? 300);
      }
    }
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
  return { ok: true, stat: toStat(await stat(path)) };
}

export async function createEntry(path: string, kind: 'file' | 'dir'): Promise<'ok' | 'exists'> {
  if (await statFile(path)) return 'exists';
  if (kind === 'dir') {
    await mkdir(path, { recursive: true });
    return 'ok';
  }
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(path, '', { flag: 'wx' });
  } catch (err) {
    if ((err as { code?: string }).code === 'EEXIST') return 'exists';
    throw err;
  }
  return 'ok';
}

export async function renameEntry(path: string, name: string): Promise<string | 'exists'> {
  const target = join(dirname(path), name);
  const caseOnly = pathKey(target) === pathKey(path);
  if (!caseOnly && (await statFile(target))) return 'exists';
  await rename(path, target);
  return target;
}

export function copyName(name: string, n: number, dir: boolean): string {
  const ext = dir || name.startsWith('.') ? '' : extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  return `${stem} (cópia${n > 1 ? ` ${n}` : ''})${ext}`;
}

const INTO_SELF = 'Não dá para mover uma pasta para dentro dela mesma';
const CLASH = 'Já existe um item com esse nome no destino';

export async function moveEntries(paths: string[], dest: string): Promise<BatchResult> {
  const out: BatchResult = { done: [], failed: [] };
  for (const from of paths) {
    const to = join(dest, basename(from));
    try {
      if (isInside(dest, from)) throw new Error(INTO_SELF);
      if (pathKey(dirname(from)) === pathKey(dest)) {
        out.done.push({ from, to: from });
        continue;
      }
      if (await statFile(to)) throw new Error(CLASH);
      try {
        await rename(from, to);
      } catch (err) {
        if ((err as { code?: string }).code !== 'EXDEV') throw err;
        await cp(from, to, { recursive: true, errorOnExist: true, force: false });
        await rm(from, { recursive: true, force: true });
      }
      out.done.push({ from, to });
    } catch (err) {
      out.failed.push({ path: from, error: err instanceof Error && (err.message === INTO_SELF || err.message === CLASH) ? err.message : fsError(err) });
    }
  }
  return out;
}

export async function copyEntries(paths: string[], dest: string): Promise<BatchResult> {
  const out: BatchResult = { done: [], failed: [] };
  for (const from of paths) {
    try {
      const s = await stat(from);
      if (s.isDirectory() && isInside(dest, from)) throw new Error('Não dá para copiar uma pasta para dentro dela mesma');
      let to = join(dest, basename(from));
      for (let n = 1; await statFile(to); n++) to = join(dest, copyName(basename(from), n, s.isDirectory()));
      await cp(from, to, { recursive: true, errorOnExist: true, force: false });
      out.done.push({ from, to });
    } catch (err) {
      out.failed.push({ path: from, error: fsError(err) });
    }
  }
  return out;
}
