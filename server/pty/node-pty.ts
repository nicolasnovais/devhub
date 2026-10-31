import type { SpawnPty } from './sessions.ts';

/** Loads @lydell/node-pty. Throws when the native binary cannot load; index.ts then runs without a terminal. */
export async function loadNodePty(): Promise<SpawnPty> {
  const { default: pty } = await import('@lydell/node-pty');
  return (file, args, o) => pty.spawn(file, args, { name: 'xterm-256color', cwd: o.cwd, cols: o.cols, rows: o.rows, env: o.env, useConpty: true });
}
