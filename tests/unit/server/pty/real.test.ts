import { tmpdir } from 'node:os';
import { afterAll, describe, expect, it } from 'vitest';
import { createBus } from '../../../../server/bus.ts';
import { loadNodePty } from '../../../../server/pty/node-pty.ts';
import { createPtyManager, type PtyManager } from '../../../../server/pty/sessions.ts';
import { detectShells } from '../../../../server/pty/shells.ts';

let m: PtyManager | undefined;
afterAll(async () => { await m?.shutdown(); });

describe.runIf(process.platform === 'win32')('node-pty (real PowerShell)', () => {
  it('runs a command and replays it to a late client', async () => {
    const shell = detectShells().find((s) => s.id === 'powershell')!;
    m = createPtyManager({ spawn: await loadNodePty(), bus: createBus() });
    const s = m.create({ cwd: tmpdir(), shell, projectPath: null, script: null });
    if (s === 'limit') throw new Error('limit');
    let seen = '';
    const early = m.attach(s.id, { data: (d) => { seen += d; }, exit: () => {} })!;
    await new Promise((r) => setTimeout(r, 1500));
    m.write(s.id, 'echo devhub-$((2+3))\r');
    for (let i = 0; i < 100 && !seen.includes('devhub-5'); i++) await new Promise((r) => setTimeout(r, 100));
    expect(seen).toContain('devhub-5');
    early.detach();
    const late = m.attach(s.id, { data: () => {}, exit: () => {} })!;
    expect(late.replay).toContain('devhub-5');
    late.detach();
  }, 20_000);
});
