import { beforeEach, describe, expect, it } from 'vitest';
import { createClaudeManager, type ClaudeQuery, type QueryArgs } from '../../../../server/claude/manager.ts';
import { AUTO_TOOLS, SHELL_TOOLS, describeTool } from '../../../../server/claude/permissions.ts';
import { openDb, type Db } from '../../../../server/db.ts';
import * as repo from '../../../../server/repo.ts';
import type { ClaudeApproval, ClaudeEvent, WsEvent } from '../../../../shared/types.ts';

const P = 'C:/p/a';
const init = (id = 's1') => ({ type: 'system', subtype: 'init', session_id: id });
const delta = (text: string) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
const say = (text: string) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const done = { type: 'result', subtype: 'success', is_error: false };

/** Each turn is a function that gets the query arguments and yields SDK messages. */
type Turn = (a: QueryArgs) => AsyncGenerator<unknown>;

let db: Db;
let events: ClaudeEvent[];
let calls: QueryArgs[];
let logged: unknown[];
let notes: string[];
beforeEach(() => {
  db = openDb(':memory:');
  events = [];
  calls = [];
  logged = [];
  notes = [];
});

function setup(turn: Turn) {
  const query: ClaudeQuery = (a) => {
    calls.push(a);
    return turn(a);
  };
  return createClaudeManager({
    db, query,
    emit: (e: WsEvent) => { if (e.type === 'claude:event') events.push(e.data); },
    log: (e) => logged.push(e),
    notify: (title) => notes.push(title),
  });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const until = async (fn: () => boolean) => {
  for (let i = 0; i < 200 && !fn(); i++) await tick();
  expect(fn()).toBe(true);
};
const approvalOf = (m: ReturnType<typeof setup>, id: string): ClaudeApproval | null => m.detail(id)!.approval;
const hold = () => {
  let open!: () => void;
  const wait = new Promise<void>((r) => { open = r; });
  return { wait, open };
};

describe('turns', () => {
  it('streams text, saves the answer and returns to idle', async () => {
    const m = setup(async function* () {
      yield init();
      yield delta('Ol');
      yield delta('á');
      yield say('Olá');
      yield done;
    });
    const c = m.create(P);
    expect(m.send(c.id, 'Oi Claude')).toBe('ok');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    expect(events.filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text)).toEqual(['Ol', 'á']);
    const d = m.detail(c.id)!;
    expect(d.messages.map((x) => [x.kind, x.body])).toEqual([['user', 'Oi Claude'], ['assistant', 'Olá']]);
    expect(d.chat.title).toBe('Oi Claude');
    expect(d.partial).toBe('');
  });

  it('runs in the project and resumes the saved session', async () => {
    const m = setup(async function* () {
      yield init('sess');
      yield done;
    });
    const c = m.create(P);
    m.send(c.id, 'um');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    m.send(c.id, 'dois');
    await until(() => calls.length === 2 && m.detail(c.id)!.chat.state === 'idle');
    expect(calls[0].options).toMatchObject({ cwd: P, includePartialMessages: true, permissionMode: 'default', settingSources: ['user', 'project'] });
    expect(calls[0].options.resume).toBeUndefined();
    expect(calls[1].options.resume).toBe('sess');
    expect(calls[0].options.allowedTools).toEqual([...AUTO_TOOLS]);
  });

  it('refuses a second message during a turn and a fourth running chat', async () => {
    const h = hold();
    const m = setup(async function* () {
      await h.wait;
      yield done;
    });
    const [a, b, c, d] = [m.create(P), m.create(P), m.create(P), m.create(P)];
    expect(m.send(a.id, 'x')).toBe('ok');
    expect(m.send(a.id, 'y')).toBe('busy');
    m.send(b.id, 'x');
    m.send(c.id, 'x');
    expect(m.send(d.id, 'x')).toBe('limit');
    h.open();
    await until(() => m.list().every((x) => x.state === 'idle'));
    expect(m.send(d.id, 'x')).toBe('ok');
    await until(() => m.detail(d.id)!.chat.state === 'idle');
  });

  it('records automatic tools', async () => {
    const m = setup(async function* () {
      yield { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'a.ts' } }, { type: 'tool_use', name: 'Bash', input: { command: 'x' } }] } };
      yield done;
    });
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    const tools = m.detail(c.id)!.messages.filter((x) => x.kind === 'tool').map((x) => JSON.parse(x.body));
    expect(tools).toEqual([{ tool: 'Read', summary: 'a.ts', result: 'auto' }]);
  });
});

