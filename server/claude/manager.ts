import { randomUUID } from 'node:crypto';
import type { ClaudeApproval, ClaudeChat, ClaudeChatDetail, ClaudeDecision, ClaudeEvent, ClaudeMessage, ClaudeState, ClaudeTool, WsEvent } from '../../shared/types.ts';
import type { Db } from '../db.ts';
import * as repo from '../repo.ts';
import { AUTO_TOOLS, CHAT_TOOLS, SHELL_TOOLS, describeTool } from './permissions.ts';

const MAX_RUNNING = 3;
const TITLE_LENGTH = 60;
const DENIED = 'Negado pelo usuário.';

type HookAnswer = { hookSpecificOutput: { hookEventName: 'PreToolUse'; permissionDecision: 'ask' } };
export type ToolAnswer = { behavior: 'allow'; updatedInput: Record<string, unknown> } | { behavior: 'deny'; message: string };
export type QueryArgs = {
  prompt: string;
  options: {
    cwd: string;
    resume?: string;
    includePartialMessages: true;
    permissionMode: 'default';
    settingSources: ('user' | 'project')[];
    allowedTools: string[];
    hooks: { PreToolUse: { matcher: string; hooks: (() => Promise<HookAnswer>)[] }[] };
    abortController: AbortController;
    canUseTool(name: string, input: Record<string, unknown>, o: { signal: AbortSignal }): Promise<ToolAnswer>;
  };
};
/** The part of the Agent SDK this module uses. Tests and the E2E server replace it. */
export type ClaudeQuery = (a: QueryArgs) => AsyncIterable<unknown>;

export type ClaudeDeps = {
  db: Db;
  query: ClaudeQuery;
  emit(e: WsEvent): void;
  notify(title: string, body: string): void;
  log?(e: unknown): void;
};
export type ClaudeManager = ReturnType<typeof createClaudeManager>;

type Pending = { approval: ClaudeApproval; resolve(decision: ClaudeDecision): void };
type Live = { state: ClaudeState; partial: string; abort: AbortController; pending: Pending | null };
type SdkBlock = { type: string; text?: string; name?: string; input?: Record<string, unknown> };
type SdkMessage = {
  type: string; subtype?: string; session_id?: string; is_error?: boolean;
  event?: { type: string; delta?: { type: string; text?: string } };
  message?: { content?: SdkBlock[] | string };
};

/** Claude Code runs commands it judges read-only without calling canUseTool. This hook sends them to the card too. */
const ASK_FOR_COMMANDS: QueryArgs['options']['hooks'] = {
  PreToolUse: [{ matcher: SHELL_TOOLS.join('|'), hooks: [async () => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } })] }],
};

/** Fixed pt-BR text. The raw message stays in the server log. */
function failureText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (/login|api key|unauthorized|authentication|\b401\b/i.test(raw)) return 'Entre no Claude Code com `claude` no terminal do DEVHUB.';
  if (/usage limit|rate.?limit|\b429\b/i.test(raw)) return 'Limite de uso do Claude atingido. Tente mais tarde.';
  return 'O Claude parou com um erro. Tente de novo.';
}

