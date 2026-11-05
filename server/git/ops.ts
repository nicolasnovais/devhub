import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { GitBranch, GitCommit, GitCommitDetail, GitDiff, GitOperation, GitStatus } from '../../shared/types.ts';
import { BRANCH_FORMAT, LOG_FORMAT, parseBranches, parseDiff, parseLog, parseStatusZ } from './parse.ts';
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
