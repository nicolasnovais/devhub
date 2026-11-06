# E6 Claude e Jarvis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Claude placeholder with a real Claude Code console with approvals, then add push-to-talk voice commands.

**Architecture:** A server manager runs one Agent SDK `query` per turn, resumes sessions by id, and streams `claude:event` over the WebSocket. Approvals are promises held by the manager and resolved by an HTTP route. The Jarvis lives only in the web client: it parses local intents and sends anything else to the console.

**Tech Stack:** `@anthropic-ai/claude-agent-sdk` 0.3.318, Fastify 5, node:sqlite, React 19, Zustand, Web Speech API, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-06-e6-claude-jarvis-design.md`

## Global Constraints

- Branch `e6-claude-jarvis`, stacked on `e5b-progressao`. Never merge or push without the user's approval.
- Voice never approves anything. Only `Edit` and `Write` accept "Aprovar nesta conversa".
- Voice stays off by default. The microphone opens only during F8 or after a click, for at most 30 s.
- Raw SDK text stays in the server log; the UI shows fixed pt-BR text.
- Tests never call the real Claude or a real microphone.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Data and types

**Files:** Modify `shared/types.ts`, `server/db.ts`, `server/repo.ts`, `server/routes.ts`; test `tests/unit/server/claude/repo.test.ts`.

**Produces:** `ClaudeChat`, `ClaudeMessage`, `ClaudeTool`, `ClaudeApproval`, `ClaudeChatDetail`, `ClaudeEvent`, WS event `claude:event`, settings `voiceEnabled`, `voiceSpeak`; repo `createClaudeChat`, `listClaudeChats`, `getClaudeChat`, `setClaudeSession`, `setClaudeTitle`, `deleteClaudeChat`, `addClaudeMessage`, `listClaudeMessages`.

- [ ] Write repo tests: create, list by `updated_at`, messages in order, delete cascades.
- [ ] Run them; expected FAIL.
- [ ] Add migration 8 with the two tables of spec 3.2, the types and the repo functions.
- [ ] Run them; expected PASS. Commit `feat(claude): add chat storage and types`.

### Task 2: Manager and permissions

**Files:** Create `server/claude/permissions.ts`, `server/claude/manager.ts`; test `tests/unit/server/claude/manager.test.ts`, `permissions.test.ts`.

**Consumes:** Task 1. **Produces:** `AUTO_TOOLS`, `CHAT_TOOLS`, `describeTool(name, input)`; `createClaudeManager(deps)` with `list`, `create`, `detail`, `send`, `decide`, `stop`, `remove`.

- [ ] Write tests with a scripted `query`: streaming deltas, saved assistant text, `session_id` saved and passed as `resume`, `busy` on a second send, `limit` on the fourth running chat, `Bash` waits and allow or deny resolve it, `chat` decision works for `Write` and is refused for `Bash`, stop denies the pending request, a thrown login error gives the fixed text, a thrown unknown error gives the generic text and logs the raw one.
- [ ] Run them; expected FAIL.
- [ ] Implement per spec 3.4 to 3.6.
- [ ] Run them; expected PASS. Commit `feat(claude): run turns with approvals`.

### Task 3: Routes and wiring

**Files:** Create `server/claude/routes.ts`, `server/claude/fake.ts`; modify `server/routes.ts`, `server/services.ts`, `server/index.ts`, `package.json`, `playwright.config.ts`; test `tests/unit/server/claude/routes.test.ts`.

- [ ] Write route tests: 400 for an unknown project, 409 for busy, 429 for limit, 404 for an unknown chat, 400 for a bad decision, 503 without the manager.
- [ ] Run them; expected FAIL.
- [ ] Implement routes. `npm i -E @anthropic-ai/claude-agent-sdk@0.3.318`. `index.ts` imports the SDK lazily; with `DEVHUB_CLAUDE_FAKE=1` it uses `fake.ts`, set only in `playwright.config.ts`.
- [ ] Run them; expected PASS. Commit `feat(claude): serve the console API`.

### Task 4: Console app

**Files:** Create `web/src/claude/store.ts`, `web/src/apps/Claude.tsx`; modify `web/src/apps/registry.tsx`, `web/src/lib/api.ts`, `web/src/lib/live.ts`, `web/src/apps/ProjectPanel.tsx`, `web/src/shell/shortcuts.ts`, `web/src/styles.css`; test `tests/unit/web/claude.test.tsx`.

**Produces:** `useClaude` with `load`, `open(id)`, `create(path)`, `send(text)`, `decide(decision)`, `stop()`, `event(e)`; `askClaude(text, projectPath)` for the Jarvis.

- [ ] Write tests: list, streaming text, saved message replaces the partial, approval buttons (and no chat button for `Bash`), Parar, sanitized Markdown.
- [ ] Run them; expected FAIL.
- [ ] Implement per spec 4.
- [ ] Run them; expected PASS. Commit `feat(claude): add the console app`.

### Task 5: Jarvis

**Files:** Create `web/src/jarvis/intents.ts`, `speech.ts`, `store.ts`, `Jarvis.tsx`; modify `web/src/shell/Shell.tsx`, `web/src/shell/Topbar.tsx`, `web/src/apps/Settings.tsx`, `web/src/styles.css`; test `tests/unit/web/jarvis.test.tsx`.

**Produces:** `parseIntent(text, ctx)` returning `{ type: 'app' | 'project' | 'sync' | 'level' | 'quests' | 'system' | 'stop' | 'ambiguous' | 'ask', ... }`; `speakable(markdown)`; `useJarvis` with `start`, `finish`, `handle(text)`.

- [ ] Write tests: phrase table with accents, tie gives `ambiguous`, `speakable` removes code and limits to 400 characters, F8 starts and stops, voice off keeps the microphone closed, the 30 s limit, unsupported speech shows the fixed text, "aprovar" is sent as text and never calls `decide`.
- [ ] Run them; expected FAIL.
- [ ] Implement per spec 5.
- [ ] Run them; expected PASS. Commit `feat(jarvis): add push-to-talk voice commands`.

### Task 6: E2E, checklist and gate

**Files:** Create `tests/e2e/e6.spec.ts`, `docs/e6-claude-jarvis.md`; modify `README.md`.

- [ ] E2E: a full chat with approval and denial on the fake engine; a simulated recognition opens an app.
- [ ] Write the pt-BR checklist.
- [ ] Back up `web/dist`, run `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, then restore it. Expected: all exit 0.
- [ ] Commit `test(claude): cover E6 end to end and add checklist`.
