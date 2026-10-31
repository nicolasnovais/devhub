import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isInside, pathKey, realDir, resolveAllowed } from '../../../server/paths.ts';

const win = process.platform === 'win32';
const base = mkdtempSync(join(tmpdir(), 'dh-paths-'));
const root = join(base, 'root');
const outside = join(base, 'outside');
mkdirSync(join(root, 'proj', 'src'), { recursive: true });
mkdirSync(outside, { recursive: true });
symlinkSync(outside, join(root, 'escape'), 'junction');
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('pathKey', () => {
  it.runIf(win)('folds case and drops the trailing separator', () => {
    expect(pathKey('C:\\Users\\X\\Proj\\')).toBe('c:\\users\\x\\proj');
    expect(pathKey('C:\\')).toBe('c:\\');
  });
});

describe('isInside', () => {
  it.runIf(win)('accepts the folder itself and children only', () => {
    expect(isInside('C:\\a\\b', 'C:\\a')).toBe(true);
    expect(isInside('C:\\A', 'c:\\a\\')).toBe(true);
    expect(isInside('C:\\ab', 'C:\\a')).toBe(false);
    expect(isInside('C:\\a\\..\\b', 'C:\\a')).toBe(false);
  });
});

describe('realDir and resolveAllowed', () => {
  it('returns null for files and missing paths', async () => {
    expect(await realDir(join(root, 'nope'))).toBeNull();
    expect(await realDir(join(root, 'proj', 'src'))).not.toBeNull();
  });

  it('allows folders inside a root and rejects escapes', async () => {
    expect(await resolveAllowed(join(root, 'proj', 'src'), [root])).not.toBeNull();
    expect(await resolveAllowed(join(root, 'proj', '..', '..', 'outside'), [root])).toBeNull();
    expect(await resolveAllowed(join(root, 'escape'), [root])).toBeNull();
    expect(await resolveAllowed(outside, [root, outside])).not.toBeNull();
  });
});
