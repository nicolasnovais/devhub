# Part 1 · Git server (Tasks 1–6)

### Task 1: Spec adjustments, shared types, schema and repo functions

**Files:**
- Modify: `docs/superpowers/specs/2026-11-05-e4a-git-deploy-design.md` (append section 10)
- Modify: `shared/types.ts`, `server/db.ts`, `server/repo.ts`
- Test: `tests/unit/server/repo-e4.test.ts`

**Interfaces:**
- Produces: all types below; `repo.getDeployLink(db, path)`, `repo.listDeployLinks(db)`, `repo.upsertDeployLink(db, link)`, `repo.listMigrationMarks(db, path)`, `repo.setMigrationMark(db, path, file, sha256, appliedAt)`, `repo.deleteMigrationMark(db, path, file)`.

- [ ] **Step 1: Append to the spec**

```markdown
## 10. Ajustes feitos ao escrever o plano (2026-11-05)

Esta seção vence as anteriores em caso de conflito.

1. **Times da Vercel:** contas pessoais podem viver num time padrão. `deploy_links` ganha `vercel_team_id`, e toda chamada da API leva `teamId` quando ele existe. A sugestão de vínculo varre a conta e cada time de `/v2/teams`.
2. **Marcar todas:** `PUT /api/deploy/migrations/mark` sem `file` marca todas as migrations do projeto.
3. **Ver o SQL:** a aba lê o arquivo por `GET /api/files/read`, sem rota nova.
4. **Destino do push:** o servidor sempre roda `git push <remoto> <branch>:refs/heads/<destino>`, com o destino que classificou. `push.default` não muda o destino.
5. **Atualização da aba Alterações:** o app relê o status a cada 5 s enquanto está aberto e a página está visível, porque edições no disco não geram evento `projects`.
6. **Deploys:** `GET /api/deploy/deployments` devolve `{ deployments, fetchedAt, error }` do cache do poller.
```

- [ ] **Step 2: Add shared types** to `shared/types.ts`, and the two lines to `WsEvent`:

```ts
export type GitFileStatus = 'M' | 'A' | 'D' | 'R' | 'C' | 'T' | 'U' | '?';
export type GitFile = { path: string; oldPath: string | null; status: GitFileStatus };
export type GitOperation = 'merge' | 'rebase' | 'cherry-pick' | 'revert';
export type GitStatus = {
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  hasOrigin: boolean;
  hasCommits: boolean;
  operation: GitOperation | null;
  staged: GitFile[];
  unstaged: GitFile[];
  untracked: GitFile[];
  conflicted: GitFile[];
};
export type GitHunk = { index: number; header: string };
export type GitDiff = {
  file: string;
  staged: boolean;
  binary: boolean;
  tooLarge: boolean;
  /** True when hunks cannot be staged one by one (binary, rename, new file, too large). */
  wholeOnly: boolean;
  oldText: string;
  newText: string;
  hunks: GitHunk[];
  diffHash: string;
};
export type GitCommit = { hash: string; short: string; subject: string; author: string; date: number };
export type GitCommitDetail = { commit: GitCommit; patch: string; truncated: boolean };
export type GitBranch = { name: string; remote: boolean; current: boolean; upstream: string | null; date: number };
export type PushLevel = 'normal' | 'preview' | 'production';
export type PushGuard = { level: PushLevel; projectName: string; productionBranch: string };
export type PushPreview = { remote: string; branch: string; target: string; setUpstream: boolean; commits: GitCommit[]; guard: PushGuard };
export type GitOutput = { output: string };

export type DeployLink = {
  projectPath: string;
  vercelProjectId: string | null;
  vercelProjectName: string | null;
  vercelTeamId: string | null;
  productionBranch: string | null;
  supabaseRef: string | null;
};
export type VercelProject = { id: string; name: string; teamId: string | null; repo: string | null; productionBranch: string | null };
export type DeployState = 'QUEUED' | 'INITIALIZING' | 'BUILDING' | 'READY' | 'ERROR' | 'CANCELED';
export type Deployment = {
  id: string;
  url: string;
  state: DeployState;
  production: boolean;
  branch: string | null;
  sha: string | null;
  message: string | null;
  createdAt: number;
  readyAt: number | null;
};
export type DeploymentsInfo = { deployments: Deployment[]; fetchedAt: number | null; error: string | null };
export type TokenInfo = { configured: boolean; user: string | null; error: string | null };
export type MigrationState = 'applied' | 'pending' | 'changed';
export type MigrationRow = { file: string; path: string; state: MigrationState; outOfOrder: boolean; appliedAt: string | null };
export type MigrationsInfo = { present: boolean; supabaseRef: string | null; rows: MigrationRow[] };
```

```ts
  | { type: 'git:progress'; data: { path: string; op: 'push' | 'pull' | 'fetch'; line: string } }
  | { type: 'deploy:updated'; data: { path: string } }
```

- [ ] **Step 3: Write the failing test** `tests/unit/server/repo-e4.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { openDb } from '../../../server/db.ts';
import * as repo from '../../../server/repo.ts';

const link = { projectPath: 'C:\\p', vercelProjectId: 'prj', vercelProjectName: 'p', vercelTeamId: null, productionBranch: 'main', supabaseRef: null };

describe('E4 repo', () => {
  it('stores and replaces a deploy link', () => {
    const db = openDb(':memory:');
    expect(repo.getDeployLink(db, 'C:\\p')).toBeNull();
    repo.upsertDeployLink(db, link);
    repo.upsertDeployLink(db, { ...link, supabaseRef: 'abc' });
    expect(repo.getDeployLink(db, 'c:\\P')).toEqual({ ...link, supabaseRef: 'abc' });
    expect(repo.listDeployLinks(db)).toHaveLength(1);
  });

  it('stores, replaces and removes migration marks', () => {
    const db = openDb(':memory:');
    repo.setMigrationMark(db, 'C:\\p', '0001.sql', 'h1', '2026-11-05T00:00:00Z');
    repo.setMigrationMark(db, 'C:\\p', '0001.sql', 'h2', '2026-11-06T00:00:00Z');
    expect(repo.listMigrationMarks(db, 'c:\\p')).toEqual([{ file: '0001.sql', sha256: 'h2', appliedAt: '2026-11-06T00:00:00Z' }]);
    repo.deleteMigrationMark(db, 'C:\\p', '0001.sql');
    expect(repo.listMigrationMarks(db, 'C:\\p')).toEqual([]);
  });
});
```

- [ ] **Step 4: Run it.** `npx vitest run tests/unit/server/repo-e4.test.ts`. Expected: FAIL, `repo.getDeployLink is not a function`.

- [ ] **Step 5: Implement.** Append to `MIGRATIONS` in `server/db.ts`:

```ts
  `CREATE TABLE deploy_links (
     project_key TEXT PRIMARY KEY,
     project_path TEXT NOT NULL,
     vercel_project_id TEXT,
     vercel_project_name TEXT,
     vercel_team_id TEXT,
     production_branch TEXT,
     supabase_ref TEXT
   );
   CREATE TABLE migration_marks (
     project_key TEXT NOT NULL,
     file_name TEXT NOT NULL,
     sha256 TEXT NOT NULL,
     applied_at TEXT NOT NULL,
     PRIMARY KEY (project_key, file_name)
   );`,
```

Keys use `pathKey` from `server/paths.ts`, so a path compares without case. Add to `server/repo.ts`:

