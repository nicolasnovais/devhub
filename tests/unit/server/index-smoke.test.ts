import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const data = mkdtempSync(join(tmpdir(), 'dh-smoke-'));
let child: ChildProcess | undefined;
afterAll(async () => {
  if (child && child.exitCode === null) {
    const exited = new Promise((r) => child!.once('exit', r));
    child.kill();
    await exited;
  }
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe.runIf(process.platform === 'win32')('server entry point', () => {
  it('starts with every E2 route answering', async () => {
    child = spawn(process.execPath, [resolve('server/index.ts')], { env: { ...process.env, DEVHUB_DATA: data, DEVHUB_TOKEN: 's'.repeat(64), DEVHUB_PORT: '7797' }, stdio: 'pipe' });
    let out = '';
    child.stdout!.on('data', (d) => { out += String(d); });
    for (let i = 0; i < 100 && !out.includes('DEVHUB pronto'); i++) await new Promise((r) => setTimeout(r, 100));
    expect(out).toContain('DEVHUB pronto');
    const headers = { cookie: `devhub=${'s'.repeat(64)}` };
    const get = (p: string) => fetch(`http://127.0.0.1:7797${p}`, { headers });
    expect((await get('/api/projects')).status).toBe(200);
    expect((await get('/api/pty')).status).toBe(200);
    expect((await (await get('/api/pty/shells')).json()).map((s: { id: string }) => s.id)).toContain('powershell');
    expect((await get('/api/telemetry/history?range=5m')).status).toBe(200);
  }, 30_000);
});
