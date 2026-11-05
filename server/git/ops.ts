import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { GitBranch, GitCommit, GitCommitDetail, GitDiff, GitFile, GitOperation, GitStatus, PushPreview } from '../../shared/types.ts';
import { classifyPush, hasDeploySignal } from './guard.ts';
import { BRANCH_FORMAT, LOG_FORMAT, parseBranches, parseDiff, parseLog, parseStatusZ, patchFor } from './parse.ts';
import { git, GitError, safeFile } from './run.ts';

const MAX_TEXT = 1_000_000;
const quiet = ['--no-optional-locks'];
const sha = (s: string) => createHash('sha256').update(s, 'latin1').digest('hex');

async function gitDir(path: string): Promise<string> {
  const d = (await git(path, ['rev-parse', '--git-dir'])).trim();
  return isAbsolute(d) ? d : join(path, d);
}

async function operation(path: string): Promise<GitOperation | null> {
  const d = await gitDir(path);
  if (existsSync(join(d, 'rebase-merge')) || existsSync(join(d, 'rebase-apply'))) return 'rebase';
  if (existsSync(join(d, 'MERGE_HEAD'))) return 'merge';
  if (existsSync(join(d, 'CHERRY_PICK_HEAD'))) return 'cherry-pick';
  if (existsSync(join(d, 'REVERT_HEAD'))) return 'revert';
  return null;
}

export async function readStatus(path: string): Promise<GitStatus> {
  const [out, remotes, head, op] = await Promise.all([
    git(path, [...quiet, 'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']),
    git(path, ['remote']),
    git(path, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => ''),
    operation(path),
  ]);
  return { ...parseStatusZ(out), hasOrigin: remotes.split(/\r?\n/).includes('origin'), hasCommits: head.trim() !== '', operation: op };
}

/** The raw diff, byte-exact (latin1), so a hunk patch applies even to non-UTF-8 files. */
export const rawDiff = (path: string, file: string, staged: boolean): Promise<string> =>
  git(path, ['--literal-pathspecs', ...quiet, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '-U3', ...(staged ? ['--cached'] : []), '--', file], { encoding: 'latin1' });

export const hashDiff = sha;

/** Null when the blob passes the 1 MB cap. A missing blob reads as empty. */
async function blob(path: string, rev: string): Promise<string | null> {
  const size = Number(await git(path, ['cat-file', '-s', rev]).catch(() => '0'));
  if (size > MAX_TEXT) return null;
  return size ? git(path, ['show', rev]).catch(() => '') : '';
}

/** The rename or copy entries of a file. `-- file` hides them from the diff, so only status knows. */
async function movedEntries(path: string, file: string): Promise<{ staged: GitFile | null; unstaged: GitFile | null }> {
  const s = parseStatusZ(await git(path, [...quiet, 'status', '--porcelain=v2', '-z', '--untracked-files=no']));
  const find = (list: GitFile[]) => list.find((f) => f.path === file && (f.status === 'R' || f.status === 'C')) ?? null;
  return { staged: find(s.staged), unstaged: find(s.unstaged) };
}

async function worktreeText(path: string, file: string): Promise<{ text: string; binary: boolean; tooLarge: boolean }> {
  const full = join(path, file);
  const st = await lstat(full).catch(() => null);
  if (!st) return { text: '', binary: false, tooLarge: false };
  if (!st.isFile()) return { text: '', binary: true, tooLarge: false }; // symlinks may point outside the project
  if (st.size > MAX_TEXT) return { text: '', binary: false, tooLarge: true };
  const buf = await readFile(full);
  return buf.includes(0) ? { text: '', binary: true, tooLarge: false } : { text: buf.toString('utf8'), binary: false, tooLarge: false };
}

export async function readDiff(path: string, fileIn: string, staged: boolean): Promise<GitDiff> {
  const file = safeFile(fileIn);
  const [raw, moved] = await Promise.all([rawDiff(path, file, staged), movedEntries(path, file)]);
  const d = parseDiff(raw);
  const base = { file, staged, diffHash: raw ? sha(raw) : '' };
  const empty = { oldText: '', newText: '', hunks: [] };
  const tooLarge = { ...base, ...empty, binary: false, tooLarge: true, wholeOnly: true };
  if (d.binary) return { ...base, ...empty, binary: true, tooLarge: false, wholeOnly: true };
  if (raw.length > MAX_TEXT) return tooLarge;
  const source = (staged ? moved.staged : moved.unstaged)?.oldPath ?? file;
  const oldText = await blob(path, staged ? `HEAD:${source}` : `:${source}`);
  if (oldText === null) return tooLarge;
  const whole = d.rename || !!moved.staged || !!moved.unstaged;
  const hunks = whole ? [] : d.hunks.map((h, index) => ({ index, header: h.header }));
  if (staged) {
    const newText = await blob(path, `:${file}`);
    if (newText === null) return tooLarge;
    return { ...base, binary: false, tooLarge: false, wholeOnly: !hunks.length, oldText, newText, hunks };
  }
  const w = await worktreeText(path, file);
  return { ...base, binary: w.binary, tooLarge: w.tooLarge, wholeOnly: !hunks.length || w.binary || w.tooLarge, oldText, newText: w.text, hunks: w.binary || w.tooLarge ? [] : hunks };
}