```ts
type LinkRow = { project_path: string; vercel_project_id: string | null; vercel_project_name: string | null; vercel_team_id: string | null; production_branch: string | null; supabase_ref: string | null };
const toLink = (r: LinkRow): DeployLink => ({ projectPath: r.project_path, vercelProjectId: r.vercel_project_id, vercelProjectName: r.vercel_project_name, vercelTeamId: r.vercel_team_id, productionBranch: r.production_branch, supabaseRef: r.supabase_ref });

export function getDeployLink(db: Db, path: string): DeployLink | null {
  const r = db.prepare('SELECT * FROM deploy_links WHERE project_key = ?').get(pathKey(path)) as LinkRow | undefined;
  return r ? toLink(r) : null;
}
export function listDeployLinks(db: Db): DeployLink[] {
  return (db.prepare('SELECT * FROM deploy_links').all() as LinkRow[]).map(toLink);
}
export function upsertDeployLink(db: Db, l: DeployLink): void {
  db.prepare(`INSERT INTO deploy_links VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (project_key) DO UPDATE SET project_path = excluded.project_path, vercel_project_id = excluded.vercel_project_id, vercel_project_name = excluded.vercel_project_name,
      vercel_team_id = excluded.vercel_team_id, production_branch = excluded.production_branch, supabase_ref = excluded.supabase_ref`)
    .run(pathKey(l.projectPath), l.projectPath, l.vercelProjectId, l.vercelProjectName, l.vercelTeamId, l.productionBranch, l.supabaseRef);
}
export function listMigrationMarks(db: Db, path: string): { file: string; sha256: string; appliedAt: string }[] {
  return db.prepare('SELECT file_name AS file, sha256, applied_at AS appliedAt FROM migration_marks WHERE project_key = ? ORDER BY file_name').all(pathKey(path)) as { file: string; sha256: string; appliedAt: string }[];
}
export function setMigrationMark(db: Db, path: string, file: string, sha256: string, appliedAt: string): void {
  db.prepare('INSERT OR REPLACE INTO migration_marks VALUES (?, ?, ?, ?)').run(pathKey(path), file, sha256, appliedAt);
}
export function deleteMigrationMark(db: Db, path: string, file: string): void {
  db.prepare('DELETE FROM migration_marks WHERE project_key = ? AND file_name = ?').run(pathKey(path), file);
}
```

If `pathKey` does not lowercase, or `tests/unit/server/db.test.ts` asserts the schema version, adjust the test expectation for the new version. Also update the spec's section 3.3 SQL to match these columns.

- [ ] **Step 6: Run it, then `npm run typecheck`.** Expected: PASS.

- [ ] **Step 7: Commit** `feat(server): E4 types, deploy tables and repo functions`

---

### Task 2: Pure git parsers

**Files:**
- Create: `server/git/parse.ts`
- Test: `tests/unit/server/git/parse.test.ts`

**Interfaces:**
- Produces: `parseStatusZ(out: string): Omit<GitStatus,'hasOrigin'|'hasCommits'|'operation'>`; `parseDiff(raw: string): ParsedDiff`; `patchFor(d: ParsedDiff, index: number): string`; `parseLog(out: string): GitCommit[]`; `parseBranches(out: string): GitBranch[]`; constants `LOG_FORMAT`, `BRANCH_FORMAT`.
- `ParsedDiff = { header: string[]; hunks: { header: string; lines: string[] }[]; binary: boolean; rename: boolean }`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { LOG_FORMAT, parseBranches, parseDiff, parseLog, parseStatusZ, patchFor } from '../../../../server/git/parse.ts';

const z = (...f: string[]) => f.join('\0') + '\0';

describe('parseStatusZ', () => {
  it('reads branch, upstream and every kind of entry', () => {
    const s = parseStatusZ(z(
      '# branch.oid abc', '# branch.head main', '# branch.upstream origin/main', '# branch.ab +2 -1',
      '1 M. N... 100644 100644 100644 a a src/staged file.ts',
      '1 .M N... 100644 100644 100644 a a b.ts',
      '1 MM N... 100644 100644 100644 a a both.ts',
      '2 R. N... 100644 100644 100644 a a R100 new.ts', 'old.ts',
      'u UU N... 100644 100644 100644 100644 a a a clash.ts',
      '? fresh.ts',
    ));
    expect(s).toMatchObject({ branch: 'main', upstream: 'origin/main', ahead: 2, behind: 1 });
    expect(s.staged).toEqual([
      { path: 'src/staged file.ts', oldPath: null, status: 'M' },
      { path: 'both.ts', oldPath: null, status: 'M' },
      { path: 'new.ts', oldPath: 'old.ts', status: 'R' },
    ]);
    expect(s.unstaged.map((f) => f.path)).toEqual(['b.ts', 'both.ts']);
    expect(s.conflicted).toEqual([{ path: 'clash.ts', oldPath: null, status: 'U' }]);
    expect(s.untracked).toEqual([{ path: 'fresh.ts', oldPath: null, status: '?' }]);
  });

  it('treats a detached head as no branch', () => {
    expect(parseStatusZ(z('# branch.head (detached)')).branch).toBeNull();
  });
});

const DIFF = 'diff --git a/a.txt b/a.txt\nindex 1..2 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@ fn\n-one\r\n+uno\r\n two\n@@ -9 +9 @@\n-x\n+y\n\\ No newline at end of file\n';

describe('parseDiff', () => {
  it('splits hunks and keeps carriage returns', () => {
    const d = parseDiff(DIFF);
    expect(d.hunks.map((h) => h.header)).toEqual(['@@ -1,2 +1,2 @@ fn', '@@ -9 +9 @@']);
    expect(patchFor(d, 0)).toBe('diff --git a/a.txt b/a.txt\nindex 1..2 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@ fn\n-one\r\n+uno\r\n two\n');
    expect(patchFor(d, 1).endsWith('\\ No newline at end of file\n')).toBe(true);
  });

  it('flags binary and rename diffs', () => {
    expect(parseDiff('diff --git a/x b/x\nBinary files a/x and b/x differ\n').binary).toBe(true);
    expect(parseDiff('diff --git a/x b/y\nsimilarity index 100%\nrename from x\nrename to y\n').rename).toBe(true);
  });

  it('rejects an index that does not exist', () => {
    expect(() => patchFor(parseDiff(DIFF), 5)).toThrow();
  });
});

