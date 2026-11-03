# E3 · Part 1 — Server: file operations

Read `00-index.md` first. It holds the global constraints.

Server tests run in Node (no environment comment). Filesystem tests use `mkdtempSync(join(tmpdir(), 'dh-…'))` and clean up in `afterAll`, as the E2 tests do.

---

### Task 1: Dependencies, shared types and spec adjustments

**Files:**
- Modify: `package.json`, `package-lock.json`
- Modify: `shared/types.ts`
- Create: `shared/fuzzy.ts`
- Modify: `web/src/actions/fuzzy.ts`
- Modify: `docs/superpowers/specs/2026-11-03-e3-arquivos-busca-design.md` (new section 12)
- Test: `tests/unit/shared/types-e3.test.ts`

**Interfaces:**
- Produces (in `shared/types.ts`):
  - `FileRootKind = 'project' | 'root' | 'extra'`
  - `FileRoot = { path: string; name: string; kind: FileRootKind; missing: boolean; indexed: boolean }`
  - `GitMark = 'M' | 'U' | 'A' | 'D'`
  - `FileEntry = { name: string; path: string; dir: boolean; size: number; mtime: number; hidden: boolean; ignored: boolean; git: GitMark | null; dirty: boolean }`
  - `Eol = 'lf' | 'crlf'`
  - `FileStat = { mtime: number; size: number }`
  - `FileText = { path: string; content: string; mtime: number; size: number; bom: boolean; eol: Eol; readOnly: boolean; reason: string | null }`
  - `BatchResult = { done: { from: string; to: string | null }[]; failed: { path: string; error: string }[] }`
  - `NameHit = { path: string; root: string; rel: string; name: string; score: number }`, `NamesResult = { hits: NameHit[]; partial: boolean }`
  - `SearchQuery = { query: string; regex: boolean; caseSensitive: boolean; wholeWord: boolean; scope?: string; include?: string[]; exclude?: string[] }`
  - `SearchMatch = { type: 'match'; path: string; line: number; col: number; text: string; ranges: [number, number][] }`
  - `SearchLine = SearchMatch | { type: 'done'; matches: number; files: number; ms: number; truncated: boolean } | { type: 'error'; message: string }`
  - `IndexState = { root: string; state: 'building' | 'ready' | 'error'; count: number; error: string | null }`
  - `FilesInfo = { roots: FileRoot[]; index: IndexState[]; rgError: string | null }`
  - `FileDraft = { path: string; content: string; baseMtime: number; baseSize: number; updatedAt: number }`, `DraftMeta = Omit<FileDraft, 'content'>`
  - `RecentFile = { path: string; openedAt: number }`
  - `FilesChanged = { root: string; paths: string[]; full?: true }`
  - `WsEvent` gains `files:changed`, `files:index`, `file:saved`, `file:created`
  - `WsClientMessage = { type: 'files:watching'; dirs: string[]; files: string[] }`
  - `Settings` gains `fileRoots: string[]`, `showHidden: boolean`, `editorFontSize: number`, `editorWrap: boolean`, `editorTabSize: 2 | 4 | 8`
- Produces: `fuzzyScore(query, text): number | null` exported from `shared/fuzzy.ts`. `web/src/actions/fuzzy.ts` re-exports it.

- [ ] **Step 1: Install the pinned dependencies**

```bash
npm install --save-exact @vscode/ripgrep@1.18.0 @codemirror/state@6.7.6 @codemirror/view@6.43.15 @codemirror/commands@6.11.1 @codemirror/language@6.13.1 @codemirror/search@6.7.2 @codemirror/merge@6.12.3 @codemirror/autocomplete@6.20.4 @codemirror/lang-javascript@6.2.5 @codemirror/lang-json@6.0.2 @codemirror/lang-css@6.3.1 @codemirror/lang-html@6.4.12 @codemirror/lang-markdown@6.5.2 @codemirror/lang-python@6.2.1 @codemirror/lang-sql@6.10.0 @codemirror/lang-yaml@6.1.3 @codemirror/legacy-modes@6.5.5 @lezer/highlight@1.2.5 marked@18.1.3 dompurify@3.4.17
```

Then check that the ripgrep binary was downloaded and that the ESM named import works:

```bash
node -e "import('@vscode/ripgrep').then((m) => { const fs = require('fs'); console.log(m.rgPath, fs.existsSync(m.rgPath)); })"
```

Expected: a path ending in `rg.exe` followed by `true`. If the postinstall could not download the binary (offline), run `npm rebuild @vscode/ripgrep` once online. Do not continue without the binary.

- [ ] **Step 2: Write the failing test**

Create `tests/unit/shared/types-e3.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { fuzzyScore } from '../../../shared/fuzzy.ts';
import { DEFAULT_SETTINGS } from '../../../shared/types.ts';
import { fuzzyScore as webFuzzy } from '../../../web/src/actions/fuzzy.ts';

describe('E3 shared', () => {
  it('has the new settings defaults', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ fileRoots: [], showHidden: false, editorFontSize: 14, editorWrap: false, editorTabSize: 2 });
  });

  it('serves fuzzyScore from shared and keeps the web import working', () => {
    expect(fuzzyScore('cfg', 'Configurações')).not.toBeNull();
    expect(webFuzzy).toBe(fuzzyScore);
  });
});
```

- [ ] **Step 3: Run it to make sure it fails**

Run: `npx vitest run tests/unit/shared/types-e3.test.ts`
Expected: FAIL, because `shared/fuzzy.ts` does not exist.

- [ ] **Step 4: Move `fuzzyScore` to `shared/`**

Create `shared/fuzzy.ts` with the exact current content of `web/src/actions/fuzzy.ts` (the `norm` helper and `fuzzyScore`). Replace `web/src/actions/fuzzy.ts` with:

```ts
export { fuzzyScore } from '../../../shared/fuzzy.ts';
```

- [ ] **Step 5: Add the E3 types**

In `shared/types.ts`, add after the `ProjectsState` type:

```ts
export type FileRootKind = 'project' | 'root' | 'extra';
/** A folder the explorer and search may reach. `indexed` is false when another root already covers it. */
export type FileRoot = { path: string; name: string; kind: FileRootKind; missing: boolean; indexed: boolean };
export type GitMark = 'M' | 'U' | 'A' | 'D';
export type FileEntry = {
  name: string;
  path: string;
  dir: boolean;
  size: number;
  mtime: number;
  hidden: boolean;
  /** Ignored by git (or node_modules / .git). Shown dimmed. */
  ignored: boolean;
  git: GitMark | null;
  /** Folder with a changed file somewhere inside. */
  dirty: boolean;
};
export type Eol = 'lf' | 'crlf';
export type FileStat = { mtime: number; size: number };
/** `content` always uses \n. The server converts back to `eol` on save. */
export type FileText = { path: string; content: string; mtime: number; size: number; bom: boolean; eol: Eol; readOnly: boolean; reason: string | null };
export type BatchResult = { done: { from: string; to: string | null }[]; failed: { path: string; error: string }[] };
export type NameHit = { path: string; root: string; rel: string; name: string; score: number };
export type NamesResult = { hits: NameHit[]; partial: boolean };
export type SearchQuery = { query: string; regex: boolean; caseSensitive: boolean; wholeWord: boolean; scope?: string; include?: string[]; exclude?: string[] };
/** `line` and `col` are 1-based. `ranges` are [start, end) offsets in `text`, in UTF-16 units. */
export type SearchMatch = { type: 'match'; path: string; line: number; col: number; text: string; ranges: [number, number][] };
export type SearchLine =
  | SearchMatch
  | { type: 'done'; matches: number; files: number; ms: number; truncated: boolean }
  | { type: 'error'; message: string };
export type IndexState = { root: string; state: 'building' | 'ready' | 'error'; count: number; error: string | null };
export type FilesInfo = { roots: FileRoot[]; index: IndexState[]; rgError: string | null };
export type FileDraft = { path: string; content: string; baseMtime: number; baseSize: number; updatedAt: number };
export type DraftMeta = Omit<FileDraft, 'content'>;
export type RecentFile = { path: string; openedAt: number };
export type FilesChanged = { root: string; paths: string[]; full?: true };
/** Messages the browser sends on the events socket. */
export type WsClientMessage = { type: 'files:watching'; dirs: string[]; files: string[] };
```

Extend `WsEvent`:

```ts
export type WsEvent =
  | { type: 'telemetry'; data: Telemetry }
  | { type: 'notification'; data: Notification }
  | { type: 'projects'; data: ProjectsState }
  | { type: 'pty:list'; data: PtySessionInfo[] }
  | { type: 'procs'; data: ProcsSnapshot }
  | { type: 'keepawake'; data: KeepAwakeState }
  | { type: 'files:changed'; data: FilesChanged }
  | { type: 'files:index'; data: IndexState }
  | { type: 'file:saved'; data: { path: string; projectPath: string | null } }
  | { type: 'file:created'; data: { path: string; kind: 'file' | 'dir'; projectPath: string | null } };
```

