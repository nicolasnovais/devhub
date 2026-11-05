import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createTokenStore, dpapi, redact } from '../../../../server/deploy/secrets.ts';

const dir = mkdtempSync(join(tmpdir(), 'dh-sec-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fake = { protect: async (s: string) => `x${s}`, unprotect: async (s: string) => s.slice(1) };

describe('token store', () => {
  it('stores through the cipher, caches and clears', async () => {
    const file = join(dir, 't.bin');
    const t = createTokenStore({ file, cipher: fake });
    expect(await t.get()).toBeNull();
    expect(t.configured()).toBe(false);
    await t.set('abc');
    expect(readFileSync(file, 'utf8')).toBe('xabc');
    expect(await createTokenStore({ file, cipher: fake }).get()).toBe('abc');
    await t.clear();
    expect(existsSync(file)).toBe(false);
    expect(await t.get()).toBeNull();
  });
});

describe('dpapi', () => {
  it('round-trips and the output does not contain the secret', async () => {
    const secret = 'tok_ção_123 "aspas"';
    const enc = await dpapi.protect(secret);
    expect(enc).not.toContain('tok_');
    expect(await dpapi.unprotect(enc)).toBe(secret);
  }, 30_000);
});

describe('redact', () => {
  it('removes the token from any text', () => {
    expect(redact('Bearer abc failed abc', 'abc')).toBe('Bearer *** failed ***');
    expect(redact('nada', null)).toBe('nada');
  });
});