describe('parseLog and parseBranches', () => {
  it('reads commits', () => {
    expect(LOG_FORMAT).toContain('%H');
    expect(parseLog('abc\x1fa\x1ffix: x\x1fAna\x1f100\x1e\ndef\x1fd\x1fsub\x1fBia\x1f200\x1e\n')).toEqual([
      { hash: 'abc', short: 'a', subject: 'fix: x', author: 'Ana', date: 100000 },
      { hash: 'def', short: 'd', subject: 'sub', author: 'Bia', date: 200000 },
    ]);
  });

  it('reads branches and skips remote HEAD', () => {
    const b = parseBranches('refs/heads/main\x1forigin/main\x1f10\x1f*\nrefs/remotes/origin/HEAD\x1f\x1f10\x1f \nrefs/remotes/origin/dev\x1f\x1f20\x1f \n');
    expect(b).toEqual([
      { name: 'main', remote: false, current: true, upstream: 'origin/main', date: 10000 },
      { name: 'origin/dev', remote: true, current: false, upstream: null, date: 20000 },
    ]);
  });
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `server/git/parse.ts`

```ts
import type { GitBranch, GitCommit, GitFile, GitFileStatus, GitStatus } from '../../shared/types.ts';

export const LOG_FORMAT = '%H%x1f%h%x1f%s%x1f%an%x1f%ct%x1e';
export const BRANCH_FORMAT = '%(refname)%1f%(upstream:short)%1f%(committerdate:unix)%1f%(HEAD)';

/** Text after the nth space; paths may contain spaces. */
const afterSpaces = (s: string, n: number): string => {
  let i = -1;
  for (let k = 0; k < n; k++) i = s.indexOf(' ', i + 1);
  return s.slice(i + 1);
};
const file = (path: string, status: string, oldPath: string | null = null): GitFile => ({ path, oldPath, status: status as GitFileStatus });

export function parseStatusZ(out: string): Omit<GitStatus, 'hasOrigin' | 'hasCommits' | 'operation'> {
  const s = { branch: null as string | null, upstream: null as string | null, ahead: 0, behind: 0, staged: [] as GitFile[], unstaged: [] as GitFile[], untracked: [] as GitFile[], conflicted: [] as GitFile[] };
  const f = out.split('\0');
  for (let i = 0; i < f.length; i++) {
    const r = f[i];
    if (r.startsWith('# branch.head ')) {
      const h = r.slice(14);
      s.branch = h === '(detached)' ? null : h;
    } else if (r.startsWith('# branch.upstream ')) {
      s.upstream = r.slice(18);
    } else if (r.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(r);
      if (m) [s.ahead, s.behind] = [Number(m[1]), Number(m[2])];
    } else if (r.startsWith('1 ') || r.startsWith('2 ')) {
      const rename = r[0] === '2';
      const path = afterSpaces(r, rename ? 9 : 8);
      const oldPath = rename ? f[++i] : null;
      const [x, y] = [r[2], r[3]];
      if (x !== '.') s.staged.push(file(path, x, oldPath));
      if (y !== '.') s.unstaged.push(file(path, y, oldPath));
    } else if (r.startsWith('u ')) {
      s.conflicted.push(file(afterSpaces(r, 10), 'U'));
    } else if (r.startsWith('? ')) {
      s.untracked.push(file(r.slice(2), '?'));
    }
  }
  return s;
}

export type ParsedDiff = { header: string[]; hunks: { header: string; lines: string[] }[]; binary: boolean; rename: boolean };

/** Splits on \n only: a \r at line end belongs to the file and must survive into the patch. */
export function parseDiff(raw: string): ParsedDiff {
  const lines = raw.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const d: ParsedDiff = { header: [], hunks: [], binary: false, rename: false };
  for (const l of lines) {
    if (l.startsWith('@@ ')) d.hunks.push({ header: l.replace(/\r$/, ''), lines: [l] });
    else if (d.hunks.length) d.hunks.at(-1)!.lines.push(l);
    else {
      d.header.push(l);
      if (l.startsWith('Binary files ') || l === 'GIT binary patch') d.binary = true;
      if (l.startsWith('rename from ')) d.rename = true;
    }
  }
  return d;
}

export function patchFor(d: ParsedDiff, index: number): string {
  const h = d.hunks[index];
  if (!h) throw new Error('hunk not found');
  return [...d.header, ...h.lines].join('\n') + '\n';
}

export function parseLog(out: string): GitCommit[] {
  return out.split('\x1e').map((r) => r.trim()).filter(Boolean).map((r) => {
    const [hash, short, subject, author, ct] = r.split('\x1f');
    return { hash, short, subject, author, date: Number(ct) * 1000 };
  });
}

export function parseBranches(out: string): GitBranch[] {
  const list: GitBranch[] = [];
  for (const line of out.split(/\r?\n/)) {
    if (!line) continue;
    const [ref, upstream, date, head] = line.split('\x1f');
    const remote = ref.startsWith('refs/remotes/');
    if (remote && ref.endsWith('/HEAD')) continue;
    list.push({ name: ref.replace(/^refs\/(heads|remotes)\//, ''), remote, current: head === '*', upstream: upstream || null, date: Number(date) * 1000 });
  }
  return list;
}
```

- [ ] **Step 4: Run it.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(server): parsers for git status, diff, log and branches`

---

### Task 3: Git runner, write lock and read operations

**Files:**
- Create: `server/git/run.ts`, `server/git/lock.ts`, `server/git/ops.ts`
- Create: `tests/unit/server/git/fixture.ts` (helper, not a test)
- Test: `tests/unit/server/git/read.test.ts`

**Interfaces:**
- Consumes: Task 2 parsers.
- Produces:
  - `git(cwd, args, o?: { timeoutMs?; input?: string | Buffer; encoding?: 'utf8' | 'latin1'; net?: boolean; onLine?: (l: string) => void }): Promise<string>`
  - `class GitError extends Error { kind: GitErrorKind; output: string }`, `GitErrorKind = 'not_found' | 'timeout' | 'locked' | 'rejected' | 'auth' | 'diverged' | 'dirty' | 'failed'`
  - `createRepoLock(): { run<T>(path: string, fn: () => Promise<T>): Promise<T> }`
  - `safeFile(file: string): string` (throws `GitError` kind `failed` on an unsafe path)
  - `readStatus(path)`, `readDiff(path, file, staged)`, `readLog(path, skip)`, `readShow(path, hash)`, `readBranches(path)`
  - fixture: `makeRepo(): { dir, remote, sh(...args), write(rel, text), cleanup() }`

- [ ] **Step 1: Write the fixture** `tests/unit/server/git/fixture.ts`

```ts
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
```

- [ ] **Step 2: Write the failing test** `tests/unit/server/git/read.test.ts`

```ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRepoLock } from '../../../../server/git/lock.ts';
import { readBranches, readDiff, readLog, readShow, readStatus } from '../../../../server/git/ops.ts';
import { GitError, git, safeFile } from '../../../../server/git/run.ts';
import { makeRepo } from './fixture.ts';

let r: ReturnType<typeof makeRepo>;
beforeEach(() => { r = makeRepo(); });
afterEach(() => r.cleanup());

describe('readers', () => {
  it('reads status with origin, commits and untracked files inside new folders', async () => {
    r.write('src/[id].tsx', 'x\n');
    const s = await readStatus(r.dir);
    expect(s).toMatchObject({ branch: 'main', upstream: 'origin/main', hasOrigin: true, hasCommits: true, operation: null });
    expect(s.untracked.map((f) => f.path)).toEqual(['src/[id].tsx']);
  });

  it('detects a merge in progress', async () => {
    writeFileSync(join(r.dir, '.git', 'MERGE_HEAD'), r.sh('rev-parse', 'HEAD'));
    expect((await readStatus(r.dir)).operation).toBe('merge');
  });

  it('reports a repository without commits', async () => {
    const e = makeRepo();
    await e.sh('checkout', '-q', '--orphan', 'blank');
    expect((await readStatus(e.dir)).hasCommits).toBe(false);
    e.cleanup();
  });

  it('reads an unstaged diff with hunks and contents', async () => {
    r.write('a.txt', 'changed\n' + Array.from({ length: 29 }, (_, i) => `line ${i + 1}`).join('\n') + '\n');
    const d = await readDiff(r.dir, 'a.txt', false);
    expect(d.hunks).toHaveLength(1);
    expect(d.oldText.startsWith('line 0')).toBe(true);
    expect(d.newText.startsWith('changed')).toBe(true);
    expect(d.diffHash).toMatch(/^[0-9a-f]{64}$/);
    expect(d.wholeOnly).toBe(false);
  });

  it('shows an untracked file as whole-only', async () => {
    r.write('n.txt', 'hello\n');
    expect(await readDiff(r.dir, 'n.txt', false)).toMatchObject({ newText: 'hello\n', oldText: '', wholeOnly: true, hunks: [] });
  });

  it('marks binary and oversized files', async () => {
    r.write('b.bin', 'a\0b');
    r.sh('add', 'b.bin');
    expect(await readDiff(r.dir, 'b.bin', true)).toMatchObject({ binary: true, wholeOnly: true, newText: '' });
    r.write('big.txt', 'x'.repeat(1_100_000));
    expect(await readDiff(r.dir, 'big.txt', false)).toMatchObject({ tooLarge: true, wholeOnly: true, newText: '' });
  });

  it('pages the log and shows a commit', async () => {
    const [c] = await readLog(r.dir, 0);
    expect(c.subject).toBe('first');
    expect(await readLog(r.dir, 1)).toEqual([]);
    expect((await readShow(r.dir, c.hash)).patch).toContain('line 0');
  });

  it('refuses a commit reference that is not a hash', async () => {
    await expect(readShow(r.dir, '--output=x')).rejects.toBeInstanceOf(GitError);
  });

  it('lists branches', async () => {
    r.sh('branch', 'dev');
    const b = await readBranches(r.dir);
    expect(b.map((x) => x.name).sort()).toEqual(['dev', 'main', 'origin/main']);
  });
});

describe('run', () => {
  it('rejects unsafe paths', () => {
    for (const p of ['../x', 'a/../../x', 'C:\\x', '/etc/passwd', '.git/config', '.GIT/config', '']) expect(() => safeFile(p)).toThrow(GitError);
    expect(safeFile('src\\a.ts')).toBe('src/a.ts');
  });

  it('classifies a held index lock', async () => {
    writeFileSync(join(r.dir, '.git', 'index.lock'), '');
    await expect(git(r.dir, ['add', '-A'])).rejects.toMatchObject({ kind: 'locked' });
  });

  it('kills a command that outlives its timeout', async () => {
    await expect(git(r.dir, ['-c', 'alias.z=!node -e "setTimeout(()=>{},9000)"', 'z'], { timeoutMs: 300 })).rejects.toMatchObject({ kind: 'timeout' });
  });
});

describe('lock', () => {
  it('runs one write at a time per repository and survives failures', async () => {
    const lock = createRepoLock();
    const log: string[] = [];
    const a = lock.run('C:\\R', async () => { log.push('a1'); await new Promise((f) => setTimeout(f, 20)); log.push('a2'); throw new Error('x'); });
    const b = lock.run('c:\\r', async () => { log.push('b'); });
    await a.catch(() => {});
    await b;
    expect(log).toEqual(['a1', 'a2', 'b']);
  });
});
```

- [ ] **Step 3: Run it.** Expected: FAIL, modules not found.

- [ ] **Step 4: Implement** `server/git/run.ts`

```ts
import { execFile, spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';

export type GitErrorKind = 'not_found' | 'timeout' | 'locked' | 'rejected' | 'auth' | 'diverged' | 'dirty' | 'failed';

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
      else if (code === 0) resolve(text || err);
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
```

Note `resolve(text || err)`: push and fetch write to stderr, and callers show it as output.

`server/git/lock.ts`

```ts
import { pathKey } from '../paths.ts';

export type RepoLock = { run<T>(path: string, fn: () => Promise<T>): Promise<T> };

export function createRepoLock(): RepoLock {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run(path, fn) {
      const key = pathKey(path);
      const next = (tails.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
      const tail = next.catch(() => {}).finally(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      tails.set(key, tail);
      return next;
    },
  };
}
```

`server/git/ops.ts` (read half)

```ts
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
```

- [ ] **Step 5: Run it.** Fix until PASS. Binary `readDiff` on a large file: `git diff` of the oversized file in the untracked case returns an empty `raw`, so `worktreeText` supplies `tooLarge`.

- [ ] **Step 6: Commit** `feat(server): git runner, repo lock and read operations`

---

### Task 4: Write operations (stage, hunks, commit, branches)

**Files:**
- Modify: `server/git/ops.ts`
- Test: `tests/unit/server/git/write.test.ts`

**Interfaces:**
- Produces: `stage(path, files)`, `unstage(path, files)`, `stageHunk(path, file, hunk, diffHash)`, `unstageHunk(path, file, hunk, diffHash)`, `commit(path, message): Promise<string>`, `createBranch(path, name, from?)`, `switchBranch(path, name)`, `checkBranchName(path, name)`. `GitErrorKind` gains `'stale'`. None of these take the lock; `service.ts` in Task 6 does.

- [ ] **Step 1: Write the failing test**

```ts
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commit, createBranch, readDiff, readStatus, stage, stageHunk, switchBranch, unstage, unstageHunk } from '../../../../server/git/ops.ts';
import { makeRepo } from './fixture.ts';

let r: ReturnType<typeof makeRepo>;
beforeEach(() => { r = makeRepo(); });
afterEach(() => r.cleanup());

const lines = () => Array.from({ length: 30 }, (_, i) => `line ${i}`);
const twoEdits = () => {
  const l = lines();
  l[1] = 'EDIT A';
  l[25] = 'EDIT B';
  r.write('a.txt', l.join('\n') + '\n');
};

describe('stage', () => {
  it('stages deletions and literal paths, then unstages', async () => {
    r.write('src/[id].tsx', 'x\n');
    await stage(r.dir, ['src/[id].tsx']);
    expect((await readStatus(r.dir)).staged.map((f) => f.path)).toEqual(['src/[id].tsx']);
    await unstage(r.dir, ['src/[id].tsx']);
    expect((await readStatus(r.dir)).staged).toEqual([]);
  });

  it('unstages in a repository without commits', async () => {
    r.sh('checkout', '-q', '--orphan', 'blank');
    await unstage(r.dir, ['a.txt']);
    expect((await readStatus(r.dir)).staged).toEqual([]);
  });

  it('stages one hunk and leaves the other', async () => {
    twoEdits();
    const d = await readDiff(r.dir, 'a.txt', false);
    expect(d.hunks).toHaveLength(2);
    await stageHunk(r.dir, 'a.txt', 1, d.diffHash);
    const cached = r.sh('diff', '--cached');
    expect(cached).toContain('EDIT B');
    expect(cached).not.toContain('EDIT A');
    expect(r.sh('diff')).toContain('EDIT A');
  });

  it('unstages one hunk', async () => {
    twoEdits();
    await stage(r.dir, ['a.txt']);
    const d = await readDiff(r.dir, 'a.txt', true);
    await unstageHunk(r.dir, 'a.txt', 0, d.diffHash);
    const cached = r.sh('diff', '--cached');
    expect(cached).not.toContain('EDIT A');
    expect(cached).toContain('EDIT B');
  });

  it('stages a hunk in a CRLF file under autocrlf', async () => {
    r.sh('config', 'core.autocrlf', 'true');
    const l = lines();
    l[1] = 'EDIT A';
    l[25] = 'EDIT B';
    r.write('a.txt', l.join('\r\n') + '\r\n');
    const d = await readDiff(r.dir, 'a.txt', false);
    await stageHunk(r.dir, 'a.txt', 0, d.diffHash);
    expect(r.sh('diff', '--cached')).toContain('EDIT A');
  });

  it('refuses a stale diff', async () => {
    twoEdits();
    const d = await readDiff(r.dir, 'a.txt', false);
    r.write('a.txt', 'other\n');
    await expect(stageHunk(r.dir, 'a.txt', 0, d.diffHash)).rejects.toMatchObject({ kind: 'stale' });
  });
});

describe('commit', () => {
  it('commits a multiline message from stdin', async () => {
    r.write('n.txt', 'n\n');
    await stage(r.dir, ['n.txt']);
    await commit(r.dir, 'feat: título\n\ncorpo "com aspas"');
    expect(r.sh('log', '-1', '--format=%B').trim()).toBe('feat: título\n\ncorpo "com aspas"');
  });

  it('surfaces hook output and keeps the index', async () => {
    writeFileSync(join(r.dir, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho hook-says-no >&2\nexit 1\n');
    chmodSync(join(r.dir, '.git', 'hooks', 'pre-commit'), 0o755);
    r.write('n.txt', 'n\n');
    await stage(r.dir, ['n.txt']);
    await expect(commit(r.dir, 'x')).rejects.toMatchObject({ output: expect.stringContaining('hook-says-no') });
    expect((await readStatus(r.dir)).staged).toHaveLength(1);
  });
});

describe('branches', () => {
  it('creates and switches', async () => {
    await createBranch(r.dir, 'feat/x');
    expect((await readStatus(r.dir)).branch).toBe('feat/x');
  });

  it('refuses a name that looks like an option or an invalid ref', async () => {
    for (const n of ['-x', 'a..b', 'a b']) await expect(createBranch(r.dir, n)).rejects.toMatchObject({ kind: 'failed' });
  });

  it('reports a switch refused by local changes and changes nothing', async () => {
    r.sh('switch', '-q', '-c', 'other');
    r.write('a.txt', 'other side\n');
    r.sh('commit', '-qam', 'o');
    r.sh('switch', '-q', 'main');
    r.write('a.txt', 'dirty\n');
    await expect(switchBranch(r.dir, 'other')).rejects.toMatchObject({ kind: 'dirty' });
    expect((await readStatus(r.dir)).branch).toBe('main');
  });

  it('switching to a remote name creates a tracking branch', async () => {
    r.sh('push', '-q', 'origin', 'main:refs/heads/dev');
    r.sh('fetch', '-q');
    await switchBranch(r.dir, 'origin/dev');
    expect(await readStatus(r.dir)).toMatchObject({ branch: 'dev', upstream: 'origin/dev' });
  });
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, exports missing.

- [ ] **Step 3: Implement.** Add `'stale'` to `GitErrorKind`, and append to `server/git/ops.ts`:

```ts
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
  const patch = patchFor(parseDiff(raw), hunk);
  await git(path, ['apply', '--cached', '--recount', '--whitespace=nowarn', ...(staged ? ['--reverse'] : []), '-'], { input: Buffer.from(patch, 'latin1'), timeoutMs: WRITE });
}

export const stageHunk = (path: string, file: string, hunk: number, hash: string) => applyHunk(path, file, hunk, hash, false);
export const unstageHunk = (path: string, file: string, hunk: number, hash: string) => applyHunk(path, file, hunk, hash, true);

export const commit = (path: string, message: string): Promise<string> =>
  git(path, ['commit', '-F', '-'], { input: message, timeoutMs: LONG });

export async function checkBranchName(path: string, name: string): Promise<void> {
  if (name.startsWith('-')) throw new GitError('failed', 'Nome de branch inválido.');
  await git(path, ['check-ref-format', '--branch', name]).catch(() => {
    throw new GitError('failed', 'Nome de branch inválido.');
  });
}

export async function createBranch(path: string, name: string, from?: string): Promise<void> {
  await checkBranchName(path, name);
  if (from) await checkBranchName(path, from);
  await git(path, ['switch', '-c', name, ...(from ? [from] : [])], { timeoutMs: WRITE });
}

export async function switchBranch(path: string, name: string): Promise<void> {
  await checkBranchName(path, name);
  const remotes = (await git(path, ['remote'])).split(/\r?\n/).filter(Boolean);
  const remote = remotes.find((r) => name.startsWith(`${r}/`));
  if (remote) await git(path, ['switch', '--track', name], { timeoutMs: WRITE });
  else await git(path, ['switch', name], { timeoutMs: WRITE });
}
```

Add `patchFor` to the imports from `./parse.ts`.

- [ ] **Step 4: Run it.** Expected: PASS. If the CRLF test fails, inspect `git diff` under `autocrlf` before changing `applyHunk`: the patch must stay byte-exact.

- [ ] **Step 5: Commit** `feat(server): stage, hunk staging, commit and branch operations`

---

### Task 5: Push guard, push, pull and fetch

**Files:**
- Create: `server/git/guard.ts`
- Modify: `server/git/ops.ts`
- Test: `tests/unit/server/git/guard.test.ts`, `tests/unit/server/git/sync.test.ts`

**Interfaces:**
- Produces: `classifyPush(i: { projectName; target; deploySignal: boolean; productionBranch: string }): PushGuard`; `confirmed(guard: PushGuard, confirmName: string | undefined): boolean`; `hasDeploySignal(path: string, linked: boolean): boolean`; `pushPreview(path, o: { projectName; link: { productionBranch: string | null; vercelProjectId: string | null } | null }): Promise<PushPreview>`; `push(path, preview, onLine)`, `pull(path, onLine)`, `fetchAll(path, onLine)`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/server/git/guard.test.ts`

```ts
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyPush, confirmed, hasDeploySignal } from '../../../../server/git/guard.ts';

const base = { projectName: 'varzeapro', productionBranch: 'main' };

describe('classifyPush', () => {
  it('is production only when a deploy signal exists and the target is the production branch', () => {
    expect(classifyPush({ ...base, target: 'main', deploySignal: true }).level).toBe('production');
    expect(classifyPush({ ...base, target: 'dev', deploySignal: true }).level).toBe('preview');
    expect(classifyPush({ ...base, target: 'main', deploySignal: false }).level).toBe('normal');
  });
});

describe('confirmed', () => {
  const g = (level: 'normal' | 'preview' | 'production') => ({ level, projectName: 'varzeapro', productionBranch: 'main' });
  it('requires the exact name only for production', () => {
    expect(confirmed(g('normal'), undefined)).toBe(true);
    expect(confirmed(g('preview'), undefined)).toBe(true);
    expect(confirmed(g('production'), undefined)).toBe(false);
    expect(confirmed(g('production'), 'VarzeaPro')).toBe(false);
    expect(confirmed(g('production'), 'varzeapro')).toBe(true);
  });
});

describe('hasDeploySignal', () => {
  it('sees a link, vercel.json or .vercel', () => {
    const d = mkdtempSync(join(tmpdir(), 'dh-sig-'));
    expect(hasDeploySignal(d, false)).toBe(false);
    expect(hasDeploySignal(d, true)).toBe(true);
    writeFileSync(join(d, 'vercel.json'), '{}');
    expect(hasDeploySignal(d, false)).toBe(true);
    rmSync(join(d, 'vercel.json'));
    mkdirSync(join(d, '.vercel'));
    expect(hasDeploySignal(d, false)).toBe(true);
    rmSync(d, { recursive: true, force: true });
  });
});

describe('source rule', () => {
  it('never uses forbidden git flags', () => {
    const dir = resolve('server/git');
    for (const f of readdirSync(dir)) expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/--force|--no-verify|--amend|'-f'/);
  });
});
```

`tests/unit/server/git/sync.test.ts`

```ts
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fetchAll, pull, push, pushPreview, readStatus } from '../../../../server/git/ops.ts';
import { makeRepo } from './fixture.ts';

let r: ReturnType<typeof makeRepo>;
beforeEach(() => { r = makeRepo(); });
afterEach(() => r.cleanup());

const opts = { projectName: 'work', link: null };
const localCommit = (name: string) => {
  r.write(name, 'x\n');
  r.sh('add', '-A');
  r.sh('commit', '-qm', name);
};
/** A second clone that pushes to the remote behind the back of the first. */
function remoteCommit() {
  const other = join(r.base, 'other');
  execFileSync('git', ['clone', '-q', r.remote, other]);
  execFileSync('git', ['-c', 'user.email=o@o.o', '-c', 'user.name=O', 'commit', '-q', '--allow-empty', '-m', 'remote'], { cwd: other });
  execFileSync('git', ['push', '-q'], { cwd: other });
}

describe('pushPreview', () => {
  it('lists outgoing commits and the tracked target', async () => {
    localCommit('n1');
    expect(await pushPreview(r.dir, opts)).toMatchObject({ remote: 'origin', branch: 'main', target: 'main', setUpstream: false, commits: [{ subject: 'n1' }] });
  });

  it('marks a first push and lists only commits missing from remotes', async () => {
    r.sh('switch', '-q', '-c', 'feat');
    localCommit('n1');
    expect(await pushPreview(r.dir, opts)).toMatchObject({ target: 'feat', setUpstream: true, commits: [{ subject: 'n1' }] });
  });

  it('classifies production from vercel.json and the remote default branch', async () => {
    r.write('vercel.json', '{}');
    r.sh('remote', 'set-head', 'origin', 'main');
    expect((await pushPreview(r.dir, opts)).guard).toMatchObject({ level: 'production', productionBranch: 'main' });
  });

  it('uses the production branch of the link', async () => {
    r.sh('switch', '-q', '-c', 'release');
    const p = await pushPreview(r.dir, { projectName: 'work', link: { productionBranch: 'release', vercelProjectId: 'p' } });
    expect(p.guard.level).toBe('production');
  });

  it('classifies by the upstream branch name, not the local name', async () => {
    r.write('vercel.json', '{}');
    r.sh('switch', '-q', '-c', 'hotfix', '--track', 'origin/main');
    expect(await pushPreview(r.dir, opts)).toMatchObject({ target: 'main', guard: { level: 'production' } });
  });
});

describe('push and pull', () => {
  it('pushes to the classified target and reports progress', async () => {
    localCommit('n1');
    const lines: string[] = [];
    await push(r.dir, await pushPreview(r.dir, opts), (l) => lines.push(l));
    expect((await readStatus(r.dir)).ahead).toBe(0);
    expect(lines.length).toBeGreaterThan(0);
  });

  it('sets the upstream on a first push', async () => {
    r.sh('switch', '-q', '-c', 'feat');
    localCommit('n1');
    await push(r.dir, await pushPreview(r.dir, opts), () => {});
    expect((await readStatus(r.dir)).upstream).toBe('origin/feat');
  });

  it('reports a rejected push and never forces', async () => {
    remoteCommit();
    localCommit('n1');
    await expect(push(r.dir, await pushPreview(r.dir, opts), () => {})).rejects.toMatchObject({ kind: 'rejected' });
    expect(execFileSync('git', ['log', '--format=%s', 'main'], { cwd: r.remote, encoding: 'utf8' })).toContain('remote');
  });

  it('fast-forwards a pull and refuses a diverged one', async () => {
    remoteCommit();
    await fetchAll(r.dir, () => {});
    expect((await readStatus(r.dir)).behind).toBe(1);
    await pull(r.dir, () => {});
    expect((await readStatus(r.dir)).behind).toBe(0);
    remoteCommitAgain();
    localCommit('n2');
    await expect(pull(r.dir, () => {})).rejects.toMatchObject({ kind: 'diverged' });
  });
});

function remoteCommitAgain() {
  const other = join(r.base, 'other');
  execFileSync('git', ['-c', 'user.email=o@o.o', '-c', 'user.name=O', 'commit', '-q', '--allow-empty', '-m', 'remote2'], { cwd: other });
  execFileSync('git', ['push', '-q'], { cwd: other });
}
```

- [ ] **Step 2: Run them.** Expected: FAIL, modules not found.

- [ ] **Step 3: Implement** `server/git/guard.ts`

```ts
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PushGuard } from '../../shared/types.ts';

export const hasDeploySignal = (path: string, linked: boolean): boolean =>
  linked || existsSync(join(path, 'vercel.json')) || existsSync(join(path, '.vercel'));

export function classifyPush(i: { projectName: string; target: string; deploySignal: boolean; productionBranch: string }): PushGuard {
  const level = !i.deploySignal ? 'normal' : i.target === i.productionBranch ? 'production' : 'preview';
  return { level, projectName: i.projectName, productionBranch: i.productionBranch };
}

export const confirmed = (g: PushGuard, confirmName: string | undefined): boolean =>
  g.level !== 'production' || confirmName === g.projectName;
```

Append to `server/git/ops.ts`:

```ts
type PushLink = { productionBranch: string | null; vercelProjectId: string | null } | null;

async function defaultBranch(path: string, remote: string): Promise<string> {
  const ref = await git(path, ['symbolic-ref', '-q', '--short', `refs/remotes/${remote}/HEAD`]).catch(() => '');
  return ref.trim().replace(`${remote}/`, '') || 'main';
}

export async function pushPreview(path: string, o: { projectName: string; link: PushLink }): Promise<PushPreview> {
  const s = await readStatus(path);
  if (!s.branch) throw new GitError('failed', 'HEAD destacado: troque para uma branch antes do push.');
  const [remote, target] = s.upstream ? [s.upstream.slice(0, s.upstream.indexOf('/')), s.upstream.slice(s.upstream.indexOf('/') + 1)] : ['origin', s.branch];
  const range = s.upstream ? [`${s.upstream}..HEAD`] : ['HEAD', '--not', '--remotes'];
  const commits = parseLog(await git(path, [...quiet, 'log', `--format=${LOG_FORMAT}`, '-n', '200', ...range]));
  const productionBranch = o.link?.productionBranch ?? (await defaultBranch(path, remote));
  const guard = classifyPush({ projectName: o.projectName, target, productionBranch, deploySignal: hasDeploySignal(path, !!o.link?.vercelProjectId) });
  return { remote, branch: s.branch, target, setUpstream: !s.upstream, commits, guard };
}

export const push = (path: string, p: PushPreview, onLine: (l: string) => void): Promise<string> =>
  git(path, ['push', '--progress', ...(p.setUpstream ? ['-u'] : []), p.remote, `${p.branch}:refs/heads/${p.target}`], { net: true, timeoutMs: LONG, onLine });

export const pull = (path: string, onLine: (l: string) => void): Promise<string> =>
  git(path, ['pull', '--ff-only', '--progress'], { net: true, timeoutMs: LONG, onLine });

export const fetchAll = (path: string, onLine: (l: string) => void): Promise<string> =>
  git(path, ['fetch', '--prune', '--progress'], { net: true, timeoutMs: LONG, onLine });
```

Import `classifyPush`, `hasDeploySignal` from `./guard.ts` and `PushPreview` from the shared types.

- [ ] **Step 4: Run them.** Expected: PASS. The `'-f'` pattern in the source rule must not match `commit -F -`, which uses an upper-case F in a separate string: keep the regex case-sensitive.

- [ ] **Step 5: Commit** `feat(server): push guard, push, pull and fetch`

---

### Task 6: Git service, routes and wiring

**Files:**
- Create: `server/git/service.ts`, `server/git/routes.ts`
- Modify: `server/services.ts`, `server/routes.ts`, `server/index.ts`
- Test: `tests/unit/server/git/routes.test.ts`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces: `createGitService(d: { bus: Bus; link(path): PushLink; onChanged(path): void }): GitService`; `registerGitRoutes(app, s)`; `Services.git?: GitService`.
- `GitService = { lock: RepoLock; write<T>(path, fn): Promise<T>; progress(path, op): (line: string) => void; link(path): PushLink }`. `write` runs `fn` under the lock, then calls `onChanged(path)`.

- [ ] **Step 1: Write the failing test.** Build the app like `tests/unit/server/projects/routes.test.ts`. Fixture repo goes in a folder used as registry root: `getRoots: () => [r.base]`, so `work` becomes a project.

```ts
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ORIGINS, buildApp } from '../../../../server/app.ts';
import { createBus } from '../../../../server/bus.ts';
import { openDb } from '../../../../server/db.ts';
import { createGitService } from '../../../../server/git/service.ts';
import { createProjectRegistry } from '../../../../server/projects/registry.ts';
import * as repo from '../../../../server/repo.ts';
import type { Services } from '../../../../server/services.ts';
import { makeRepo } from './fixture.ts';

const TOKEN = 'g'.repeat(64);
const headers = { cookie: `devhub=${TOKEN}`, origin: 'http://127.0.0.1:7777' };
let r: ReturnType<typeof makeRepo>;
let app: FastifyInstance;
const onChanged = vi.fn();

beforeEach(async () => {
  r = makeRepo();
  onChanged.mockClear();
  const db = openDb(':memory:');
  const bus = createBus();
  const projects = createProjectRegistry({ bus, getRoots: () => [r.base], getPrefs: () => repo.listProjectPrefs(db), getLinks: () => repo.listProjectWorkspaces(db) });
  await projects.refresh();
  const services = { projects, settings: () => repo.getSettings(db), openExternal: vi.fn(), onSettings: vi.fn(), git: createGitService({ bus, link: () => null, onChanged }) } as unknown as Services;
  app = await buildApp({ db, bus, token: TOKEN, allowedOrigins: ALLOWED_ORIGINS, version: 't', dataDir: r.base, dbPath: ':memory:', checkAutostart: async () => false, services });
});
afterEach(async () => {
  await app.close();
  r.cleanup();
});

const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, payload });
const get = (url: string) => app.inject({ method: 'GET', url, headers });
const q = (p: string) => encodeURIComponent(p);

