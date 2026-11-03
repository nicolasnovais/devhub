# DEVHUB OS · E3 Arquivos e Busca — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring files into the OS. The plan adds an Arquivos app (tree, file operations, CodeMirror 6 editor, previews, drafts that survive reboots, conflict handling when a file changes on disk) and global search by name and content, available in a Busca app, in Ctrl+K and inside Arquivos.

**Architecture:** New server modules live in `server/files/`. A guard pins every path to the allowed roots, which are the E2 projects, the project roots and the extra file roots. One recursive `fs.watch` per effective root sends change batches to the bus. A name index per root is built with `rg --files`. Content search runs `rg --json` and streams NDJSON over HTTP. The Recycle Bin is reached through a one-shot PowerShell process. On the front, a `files` store, a `docs` store (open documents, drafts, disk state) and two apps sit on top. The CodeMirror editor and the previews load as a lazy chunk.

**Tech Stack:** The E2 stack (Node 24.22 with native TS, Fastify 5, node:sqlite, React 19, Vite 8, Zustand 5, Vitest 5, Playwright 1.64), plus `@vscode/ripgrep`, CodeMirror 6, `marked` and `dompurify`.

**Spec:** `docs/superpowers/specs/2026-11-03-e3-arquivos-busca-design.md`. Task 1 adds section 12 ("Ajustes feitos ao escrever o plano") to the spec. Where it conflicts with earlier sections, section 12 wins. Read it first.

## Global Constraints

- All E1 and E2 global constraints still apply (see `docs/superpowers/plans/2026-10-29-e1-fundacao/00-index.md` and `docs/superpowers/plans/2026-10-31-e2-projetos-terminal-telemetria/00-index.md`):
  - erasable TypeScript only on the server (no `enum`, `namespace` or parameter properties);
  - every relative import has its extension;
  - host `127.0.0.1`;
  - UI copy in Brazilian Portuguese, code and comments in English;
  - body text at least 13px;
  - JSON body schemas use `additionalProperties: { not: {} }` so unknown keys get a 400.
- New pinned dependencies (Task 1). Runtime: `@vscode/ripgrep` `1.18.0`, `@codemirror/state` `6.7.6`, `@codemirror/view` `6.43.15`, `@codemirror/commands` `6.11.1`, `@codemirror/language` `6.13.1`, `@codemirror/search` `6.7.2`, `@codemirror/merge` `6.12.3`, `@codemirror/autocomplete` `6.20.4`, `@codemirror/lang-javascript` `6.2.5`, `@codemirror/lang-json` `6.0.2`, `@codemirror/lang-css` `6.3.1`, `@codemirror/lang-html` `6.4.12`, `@codemirror/lang-markdown` `6.5.2`, `@codemirror/lang-python` `6.2.1`, `@codemirror/lang-sql` `6.10.0`, `@codemirror/lang-yaml` `6.1.3`, `@codemirror/legacy-modes` `6.5.5`, `@lezer/highlight` `1.2.5`, `marked` `18.1.3`, `dompurify` `3.4.17`. No other new dependency.
- Every new `/api/files/*` route sits behind the E1 default-deny cookie auth and is registered only when the database opened (E1 degraded mode is unchanged).
- Every path from the client goes through `server/files/guard.ts` before any filesystem call. Writes, creates, renames, moves, copy destinations and trash are refused for a root itself and for anything inside a `.git` folder. Reads of `.git` are allowed.
- Processes start with `execFile`/`spawn` and argument arrays. `rg` gets the query after `-e` and the roots after `--`. The Recycle Bin script is a fixed string sent with `-EncodedCommand`. Paths reach it only through the `DEVHUB_TRASH` environment variable.
- Limits:
  - editor read 5 MB (bigger files show their first 1 MB, read-only);
  - `raw` 20 MB;
  - `write` body 6 MB;
  - draft 5 MB, 20 drafts at most;
  - multi-path operations up to 500 items;
  - search: 2,000 matches in total, 200 per file, 15 s, lines cut to 300 characters, files up to 5 MB, 2 searches running at once;
  - `files:watching` holds 300 paths at most.
- Timings:
  - watcher batches every 150 ms, and more than 500 paths in a batch makes it `full`;
  - index rebuild 1 s after a batch (2 s after `full`);
  - watcher retry every 30 s;
  - draft save 1 s after the last change;
  - search debounce 300 ms;
  - palette provider debounce 150 ms.