describe('approvals', () => {
  const asking = (tool: string, input: Record<string, unknown>): Turn => async function* (a) {
    const r = await a.options.canUseTool(tool, input, { signal: new AbortController().signal });
    yield say(JSON.stringify(r));
    yield done;
  };

  it('holds a tool until the user allows it', async () => {
    const m = setup(asking('Bash', { command: 'npm test' }));
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => approvalOf(m, c.id) !== null);
    const a = approvalOf(m, c.id)!;
    expect(a).toMatchObject({ tool: 'Bash', detail: 'npm test', allowChat: false });
    expect(m.detail(c.id)!.chat.state).toBe('waiting');
    expect(notes).toEqual(['Claude pede aprovação']);
    expect(m.decide(c.id, a.requestId, 'once')).toBe('ok');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    expect(m.detail(c.id)!.messages.at(-1)!.body).toContain('"behavior":"allow"');
    expect(JSON.parse(m.detail(c.id)!.messages.find((x) => x.kind === 'tool')!.body)).toMatchObject({ tool: 'Bash', result: 'approved' });
  });

  it('tells the model when the user denies', async () => {
    const m = setup(asking('Bash', { command: 'rm x' }));
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => approvalOf(m, c.id) !== null);
    m.decide(c.id, approvalOf(m, c.id)!.requestId, 'deny');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    expect(m.detail(c.id)!.messages.at(-1)!.body).toContain('Negado pelo usuário.');
  });

  it('remembers Write for the chat, and only for it', async () => {
    const m = setup(asking('Write', { file_path: 'a.txt', content: 'oi' }));
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => approvalOf(m, c.id) !== null);
    expect(approvalOf(m, c.id)!.allowChat).toBe(true);
    m.decide(c.id, approvalOf(m, c.id)!.requestId, 'chat');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    m.send(c.id, 'de novo');
    await until(() => calls.length === 2 && m.detail(c.id)!.chat.state === 'idle');
    expect(approvalOf(m, c.id)).toBeNull();
    const other = m.create(P);
    m.send(other.id, 'x');
    await until(() => approvalOf(m, other.id) !== null);
    m.stop(other.id);
    await until(() => m.detail(other.id)!.chat.state === 'idle');
  });

  it('refuses the chat decision for a command and an unknown request', async () => {
    const m = setup(asking('Bash', { command: 'x' }));
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => approvalOf(m, c.id) !== null);
    const a = approvalOf(m, c.id)!;
    expect(m.decide(c.id, a.requestId, 'chat')).toBe('invalid');
    expect(m.decide(c.id, 'nope', 'once')).toBe('stale');
    expect(approvalOf(m, c.id)).not.toBeNull();
    m.stop(c.id);
    await until(() => m.detail(c.id)!.chat.state === 'idle');
  });

  it('denies the pending request on stop and aborts the turn', async () => {
    const m = setup(asking('Bash', { command: 'x' }));
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => approvalOf(m, c.id) !== null);
    expect(m.stop(c.id)).toBe(true);
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    expect(calls[0].options.abortController.signal.aborted).toBe(true);
    expect(m.detail(c.id)!.messages.at(-1)!.body).toContain('Negado pelo usuário.');
  });
});