describe('git routes', () => {
  it('answers 404 for a path outside the registry', async () => {
    expect((await get(`/api/git/status?path=${q('C:\\Windows')}`)).statusCode).toBe(404);
    expect((await post('/api/git/commit', { path: 'C:\\Windows', message: 'x' })).statusCode).toBe(404);
  });

  it('refuses a request without the cookie', async () => {
    expect((await app.inject({ method: 'GET', url: `/api/git/status?path=${q(r.dir)}` })).statusCode).toBe(401);
  });

  it('stages, commits and notifies', async () => {
    r.write('n.txt', 'n\n');
    expect((await post('/api/git/stage', { path: r.dir, files: ['n.txt'] })).statusCode).toBe(204);
    expect((await post('/api/git/commit', { path: r.dir, message: 'feat: n' })).statusCode).toBe(200);
    expect(r.sh('log', '-1', '--format=%s').trim()).toBe('feat: n');
    expect(onChanged).toHaveBeenCalled();
    expect((await get(`/api/git/status?path=${q(r.dir)}`)).json().ahead).toBe(1);
  });

  it('answers 409 for a stale hunk', async () => {
    r.write('a.txt', 'x\n');
    const res = await post('/api/git/stage-hunk', { path: r.dir, file: 'a.txt', hunk: 0, diffHash: 'f'.repeat(64) });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('stale');
  });

  it('answers 400 for an unsafe file', async () => {
    expect((await post('/api/git/stage', { path: r.dir, files: ['../x'] })).statusCode).toBe(400);
  });

  it('blocks a production push without the project name', async () => {
    r.write('vercel.json', '{}');
    r.sh('add', '-A');
    r.sh('commit', '-qm', 'v');
    const before = r.sh('ls-remote', 'origin', 'main');
    const bad = await post('/api/git/push', { path: r.dir });
    expect(bad.statusCode).toBe(428);
    expect(bad.json().guard.level).toBe('production');
    expect((await post('/api/git/push', { path: r.dir, confirmName: 'WRONG' })).statusCode).toBe(428);
    expect(r.sh('ls-remote', 'origin', 'main')).toBe(before);
    expect((await post('/api/git/push', { path: r.dir, confirmName: 'work' })).statusCode).toBe(200);
    expect(r.sh('ls-remote', 'origin', 'main')).not.toBe(before);
  });

  it('serves diff, log, show, branches and preview', async () => {
    r.write('a.txt', 'z\n');
    expect((await get(`/api/git/diff?path=${q(r.dir)}&file=a.txt&staged=false`)).json().file).toBe('a.txt');
    const [c] = (await get(`/api/git/log?path=${q(r.dir)}&skip=0`)).json();
    expect((await get(`/api/git/show?path=${q(r.dir)}&hash=${c.hash}`)).statusCode).toBe(200);
    expect((await get(`/api/git/branches?path=${q(r.dir)}`)).json().length).toBeGreaterThan(0);
    expect((await get(`/api/git/push-preview?path=${q(r.dir)}`)).json().target).toBe('main');
  });

  it('creates and switches branches', async () => {
    expect((await post('/api/git/branch', { path: r.dir, name: 'dev' })).statusCode).toBe(204);
    expect((await post('/api/git/switch', { path: r.dir, name: 'main' })).statusCode).toBe(204);
  });
});
```

Match `buildApp`'s options to its real type in `server/app.ts` and copy the rest from `routes.test.ts`.

- [ ] **Step 2: Run it.** Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `server/git/service.ts`

```ts
import type { Bus } from '../bus.ts';
import { createRepoLock, type RepoLock } from './lock.ts';