Extend `Settings` and `DEFAULT_SETTINGS`:

```ts
export type Settings = {
  quality: Quality;
  sound: boolean;
  volume: number;
  reduceMotion: 'system' | 'on' | 'off';
  fastBoot: boolean;
  probedQuality: 'full' | 'eco' | null;
  projectRoots: string[];
  defaultShell: ShellId | null;
  keepAwake: KeepAwakeMode;
  fileRoots: string[];
  showHidden: boolean;
  editorFontSize: number;
  editorWrap: boolean;
  editorTabSize: 2 | 4 | 8;
};

export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto',
  sound: true,
  volume: 0.3,
  reduceMotion: 'system',
  fastBoot: false,
  probedQuality: null,
  projectRoots: [],
  defaultShell: null,
  keepAwake: 'auto',
  fileRoots: [],
  showHidden: false,
  editorFontSize: 14,
  editorWrap: false,
  editorTabSize: 2,
};
```

- [ ] **Step 6: Add section 12 to the spec**

Append to `docs/superpowers/specs/2026-11-03-e3-arquivos-busca-design.md`:

```markdown
## 12. Ajustes feitos ao escrever o plano (2026-11-03)

Estes ajustes valem sobre as seções anteriores quando houver conflito.

1. **Lixeira (3.1, 8.4, 9):** em vez de uma consulta no `ps-host`, cada pedido de Lixeira roda um PowerShell próprio com `-EncodedCommand` e chama `SHFileOperation` com `FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT`. Os caminhos já validados chegam pela variável de ambiente `DEVHUB_TRASH`, um por linha. Motivos: as consultas do `ps-host` são fixas e sem parâmetros, e a API do `Microsoft.VisualBasic` pode abrir diálogos de erro num processo oculto. O `ps-host` da E2 fica intocado. Cada lote leva cerca de 1,5 s (spike de 2026-11-03). Se o PowerShell não roda, a rota responde 503.
2. **Atualização do índice (4.2, 4.3):** depois de um lote, o índice da raiz é refeito com `rg --files` 1 s depois (2 s depois de um lote `full`). Isso mantém o `.gitignore` sempre certo. A reconstrução é pulada quando todo caminho do lote já está no índice e ainda existe (edições) ou quando todos estão dentro de `node_modules` ou `.git`.
3. **Filtro de `files:changed` (3.5, 4.3):** o servidor filtra todo evento pelo que cada conexão tem aberto, não só os caminhos ignorados. Um evento `full` vai sempre. O limite da mensagem `files:watching` cai para 300 caminhos no total, para caber no frame de 64 KB do WebSocket. A lista só serve para comparar com os caminhos dos eventos e nunca toca o disco, então é comparada como texto normalizado (`pathKey`), sem passar pelo guard.
4. **Linhas da busca (6.2):** o `rg` roda sem `--max-columns`. O servidor corta a linha em 300 caracteres e converte os offsets de bytes (UTF-8) do `rg` para posições de texto.
5. **Tabelas (3.3):** `recent_files` e `file_drafts` ganham a coluna `key` (caminho normalizado, chave primária). `path` guarda o caminho com as maiúsculas originais.
6. **Arquivos grandes (5.2):** acima de 5 MB, `read` devolve só o primeiro 1 MB (cortado na última quebra de linha), com `readOnly` e o motivo na faixa.
7. **Modo degradado (9):** continua a regra da E1. Sem banco, só `/api/health` responde, então Arquivos e Busca ficam indisponíveis.
8. **Buscas simultâneas (8.4):** no máximo 2 no servidor inteiro. A terceira cancela a mais antiga.
9. **Resultado de operações múltiplas (3.4):** `{ done: [{ from, to }], failed: [{ path, error }] }`. `to` é o novo caminho em mover e copiar e `null` na Lixeira.
10. **Status git na árvore (3.1):** `git status --porcelain=v1 -z --ignored` com cache de 3 s por repositório. As entradas `!!` marcam os itens ignorados.
11. **Dependências (3.2):** entram também `@codemirror/autocomplete` (fechar parênteses) e `@lezer/highlight` (cores do tema).
12. **Rascunhos (3.4):** `GET /api/files/drafts` lista sem o conteúdo. `GET /api/files/drafts?path=` devolve um rascunho com o conteúdo.
13. **Explorer (5.5):** "abrir no Explorer" com um arquivo usa `explorer.exe /select,"<caminho>"` com `windowsVerbatimArguments`.
14. **PDF cru (8.3):** o PDF sai sem `Content-Security-Policy: sandbox`, porque o Chrome não abre o visualizador de PDF num documento sandboxed. Ele mantém o tipo fixo, `nosniff` e `inline`. As imagens (inclusive SVG) continuam com `sandbox`.
15. **Raiz que some (4.3, 9):** `missing` em `/api/files/roots` reflete a existência da pasta no último `sync` (quando projetos ou Configurações mudam). Enquanto isso, o watcher caído tenta voltar a cada 30 s e, ao voltar, manda um lote `full`.
```

- [ ] **Step 7: Run the test and the typecheck**

Run: `npx vitest run tests/unit/shared/types-e3.test.ts` (expected: PASS). Then run `npm run typecheck`. Expected: errors only where a `Settings` object literal is built without the new keys. Fix each by spreading `DEFAULT_SETTINGS`. Do not add the keys by hand.

Run: `npm test`
Expected: PASS (the existing fuzzy tests still import from `web/src/actions/fuzzy.ts`).

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json shared/types.ts shared/fuzzy.ts web/src/actions/fuzzy.ts tests/unit/shared/types-e3.test.ts docs/superpowers/specs/2026-11-03-e3-arquivos-busca-design.md
git commit -m "feat(shared): E3 types, settings keys, shared fuzzy and dependencies"
```

---

### Task 2: Guard and text codec

**Files:**
- Create: `server/files/guard.ts`
- Create: `server/files/text.ts`
- Test: `tests/unit/server/files/guard.test.ts`, `tests/unit/server/files/text.test.ts`

**Interfaces:**
- Consumes: `isInside`, `pathKey`, `realDir` from `server/paths.ts`.
- Produces:
  - `MAX_PATH = 260`
  - `type GuardError = 'outside' | 'bad_name' | 'too_long' | 'not_found'`
  - `type Guarded = { ok: true; path: string; root: string } | { ok: false; error: GuardError }`
  - `validName(name: string): boolean`
  - `guardExisting(p: string, roots: string[]): Promise<Guarded>` (the path must exist)
  - `guardTarget(p: string, roots: string[]): Promise<Guarded>` (the path may not exist yet)
  - `isProtected(path: string, root: string): boolean` (true for the root itself and anything inside `.git`)
  - `guardReply(error: GuardError): { status: number; body: { error: string; message: string } }`
  - `isBinary(buf: Buffer): boolean`
  - `decodeText(buf: Buffer): { content: string; bom: boolean; eol: Eol; valid: boolean }`
  - `encodeText(content: string, eol: Eol, bom: boolean): Buffer`

- [ ] **Step 1: Write the failing guard test**

Create `tests/unit/server/files/guard.test.ts`:

```ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { guardExisting, guardReply, guardTarget, isProtected, validName } from '../../../../server/files/guard.ts';

const base = mkdtempSync(join(tmpdir(), 'dh-guard-'));
const root = join(base, 'root');
const outside = join(base, 'outside');
mkdirSync(join(root, 'src'), { recursive: true });
mkdirSync(join(root, '.git'), { recursive: true });
mkdirSync(outside);
writeFileSync(join(root, 'src', 'a.ts'), 'x');
writeFileSync(join(outside, 'secret.txt'), 's');
// A junction inside the root that points outside it.
if (process.platform === 'win32') execFileSync('cmd', ['/c', 'mklink', '/J', join(root, 'escape'), outside]);
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('validName', () => {
  it('accepts normal names and refuses reserved or broken ones', () => {
    for (const ok of ['a.ts', '.env', 'README.md', 'my file (1).txt', 'ção.md']) expect(validName(ok)).toBe(true);
    for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'CON', 'nul.txt', 'com1', 'a:b', 'a?', 'a*', 'a"b', 'a<b', 'trail.', 'trail ', 'x\u0001']) expect(validName(bad)).toBe(false);
  });
});