describe('failures', () => {
  const thrower = (message: string): Turn => async function* () {
    yield init();
    throw new Error(message);
  };

  it('asks for a login with fixed text', async () => {
    const m = setup(thrower('Invalid API key · Please run /login'));
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    expect(m.detail(c.id)!.messages.at(-1)).toMatchObject({ kind: 'error', body: 'Entre no Claude Code com `claude` no terminal do DEVHUB.' });
  });

  it('marks usage limits', async () => {
    const m = setup(thrower('Claude usage limit reached'));
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    expect(m.detail(c.id)!.messages.at(-1)!.body).toBe('Limite de uso do Claude atingido. Tente mais tarde.');
  });

  it('keeps raw errors in the log and accepts a new message', async () => {
    const m = setup(thrower('segfault at 0x0 secret detail'));
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    const last = m.detail(c.id)!.messages.at(-1)!;
    expect(last).toMatchObject({ kind: 'error', body: 'O Claude parou com um erro. Tente de novo.' });
    expect(logged).toHaveLength(1);
    expect(m.send(c.id, 'de novo')).toBe('ok');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
  });

  it('treats an error result as a failure', async () => {
    const m = setup(async function* () {
      yield { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['boom'] };
    });
    const c = m.create(P);
    m.send(c.id, 'x');
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    expect(m.detail(c.id)!.messages.at(-1)!.kind).toBe('error');
  });

  it('does not report an aborted turn as an error', async () => {
    const h = hold();
    const m = setup(async function* (a) {
      await h.wait;
      if (a.options.abortController.signal.aborted) throw new Error('aborted');
      yield done;
    });
    const c = m.create(P);
    m.send(c.id, 'x');
    m.stop(c.id);
    h.open();
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    expect(m.detail(c.id)!.messages.some((x) => x.kind === 'error')).toBe(false);
  });
});

describe('chats', () => {
  it('reads saved chats back and removes only idle ones', async () => {
    const h = hold();
    const m = setup(async function* () {
      await h.wait;
      yield done;
    });
    const c = m.create(P);
    m.send(c.id, 'x');
    expect(m.remove(c.id)).toBe('busy');
    h.open();
    await until(() => m.detail(c.id)!.chat.state === 'idle');
    const next = setup(async function* () {});
    expect(next.list().map((x) => x.id)).toEqual([c.id]);
    expect(next.remove(c.id)).toBe('ok');
    expect(repo.listClaudeChats(db)).toEqual([]);
    expect(next.remove('nope')).toBe('not_found');
  });
});

describe('describeTool', () => {
  it('shows the full command and the edit', () => {
    expect(describeTool('Bash', { command: 'npm test -- --run' })).toEqual({ summary: 'npm test -- --run', detail: 'npm test -- --run' });
    expect(describeTool('PowerShell', { command: 'git status\ngit log', description: 'x' })).toEqual({ summary: 'git status', detail: 'git status\ngit log' });
    expect(describeTool('Edit', { file_path: 'a.ts', old_string: 'x', new_string: 'y' }).detail).toBe('a.ts\n- x\n+ y');
    expect(describeTool('Write', { file_path: 'a.ts', content: 'oi' })).toEqual({ summary: 'a.ts', detail: 'a.ts\noi' });
    expect(describeTool('Outro', { a: 1 }).detail).toBe('{"a":1}');
  });
});

describe('shell commands', () => {
  it('sends every shell command to the approval card, even one the CLI calls read-only', async () => {
    const m = setup(async function* () { yield init(); yield done; });
    const c = m.create(P);
    m.send(c.id, 'oi');
    await until(() => m.detail(c.id)!.chat.state === 'idle' && calls.length === 1);
    const [matcher] = calls[0].options.hooks.PreToolUse;
    expect(new RegExp(`^(${matcher.matcher})$`).test('PowerShell')).toBe(true);
    expect(new RegExp(`^(${matcher.matcher})$`).test('Bash')).toBe(true);
    expect(new RegExp(`^(${matcher.matcher})$`).test('Read')).toBe(false);
    expect(await matcher.hooks[0]()).toEqual({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } });
  });

  it('never offers a whole-chat approval for a shell command', async () => {
    for (const tool of SHELL_TOOLS) {
      const gate = hold();
      const m = setup(async function* (a) {
        yield init();
        await a.options.canUseTool(tool, { command: 'git status' }, { signal: a.options.abortController.signal });
        gate.open();
        yield done;
      });
      const c = m.create(P);
      m.send(c.id, 'oi');
      await until(() => approvalOf(m, c.id) !== null);
      const a = approvalOf(m, c.id)!;
      expect(a).toMatchObject({ tool, summary: 'git status', detail: 'git status', allowChat: false });
      expect(m.decide(c.id, a.requestId, 'chat')).toBe('invalid');
      m.decide(c.id, a.requestId, 'deny');
      await gate.wait;
    }
  });
});
