import type { ClaudeQuery } from './manager.ts';

const say = (text: string) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });

/** Used only by the E2E server, through DEVHUB_CLAUDE_FAKE. Never touches the real Claude or the disk. */
export const fakeQuery: ClaudeQuery = async function* ({ prompt, options }) {
  yield { type: 'system', subtype: 'init', session_id: 'fake-session' };
  if (prompt.includes('comando')) {
    const r = await options.canUseTool('Bash', { command: 'echo devhub' }, { signal: options.abortController.signal });
    yield say(r.behavior === 'allow' ? 'Comando aprovado.' : 'Comando negado.');
  } else {
    yield { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Resposta ' } } };
    yield say(`Resposta para: ${prompt}`);
  }
  yield { type: 'result', subtype: 'success', is_error: false };
};
