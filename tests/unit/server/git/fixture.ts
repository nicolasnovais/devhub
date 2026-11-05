import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** A repository with one commit on main, tracking a local bare remote. Never a real repository. */
export function makeRepo() {
  const base = mkdtempSync(join(tmpdir(), 'dh-git-'));
  const dir = join(base, 'work');
  const remote = join(base, 'remote.git');
  const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  mkdirSync(dir);
  run(base, 'init', '-q', '--bare', '-b', 'main', remote);
  run(dir, 'init', '-q', '-b', 'main');
  run(dir, 'config', 'user.email', 't@t.t');
  run(dir, 'config', 'user.name', 'T');
  run(dir, 'config', 'core.autocrlf', 'false');
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  write('a.txt', Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n') + '\n');
  run(dir, 'add', '-A');
  run(dir, 'commit', '-qm', 'first');
  run(dir, 'remote', 'add', 'origin', remote);
  run(dir, 'push', '-q', '-u', 'origin', 'main');
  return { base, dir, remote, write, sh: (...args: string[]) => run(dir, ...args), cleanup: () => rmSync(base, { recursive: true, force: true }) };
}