export type PushLink = { productionBranch: string | null; vercelProjectId: string | null } | null;
export type GitService = {
  lock: RepoLock;
  write<T>(path: string, fn: () => Promise<T>): Promise<T>;
  progress(path: string, op: 'push' | 'pull' | 'fetch'): (line: string) => void;
  link(path: string): PushLink;
};

export function createGitService(d: { bus: Bus; link(path: string): PushLink; onChanged(path: string): void }): GitService {
  const lock = createRepoLock();
  return {
    lock,
    link: d.link,
    write: (path, fn) => lock.run(path, async () => {
      try {
        return await fn();
      } finally {
        d.onChanged(path);
      }
    }),
    progress: (path, op) => (line) => d.bus.emit({ type: 'git:progress', data: { path, op, line } }),
  };
}
```

`server/git/routes.ts`

```ts
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Project } from '../../shared/types.ts';
import type { Services } from '../services.ts';
import { confirmed } from './guard.ts';
import * as ops from './ops.ts';
import { GitError, type GitErrorKind } from './run.ts';

const strict = { not: {} } as const;
const pathSchema = { type: 'string', minLength: 1, maxLength: 260 } as const;
const fileSchema = { type: 'string', minLength: 1, maxLength: 1024 } as const;
const body = (required: string[], properties: Record<string, object>) => ({ type: 'object', required: ['path', ...required], additionalProperties: strict, properties: { path: pathSchema, ...properties } }) as const;

