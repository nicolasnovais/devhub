import { execFile, spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';

export type GitErrorKind = 'not_found' | 'timeout' | 'locked' | 'rejected' | 'auth' | 'diverged' | 'dirty' | 'stale' | 'failed';

export class GitError extends Error {
  kind: GitErrorKind;
  output: string;
  constructor(kind: GitErrorKind, message: string, output = '') {
    super(message);
    this.kind = kind;
    this.output = output;
  }
}

const RULES: [RegExp, GitErrorKind, string][] = [
  [/index\.lock/, 'locked', 'Outro processo está usando este repositório.'],
  [/Authentication failed|could not read (Username|Password)|terminal prompts disabled|Permission denied \(publickey\)/i, 'auth', 'Falha de autenticação. Rode "gh auth login" no terminal.'],
  [/non-fast-forward|fetch first|\[rejected\]|\[remote rejected\]/, 'rejected', 'O remoto tem commits que você não tem. Faça Pull antes.'],
  [/Not possible to fast-forward|diverging branches|have diverged/i, 'diverged', 'Os históricos divergiram. Resolva no terminal do projeto.'],
  [/would be overwritten|Please commit your changes or stash/, 'dirty', 'O git recusou por causa de alterações locais. Nada mudou.'],
  [/There is no tracking information/, 'failed', 'Esta branch não tem upstream. Faça Push primeiro.'],
];

export function classify(stderr: string): GitError {
  for (const [re, kind, message] of RULES) if (re.test(stderr)) return new GitError(kind, message, stderr);
  return new GitError('failed', stderr.trim().split('\n').at(-1) || 'O git falhou.', stderr);
}

type Opts = { timeoutMs?: number; input?: string | Buffer; encoding?: 'utf8' | 'latin1'; net?: boolean; onLine?: (l: string) => void };

export function git(cwd: string, args: string[], o: Opts = {}): Promise<string> {
  const env = { ...process.env, LC_ALL: 'C', ...(o.net ? { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } : {}) };
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-c', 'core.quotepath=false', ...args], { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    let partial = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      // Hooks run as children of git; kill the whole tree.
      if (child.pid) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    }, o.timeoutMs ?? 5000);
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.on('data', (b: Buffer) => {
      const text = b.toString('utf8');
      err += text;
      if (!o.onLine) return;
      const parts = (partial + text).split(/[\r\n]+/);
      partial = parts.pop() ?? '';
      for (const l of parts) if (l.trim()) o.onLine(l);
    });
    child.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(e.code === 'ENOENT' ? new GitError('not_found', 'git não encontrado') : e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const text = Buffer.concat(out).toString(o.encoding ?? 'utf8');
      if (timedOut) reject(new GitError('timeout', `O git passou do tempo limite: ${args.find((a) => !a.startsWith('-')) ?? 'comando'}.`, err));
      else if (code === 0) resolve(o.net ? text || err : text);
      else reject(classify(err + text));
    });
    child.stdin.on('error', () => {}); // git may exit before reading stdin
    child.stdin.end(o.input ?? '');
  });
}

/** Normalizes a repository-relative path and refuses anything outside the worktree or inside .git. */
export function safeFile(file: string): string {
  const p = file.replace(/\\/g, '/');
  const parts = p.split('/');
  if (!p || isAbsolute(file) || /^[a-zA-Z]:/.test(p) || p.startsWith('/') || parts.includes('..') || parts[0].toLowerCase() === '.git') {
    throw new GitError('failed', 'Caminho inválido.');
  }
  return p;
}