- Editor palette: background `#050205`, text `#f1ecee`, cursor `#fcee0a`, selection `rgba(0, 229, 245, 0.22)`, JetBrains Mono. Git marks: `M` `#fcee0a`, `U` `#00e5f5`, `A` `#7bd88f`, `D` `#ff4d6d`.
- Web tests run in jsdom (`// @vitest-environment jsdom` on the first line) and mock `web/src/lib/api.ts` with `vi.mock`, as the E2 tests do.

## File Map

```
shared/
  types.ts                         + E3 types (FileRoot, FileEntry, FileText, SearchLine, IndexState, FileDraft…), settings keys, events
  fuzzy.ts                         fuzzyScore moved from web/src/actions/fuzzy.ts (the web file re-exports it)
server/
  db.ts                            + migration 3 (recent_files, file_drafts)
  repo.ts                          + recents and drafts
  routes.ts                        + settings keys, registers file routes
  services.ts                      + FilesServices, openExternal gains { select }
  ws.ts                            + client message files:watching, per-socket filter of files:changed
  index.ts                         wires the files service
  projects/external.ts             + explorer /select
  projects/git.ts                  + porcelain -z parser and cached marks reader
  files/guard.ts                   path validation
  files/text.ts                    binary, BOM, EOL, UTF-8
  files/fsops.ts                   list, read, write, create, rename, move, copy
  files/trash.ts                   Recycle Bin through PowerShell + SHFileOperation
  files/decorate.ts                git marks on tree entries
  files/rg.ts                      ripgrep binary, args, JSON parser, listFiles, runSearch
  files/roots.ts                   allowed and effective roots
  files/name-index.ts              name ranking
  files/watch.ts                   recursive watcher with batches
  files/service.ts                 roots + watchers + indexes
  files/watching.ts                files:watching parser and event filter
  files/routes.ts                  /api/files/*
web/src/
  lib/api.ts, lib/ws.ts, lib/live.ts   + E3 calls, ws send, events
  files/paths.ts                   Windows path helpers for the browser
  files/store.ts                   roots, index, directory cache, watching
  files/docs.ts                    open documents, save, drafts, disk changes
  files/open.ts                    openFile / openFolder helpers
  files/actions.ts                 palette provider and actions
  files/kinds.ts                   view kind by extension, raw URL
  files/indent.ts                  indentation detection
  files/csv.ts                     CSV parser
  files/Tree.tsx                   lazy tree with selection, ops, drag and drop
  files/Sidebar.tsx                roots, projects, recents
  files/FileTab.tsx                tab body: editor or preview
  files/editor/Editor.tsx          CodeMirror view (lazy chunk)
  files/editor/setup.ts            extensions, theme, languages
  files/editor/Diff.tsx            merge view for conflicts (lazy chunk)
  files/previews/*.tsx             Markdown, Image, Pdf, JsonTree, CsvTable, Binary
  search/stream.ts                 NDJSON client
  search/Results.tsx               grouped results list
  actions/registry.ts              + providers
  actions/CommandPalette.tsx       + provider results
  apps/Files.tsx, apps/Search.tsx  new apps
  apps/registry.tsx, Settings.tsx, ProjectPanel.tsx   wiring
  shell/Shell.tsx                  mounts useFileActions
  styles.css                       + E3 styles
tests/unit/server/files/**, tests/unit/web/files-*.test.ts(x), tests/e2e/e3.spec.ts
docs/checklist-manual.md, README.md
```

## Task List

| File | Tasks |
|---|---|
| `01-servidor-arquivos.md` | 1 Dependencies, shared types and spec adjustments · 2 Guard and text codec · 3 Migration 3, repo and settings · 4 File operations · 5 Recycle Bin · 6 Git marks |
| `02-servidor-busca.md` | 7 Ripgrep module · 8 Roots and name index · 9 Watcher and files service · 10 File routes · 11 Watching channel and server wiring |
| `03-front-dados.md` | 12 Front data layer · 13 Documents store and open helpers · 14 Palette providers and file actions |
| `04-arquivos-app.md` | 15 Arquivos app: sidebar, tree and operations · 16 Editor · 17 Previews · 18 Settings, registry and project panel |
| `05-busca-e2e.md` | 19 Busca app and search inside Arquivos · 20 E2E tests, manual checklist and README |

Run `npm test`, `npm run typecheck` and (from Task 20) `npm run test:e2e` from `C:\Users\Nicolas\Desktop\Codigos\devhub`. Work on branch `e3-arquivos`.