const STATUS: Record<GitErrorKind, number> = { not_found: 503, timeout: 504, locked: 409, rejected: 409, auth: 401, diverged: 409, dirty: 409, stale: 409, failed: 400 };

export function registerGitRoutes(app: FastifyInstance, s: Services): void {
  const g = s.git!;
  const repoOf = (path: string | undefined): Project | null => {
    const p = path ? s.projects.get(path) : undefined;
    return p && p.hasGit && !p.missing ? p : null;
  };
  /** Runs a handler with the resolved project and turns GitError into a status. */
  const guarded = async <T>(reply: FastifyReply, path: string | undefined, fn: (p: Project) => Promise<T>) => {
    const p = repoOf(path);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    try {
      const out = await fn(p);
      return out === undefined ? reply.code(204).send() : out;
    } catch (e) {
      if (e instanceof GitError) return reply.code(STATUS[e.kind]).send({ error: e.kind, message: e.message, output: e.output });
      throw e;
    }
  };

  app.get<{ Querystring: { path: string } }>('/api/git/status', (req, reply) => guarded(reply, req.query.path, (p) => ops.readStatus(p.path)));
  app.get<{ Querystring: { path: string; file: string; staged?: string } }>('/api/git/diff', (req, reply) => guarded(reply, req.query.path, (p) => ops.readDiff(p.path, req.query.file ?? '', req.query.staged === 'true')));
  app.get<{ Querystring: { path: string; skip?: string } }>('/api/git/log', (req, reply) => guarded(reply, req.query.path, (p) => ops.readLog(p.path, Math.max(0, Number(req.query.skip) || 0))));
  app.get<{ Querystring: { path: string; hash: string } }>('/api/git/show', (req, reply) => guarded(reply, req.query.path, (p) => ops.readShow(p.path, req.query.hash ?? '')));
  app.get<{ Querystring: { path: string } }>('/api/git/branches', (req, reply) => guarded(reply, req.query.path, (p) => ops.readBranches(p.path)));
  app.get<{ Querystring: { path: string } }>('/api/git/push-preview', (req, reply) => guarded(reply, req.query.path, (p) => ops.pushPreview(p.path, { projectName: p.name, link: g.link(p.path) })));

  const filesBody = body(['files'], { files: { type: 'array', minItems: 1, maxItems: 500, items: fileSchema } });
  const hunkBody = body(['file', 'hunk', 'diffHash'], { file: fileSchema, hunk: { type: 'integer', minimum: 0 }, diffHash: { type: 'string', pattern: '^[0-9a-f]{64}$' } });
  type Files = { path: string; files: string[] };
  type Hunk = { path: string; file: string; hunk: number; diffHash: string };

  app.post<{ Body: Files }>('/api/git/stage', { schema: { body: filesBody } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.stage(p.path, req.body.files))));
  app.post<{ Body: Files }>('/api/git/unstage', { schema: { body: filesBody } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.unstage(p.path, req.body.files))));
  app.post<{ Body: Hunk }>('/api/git/stage-hunk', { schema: { body: hunkBody } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.stageHunk(p.path, req.body.file, req.body.hunk, req.body.diffHash))));
  app.post<{ Body: Hunk }>('/api/git/unstage-hunk', { schema: { body: hunkBody } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.unstageHunk(p.path, req.body.file, req.body.hunk, req.body.diffHash))));

  app.post<{ Body: { path: string; message: string } }>('/api/git/commit', { schema: { body: body(['message'], { message: { type: 'string', minLength: 1, maxLength: 20000 } }) } }, (req, reply) =>
    guarded(reply, req.body.path, (p) => g.write(p.path, async () => ({ output: await ops.commit(p.path, req.body.message) }))));

  app.post<{ Body: { path: string; confirmName?: string } }>('/api/git/push', { schema: { body: body([], { confirmName: { type: 'string', maxLength: 260 } }) } }, (req, reply) =>
    guarded(reply, req.body.path, (p) => g.write(p.path, async () => {
      // Classified again here, under the lock: the dialog is a convenience, this is the lock.
      const preview = await ops.pushPreview(p.path, { projectName: p.name, link: g.link(p.path) });
      if (!confirmed(preview.guard, req.body.confirmName)) {
        reply.code(428);
        return { error: 'confirm_required', message: 'Digite o nome do projeto para publicar em produção.', guard: preview.guard };
      }
      return { output: await ops.push(p.path, preview, g.progress(p.path, 'push')) };
    })));

  app.post<{ Body: { path: string } }>('/api/git/pull', { schema: { body: body([], {}) } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, async () => ({ output: await ops.pull(p.path, g.progress(p.path, 'pull')) }))));
  app.post<{ Body: { path: string } }>('/api/git/fetch', { schema: { body: body([], {}) } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, async () => ({ output: await ops.fetchAll(p.path, g.progress(p.path, 'fetch')) }))));

  const name = { type: 'string', minLength: 1, maxLength: 200 } as const;
  app.post<{ Body: { path: string; name: string; from?: string } }>('/api/git/branch', { schema: { body: body(['name'], { name, from: name }) } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.createBranch(p.path, req.body.name, req.body.from))));
  app.post<{ Body: { path: string; name: string } }>('/api/git/switch', { schema: { body: body(['name'], { name }) } }, (req, reply) => guarded(reply, req.body.path, (p) => g.write(p.path, () => ops.switchBranch(p.path, req.body.name))));
}
```

`guarded` must send the object it gets even after `reply.code(428)`; returning a value from an async Fastify handler keeps the code set on `reply`.

In `server/services.ts`: `import type { GitService } from './git/service.ts';` and `git?: GitService;`. In `server/routes.ts`: `if (services.git) registerGitRoutes(app, services);`.

In `server/index.ts`, hoist the reader so a write can refresh ahead/behind:

```ts
const gitReader = createGitReader();
// registry: git: gitReader
const gitSvc = createGitService({
  bus,
  link: (p) => repo.getDeployLink(store, p),
  onChanged: (p) => {
    gitReader.invalidate(p);
    reg.refresh().catch((err) => console.error('DEVHUB: falha ao reler os projetos', err));
  },
});
// services: git: gitSvc
```

Create `gitSvc` after `const reg = registry;`.

- [ ] **Step 4: Run it, then `npm test` and `npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(server): git routes with the production push lock`
