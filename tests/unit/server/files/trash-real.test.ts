import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createTrash } from '../../../../server/files/trash.ts';

const dir = mkdtempSync(join(tmpdir(), 'dh-trash-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.runIf(process.platform === 'win32')('Recycle Bin (real)', () => {
  it('sends a file and a folder to the Recycle Bin and reports a missing path', async () => {
    writeFileSync(join(dir, 'a file.txt'), 'x');
    mkdirSync(join(dir, 'folder'));
    writeFileSync(join(dir, 'folder', 'y.txt'), 'y');
    const r = await createTrash()([join(dir, 'a file.txt'), join(dir, 'folder'), join(dir, 'missing')]);
    expect(r.map((x) => x.error)).toEqual([null, null, 'Não encontrado']);
    expect(existsSync(join(dir, 'a file.txt'))).toBe(false);
    expect(existsSync(join(dir, 'folder'))).toBe(false);
  }, 30_000);
});