export function createClaudeManager(d: ClaudeDeps) {
  const log = d.log ?? ((e: unknown) => console.error('DEVHUB: Claude', e));
  const live = new Map<string, Live>();
  /** Tools approved for a chat. Kept in memory on purpose: a restart asks again. */
  const trusted = new Map<string, Set<string>>();

  const send = (e: ClaudeEvent) => d.emit({ type: 'claude:event', data: e });
  const stateOf = (id: string): ClaudeState => live.get(id)?.state ?? 'idle';
  const setState = (id: string, l: Live, state: ClaudeState) => {
    l.state = state;
    send({ chatId: id, type: 'state', state });
  };
  const view = (r: repo.ClaudeChatRow): ClaudeChat => ({ id: r.id, title: r.title, projectPath: r.projectPath, createdAt: r.createdAt, updatedAt: r.updatedAt, state: stateOf(r.id) });
  const record = (id: string, kind: ClaudeMessage['kind'], body: string) => send({ chatId: id, type: 'message', message: repo.addClaudeMessage(d.db, id, kind, body) });
  const recordTool = (id: string, t: ClaudeTool) => record(id, 'tool', JSON.stringify(t));

  const ask = (id: string, l: Live, tool: string, input: Record<string, unknown>): Promise<ClaudeDecision> => new Promise((resolve) => {
    const approval: ClaudeApproval = { requestId: randomUUID(), tool, ...describeTool(tool, input), allowChat: CHAT_TOOLS.has(tool) };
    l.pending = { approval, resolve };
    setState(id, l, 'waiting');
    send({ chatId: id, type: 'approval', approval });
    try {
      d.notify('Claude pede aprovação', `${tool}: ${approval.summary}`.slice(0, 200));
    } catch (e) {
      log(e);
    }
  });

  const canUseTool = (id: string, l: Live): QueryArgs['options']['canUseTool'] => async (tool, input) => {
    const { summary } = describeTool(tool, input);
    if (trusted.get(id)?.has(tool)) {
      recordTool(id, { tool, summary, result: 'approved' });
      return { behavior: 'allow', updatedInput: input };
    }
    const decision = await ask(id, l, tool, input);
    if (decision === 'deny') {
      recordTool(id, { tool, summary, result: 'denied' });
      return { behavior: 'deny', message: DENIED };
    }
    if (decision === 'chat') trusted.set(id, (trusted.get(id) ?? new Set()).add(tool));
    recordTool(id, { tool, summary, result: 'approved' });
    return { behavior: 'allow', updatedInput: input };
  };

  const handle = (id: string, l: Live, m: SdkMessage) => {
    if (m.type === 'system' && m.subtype === 'init' && m.session_id) repo.setClaudeSession(d.db, id, m.session_id);
    if (m.type === 'stream_event' && m.event?.type === 'content_block_delta' && m.event.delta?.type === 'text_delta' && m.event.delta.text) {
      l.partial += m.event.delta.text;
      send({ chatId: id, type: 'delta', text: m.event.delta.text });
    }
    if (m.type === 'assistant' && Array.isArray(m.message?.content)) {
      for (const b of m.message.content) {
        if (b.type === 'text' && b.text) {
          l.partial = '';
          record(id, 'assistant', b.text);
        }
        if (b.type === 'tool_use' && b.name && AUTO_TOOLS.includes(b.name)) recordTool(id, { tool: b.name, summary: describeTool(b.name, b.input ?? {}).summary, result: 'auto' });
      }
    }
    if (m.type === 'result' && (m.is_error || m.subtype !== 'success')) throw new Error(`result ${m.subtype}: ${JSON.stringify(m)}`);
  };

  const turn = async (id: string, l: Live, prompt: string, cwd: string, resume: string | null) => {
    try {
      const stream = d.query({
        prompt,
        options: {
          cwd, ...(resume ? { resume } : {}), includePartialMessages: true, permissionMode: 'default', settingSources: ['user', 'project'],
          allowedTools: [...AUTO_TOOLS], hooks: ASK_FOR_COMMANDS, abortController: l.abort, canUseTool: canUseTool(id, l),
        },
      });
      for await (const m of stream) handle(id, l, m as SdkMessage);
    } catch (e) {
      if (!l.abort.signal.aborted) {
        log(e);
        record(id, 'error', failureText(e));
      }
    } finally {
      // Text cut by a stop or a failure would otherwise vanish on the next read.
      if (l.partial) record(id, 'assistant', l.partial);
      live.delete(id);
      send({ chatId: id, type: 'state', state: 'idle' });
    }
  };

  return {
    list: (): ClaudeChat[] => repo.listClaudeChats(d.db).map(view),
    create: (projectPath: string): ClaudeChat => view(repo.createClaudeChat(d.db, projectPath)),
    detail(id: string): ClaudeChatDetail | null {
      const r = repo.getClaudeChat(d.db, id);
      if (!r) return null;
      const l = live.get(id);
      return { chat: view(r), messages: repo.listClaudeMessages(d.db, id), approval: l?.pending?.approval ?? null, partial: l?.partial ?? '' };
    },
    send(id: string, text: string): 'ok' | 'not_found' | 'busy' | 'limit' {
      const r = repo.getClaudeChat(d.db, id);
      if (!r) return 'not_found';
      if (live.has(id)) return 'busy';
      if (live.size >= MAX_RUNNING) return 'limit';
      const first = repo.listClaudeMessages(d.db, id).length === 0;
      record(id, 'user', text);
      if (first) repo.setClaudeTitle(d.db, id, text.slice(0, TITLE_LENGTH));
      const l: Live = { state: 'running', partial: '', abort: new AbortController(), pending: null };
      live.set(id, l);
      send({ chatId: id, type: 'state', state: 'running' });
      void turn(id, l, text, r.projectPath, r.sdkSessionId);
      return 'ok';
    },
    decide(id: string, requestId: string, decision: ClaudeDecision): 'ok' | 'stale' | 'invalid' {
      const l = live.get(id);
      const p = l?.pending;
      if (!l || !p || p.approval.requestId !== requestId) return 'stale';
      if (decision === 'chat' && !p.approval.allowChat) return 'invalid';
      l.pending = null;
      send({ chatId: id, type: 'approval', approval: null });
      setState(id, l, 'running');
      p.resolve(decision);
      return 'ok';
    },
    stop(id: string): boolean {
      const l = live.get(id);
      if (!l) return false;
      l.abort.abort();
      const p = l.pending;
      l.pending = null;
      if (p) {
        send({ chatId: id, type: 'approval', approval: null });
        p.resolve('deny');
      }
      return true;
    },
    remove(id: string): 'ok' | 'not_found' | 'busy' {
      if (live.has(id)) return 'busy';
      trusted.delete(id);
      return repo.deleteClaudeChat(d.db, id) ? 'ok' : 'not_found';
    },
    /** Called on shutdown: the turn dies with the server, so nothing stays pending. */
    stopAll() {
      for (const id of [...live.keys()]) this.stop(id);
    },
  };
}
