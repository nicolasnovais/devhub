# DEVHUB OS · E1 Fundação — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the DEVHUB OS foundation: a local server and a 3D web desktop with windows, workspaces, dock, command palette, notifications, boot sequence, eco mode and Windows autostart.

**Architecture:** A Fastify server on `127.0.0.1:7777` holds the state in built-in SQLite (`node:sqlite`) and pushes live events over a WebSocket. A Vite + React + TypeScript frontend renders the shell. Zustand stores own window, workspace, notification and settings state. Plain Three.js draws the 3D core behind the shell, reusing the approved mockup code. Shared types live in `shared/`.

**Tech Stack:** Node 24.22 (runs `.ts` natively, type stripping), Fastify 5, @fastify/websocket 11, @fastify/cookie 11, @fastify/static 10, React 19, Vite 8, TypeScript 5.9, Three.js 0.186, Zustand 5, Vitest 5, Playwright 1.64.

**Spec:** `docs/superpowers/specs/2026-10-29-e1-fundacao-design.md`

## Global Constraints

- Node `>=24` only. The server runs as `node server/index.ts` with no build step. Server and shared code must use only *erasable* TypeScript: no `enum`, no `namespace`, no parameter properties.
- Every relative import includes its extension (`./db.ts`, `./Window.tsx`).
- The server listens on host `127.0.0.1`, port `7777`. The Vite dev server uses port `5173`.
- Auth cookie name `devhub`, `HttpOnly`, `SameSite=Strict`, path `/`. Every `/api/*` route and `/ws` requires it. Token exchange happens at `GET /auth?t=<token>`.
- Allowed origins: `http://127.0.0.1:<port>`, `http://localhost:<port>` (port 7777 by default, overridable with `DEVHUB_PORT`), `http://127.0.0.1:5173` and `http://localhost:5173`. A mutating request or `/ws` upgrade with any other `Origin` header gets 403.
- Palette tokens: `--y:#fcee0a`, `--cyan:#00e5f5`, `--red:#ff4d6d`, `--red2:#c9184a`, `--bg:#07020a`, `--txt:#f1ecee`, `--sub:#b3a9ad`. Never use dark red as body text.
- Fonts: Chakra Petch (headings, buttons) and JetBrains Mono (body). Body text is at least 13px and labels at least 11px, with letter-spacing of at most 1px.
- Window geometry is stored as fractions (0–1) of the desktop area. The minimum window size is 320×200 px.
- The layout auto-saves 500 ms after the last change. The last workspace cannot be deleted. The default volume is 0.3.
- UI copy is in Brazilian Portuguese. Code identifiers and comments are in English.
- Pinned dependency versions are listed in Task 1. Do not add dependencies beyond them without updating this plan.

## File Map

```
devhub/
  package.json, tsconfig.json, vitest.config.ts, playwright.config.ts
  shared/types.ts                 shared types + DEFAULT_SETTINGS
  server/
    config.ts                     token/port in data/config.json
    db.ts                         openDb + migrations + seed
    repo.ts                       settings/workspaces/windows/notifications queries
    bus.ts                        typed event bus
    app.ts                        buildApp: cookie auth, origin guard, /auth, /api/health
    routes.ts                     REST routes
    telemetry.ts                  CPU/RAM sampler
    ws.ts                         /ws endpoint
    system.ts                     autostart check (schtasks)
    index.ts                      entry: wiring, static files, listen
  web/
    index.html, vite.config.ts
    src/main.tsx, src/App.tsx, src/styles.css
    src/lib/api.ts, ws.ts, live.ts, sound.ts, motion.ts, waitFor.ts
    src/shell/transitions.ts, fx.ts
    src/wm/geometry.ts, snap.ts, store.ts, Window.tsx, Desktop.tsx
    src/workspaces/persist.ts, store.ts, WorkspaceTabs.tsx
    src/actions/fuzzy.ts, registry.ts, CommandPalette.tsx
    src/notify/store.ts, Toasts.tsx
    src/settings/store.ts
    src/telemetry/store.ts
    src/apps/registry.tsx, Settings.tsx, Notifications.tsx, About.tsx, Placeholder.tsx, icons.tsx
    src/shell/Shell.tsx, Dock.tsx, Topbar.tsx, Sweep.tsx, ConnectionOverlay.tsx, shortcuts.ts
    src/scene/quality.ts, camera.ts, CoreScene.ts, SceneHost.tsx, store.ts
    src/boot/checks.ts, Boot.tsx
  scripts/restart-policy.ts, supervisor.ts, autostart-install.ps1, autostart-remove.ps1
  tests/unit/**                   Vitest
  tests/e2e/**                    Playwright
  docs/checklist-manual.md, README.md
```

## Tasks

| File | Tasks |
|---|---|
| `01-servidor.md` | 1 Scaffold + config · 2 Banco + repo · 3 App + auth · 4 Rotas REST · 5 WebSocket + telemetria · 6 Entrada do servidor |
| `02-shell.md` | 7 Base web · 8 Geometria + encaixe · 9 Store de janelas · 10 Espaços + persistência · 11 Ações + paleta · 12 Stores ao vivo · 13 Apps · 14 Componentes do shell |
| `03-cena-boot.md` | 15 Lógica de qualidade + câmera · 16 Cena 3D · 17 Boot + composição final |
| `04-autostart-e2e.md` | 18 Supervisor + autostart · 19 Testes e2e · 20 Checklist, README e verificação final |

Execute the tasks in order. Each task ends with a commit.
