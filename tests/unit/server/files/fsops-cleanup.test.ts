import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Simulate a disk that fails mid-write: a partial temp file is left behind, then the write throws.
vi.mock('node:fs/promises', async (orig) => {
  const real = await orig<typeof import('node:fs/promises')>();
  return {
    ...real,
    writeFile: async (path: string, data: string | Uint8Array, opts?: object) => {
      if (String(path).includes('.devhub-')) {
        await real.writeFile(path, 'partial');
        throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      }
      return real.writeFile(path, data, opts as never);
    },
  };
});

const { writeText } = await import('../../../../server/files/fsops.ts');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dh-fsops-clean-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('removes the partial temp file when the temp write fails', async () => {
  await expect(writeText(join(dir, 'a.txt'), 'x', { mtime: 1, size: 1 }, 'lf', false)).rejects.toThrow('disk full');
  expect(readdirSync(dir)).toEqual([]);
});
