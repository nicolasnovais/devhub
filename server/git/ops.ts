import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { GitBranch, GitCommit, GitCommitDetail, GitDiff, GitOperation, GitStatus, PushPreview } from '../../shared/types.ts';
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
  git(path, ['--literal-pathspecs', ...quiet, 'diff', '--no-color', '--no-ext-diff', '-U3', ...(staged ? ['--cached'] : []), '--', file], { encoding: 'latin1' });

export const hashDiff = sha;

const blob = (path: string, rev: string) => git(path, ['show', rev]).catch(() => '');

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
  const raw = await rawDiff(path, file, staged);
  const d = parseDiff(raw);
  const base = { file, staged, diffHash: raw ? sha(raw) : '' };
  const empty = { oldText: '', newText: '', hunks: [] };
  if (d.binary) return { ...base, ...empty, binary: true, tooLarge: false, wholeOnly: true };
  if (raw.length > MAX_TEXT) return { ...base, ...empty, binary: false, tooLarge: true, wholeOnly: true };
  const hunks = d.hunks.map((h, index) => ({ index, header: h.header }));
  const oldText = await blob(path, staged ? `HEAD:${file}` : `:${file}`);
  if (staged) {
    return { ...base, binary: false, tooLarge: false, wholeOnly: d.rename || !hunks.length, oldText, newText: await blob(path, `:${file}`), hunks };
  }
  const w = await worktreeText(path, file);
  return { ...base, binary: w.binary, tooLarge: w.tooLarge, wholeOnly: d.rename || !hunks.length || w.binary || w.tooLarge, oldText, newText: w.text, hunks: w.binary || w.tooLarge ? [] : hunks };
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
  if (remote) await git(path, ['switch', '--track', name], { timeoutMs: WRITE });
  else await git(path, ['switch', name], { timeoutMs: WRITE });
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
  const commits = parseLog(await git(path, [...quiet, 'log', `--format=${LOG_FORMAT}`, '-n', '200', ...range]));
  const known = o.link?.productionBranch || (await defaultBranch(path, remote));
  const productionBranch = known || (target === 'main' || target === 'master' ? target : 'main');
  const guard = classifyPush({ projectName: o.projectName, target, productionBranch, deploySignal: hasDeploySignal(path, !!o.link?.vercelProjectId) });
  return { remote, branch: s.branch, target, setUpstream: !up, commits, guard };
}

export const push = (path: string, p: PushPreview, onLine: (l: string) => void): Promise<string> =>
  git(path, ['push', '--progress', ...(p.setUpstream ? ['-u'] : []), p.remote, `refs/heads/${p.branch}:refs/heads/${p.target}`], { net: true, timeoutMs: LONG, onLine });

export const pull = async (path: string, onLine: (l: string) => void): Promise<string> => {
  await assertIdle(path);
  return git(path, ['pull', '--ff-only', '--progress'], { net: true, timeoutMs: LONG, onLine });
};

export const fetchAll = (path: string, onLine: (l: string) => void): Promise<string> =>
  git(path, ['fetch', '--prune', '--progress'], { net: true, timeoutMs: LONG, onLine });