describe('guardExisting', () => {
  it('accepts paths inside a root and returns the real path and the root', async () => {
    const r = await guardExisting(join(root, 'src', 'a.ts'), [root]);
    expect(r).toMatchObject({ ok: true, root });
    expect(r.ok && r.path.toLowerCase()).toBe(join(root, 'src', 'a.ts').toLowerCase());
  });

  it('refuses paths outside, missing paths, .. tricks and long paths', async () => {
    expect(await guardExisting(join(outside, 'secret.txt'), [root])).toEqual({ ok: false, error: 'outside' });
    expect(await guardExisting(join(root, 'nope.txt'), [root])).toEqual({ ok: false, error: 'not_found' });
    expect(await guardExisting(`${root}\\src\\..\\..\\outside\\secret.txt`, [root])).toEqual({ ok: false, error: 'bad_name' });
    expect(await guardExisting(`${root}\\${'a'.repeat(300)}`, [root])).toEqual({ ok: false, error: 'too_long' });
  });

  it.runIf(process.platform === 'win32')('refuses junctions that escape the root', async () => {
    expect(await guardExisting(join(root, 'escape', 'secret.txt'), [root])).toEqual({ ok: false, error: 'outside' });
  });
});

describe('guardTarget', () => {
  it('accepts a new path under an existing folder, including new subfolders', async () => {
    const r = await guardTarget(join(root, 'src', 'lib', 'new.ts'), [root]);
    expect(r.ok && r.path.toLowerCase()).toBe(join(root, 'src', 'lib', 'new.ts').toLowerCase());
  });

  it('refuses bad segments and escapes', async () => {
    expect(await guardTarget(join(root, 'src', 'CON'), [root])).toEqual({ ok: false, error: 'bad_name' });
    expect(await guardTarget(join(outside, 'x.txt'), [root])).toEqual({ ok: false, error: 'outside' });
  });

  it.runIf(process.platform === 'win32')('refuses a new file under a junction that escapes', async () => {
    expect(await guardTarget(join(root, 'escape', 'x.txt'), [root])).toEqual({ ok: false, error: 'outside' });
  });
});