export async function readLog(path: string, skip: number): Promise<GitCommit[]> {
  try {
    return parseLog(await git(path, [...quiet, 'log', `--format=${LOG_FORMAT}`, '-n', '50', `--skip=${skip}`]));
  } catch (e) {
    if (e instanceof GitError && /does not have any commits/.test(e.output)) return [];
    throw e;
  }
}

export async function readShow(path: string, hash: string): Promise<GitCommitDetail> {
  if (!/^[0-9a-f]{4,64}$/i.test(hash)) throw new GitError('failed', 'Commit inválido.');
  const out = await git(path, [...quiet, 'show', '--no-color', '--no-ext-diff', `--format=${LOG_FORMAT}`, hash]);
  const cut = out.indexOf('\x1e');
  const patch = out.slice(cut + 1).replace(/^\s+/, '');
  return { commit: parseLog(out.slice(0, cut + 1))[0], patch: patch.slice(0, MAX_TEXT), truncated: patch.length > MAX_TEXT };
}

export const readBranches = async (path: string): Promise<GitBranch[]> =>
  parseBranches(await git(path, [...quiet, 'for-each-ref', `--format=${BRANCH_FORMAT}`, 'refs/heads', 'refs/remotes']));

const paths = (files: string[]) => files.map(safeFile);
const WRITE = 30_000;
const LONG = 120_000;

export async function stage(path: string, files: string[]): Promise<void> {
  await git(path, ['--literal-pathspecs', 'add', '-A', '--', ...paths(files)], { timeoutMs: WRITE });
}

export async function unstage(path: string, files: string[]): Promise<void> {
  const hasHead = (await git(path, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => '')).trim() !== '';
  const args = hasHead ? ['restore', '--staged', '--'] : ['rm', '-r', '-q', '--cached', '--'];
  await git(path, ['--literal-pathspecs', ...args, ...paths(files)], { timeoutMs: WRITE });
}

async function applyHunk(path: string, fileIn: string, hunk: number, diffHash: string, staged: boolean): Promise<void> {
  const file = safeFile(fileIn);
  const moved = await movedEntries(path, file);
  if (moved.staged || moved.unstaged) throw new GitError('stale', 'Arquivo renomeado: só stage inteiro. O diff foi recarregado.');
  const raw = await rawDiff(path, file, staged);
  if (hashDiff(raw) !== diffHash) throw new GitError('stale', 'O arquivo mudou. O diff foi recarregado.');
  const parsed = parseDiff(raw);
  if (!Number.isInteger(hunk) || hunk < 0 || hunk >= parsed.hunks.length) throw new GitError('stale', 'O trecho não existe mais. O diff foi recarregado.');
  const patch = patchFor(parsed, hunk);
  await git(path, ['apply', '--cached', '--recount', '--whitespace=nowarn', ...(staged ? ['--reverse'] : []), '-'], { input: Buffer.from(patch, 'latin1'), timeoutMs: WRITE });
}

export const stageHunk = (path: string, file: string, hunk: number, hash: string) => applyHunk(path, file, hunk, hash, false);
export const unstageHunk = (path: string, file: string, hunk: number, hash: string) => applyHunk(path, file, hunk, hash, true);

const busy = () => new GitError('failed', 'Há uma operação em andamento. Termine no terminal.');
async function assertIdle(path: string): Promise<void> {
  if (await operation(path)) throw busy();
}

export const commit = async (path: string, message: string): Promise<string> => {
  await assertIdle(path);
  return git(path, ['commit', '-F', '-'], { input: message, timeoutMs: LONG });
};

export async function checkBranchName(path: string, name: string): Promise<void> {
  if (name.startsWith('-')) throw new GitError('failed', 'Nome de branch inválido.');
  await git(path, ['check-ref-format', '--branch', name]).catch(() => {
    throw new GitError('failed', 'Nome de branch inválido.');
  });
}

export async function createBranch(path: string, name: string, from?: string): Promise<void> {
  await assertIdle(path);
  await checkBranchName(path, name);
  if (from) await checkBranchName(path, from);
  await git(path, ['switch', '-c', name, ...(from ? [from] : [])], { timeoutMs: WRITE });
}

