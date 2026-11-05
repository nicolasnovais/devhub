# DEVHUB OS · E4a Git & Deploy — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the daily git flow into the OS (status, side-by-side diff, stage by file and hunk, commit, push, pull, fetch, branches, history), show Vercel deployments, and track pending Supabase migrations, with a server-side lock against accidental production pushes.

**Architecture:** `server/git/` wraps `git` through one spawn helper with a per-repository write queue. `server/deploy/` holds a DPAPI token store, a read-only Vercel client, a poller and a migrations reader. The web side adds one Git & Deploy app with a Zustand store and four tabs. Every route resolves the project through the E2 registry.

**Tech Stack:** The E3 stack (Node 24 with native TS, Fastify 5, node:sqlite, React 19, Vite 8, Zustand 5, Vitest 5, Playwright 1.64, `@codemirror/merge`). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-05-e4a-git-deploy-design.md`. Task 1 adds section 10 ("Ajustes feitos ao escrever o plano"). Where it conflicts with earlier sections, section 10 wins.

## Global Constraints

- All E1, E2 and E3 constraints still apply: erasable TypeScript only on the server (no `enum`, `namespace` or parameter properties); every relative import has its extension; UI copy in Brazilian Portuguese, code and comments in English; body text at least 13px; JSON body schemas use `additionalProperties: { not: {} }` (the `strict` constant in `server/projects/routes.ts`).
- No new dependency.
- `git` runs only through `server/git/run.ts`: argument arrays, `--` before paths, `--literal-pathspecs` when paths are passed (Next.js has files like `[id].tsx`).
- Never pass `--force`, `--force-with-lease`, `--no-verify` or `--amend`. Task 5 has a test that greps `server/git` for them.
- Timeouts: read 5 s, stage 30 s, commit and network 120 s.
- Network operations set `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never`.
- The Vercel token never reaches the client, a log, a command line or `settings`.
- No test touches a real repository of the user. Tests use `mkdtempSync` folders and a local bare remote. **Never push varzeapro.**
- Commits end with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Stay on branch `e4-git-deploy`. Do not push.

## Commands

- Unit: `npx vitest run <path>`; all: `npm test`
- Types: `npm run typecheck`
- E2E: `npm run test:e2e`

## Files

1. `01-servidor-git.md`: Tasks 1–6
2. `02-servidor-deploy.md`: Tasks 7–10
3. `03-app-git.md`: Tasks 11–13
4. `04-deploy-e2e.md`: Tasks 14–15