describe('isProtected and guardReply', () => {
  it('protects the root itself and .git', () => {
    expect(isProtected(root, root)).toBe(true);
    expect(isProtected(join(root, '.git'), root)).toBe(true);
    expect(isProtected(join(root, '.git', 'config'), root)).toBe(true);
    expect(isProtected(join(root, 'src', '.git', 'x'), root)).toBe(true);
    expect(isProtected(join(root, 'src', 'a.ts'), root)).toBe(false);
    expect(isProtected(join(root, '.github', 'ci.yml'), root)).toBe(false);
  });

  it('maps errors to HTTP replies', () => {
    expect(guardReply('outside').status).toBe(403);
    expect(guardReply('not_found').status).toBe(404);
    expect(guardReply('bad_name').status).toBe(400);
    expect(guardReply('too_long').body.message).toMatch(/260/);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/files/guard.test.ts`
Expected: FAIL, because `server/files/guard.ts` does not exist.

- [ ] **Step 3: Implement `server/files/guard.ts`**

```ts
import { realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { isInside, pathKey, realDir } from '../paths.ts';

export const MAX_PATH = 260;
export type GuardError = 'outside' | 'bad_name' | 'too_long' | 'not_found';
export type Guarded = { ok: true; path: string; root: string } | { ok: false; error: GuardError };

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[<>:"|?*\\/\u0000-\u001f]/;

/** A single file or folder name that Windows accepts and that cannot climb out of its folder. */
export function validName(name: string): boolean {
  if (!name || name === '.' || name === '..' || name.length > 255) return false;
  if (BAD_CHARS.test(name) || RESERVED.test(name)) return false;
  return !name.endsWith('.') && !name.endsWith(' ');
}

/** Segments after the drive (or UNC share). `..` and `.` are reported as invalid instead of being collapsed. */
function segments(p: string): string[] | null {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  const tail = /^[a-zA-Z]:$/.test(parts[0] ?? '') ? parts.slice(1) : parts;
  return tail.every((s) => s !== '.' && s !== '..') ? tail : null;
}

async function realRoots(roots: string[]): Promise<{ given: string; real: string }[]> {
  const out: { given: string; real: string }[] = [];
  for (const r of roots) {
    const real = await realDir(r);
    if (real) out.push({ given: r, real });
  }
  return out;
}

function owner(real: string, roots: { given: string; real: string }[]): string | null {
  // The longest matching root wins, so a project inside Desktop\Codigos reports the project.
  let best: { given: string; real: string } | null = null;
  for (const r of roots) if (isInside(real, r.real) && (!best || r.real.length > best.real.length)) best = r;
  return best?.given ?? null;
}

function precheck(p: string): GuardError | null {
  if (p.length > MAX_PATH) return 'too_long';
  return segments(p) ? null : 'bad_name';
}

export async function guardExisting(p: string, roots: string[]): Promise<Guarded> {
  const bad = precheck(p);
  if (bad) return { ok: false, error: bad };
  let real: string;
  try {
    real = await realpath(resolve(p));
  } catch {
    return { ok: false, error: 'not_found' };
  }
  const root = owner(real, await realRoots(roots));
  return root ? { ok: true, path: real, root } : { ok: false, error: 'outside' };
}

export async function guardTarget(p: string, roots: string[]): Promise<Guarded> {
  const bad = precheck(p);
  if (bad) return { ok: false, error: bad };
  const abs = resolve(p);
  const rest: string[] = [];
  let cur = abs;
  // Walk up to the nearest folder that exists, then resolve it with realpath so junctions cannot escape.
  for (;;) {
    try {
      const real = await realpath(cur);
      const full = rest.length ? join(real, ...rest.reverse()) : real;
      if (!rest.every(validName)) return { ok: false, error: 'bad_name' };
      const root = owner(full, await realRoots(roots));
      return root ? { ok: true, path: full, root } : { ok: false, error: 'outside' };
    } catch {
      const up = dirname(cur);
      if (up === cur) return { ok: false, error: 'outside' };
      rest.push(cur.slice(up.length).replace(/^[\\/]+/, ''));
      cur = up;
    }
  }
}

/** The root itself and anything inside a `.git` folder cannot be written, moved, renamed or trashed. */
export function isProtected(path: string, root: string): boolean {
  if (pathKey(path) === pathKey(root)) return true;
  return pathKey(path).split(sep).includes('.git');
}

const MESSAGES: Record<GuardError, string> = {
  outside: 'Caminho fora das pastas permitidas',
  bad_name: 'Nome de arquivo inválido',
  too_long: `Caminho com mais de ${MAX_PATH} caracteres`,
  not_found: 'Arquivo ou pasta não encontrado',
};
const STATUS: Record<GuardError, number> = { outside: 403, bad_name: 400, too_long: 400, not_found: 404 };

export function guardReply(error: GuardError): { status: number; body: { error: string; message: string } } {
  return { status: STATUS[error], body: { error, message: MESSAGES[error] } };
}
```

`pathKey` lowercases on Windows, so the `.git` check also catches `.GIT`.

- [ ] **Step 4: Run the guard test**

Run: `npx vitest run tests/unit/server/files/guard.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing text test**

Create `tests/unit/server/files/text.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { decodeText, encodeText, isBinary } from '../../../../server/files/text.ts';

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

describe('text codec', () => {
  it('detects binary by a NUL byte in the first 8 KB', () => {
    expect(isBinary(Buffer.from('hello'))).toBe(false);
    expect(isBinary(Buffer.from([0x50, 0x4b, 0x03, 0x00]))).toBe(true);
    expect(isBinary(Buffer.concat([Buffer.alloc(9000, 0x61), Buffer.from([0])]))).toBe(false);
  });

  it('decodes LF, CRLF and BOM, and normalizes content to \\n', () => {
    expect(decodeText(Buffer.from('a\nb\n'))).toEqual({ content: 'a\nb\n', bom: false, eol: 'lf', valid: true });
    expect(decodeText(Buffer.from('a\r\nb\r\n'))).toEqual({ content: 'a\nb\n', bom: false, eol: 'crlf', valid: true });
    expect(decodeText(Buffer.concat([BOM, Buffer.from('olá\r\n')]))).toEqual({ content: 'olá\n', bom: true, eol: 'crlf', valid: true });
  });

  it('picks the majority line ending in mixed files and LF on a tie or none', () => {
    expect(decodeText(Buffer.from('a\r\nb\r\nc\n')).eol).toBe('crlf');
    expect(decodeText(Buffer.from('a\r\nb\n')).eol).toBe('lf');
    expect(decodeText(Buffer.from('single line')).eol).toBe('lf');
  });

  it('flags invalid UTF-8', () => {
    const r = decodeText(Buffer.from([0x61, 0xe9, 0x62])); // latin-1 "aéb"
    expect(r.valid).toBe(false);
    expect(r.content).toContain('a');
  });

  it('encodes back with the original EOL and BOM', () => {
    expect(encodeText('a\nb\n', 'crlf', false).toString()).toBe('a\r\nb\r\n');
    expect(encodeText('a\r\nb', 'lf', false).toString()).toBe('a\nb');
    expect(encodeText('x', 'lf', true).subarray(0, 3)).toEqual(BOM);
  });
});
```

- [ ] **Step 6: Run it to make sure it fails, then implement `server/files/text.ts`**

Run: `npx vitest run tests/unit/server/files/text.test.ts` (expected: FAIL). Then create:

```ts
import type { Eol } from '../../shared/types.ts';

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

export const isBinary = (buf: Buffer): boolean => buf.subarray(0, 8192).includes(0);

export function decodeText(buf: Buffer): { content: string; bom: boolean; eol: Eol; valid: boolean } {
  const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const body = bom ? buf.subarray(3) : buf;
  let raw: string;
  let valid = true;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    valid = false;
    raw = new TextDecoder('utf-8').decode(body);
  }
  const crlf = raw.match(/\r\n/g)?.length ?? 0;
  const lf = (raw.match(/\n/g)?.length ?? 0) - crlf;
  return { content: raw.replace(/\r\n/g, '\n'), bom, eol: crlf > lf ? 'crlf' : 'lf', valid };
}

export function encodeText(content: string, eol: Eol, bom: boolean): Buffer {
  let text = content.replace(/\r\n/g, '\n');
  if (eol === 'crlf') text = text.replace(/\n/g, '\r\n');
  const body = Buffer.from(text, 'utf8');
  return bom ? Buffer.concat([BOM, body]) : body;
}
```

Run: `npx vitest run tests/unit/server/files/text.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add server/files/guard.ts server/files/text.ts tests/unit/server/files/guard.test.ts tests/unit/server/files/text.test.ts
git commit -m "feat(files): path guard and text codec"
```

---

### Task 3: Migration 3, repo and settings

**Files:**
- Modify: `server/db.ts` (append migration 3)
- Modify: `server/repo.ts`
- Modify: `server/routes.ts` (settings schema)
- Test: `tests/unit/server/repo-e3.test.ts`

**Interfaces:**
- Consumes: `pathKey` from `server/paths.ts`; `FileDraft`, `DraftMeta`, `RecentFile` (Task 1).
- Produces (in `server/repo.ts`):
  - `touchRecent(db, path: string, now?: number): void` (keeps the 50 newest)
  - `listRecent(db, limit?: number): RecentFile[]` (newest first, default 50)
  - `forgetRecent(db, path: string): void`
  - `putDraft(db, d: Omit<FileDraft, 'updatedAt'>, now?: number): 'ok' | 'too_many'` (20 drafts at most; updating an existing draft is always allowed)
  - `getDraft(db, path: string): FileDraft | null`
  - `listDrafts(db): DraftMeta[]`
  - `deleteDraft(db, path: string): void`
  - `moveDraft(db, from: string, to: string): void`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/repo-e3.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { openDb } from '../../../server/db.ts';
import * as repo from '../../../server/repo.ts';

describe('recent files', () => {
  it('upserts by case-insensitive key, keeps the original casing and the 50 newest', () => {
    const db = openDb(':memory:');
    repo.touchRecent(db, 'C:\\Code\\A.ts', 1);
    repo.touchRecent(db, 'c:\\code\\a.ts', 5);
    expect(repo.listRecent(db)).toEqual([{ path: 'c:\\code\\a.ts', openedAt: 5 }]);
    for (let i = 0; i < 60; i++) repo.touchRecent(db, `C:\\Code\\f${i}.ts`, 100 + i);
    const list = repo.listRecent(db);
    expect(list).toHaveLength(50);
    expect(list[0].path).toBe('C:\\Code\\f59.ts');
    repo.forgetRecent(db, 'C:\\CODE\\F59.TS');
    expect(repo.listRecent(db, 1)[0].path).toBe('C:\\Code\\f58.ts');
  });
});

describe('drafts', () => {
  it('stores, lists without content, moves and deletes', () => {
    const db = openDb(':memory:');
    expect(repo.putDraft(db, { path: 'C:\\Code\\a.ts', content: 'x', baseMtime: 10, baseSize: 1 }, 7)).toBe('ok');
    expect(repo.getDraft(db, 'c:\\code\\A.TS')).toEqual({ path: 'C:\\Code\\a.ts', content: 'x', baseMtime: 10, baseSize: 1, updatedAt: 7 });
    expect(repo.listDrafts(db)).toEqual([{ path: 'C:\\Code\\a.ts', baseMtime: 10, baseSize: 1, updatedAt: 7 }]);
    repo.moveDraft(db, 'C:\\Code\\a.ts', 'C:\\Code\\b.ts');
    expect(repo.getDraft(db, 'C:\\Code\\a.ts')).toBeNull();
    expect(repo.getDraft(db, 'C:\\Code\\b.ts')?.content).toBe('x');
    repo.deleteDraft(db, 'C:\\Code\\b.ts');
    expect(repo.listDrafts(db)).toEqual([]);
  });

  it('caps new drafts at 20 but always allows updating an existing one', () => {
    const db = openDb(':memory:');
    for (let i = 0; i < 20; i++) expect(repo.putDraft(db, { path: `C:\\d${i}`, content: '', baseMtime: 0, baseSize: 0 })).toBe('ok');
    expect(repo.putDraft(db, { path: 'C:\\d20', content: '', baseMtime: 0, baseSize: 0 })).toBe('too_many');
    expect(repo.putDraft(db, { path: 'C:\\d3', content: 'new', baseMtime: 0, baseSize: 0 })).toBe('ok');
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/repo-e3.test.ts`
Expected: FAIL, because `repo.touchRecent` is not a function.

- [ ] **Step 3: Append migration 3 to `MIGRATIONS` in `server/db.ts`**

```ts
  `CREATE TABLE recent_files (
     key TEXT PRIMARY KEY,
     path TEXT NOT NULL,
     opened_at INTEGER NOT NULL
   );
   CREATE TABLE file_drafts (
     key TEXT PRIMARY KEY,
     path TEXT NOT NULL,
     content TEXT NOT NULL,
     base_mtime INTEGER NOT NULL,
     base_size INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );`,
```

- [ ] **Step 4: Add the repo functions**

Append to `server/repo.ts` and add `DraftMeta`, `FileDraft` and `RecentFile` to its type import from `../shared/types.ts`:

```ts
const RECENT_MAX = 50;
const DRAFTS_MAX = 20;

export function touchRecent(db: Db, path: string, now = Date.now()): void {
  db.prepare('INSERT INTO recent_files (key, path, opened_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET path = excluded.path, opened_at = excluded.opened_at').run(pathKey(path), path, now);
  db.prepare('DELETE FROM recent_files WHERE key NOT IN (SELECT key FROM recent_files ORDER BY opened_at DESC LIMIT ?)').run(RECENT_MAX);
}

export function listRecent(db: Db, limit = RECENT_MAX): RecentFile[] {
  return db.prepare('SELECT path, opened_at AS openedAt FROM recent_files ORDER BY opened_at DESC LIMIT ?').all(limit) as RecentFile[];
}

export function forgetRecent(db: Db, path: string): void {
  db.prepare('DELETE FROM recent_files WHERE key = ?').run(pathKey(path));
}

export function putDraft(db: Db, d: Omit<FileDraft, 'updatedAt'>, now = Date.now()): 'ok' | 'too_many' {
  const key = pathKey(d.path);
  const exists = db.prepare('SELECT 1 FROM file_drafts WHERE key = ?').get(key);
  if (!exists) {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM file_drafts').get() as { n: number };
    if (n >= DRAFTS_MAX) return 'too_many';
  }
  db.prepare(
    `INSERT INTO file_drafts (key, path, content, base_mtime, base_size, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET path = excluded.path, content = excluded.content, base_mtime = excluded.base_mtime, base_size = excluded.base_size, updated_at = excluded.updated_at`,
  ).run(key, d.path, d.content, d.baseMtime, d.baseSize, now);
  return 'ok';
}

export function getDraft(db: Db, path: string): FileDraft | null {
  return (db.prepare('SELECT path, content, base_mtime AS baseMtime, base_size AS baseSize, updated_at AS updatedAt FROM file_drafts WHERE key = ?').get(pathKey(path)) as FileDraft | undefined) ?? null;
}

export function listDrafts(db: Db): DraftMeta[] {
  return db.prepare('SELECT path, base_mtime AS baseMtime, base_size AS baseSize, updated_at AS updatedAt FROM file_drafts ORDER BY updated_at DESC').all() as DraftMeta[];
}

export function deleteDraft(db: Db, path: string): void {
  db.prepare('DELETE FROM file_drafts WHERE key = ?').run(pathKey(path));
}

export function moveDraft(db: Db, from: string, to: string): void {
  db.prepare('UPDATE OR REPLACE file_drafts SET key = ?, path = ? WHERE key = ?').run(pathKey(to), to, pathKey(from));
}
```

`node:sqlite` returns rows as objects with a null prototype, and `toEqual` ignores prototypes, so the assertions above hold.

- [ ] **Step 5: Accept the new settings keys**

In `server/routes.ts`, add to `settingsSchema.properties`:

```ts
    fileRoots: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 260 } },
    showHidden: { type: 'boolean' },
    editorFontSize: { type: 'integer', minimum: 13, maximum: 20 },
    editorWrap: { type: 'boolean' },
    editorTabSize: { enum: [2, 4, 8] },
```

Add this case to the existing settings test in `tests/unit/server/routes.test.ts` (inside its `describe('/api/settings')` block, using that file's request helper):

```ts
  it('accepts the E3 keys and refuses out-of-range values', async () => {
    expect((await put('/api/settings', { fileRoots: ['C:\\Docs'], editorFontSize: 16, editorTabSize: 4, editorWrap: true, showHidden: true })).statusCode).toBe(200);
    expect((await put('/api/settings', { editorFontSize: 40 })).statusCode).toBe(400);
    expect((await put('/api/settings', { editorTabSize: 3 })).statusCode).toBe(400);
  });
```

If the helper in that file has another name, use it. Read the top of the file first.

- [ ] **Step 6: Run the tests**

Run: `npx vitest run tests/unit/server/repo-e3.test.ts tests/unit/server/routes.test.ts tests/unit/server/db.test.ts`
Expected: PASS. If `db.test.ts` asserts the schema version, update the expected value from 2 to 3.

- [ ] **Step 7: Commit**

```bash
git add server/db.ts server/repo.ts server/routes.ts tests/unit/server/repo-e3.test.ts tests/unit/server/routes.test.ts tests/unit/server/db.test.ts
git commit -m "feat(db): migration 3 with recent files and drafts; E3 settings keys"
```

---

### Task 4: File operations

**Files:**
- Create: `server/files/fsops.ts`
- Test: `tests/unit/server/files/fsops.test.ts`

**Interfaces:**
- Consumes: `decodeText`, `encodeText`, `isBinary` (Task 2); `isInside`, `pathKey` from `server/paths.ts`; shared types (Task 1).
- Produces:
  - `LIMITS = { editor: 5 MB, preview: 1 MB, raw: 20 MB }` (bytes)
  - `fsError(err: unknown): string` (Portuguese message for an fs error)
  - `listDir(dir: string): Promise<FileEntry[]>` (`git: null`, `ignored` true only for `node_modules` and `.git`, `dirty: false`; folders first, then by name)
  - `statFile(path: string): Promise<FileStat | null>`
  - `readText(path: string, o?: { protected?: boolean }): Promise<FileText | 'binary'>`
  - `writeText(path, content, base: FileStat, eol: Eol, bom: boolean, o?: { retries?: number; retryMs?: number }): Promise<{ ok: true; stat: FileStat } | { ok: false; current: FileStat }>`
  - `createEntry(path: string, kind: 'file' | 'dir'): Promise<'ok' | 'exists'>`
  - `renameEntry(path: string, name: string): Promise<string | 'exists'>`
  - `copyName(name: string, n: number, dir: boolean): string`
  - `moveEntries(paths: string[], dest: string): Promise<BatchResult>`
  - `copyEntries(paths: string[], dest: string): Promise<BatchResult>`

- [ ] **Step 1: Write the failing test**

Create `tests/unit/server/files/fsops.test.ts`:

```ts
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyEntries, copyName, createEntry, listDir, moveEntries, readText, renameEntry, statFile, writeText } from '../../../../server/files/fsops.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dh-fsops-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const stat = (p: string) => {
  const s = statSync(p);
  return { mtime: Math.trunc(s.mtimeMs), size: s.size };
};

describe('listDir', () => {
  it('lists folders first, sorted without case, with hidden and ignored flags', async () => {
    mkdirSync(join(dir, 'src'));
    mkdirSync(join(dir, 'node_modules'));
    writeFileSync(join(dir, 'b.ts'), 'b');
    writeFileSync(join(dir, 'A.md'), 'a');
    writeFileSync(join(dir, '.env'), 'x');
    const list = await listDir(dir);
    expect(list.map((e) => e.name)).toEqual(['node_modules', 'src', '.env', 'A.md', 'b.ts']);
    expect(list.find((e) => e.name === '.env')).toMatchObject({ hidden: true, dir: false, size: 1, git: null, dirty: false });
    expect(list.find((e) => e.name === 'node_modules')).toMatchObject({ dir: true, ignored: true });
    expect(list.find((e) => e.name === 'src')!.path).toBe(join(dir, 'src'));
  });
});

describe('readText', () => {
  it('reads text with BOM and EOL info', async () => {
    writeFileSync(join(dir, 'a.txt'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('x\r\ny\r\n')]));
    const t = await readText(join(dir, 'a.txt'));
    expect(t).toMatchObject({ content: 'x\ny\n', bom: true, eol: 'crlf', readOnly: false, reason: null, size: 7 });
  });

  it('answers binary, marks invalid UTF-8 and protected files read-only', async () => {
    writeFileSync(join(dir, 'b.bin'), Buffer.from([1, 0, 2]));
    expect(await readText(join(dir, 'b.bin'))).toBe('binary');
    writeFileSync(join(dir, 'l.txt'), Buffer.from([0x61, 0xe9]));
    expect(await readText(join(dir, 'l.txt'))).toMatchObject({ readOnly: true, reason: expect.stringMatching(/UTF-8/) });
    writeFileSync(join(dir, 'c.txt'), 'c');
    expect(await readText(join(dir, 'c.txt'), { protected: true })).toMatchObject({ readOnly: true, reason: expect.stringMatching(/\.git/) });
  });

  it('shows only the first 1 MB of files over 5 MB, read-only', async () => {
    const line = `${'z'.repeat(99)}\n`;
    writeFileSync(join(dir, 'big.log'), line.repeat(60_000)); // 6 MB
    const t = await readText(join(dir, 'big.log'));
    if (t === 'binary') throw new Error('binary');
    expect(t.readOnly).toBe(true);
    expect(t.content.length).toBeLessThanOrEqual(1024 * 1024);
    expect(t.content.endsWith('\n')).toBe(true);
    expect(t.size).toBe(6_000_000);
  });
});

describe('writeText', () => {
  it('writes atomically keeping EOL and BOM, and returns the new stat', async () => {
    const p = join(dir, 'a.txt');
    writeFileSync(p, 'old\r\n');
    const r = await writeText(p, 'new\nline\n', stat(p), 'crlf', false);
    expect(r.ok).toBe(true);
    expect(readFileSync(p, 'utf8')).toBe('new\r\nline\r\n');
    expect(r.ok && r.stat).toEqual(stat(p));
    expect(existsSync(p) && (await listDir(dir)).map((e) => e.name)).toEqual(['a.txt']); // no temp file left
  });

  it('refuses to overwrite a file that changed since the base stat', async () => {
    const p = join(dir, 'a.txt');
    writeFileSync(p, 'one');
    const base = stat(p);
    writeFileSync(p, 'changed by someone else');
    utimesSync(p, new Date(), new Date(Date.now() + 5000));
    const r = await writeText(p, 'mine', base, 'lf', false);
    expect(r).toEqual({ ok: false, current: stat(p) });
    expect(readFileSync(p, 'utf8')).toBe('changed by someone else');
  });

  it('recreates a file deleted on disk', async () => {
    const p = join(dir, 'gone.txt');
    const r = await writeText(p, 'back', { mtime: 1, size: 1 }, 'lf', false);
    expect(r.ok).toBe(true);
    expect(readFileSync(p, 'utf8')).toBe('back');
  });
});

describe('create, rename, move and copy', () => {
  it('creates files and folders with missing parents and reports existing ones', async () => {
    expect(await createEntry(join(dir, 'src', 'lib', 'a.ts'), 'file')).toBe('ok');
    expect(readFileSync(join(dir, 'src', 'lib', 'a.ts'), 'utf8')).toBe('');
    expect(await createEntry(join(dir, 'src', 'lib', 'a.ts'), 'file')).toBe('exists');
    expect(await createEntry(join(dir, 'docs'), 'dir')).toBe('ok');
    expect(await createEntry(join(dir, 'docs'), 'dir')).toBe('exists');
  });

  it('renames inside the same folder, allows a case-only rename, refuses a clash', async () => {
    writeFileSync(join(dir, 'a.ts'), 'a');
    writeFileSync(join(dir, 'b.ts'), 'b');
    expect(await renameEntry(join(dir, 'a.ts'), 'b.ts')).toBe('exists');
    expect(await renameEntry(join(dir, 'a.ts'), 'c.ts')).toBe(join(dir, 'c.ts'));
    expect(await renameEntry(join(dir, 'c.ts'), 'C.ts')).toBe(join(dir, 'C.ts'));
    expect((await listDir(dir)).map((e) => e.name)).toEqual(['b.ts', 'C.ts']);
  });

  it('builds copy names', () => {
    expect(copyName('a.txt', 1, false)).toBe('a (cópia).txt');
    expect(copyName('a.txt', 2, false)).toBe('a (cópia 2).txt');
    expect(copyName('.env', 1, false)).toBe('.env (cópia)');
    expect(copyName('src.v2', 1, true)).toBe('src.v2 (cópia)');
  });

  it('moves with partial failures and refuses moving a folder into itself', async () => {
    mkdirSync(join(dir, 'dest'));
    mkdirSync(join(dir, 'pkg'));
    writeFileSync(join(dir, 'a.ts'), 'a');
    writeFileSync(join(dir, 'dest', 'b.ts'), 'old');
    writeFileSync(join(dir, 'b.ts'), 'new');
    const r = await moveEntries([join(dir, 'a.ts'), join(dir, 'b.ts'), join(dir, 'pkg')], join(dir, 'pkg'));
    expect(r.done).toEqual([{ from: join(dir, 'a.ts'), to: join(dir, 'pkg', 'a.ts') }, { from: join(dir, 'b.ts'), to: join(dir, 'pkg', 'b.ts') }]);
    expect(r.failed).toEqual([{ path: join(dir, 'pkg'), error: 'Não dá para mover uma pasta para dentro dela mesma' }]);
    const clash = await moveEntries([join(dir, 'pkg', 'b.ts')], join(dir, 'dest'));
    expect(clash.failed[0]).toEqual({ path: join(dir, 'pkg', 'b.ts'), error: 'Já existe um item com esse nome no destino' });
  });

  it('copies with numbered names and copies folders recursively', async () => {
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src', 'x.ts'), 'x');
    writeFileSync(join(dir, 'a.txt'), 'a');
    const r1 = await copyEntries([join(dir, 'a.txt'), join(dir, 'src')], dir);
    expect(r1.done.map((d) => d.to)).toEqual([join(dir, 'a (cópia).txt'), join(dir, 'src (cópia)')]);
    const r2 = await copyEntries([join(dir, 'a.txt')], dir);
    expect(r2.done[0].to).toBe(join(dir, 'a (cópia 2).txt'));
    expect(readFileSync(join(dir, 'src (cópia)', 'x.ts'), 'utf8')).toBe('x');
  });

  it('statFile returns null for missing files', async () => {
    expect(await statFile(join(dir, 'none'))).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/server/files/fsops.test.ts`
Expected: FAIL, because `server/files/fsops.ts` does not exist.

- [ ] **Step 3: Implement `server/files/fsops.ts`**

```ts
import { randomBytes } from 'node:crypto';
import { cp, mkdir, open, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { BatchResult, Eol, FileEntry, FileStat, FileText } from '../../shared/types.ts';
import { isInside, pathKey } from '../paths.ts';
import { decodeText, encodeText, isBinary } from './text.ts';

const MB = 1024 * 1024;
export const LIMITS = { editor: 5 * MB, preview: 1 * MB, raw: 20 * MB } as const;
const ALWAYS_IGNORED = new Set(['node_modules', '.git']);
const SYSTEM_HIDDEN = new Set(['desktop.ini', 'thumbs.db']);

export function fsError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  switch (code) {
    case 'EACCES':
    case 'EPERM':
      return 'Sem permissão';
    case 'EBUSY':
      return 'Arquivo em uso por outro programa';
    case 'ENOENT':
      return 'Não encontrado';
    case 'EEXIST':
      return 'Já existe um item com esse nome no destino';
    case 'ENOTEMPTY':
      return 'A pasta não está vazia';
    default:
      return err instanceof Error ? err.message : String(err);
  }
}

const toStat = (s: { mtimeMs: number; size: number }): FileStat => ({ mtime: Math.trunc(s.mtimeMs), size: s.size });

export async function statFile(path: string): Promise<FileStat | null> {
  try {
    return toStat(await stat(path));
  } catch {
    return null;
  }
}

export async function listDir(dir: string): Promise<FileEntry[]> {
  const names = await readdir(dir);
  const entries: FileEntry[] = [];
  for (const name of names) {
    const path = join(dir, name);
    try {
      const s = await stat(path);
      entries.push({
        name,
        path,
        dir: s.isDirectory(),
        size: s.isDirectory() ? 0 : s.size,
        mtime: Math.trunc(s.mtimeMs),
        hidden: name.startsWith('.') || SYSTEM_HIDDEN.has(name.toLowerCase()),
        ignored: ALWAYS_IGNORED.has(name.toLowerCase()),
        git: null,
        dirty: false,
      });
    } catch {
      // broken link or no permission: leave it out
    }
  }
  const coll = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return entries.sort((a, b) => (a.dir === b.dir ? coll.compare(a.name, b.name) : a.dir ? -1 : 1));
}

async function readHead(path: string, bytes: number): Promise<Buffer> {
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await fh.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

export async function readText(path: string, o: { protected?: boolean } = {}): Promise<FileText | 'binary'> {
  const s = await stat(path);
  const big = s.size > LIMITS.editor;
  let buf = await readHead(path, big ? LIMITS.preview : s.size);
  if (isBinary(buf)) return 'binary';
  if (big) {
    const cut = buf.lastIndexOf(0x0a);
    if (cut > 0) buf = buf.subarray(0, cut + 1);
  }
  const d = decodeText(buf);
  const reason = big
    ? 'Arquivo com mais de 5 MB: mostrando só o primeiro 1 MB, sem edição'
    : !d.valid
      ? 'O arquivo não está em UTF-8: aberto só para leitura'
      : o.protected
        ? 'Arquivo dentro de .git: aberto só para leitura'
        : null;
  return { path, content: d.content, mtime: Math.trunc(s.mtimeMs), size: s.size, bom: d.bom, eol: d.eol, readOnly: reason !== null, reason };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES']);

export async function writeText(
  path: string,
  content: string,
  base: FileStat,
  eol: Eol,
  bom: boolean,
  o: { retries?: number; retryMs?: number } = {},
): Promise<{ ok: true; stat: FileStat } | { ok: false; current: FileStat }> {
  const current = await statFile(path);
  if (current && (current.mtime !== base.mtime || current.size !== base.size)) return { ok: false, current };
  await mkdir(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${basename(path)}.devhub-${randomBytes(4).toString('hex')}.tmp`);
  await writeFile(tmp, encodeText(content, eol, bom));
  const retries = o.retries ?? 3;
  for (let i = 0; ; i++) {
    try {
      await rename(tmp, path);
      break;
    } catch (err) {
      if (i >= retries || !BUSY.has((err as { code?: string }).code ?? '')) {
        await unlink(tmp).catch(() => {});
        throw err;
      }
      await sleep(o.retryMs ?? 300);
    }
  }
  return { ok: true, stat: toStat(await stat(path)) };
}

export async function createEntry(path: string, kind: 'file' | 'dir'): Promise<'ok' | 'exists'> {
  if (await statFile(path)) return 'exists';
  if (kind === 'dir') {
    await mkdir(path, { recursive: true });
    return 'ok';
  }
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(path, '', { flag: 'wx' });
  } catch (err) {
    if ((err as { code?: string }).code === 'EEXIST') return 'exists';
    throw err;
  }
  return 'ok';
}

export async function renameEntry(path: string, name: string): Promise<string | 'exists'> {
  const target = join(dirname(path), name);
  const caseOnly = pathKey(target) === pathKey(path);
  if (!caseOnly && (await statFile(target))) return 'exists';
  await rename(path, target);
  return target;
}

export function copyName(name: string, n: number, dir: boolean): string {
  const ext = dir || name.startsWith('.') ? '' : extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  return `${stem} (cópia${n > 1 ? ` ${n}` : ''})${ext}`;
}

const INTO_SELF = 'Não dá para mover uma pasta para dentro dela mesma';
const CLASH = 'Já existe um item com esse nome no destino';

export async function moveEntries(paths: string[], dest: string): Promise<BatchResult> {
  const out: BatchResult = { done: [], failed: [] };
  for (const from of paths) {
    const to = join(dest, basename(from));
    try {
      if (isInside(dest, from)) throw new Error(INTO_SELF);
      if (pathKey(dirname(from)) === pathKey(dest)) {
        out.done.push({ from, to: from });
        continue;
      }
      if (await statFile(to)) throw new Error(CLASH);
      try {
        await rename(from, to);
      } catch (err) {
        if ((err as { code?: string }).code !== 'EXDEV') throw err;
        await cp(from, to, { recursive: true, errorOnExist: true, force: false });
        await rm(from, { recursive: true, force: true });
      }
      out.done.push({ from, to });
    } catch (err) {
      out.failed.push({ path: from, error: err instanceof Error && (err.message === INTO_SELF || err.message === CLASH) ? err.message : fsError(err) });
    }
  }
  return out;
}

export async function copyEntries(paths: string[], dest: string): Promise<BatchResult> {
  const out: BatchResult = { done: [], failed: [] };
  for (const from of paths) {
    try {
      const s = await stat(from);
      if (s.isDirectory() && isInside(dest, from)) throw new Error('Não dá para copiar uma pasta para dentro dela mesma');
      let to = join(dest, basename(from));
      for (let n = 1; await statFile(to); n++) to = join(dest, copyName(basename(from), n, s.isDirectory()));
      await cp(from, to, { recursive: true, errorOnExist: true, force: false });
      out.done.push({ from, to });
    } catch (err) {
      out.failed.push({ path: from, error: fsError(err) });
    }
  }
  return out;
}
```

When the source and destination folders are the same, `moveEntries` reports a no-op as done. A drag that ends where it started is not an error.

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/server/files/fsops.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/files/fsops.ts tests/unit/server/files/fsops.test.ts
git commit -m "feat(files): list, read, atomic write with conflict check, create, rename, move and copy"
```

---

### Task 5: Recycle Bin

**Files:**
- Create: `server/files/trash.ts`
- Test: `tests/unit/server/files/trash.test.ts`, `tests/unit/server/files/trash-real.test.ts`

**Interfaces:**
- Produces:
  - `TRASH_SCRIPT: string` (fixed PowerShell script)
  - `type TrashExec = (script: string, env: NodeJS.ProcessEnv) => Promise<string>`
  - `parseTrashOutput(out: string, paths: string[]): { path: string; error: string | null }[]`
  - `type Trash = (paths: string[]) => Promise<{ path: string; error: string | null }[]>`
  - `createTrash(exec?: TrashExec): Trash`. It throws `Error('trash_unavailable')` when PowerShell cannot run.

- [ ] **Step 1: Write the failing unit test**

Create `tests/unit/server/files/trash.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createTrash, parseTrashOutput, TRASH_SCRIPT } from '../../../../server/files/trash.ts';

describe('trash', () => {
  it('parses OK and ERR lines by index and fills gaps as errors', () => {
    const paths = ['C:\\a', 'C:\\b', 'C:\\c'];
    expect(parseTrashOutput('OK\t0\r\nERR\t1\tnot_found\r\n', paths)).toEqual([
      { path: 'C:\\a', error: null },
      { path: 'C:\\b', error: 'Não encontrado' },
      { path: 'C:\\c', error: 'Sem resposta do Windows' },
    ]);
    expect(parseTrashOutput('ERR\t0\tcode_5\n', ['C:\\a'])[0].error).toBe('O Windows recusou (código 5)');
  });

  it('passes paths only through DEVHUB_TRASH, one per line', async () => {
    const exec = vi.fn(async () => 'OK\t0\nOK\t1\n');
    const trash = createTrash(exec);
    expect(await trash(['C:\\a b\\x.txt', 'C:\\y'])).toEqual([{ path: 'C:\\a b\\x.txt', error: null }, { path: 'C:\\y', error: null }]);
    const [script, env] = exec.mock.calls[0] as unknown as [string, NodeJS.ProcessEnv];
    expect(script).toBe(TRASH_SCRIPT);
    expect(script).not.toContain('x.txt');
    expect(env.DEVHUB_TRASH).toBe('C:\\a b\\x.txt\nC:\\y');
  });

  it('reports trash_unavailable when PowerShell fails to start', async () => {
    const trash = createTrash(async () => { throw Object.assign(new Error('spawn'), { code: 'ENOENT' }); });
    await expect(trash(['C:\\a'])).rejects.toThrow('trash_unavailable');
  });
});
```

- [ ] **Step 2: Write the integration test**

Create `tests/unit/server/files/trash-real.test.ts`:

```ts
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createTrash } from '../../../../server/files/trash.ts';

const dir = mkdtempSync(join(tmpdir(), 'dh-trash-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.runIf(process.platform === 'win32')('Recycle Bin (real)', () => {
  it('sends a file and a folder to the Recycle Bin and reports a missing path', async () => {
    writeFileSync(join(dir, 'a file.txt'), 'x');
    mkdirSync(join(dir, 'folder'));
    writeFileSync(join(dir, 'folder', 'y.txt'), 'y');
    const r = await createTrash()([join(dir, 'a file.txt'), join(dir, 'folder'), join(dir, 'missing')]);
    expect(r.map((x) => x.error)).toEqual([null, null, 'Não encontrado']);
    expect(existsSync(join(dir, 'a file.txt'))).toBe(false);
    expect(existsSync(join(dir, 'folder'))).toBe(false);
  }, 30_000);
});
```

The test does not empty the Recycle Bin. The two temporary items stay there.

- [ ] **Step 3: Run them to make sure they fail**

Run: `npx vitest run tests/unit/server/files/trash.test.ts tests/unit/server/files/trash-real.test.ts`
Expected: FAIL, because `server/files/trash.ts` does not exist.

- [ ] **Step 4: Implement `server/files/trash.ts`**

```ts
import { execFile } from 'node:child_process';

// Fixed script. Paths arrive only through $env:DEVHUB_TRASH (one per line); nothing is concatenated into it.
// SHFileOperation flags: FOF_SILENT 0x4 | FOF_NOCONFIRMATION 0x10 | FOF_ALLOWUNDO 0x40 | FOF_NOERRORUI 0x400 = 0x454.
export const TRASH_SCRIPT = [
  "$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8",
  "Add-Type -TypeDefinition @'",
  'using System; using System.Runtime.InteropServices;',
  'public static class DhTrash {',
  '  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]',
  '  struct Op { public IntPtr hwnd; public uint wFunc; public string pFrom; public string pTo; public ushort fFlags; public bool fAnyOperationsAborted; public IntPtr hNameMappings; public string lpszProgressTitle; }',
  '  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperation(ref Op op);',
  '  public static int Recycle(string path) {',
  '    var op = new Op { wFunc = 3, pFrom = path + "\\0\\0", fFlags = 0x0454 };',
  '    int r = SHFileOperation(ref op);',
  '    return r != 0 ? r : (op.fAnyOperationsAborted ? -1 : 0);',
  '  }',
  '}',
  "'@",
  '$items = @($env:DEVHUB_TRASH -split "`n")',
  'for ($i = 0; $i -lt $items.Count; $i++) {',
  '  $p = $items[$i]',
  '  if (-not (Test-Path -LiteralPath $p)) { "ERR`t$i`tnot_found"; continue }',
  '  $r = [DhTrash]::Recycle($p)',
  '  if ($r -eq 0) { "OK`t$i" } else { "ERR`t$i`tcode_$r" }',
  '}',
].join('\n');

export type TrashExec = (script: string, env: NodeJS.ProcessEnv) => Promise<string>;
export type Trash = (paths: string[]) => Promise<{ path: string; error: string | null }[]>;

const runPowerShell: TrashExec = (script, env) =>
  new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { env, windowsHide: true, timeout: 60_000, maxBuffer: 1024 * 1024 },
      (err, stdout) => (err && !stdout ? reject(err) : resolve(String(stdout))),
    );
  });

function message(code: string): string {
  if (code === 'not_found') return 'Não encontrado';
  const m = /^code_(-?\d+)$/.exec(code);
  if (m) return m[1] === '-1' ? 'Operação cancelada' : `O Windows recusou (código ${m[1]})`;
  return code;
}

export function parseTrashOutput(out: string, paths: string[]): { path: string; error: string | null }[] {
  const res: (string | null | undefined)[] = paths.map(() => undefined);
  for (const line of out.split(/\r?\n/)) {
    const [kind, idx, code] = line.split('\t');
    const i = Number(idx);
    if (!Number.isInteger(i) || i < 0 || i >= paths.length) continue;
    if (kind === 'OK') res[i] = null;
    else if (kind === 'ERR') res[i] = message(code ?? '');
  }
  return paths.map((path, i) => ({ path, error: res[i] === undefined ? 'Sem resposta do Windows' : (res[i] as string | null) }));
}

export function createTrash(exec: TrashExec = runPowerShell): Trash {
  return async (paths) => {
    if (paths.length === 0) return [];
    let out: string;
    try {
      out = await exec(TRASH_SCRIPT, { ...process.env, DEVHUB_TRASH: paths.join('\n') });
    } catch {
      throw new Error('trash_unavailable');
    }
    return parseTrashOutput(out, paths);
  };
}
```

The `\\0\\0` in the TypeScript string turns into `\0\0` in the C# source, which is the double-NUL terminator that `pFrom` needs.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/server/files/trash.test.ts tests/unit/server/files/trash-real.test.ts`
Expected: PASS (the real test takes about 1.5 s).

- [ ] **Step 6: Commit**

```bash
git add server/files/trash.ts tests/unit/server/files/trash.test.ts tests/unit/server/files/trash-real.test.ts
git commit -m "feat(files): Recycle Bin through a one-shot PowerShell and SHFileOperation"
```

---

### Task 6: Git marks

**Files:**
- Modify: `server/projects/git.ts`
- Create: `server/files/decorate.ts`
- Test: `tests/unit/server/files/decorate.test.ts`, and add a case to `tests/unit/server/projects/git.test.ts`

**Interfaces:**
- Consumes: `GitRun`, `runGit`, `createLimiter` from `server/projects/git.ts`; `FileEntry`, `GitMark` (Task 1).
- Produces:
  - in `git.ts`: `type GitMarks = Map<string, GitMark | '!'>` (keys are repository-relative, `/`-separated, lowercased, without a trailing slash), `parsePorcelainZ(out: string): GitMarks`, `type GitMarksReader = { read(repo: string): Promise<GitMarks> }`, `createGitMarks(o?: { run?: GitRun; ttlMs?: number; now?: () => number }): GitMarksReader`
  - in `decorate.ts`: `findRepo(dir: string, root: string, exists?: (p: string) => boolean): string | null`, `decorate(entries: FileEntry[], repo: string, marks: GitMarks): FileEntry[]`

- [ ] **Step 1: Write the failing tests**

Add to `tests/unit/server/projects/git.test.ts`:

```ts
import { createGitMarks, parsePorcelainZ } from '../../../../server/projects/git.ts';

describe('parsePorcelainZ', () => {
  it('maps v1 -z entries to marks, including renames, untracked dirs and ignored items', () => {
    const out = [' M src/a.ts', 'A  src/new.ts', ' D old.ts', 'R  src/b2.ts', 'src/b.ts', '?? notes/', '!! node_modules/', '!! .env', 'MM Src/Mixed.TS', ''].join('\0');
    const m = parsePorcelainZ(out);
    expect(Object.fromEntries(m)).toEqual({
      'src/a.ts': 'M', 'src/new.ts': 'A', 'old.ts': 'D', 'src/b2.ts': 'A', notes: 'U', node_modules: '!', '.env': '!', 'src/mixed.ts': 'M',
    });
  });

  it('caches marks per repository for the TTL', async () => {
    let now = 0;
    const run = vi.fn(async () => ' M a.ts\0');
    const r = createGitMarks({ run, ttlMs: 3000, now: () => now });
    await r.read('C:\\Repo');
    await r.read('c:\\repo');
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0]).toEqual(['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--ignored']);
    now = 5000;
    await r.read('C:\\Repo');
    expect(run).toHaveBeenCalledTimes(2);
  });
});
```

If `vi` is not imported in that file yet, add it to the `vitest` import.

Create `tests/unit/server/files/decorate.test.ts`:

```ts
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decorate, findRepo } from '../../../../server/files/decorate.ts';
import type { FileEntry } from '../../../../shared/types.ts';

const repo = 'C:\\Code\\app';
const e = (name: string, dir = false): FileEntry => ({ name, path: join(repo, 'src', name), dir, size: 0, mtime: 0, hidden: false, ignored: false, git: null, dirty: false });

describe('findRepo', () => {
  it('walks up to the nearest folder with .git without leaving the root', () => {
    const has = new Set([join(repo, '.git').toLowerCase()]);
    const exists = (p: string) => has.has(p.toLowerCase());
    expect(findRepo(join(repo, 'src', 'lib'), 'C:\\Code', exists)).toBe(repo);
    expect(findRepo('C:\\Code\\other', 'C:\\Code', exists)).toBeNull();
  });
});

describe('decorate', () => {
  it('sets file marks, folder dirty flags and ignored items (also below an ignored folder)', () => {
    const marks = new Map<string, 'M' | 'U' | 'A' | 'D' | '!'>([
      ['src/a.ts', 'M'], ['src/lib/deep.ts', 'A'], ['src/new', 'U'], ['src/dist', '!'], ['src/gen/x.ts', 'M'], ['src', 'M'],
    ]);
    const out = decorate([e('a.ts'), e('b.ts'), e('lib', true), e('new', true), e('dist', true)], repo, marks);
    expect(out.map((x) => [x.name, x.git, x.dirty, x.ignored])).toEqual([
      ['a.ts', 'M', false, false],
      ['b.ts', null, false, false],
      ['lib', null, true, false],
      ['new', 'U', true, false],
      ['dist', null, false, true],
    ]);
  });
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/server/projects/git.test.ts tests/unit/server/files/decorate.test.ts`
Expected: FAIL, because `parsePorcelainZ` and `server/files/decorate.ts` do not exist.

- [ ] **Step 3: Add the parser and the reader to `server/projects/git.ts`**

Change the type import to `import type { GitInfo, GitMark } from '../../shared/types.ts';` and append:

```ts
export type GitMarks = Map<string, GitMark | '!'>;

const markKey = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** Parses `git status --porcelain=v1 -z --ignored`. Renames carry the old path as the next NUL field. */
export function parsePorcelainZ(out: string): GitMarks {
  const marks: GitMarks = new Map();
  const fields = out.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f.length < 4) continue;
    const x = f[0];
    const y = f[1];
    const path = markKey(f.slice(3));
    let mark: GitMark | '!';
    if (x === '!') mark = '!';
    else if (x === '?') mark = 'U';
    else if (x === 'D' || y === 'D') mark = 'D';
    else if (x === 'A' || x === 'R' || x === 'C') mark = 'A';
    else mark = 'M';
    marks.set(path, mark);
    if (x === 'R' || x === 'C') i++; // skip the original path
  }
  return marks;
}

export type GitMarksReader = { read(repo: string): Promise<GitMarks> };

export function createGitMarks(o: { run?: GitRun; ttlMs?: number; now?: () => number } = {}): GitMarksReader {
  const run = o.run ?? runGit;
  const ttl = o.ttlMs ?? 3000;
  const now = o.now ?? Date.now;
  const limit = createLimiter(2);
  const cache = new Map<string, { at: number; marks: Promise<GitMarks> }>();
  return {
    read(repo) {
      const key = pathKey(repo);
      const hit = cache.get(key);
      if (hit && now() - hit.at < ttl) return hit.marks;
      const marks = limit(() => run(['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--ignored'], repo)).then(parsePorcelainZ);
      cache.set(key, { at: now(), marks });
      marks.catch(() => cache.delete(key));
      return marks;
    },
  };
}
```

- [ ] **Step 4: Implement `server/files/decorate.ts`**

```ts
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import type { FileEntry } from '../../shared/types.ts';
import { isInside } from '../paths.ts';
import type { GitMarks } from '../projects/git.ts';

export function findRepo(dir: string, root: string, exists: (p: string) => boolean = existsSync): string | null {
  let cur = dir;
  for (;;) {
    if (exists(join(cur, '.git'))) return cur;
    const up = dirname(cur);
    if (up === cur || !isInside(up, root)) return null;
    cur = up;
  }
}

export function decorate(entries: FileEntry[], repo: string, marks: GitMarks): FileEntry[] {
  const keys = [...marks.keys()];
  return entries.map((e) => {
    const rel = relative(repo, e.path).replace(/\\/g, '/').toLowerCase();
    // Ignored when the entry or one of its parent folders is listed as ignored.
    const parts = rel.split('/');
    const ignored = e.ignored || parts.some((_, i) => marks.get(parts.slice(0, i + 1).join('/')) === '!');
    const own = marks.get(rel);
    const git = own && own !== '!' ? own : null;
    const dirty = e.dir && (git !== null || keys.some((k) => k.startsWith(`${rel}/`) && marks.get(k) !== '!'));
    return { ...e, ignored, git, dirty };
  });
}
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/server/projects/git.test.ts tests/unit/server/files/decorate.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/projects/git.ts server/files/decorate.ts tests/unit/server/projects/git.test.ts tests/unit/server/files/decorate.test.ts
git commit -m "feat(files): git marks for the tree from porcelain -z with a short cache"
```
