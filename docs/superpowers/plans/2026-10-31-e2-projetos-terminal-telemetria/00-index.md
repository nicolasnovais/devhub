# DEVHUB OS · E2 Projetos, Terminal e Telemetria — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the E1 shell into the place where the user works: auto-discovered projects with their own workspaces, a real persistent terminal, system and per-project telemetry with 24 h history, and a keep-awake mode that stops the idle-shutdown script while a project runs.

**Architecture:** New server modules follow the E1 pattern (module → `bus` → `/ws` → Zustand). Projects come from a disk scan merged with SQLite preferences. Terminal sessions are node-pty processes owned by the server and streamed over a dedicated `/ws/pty/:id` socket. One persistent PowerShell process answers fixed CIM queries for disks, network, processes and ports. Keep-awake is a hidden PowerShell child that holds `ES_DISPLAY_REQUIRED`. The front gains four apps (Projetos, Projeto, Terminal, Telemetria), a topbar chip and palette actions.

**Tech Stack:** E1 stack (Node 24.22 with native TS, Fastify 5, node:sqlite, React 19, Vite 8, Zustand 5, Vitest 5, Playwright 1.64) plus `@lydell/node-pty` 1.2.0-beta.15, `@xterm/xterm` 6.0.0, `@xterm/addon-fit` 0.11.0 and `@xterm/addon-web-links` 0.12.0.

**Spec:** `docs/superpowers/specs/2026-10-31-e2-projetos-terminal-telemetria-design.md`. Section 12 of the spec ("Ajustes feitos ao escrever o plano") overrides earlier sections where they conflict. Read it first.

## Global Constraints

- All E1 global constraints still apply (see `docs/superpowers/plans/2026-10-29-e1-fundacao/00-index.md`). In particular: erasable TypeScript only on the server (no `enum`, `namespace` or parameter properties); every relative import has its extension; host `127.0.0.1`; UI copy in Brazilian Portuguese, code and comments in English; body text at least 13px.
- New pinned dependencies (Task 1): `@lydell/node-pty` `1.2.0-beta.15`, `@xterm/xterm` `6.0.0`, `@xterm/addon-fit` `0.11.0`, `@xterm/addon-web-links` `0.12.0`. No other new dependency.
- Every new `/api/*` route and `/ws/pty/*` socket sits behind the E1 default-deny cookie auth. Every WebSocket upgrade under `/ws` (including `/ws/pty/*`) checks `Origin` with the E1 rule.
- Processes are started with `execFile`/`spawn` and argument arrays. Never build a shell command by string concatenation, except the two fixed lines written into a PTY by the script buttons (`npm run <script>; exit …`), where `<script>` must match `^[\w:.-]+$` and exist in the project's `package.json`.
- Terminal limits: 16 sessions, 512 KB (512×1024 characters) of scrollback per session, client messages at most 64 KB, resize clamped to 1–500 columns and 1–200 rows.
- `cwd` for a terminal must resolve (with `fs.realpath`) inside a configured root or a registered project.
- Telemetry cadences: system 1 s, network 2 s, disks 30 s, project processes 3 s, history sample 10 s, history kept 24 h, pruning every 10 min, history responses at most 360 points.
- Alerts: RAM > 90% for 30 s (at most every 15 min); disk with < 10% free (at most every 6 h per drive); script session exits with a code other than 0 and other than `3221225786`/`-1073741510` (Ctrl+C); keep-awake failure.
- Keep-awake: modes `auto` (default), `on`, `off`; in `auto` it stays active 2 min after the last child process ends. The user's script `C:\Users\Nicolas\Scripts\auto-desligar\monitor-inatividade.ps1` and its scheduled task are never modified.
- Shell environment: copy `process.env` without `DEVHUB_TOKEN`, add `TERM=xterm-256color` and `COLORTERM=truecolor`.
- Palette for xterm: background `#050205`, foreground `#f1ecee`, cursor `#fcee0a`, links cyan `#00e5f5`.

## File Map