export async function switchBranch(path: string, name: string): Promise<void> {
  await assertIdle(path);
  await checkBranchName(path, name);
  const remotes = (await git(path, ['remote'])).split(/\r?\n/).filter(Boolean);
  const remote = remotes.find((r) => name.startsWith(`${r}/`));
  if (!remote) {
    await git(path, ['switch', name], { timeoutMs: WRITE });
    return;
  }
  const local = name.slice(remote.length + 1);
  await checkBranchName(path, local);
  const exists = await git(path, ['show-ref', '--verify', '-q', `refs/heads/${local}`]).then(() => true, () => false);
  await git(path, exists ? ['switch', local] : ['switch', '--track', name], { timeoutMs: WRITE });
}

type PushLink = { productionBranch: string | null; vercelProjectId: string | null } | null;

/** The remote's default branch: live from the remote, then the cached ref. Null when unknown. */
async function defaultBranch(path: string, remote: string): Promise<string | null> {
  const live = await git(path, ['ls-remote', '--symref', remote, 'HEAD'], { net: true, timeoutMs: 10_000 }).catch(() => '');
  const m = /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(live);
  if (m) return m[1];
  const prefix = `refs/remotes/${remote}/`;
  const ref = (await git(path, ['symbolic-ref', '-q', `${prefix}HEAD`]).catch(() => '')).trim();
  return ref.startsWith(prefix) ? ref.slice(prefix.length) : null;
}

/** Remote and target branch of the upstream. A missing or local upstream counts as none. */
async function upstreamOf(path: string, branch: string): Promise<{ remote: string; target: string } | null> {
  const out = await git(path, [...quiet, 'for-each-ref', '--format=%(upstream:remotename)%1f%(upstream:remoteref)', `refs/heads/${branch}`]);
  const [remote = '', ref = ''] = out.replace(/\r?\n$/, '').split('\x1f');
  if (!remote || remote === '.' || !ref.startsWith('refs/heads/')) return null;
  return { remote, target: ref.slice('refs/heads/'.length) };
}

export async function pushPreview(path: string, o: { projectName: string; link: PushLink }): Promise<PushPreview> {
  const s = await readStatus(path);
  if (s.operation) throw busy();
  if (!s.branch) throw new GitError('failed', 'HEAD destacado: troque para uma branch antes do push.');
  const up = await upstreamOf(path, s.branch);
  const remote = up?.remote ?? 'origin';
  const target = up?.target ?? s.branch;
  const tracking = `refs/remotes/${remote}/${target}`;
  const resolves = up ? (await git(path, ['rev-parse', '--verify', '-q', tracking]).catch(() => '')).trim() !== '' : false;
  const range = resolves ? [`${tracking}..HEAD`] : ['HEAD', '--not', '--remotes'];
  const [log, total, head, remoteDefault] = await Promise.all([
    git(path, [...quiet, 'log', `--format=${LOG_FORMAT}`, '-n', '200', ...range]),
    git(path, [...quiet, 'rev-list', '--count', ...range]),
    git(path, ['rev-parse', 'HEAD']),
    defaultBranch(path, remote),
  ]);
  const guard = classifyPush({ projectName: o.projectName, target, remoteDefault, linkBranch: o.link?.productionBranch ?? null, deploySignal: hasDeploySignal(path, !!o.link?.vercelProjectId) });
  return { remote, branch: s.branch, target, head: head.trim(), setUpstream: !up, commits: parseLog(log), total: Number(total), guard };
}

export type PushExpected = { expectedBranch?: string; expectedTarget?: string; expectedHead?: string };

/** The push must send what the dialog showed. A value left out is not checked. */
export function assertAsShown(p: PushPreview, e: PushExpected): void {
  const differs = (shown: string | undefined, now: string) => shown !== undefined && shown !== now;
  if (differs(e.expectedBranch, p.branch) || differs(e.expectedTarget, p.target) || differs(e.expectedHead, p.head)) {
    throw new GitError('stale', 'O que vai sair mudou. Abra o push de novo.');
  }
}

export const push = (path: string, p: PushPreview, onLine: (l: string) => void): Promise<string> =>
  git(path, ['push', '--progress', ...(p.setUpstream ? ['-u'] : []), p.remote, `refs/heads/${p.branch}:refs/heads/${p.target}`], { net: true, timeoutMs: LONG, onLine });

export const pull = async (path: string, onLine: (l: string) => void): Promise<string> => {
  await assertIdle(path);
  return git(path, ['pull', '--ff-only', '--progress'], { net: true, timeoutMs: LONG, onLine });
};

export const fetchAll = (path: string, onLine: (l: string) => void): Promise<string> =>
  git(path, ['fetch', '--prune', '--progress'], { net: true, timeoutMs: LONG, onLine });
