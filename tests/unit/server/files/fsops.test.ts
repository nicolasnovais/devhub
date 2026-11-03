import { existsSync, mkdirSync, readdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyEntries, copyName, createEntry, listDir, moveEntries, readText, renameEntry, statFile, writeText } from '../../../../server/files/fsops.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dh-fsops-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const stat = (p: string) => {
  const s = statSync(p);
  return { mtime: Math.trunc(s.mtimeMs), size: s.size };
};

describe('listDir', () => {
  it('lists folders first, sorted without case, with hidden and ignored flags', async () => {
    mkdirSync(join(dir, 'src'));
    mkdirSync(join(dir, 'node_modules'));
    writeFileSync(join(dir, 'b.ts'), 'b');
    writeFileSync(join(dir, 'A.md'), 'a');
    writeFileSync(join(dir, '.env'), 'x');
    const list = await listDir(dir);
    expect(list.map((e) => e.name)).toEqual(['node_modules', 'src', '.env', 'A.md', 'b.ts']);
    expect(list.find((e) => e.name === '.env')).toMatchObject({ hidden: true, dir: false, size: 1, git: null, dirty: false });
    expect(list.find((e) => e.name === 'node_modules')).toMatchObject({ dir: true, ignored: true });
    expect(list.find((e) => e.name === 'src')!.path).toBe(join(dir, 'src'));
  });
});

describe('readText', () => {
  it('reads text with BOM and EOL info', async () => {
    writeFileSync(join(dir, 'a.txt'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('x\r\ny\r\n')]));
    const t = await readText(join(dir, 'a.txt'));
    expect(t).toMatchObject({ content: 'x\ny\n', bom: true, eol: 'crlf', readOnly: false, reason: null, size: 9 });
  });

  it('answers binary, marks invalid UTF-8 and protected files read-only', async () => {
    writeFileSync(join(dir, 'b.bin'), Buffer.from([1, 0, 2]));
    expect(await readText(join(dir, 'b.bin'))).toBe('binary');
    writeFileSync(join(dir, 'l.txt'), Buffer.from([0x61, 0xe9]));
    expect(await readText(join(dir, 'l.txt'))).toMatchObject({ readOnly: true, reason: expect.stringMatching(/UTF-8/) });
    writeFileSync(join(dir, 'c.txt'), 'c');
    expect(await readText(join(dir, 'c.txt'), { protected: true })).toMatchObject({ readOnly: true, reason: expect.stringMatching(/\.git/) });
  });

  it('shows only the first 1 MB of files over 5 MB, read-only', async () => {
    const line = `${'z'.repeat(99)}\n`;
    writeFileSync(join(dir, 'big.log'), line.repeat(60_000)); // 6 MB
    const t = await readText(join(dir, 'big.log'));
    if (t === 'binary') throw new Error('binary');
    expect(t.readOnly).toBe(true);
    expect(t.content.length).toBeLessThanOrEqual(1024 * 1024);
    expect(t.content.endsWith('\n')).toBe(true);
    expect(t.size).toBe(6_000_000);
  });
});

describe('writeText', () => {
  it('writes atomically keeping EOL and BOM, and returns the new stat', async () => {
    const p = join(dir, 'a.txt');
    writeFileSync(p, 'old\r\n');
    const r = await writeText(p, 'new\nline\n', stat(p), 'crlf', false);
    expect(r.ok).toBe(true);
    expect(readFileSync(p, 'utf8')).toBe('new\r\nline\r\n');
    expect(r.ok && r.stat).toEqual(stat(p));
    expect(existsSync(p) && (await listDir(dir)).map((e) => e.name)).toEqual(['a.txt']); // no temp file left
  });

  it('refuses to overwrite a file that changed since the base stat', async () => {
    const p = join(dir, 'a.txt');
    writeFileSync(p, 'one');
    const base = stat(p);
    writeFileSync(p, 'changed by someone else');
    utimesSync(p, new Date(), new Date(Date.now() + 5000));
    const r = await writeText(p, 'mine', base, 'lf', false);
    expect(r).toEqual({ ok: false, current: stat(p) });
    expect(readFileSync(p, 'utf8')).toBe('changed by someone else');
  });

  it('removes the temp file when the save fails', async () => {
    const p = join(dir, 'target');
    mkdirSync(p); // renaming a file over a folder fails
    await expect(writeText(p, 'x', stat(p), 'lf', false, { retries: 0 })).rejects.toThrow();
    expect(readdirSync(dir)).toEqual(['target']);
  });

  it('recreates a file deleted on disk', async () => {
    const p = join(dir, 'gone.txt');
    const r = await writeText(p, 'back', { mtime: 1, size: 1 }, 'lf', false);
    expect(r.ok).toBe(true);
    expect(readFileSync(p, 'utf8')).toBe('back');
  });
});