```
shared/types.ts                       + E2 types (Project, PtySessionInfo, ProcsSnapshot, Telemetry fields, KeepAwakeState…)
server/
  paths.ts                            pathKey, isInside, realDir, resolveAllowed
  db.ts                               + migration 2
  repo.ts                             + project prefs, project↔workspace links, telemetry samples
  routes.ts                           + new settings keys, calls services hooks, registers E2 routes
  app.ts                              + services option, /ws/* auth and origin, maxPayload
  ws.ts                               + replay of the last E2 events
  services.ts                         Services type shared by routes and index
  index.ts                            wires every E2 service
  projects/scan.ts                    disk scan, stack and README detection
  projects/git.ts                     git status parser and cached reader
  projects/registry.ts                merges scan + prefs + links + git, watches folders
  projects/roots.ts                   default and effective roots
  projects/external.ts                open in VSCode / Explorer
  projects/routes.ts                  /api/projects*
  pty/shells.ts                       shell detection and choice
  pty/sessions.ts                     session manager (scrollback, limits, exit)
  pty/node-pty.ts                     adapter for @lydell/node-pty
  pty/protocol.ts                     client message parser
  pty/routes.ts                       /api/pty*, /ws/pty/:id
  telemetry/system.ts                 (moved from server/telemetry.ts) CPU/RAM/cores/net/disks/temp
  telemetry/ps-host.ts                persistent PowerShell with fixed queries
  telemetry/procs.ts                  per-session process trees and ports
  telemetry/history.ts                10 s samples, retention, downsampling
  telemetry/routes.ts                 /api/telemetry/history
  telemetry/alerts.ts                 alert rules → notifications
  keepawake.ts                        keep-awake state machine and holder process
web/src/
  lib/api.ts, lib/live.ts             + E2 calls and events
  projects/store.ts, format.ts, open.ts, actions.ts
  pty/store.ts
  telemetry/store.ts, Chart.tsx
  terminal/actions.ts, theme.ts, TermView.tsx
  wm/store.ts (+setProps), wm/guards.ts, wm/Window.tsx (close through guards)
  apps/Projects.tsx, ProjectPanel.tsx, Terminal.tsx, Telemetry.tsx, registry.tsx, Settings.tsx
  shell/KeepAwakeChip.tsx, Topbar.tsx, Dock.tsx, Shell.tsx, shortcuts.ts
  styles.css                          + E2 styles
tests/unit/server/**, tests/unit/web/**, tests/e2e/e2.spec.ts
docs/checklist-manual.md, README.md
```

## Task List

| File | Tasks |
|---|---|
| `01-projetos-servidor.md` | 1 Dependencies and shared types · 2 Paths, migration 2 and repo · 3 Project scanner · 4 Git reader · 5 Project registry · 6 Services, project routes and event replay |
| `02-terminal-servidor.md` | 7 Shells and session manager · 8 Terminal routes and `/ws/pty` |
| `03-telemetria-servidor.md` | 9 PowerShell host · 10 System telemetry · 11 Project processes · 12 History · 13 Alerts · 14 Keep-awake · 15 Server wiring |
| `04-front.md` | 16 Front data layer · 17 Projects app and opening a project · 18 Terminal app · 19 Project panel · 20 Palette actions · 21 Telemetry app · 22 Keep-awake chip and settings |
| `05-e2e-docs.md` | 23 E2E tests, manual checklist and README |

Run tasks in order. Every task ends with `npm test` and `npm run typecheck` green and one commit. Commit messages end with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

## Facts verified while planning (2026-10-31)

- `@lydell/node-pty@1.2.0-beta.15` installs a prebuilt binary on this PC (Node 24.22.1, Windows 10). A PowerShell session ran `echo devhub-ok; exit 3` and reported exit code 3. After the PTY exits, the Node process stays alive until the PTY object is released, so tests must shut the manager down.
- A persistent `powershell.exe -Command -` answers one-line queries in order. Timings: disks 520 ms (first query, includes start-up), ports 950 ms the first time and 130 ms after, processes 250 ms. `MSAcpi_ThermalZoneTemperature` fails with "Sem suporte", so the temperature card stays hidden on this PC.
- Keep-awake: `SystemExecutionState` went from `0x1` to `0x3` while the holder ran and back to `0x1` after it died.
- PowerShell 7 is not installed. Windows PowerShell and Git Bash (`C:\Program Files\Git\bin\bash.exe`) are. VSCode is at `%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe`.
- `main.tsx` renders inside `StrictMode`, so effects run twice in dev. Effects that create server resources must be guarded with a ref.
