import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { guardExisting, guardReply, guardTarget, isProtected, validName } from '../../../../server/files/guard.ts';

const base = mkdtempSync(join(tmpdir(), 'dh-guard-'));
const root = join(base, 'root');
const outside = join(base, 'outside');
mkdirSync(join(root, 'src'), { recursive: true });
mkdirSync(join(root, '.git'), { recursive: true });
mkdirSync(outside);
writeFileSync(join(root, 'src', 'a.ts'), 'x');
writeFileSync(join(outside, 'secret.txt'), 's');
// A junction inside the root that points outside it.
if (process.platform === 'win32') execFileSync('cmd', ['/c', 'mklink', '/J', join(root, 'escape'), outside]);
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('validName', () => {
  it('accepts normal names and refuses reserved or broken ones', () => {
    for (const ok of ['a.ts', '.env', 'README.md', 'my file (1).txt', 'ção.md']) expect(validName(ok)).toBe(true);
    for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'CON', 'nul.txt', 'com1', 'a:b', 'a?', 'a*', 'a"b', 'a<b', 'trail.', 'trail ', 'x\u0001']) expect(validName(bad)).toBe(false);
  });
});

describe('guardExisting', () => {
  it('accepts paths inside a root and returns the real path and the root', async () => {
    const r = await guardExisting(join(root, 'src', 'a.ts'), [root]);
    expect(r).toMatchObject({ ok: true, root });
    expect(r.ok && r.path.toLowerCase()).toBe(join(root, 'src', 'a.ts').toLowerCase());
  });

  it('refuses paths outside, missing paths, .. tricks and long paths', async () => {
    expect(await guardExisting(join(outside, 'secret.txt'), [root])).toEqual({ ok: false, error: 'outside' });
    expect(await guardExisting(join(root, 'nope.txt'), [root])).toEqual({ ok: false, error: 'not_found' });
    expect(await guardExisting(`${root}\\src\\..\\..\\outside\\secret.txt`, [root])).toEqual({ ok: false, error: 'bad_name' });
    expect(await guardExisting(`${root}\\${'a'.repeat(300)}`, [root])).toEqual({ ok: false, error: 'too_long' });
  });

  it.runIf(process.platform === 'win32')('refuses junctions that escape the root', async () => {
    expect(await guardExisting(join(root, 'escape', 'secret.txt'), [root])).toEqual({ ok: false, error: 'outside' });
  });
});

describe('guardTarget', () => {
  it('accepts a new path under an existing folder, including new subfolders', async () => {
    const r = await guardTarget(join(root, 'src', 'lib', 'new.ts'), [root]);
    expect(r.ok && r.path.toLowerCase()).toBe(join(root, 'src', 'lib', 'new.ts').toLowerCase());
  });

  it('refuses bad segments and escapes', async () => {
    expect(await guardTarget(join(root, 'src', 'CON'), [root])).toEqual({ ok: false, error: 'bad_name' });
    expect(await guardTarget(join(outside, 'x.txt'), [root])).toEqual({ ok: false, error: 'outside' });
  });

  it.runIf(process.platform === 'win32')('refuses a new file under a junction that escapes', async () => {
    expect(await guardTarget(join(root, 'escape', 'x.txt'), [root])).toEqual({ ok: false, error: 'outside' });
  });
});

describe('isProtected and guardReply', () => {
  it('protects the root itself and .git', () => {
    expect(isProtected(root, root)).toBe(true);
    expect(isProtected(join(root, '.git'), root)).toBe(true);
    expect(isProtected(join(root, '.git', 'config'), root)).toBe(true);
    expect(isProtected(join(root, 'src', '.git', 'x'), root)).toBe(true);
    expect(isProtected(join(root, 'src', 'a.ts'), root)).toBe(false);
    expect(isProtected(join(root, '.github', 'ci.yml'), root)).toBe(false);
  });

  it('maps errors to HTTP replies', () => {
    expect(guardReply('outside').status).toBe(403);
    expect(guardReply('not_found').status).toBe(404);
    expect(guardReply('bad_name').status).toBe(400);
    expect(guardReply('too_long').body.message).toMatch(/260/);
  });
});