describe('create, rename, move and copy', () => {
  it('creates files and folders with missing parents and reports existing ones', async () => {
    expect(await createEntry(join(dir, 'src', 'lib', 'a.ts'), 'file')).toBe('ok');
    expect(readFileSync(join(dir, 'src', 'lib', 'a.ts'), 'utf8')).toBe('');
    expect(await createEntry(join(dir, 'src', 'lib', 'a.ts'), 'file')).toBe('exists');
    expect(await createEntry(join(dir, 'docs'), 'dir')).toBe('ok');
    expect(await createEntry(join(dir, 'docs'), 'dir')).toBe('exists');
  });

  it('renames inside the same folder, allows a case-only rename, refuses a clash', async () => {
    writeFileSync(join(dir, 'a.ts'), 'a');
    writeFileSync(join(dir, 'b.ts'), 'b');
    expect(await renameEntry(join(dir, 'a.ts'), 'b.ts')).toBe('exists');
    expect(await renameEntry(join(dir, 'a.ts'), 'c.ts')).toBe(join(dir, 'c.ts'));
    expect(await renameEntry(join(dir, 'c.ts'), 'C.ts')).toBe(join(dir, 'C.ts'));
    expect((await listDir(dir)).map((e) => e.name)).toEqual(['b.ts', 'C.ts']);
  });

  it('builds copy names', () => {
    expect(copyName('a.txt', 1, false)).toBe('a (cópia).txt');
    expect(copyName('a.txt', 2, false)).toBe('a (cópia 2).txt');
    expect(copyName('.env', 1, false)).toBe('.env (cópia)');
    expect(copyName('src.v2', 1, true)).toBe('src.v2 (cópia)');
  });

  it('moves with partial failures and refuses moving a folder into itself', async () => {
    mkdirSync(join(dir, 'dest'));
    mkdirSync(join(dir, 'pkg'));
    writeFileSync(join(dir, 'a.ts'), 'a');
    writeFileSync(join(dir, 'dest', 'b.ts'), 'old');
    writeFileSync(join(dir, 'b.ts'), 'new');
    const r = await moveEntries([join(dir, 'a.ts'), join(dir, 'b.ts'), join(dir, 'pkg')], join(dir, 'pkg'));
    expect(r.done).toEqual([{ from: join(dir, 'a.ts'), to: join(dir, 'pkg', 'a.ts') }, { from: join(dir, 'b.ts'), to: join(dir, 'pkg', 'b.ts') }]);
    expect(r.failed).toEqual([{ path: join(dir, 'pkg'), error: 'Não dá para mover uma pasta para dentro dela mesma' }]);
    const clash = await moveEntries([join(dir, 'pkg', 'b.ts')], join(dir, 'dest'));
    expect(clash.failed[0]).toEqual({ path: join(dir, 'pkg', 'b.ts'), error: 'Já existe um item com esse nome no destino' });
  });

  it('copies with numbered names and copies folders recursively', async () => {
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src', 'x.ts'), 'x');
    writeFileSync(join(dir, 'a.txt'), 'a');
    const r1 = await copyEntries([join(dir, 'a.txt'), join(dir, 'src')], dir);
    expect(r1.done.map((d) => d.to)).toEqual([join(dir, 'a (cópia).txt'), join(dir, 'src (cópia)')]);
    const r2 = await copyEntries([join(dir, 'a.txt')], dir);
    expect(r2.done[0].to).toBe(join(dir, 'a (cópia 2).txt'));
    expect(readFileSync(join(dir, 'src (cópia)', 'x.ts'), 'utf8')).toBe('x');
  });

  it('statFile returns null for missing files', async () => {
    expect(await statFile(join(dir, 'none'))).toBeNull();
  });
});
