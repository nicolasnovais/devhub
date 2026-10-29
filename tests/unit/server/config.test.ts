import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../../server/config.ts';

const tmp = () => mkdtempSync(join(tmpdir(), 'devhub-cfg-'));

describe('loadConfig', () => {
  it('creates config.json with a 64-hex token and port 7777', () => {
    const dir = tmp();
    const cfg = loadConfig(dir, {});
    expect(cfg.token).toMatch(/^[0-9a-f]{64}$/);
    expect(cfg.port).toBe(7777);
    expect(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).token).toBe(cfg.token);
  });

  it('reuses the stored token on the next load', () => {
    const dir = tmp();
    expect(loadConfig(dir, {}).token).toBe(loadConfig(dir, {}).token);
  });

  it('lets DEVHUB_TOKEN and DEVHUB_PORT override the file', () => {
    const cfg = loadConfig(tmp(), { DEVHUB_TOKEN: 'abc', DEVHUB_PORT: '7799' });
    expect(cfg).toEqual({ token: 'abc', port: 7799 });
  });
});
