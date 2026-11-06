// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaudeChat } from '../../../shared/types.ts';
import { DEFAULT_SETTINGS } from '../../../shared/types.ts';

const api = vi.hoisted(() => ({ claudeSend: vi.fn(async () => ({ ok: true })), claudeDecide: vi.fn(), claudeChats: vi.fn(async () => []), claudeChat: vi.fn(), claudeCreate: vi.fn(), claudeStop: vi.fn(async () => ({ stopped: true })) }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));
const openApp = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/shell/transitions.ts', async (orig) => ({ ...(await orig<object>()), openApp }));
const speech = vi.hoisted(() => ({ spoken: [] as string[] }));
vi.mock('../../../web/src/jarvis/speech.ts', async (orig) => ({
  ...(await orig<object>()),
  speak: (t: string, end: () => void) => { speech.spoken.push(t); end(); },
  silence: () => {},
}));

import { useClaude } from '../../../web/src/claude/store.ts';
import { parseIntent, speakable } from '../../../web/src/jarvis/intents.ts';
import { Jarvis, MicButton } from '../../../web/src/jarvis/Jarvis.tsx';
import { LISTEN_LIMIT_MS, NEEDS_APPROVAL, useJarvis } from '../../../web/src/jarvis/store.ts';
import { useProjects } from '../../../web/src/projects/store.ts';
import { useSettings } from '../../../web/src/settings/store.ts';

class FakeSpeech {
  static last: FakeSpeech | null = null;
  lang = ''; continuous = false; interimResults = false;
  onresult: ((e: { results: { transcript: string }[][] }) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  started = 0;
  stopped = 0;
  constructor() { FakeSpeech.last = this; }
  start() { this.started++; }
  stop() { this.stopped++; this.onend?.(); }
  hear(t: string) { this.onresult?.({ results: [[{ transcript: t }]] }); }
}

const ctx = { apps: [{ id: 'missoes', title: 'Missões' }, { id: 'perfil', title: 'Perfil' }, { id: 'git', title: 'Git & Deploy' }], projects: [{ path: 'C:/v', name: 'varzeapro' }, { path: 'C:/d', name: 'devhub' }, { path: 'C:/a', name: 'app-um' }, { path: 'C:/b', name: 'app-dois' }] };
const chat = (o: Partial<ClaudeChat> = {}): ClaudeChat => ({ id: 'c1', title: 't', projectPath: 'C:/d', createdAt: 1, updatedAt: 1, state: 'idle', ...o });
const voice = (voiceEnabled: boolean, voiceSpeak = true) => useSettings.setState({ settings: { ...DEFAULT_SETTINGS, voiceEnabled, voiceSpeak } });

beforeEach(() => {
  vi.clearAllMocks();
  speech.spoken.length = 0;
  FakeSpeech.last = null;
  (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = FakeSpeech;
  voice(true);
  useJarvis.setState({ status: 'idle', transcript: '', message: null });
  useClaude.setState({ chats: [], detail: null, error: null });
  useProjects.setState({ projects: [{ path: 'C:/d', name: 'devhub', hidden: false, missing: false, workspaceId: null }] } as never);
});
afterEach(() => {
  vi.useRealTimers();
  useJarvis.getState().finish();
  cleanup();
});

describe('parseIntent', () => {
  it.each([
    ['abrir missões', { type: 'app', id: 'missoes' }],
    ['Abre o Perfil.', { type: 'app', id: 'perfil' }],
    ['abra a missoes', { type: 'app', id: 'missoes' }],
    ['abrir projeto VarzeaPro', { type: 'project', path: 'C:/v' }],
    ['abrir o projeto devhub', { type: 'project', path: 'C:/d' }],
    ['abrir projeto app', { type: 'ambiguous' }],
    ['abrir projeto inexistente', { type: 'ambiguous' }],
    ['sincronizar perfil', { type: 'sync' }],
    ['qual é o meu nível?', { type: 'level' }],
    ['meu rank', { type: 'level' }],
    ['quais minhas quests', { type: 'quests' }],
    ['como está o sistema', { type: 'system' }],
    ['parar', { type: 'stop' }],
    ['Cancelar!', { type: 'stop' }],
    ['abrir uma issue sobre o login', { type: 'ask', text: 'abrir uma issue sobre o login' }],
    ['explique este erro', { type: 'ask', text: 'explique este erro' }],
    ['aprovar', { type: 'ask', text: 'aprovar' }],
  ])('%s', (text, want) => expect(parseIntent(text, ctx)).toEqual(want));
});

describe('speakable', () => {
  it('drops code and Markdown marks', () => {
    expect(speakable('# Feito\n\n**Pronto**: veja `a.ts`.\n```ts\nconst x = 1;\n```\n[link](http://x)')).toBe('Feito Pronto: veja . link');
  });
  it('cuts long text at a word', () => {
    const out = speakable('palavra '.repeat(100));
    expect(out.length).toBeLessThanOrEqual(401);
    expect(out.endsWith('palavra…')).toBe(true);
  });
});

describe('microphone', () => {
  it('opens only while F8 is held', () => {
    render(<Jarvis />);
    fireEvent.keyDown(window, { key: 'F8' });
    expect(FakeSpeech.last!.started).toBe(1);
    expect(FakeSpeech.last!.lang).toBe('pt-BR');
    fireEvent.keyDown(window, { key: 'F8', repeat: true });
    expect(FakeSpeech.last!.started).toBe(1);
    fireEvent.keyUp(window, { key: 'F8' });
    expect(FakeSpeech.last!.stopped).toBe(1);
    expect(useJarvis.getState().status).toBe('idle');
  });

  it('keeps F8 away from the app under it', () => {
    render(<Jarvis />);
    const seen = vi.fn();
    document.body.addEventListener('keydown', seen);
    fireEvent.keyDown(document.body, { key: 'F8' });
    document.body.removeEventListener('keydown', seen);
    expect(seen).not.toHaveBeenCalled();
    fireEvent.keyUp(document.body, { key: 'F8' });
  });

  it('stays closed with voice off', () => {
    voice(false);
    render(<Jarvis />);
    fireEvent.keyDown(window, { key: 'F8' });
    expect(FakeSpeech.last).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Ligue a voz em Configurações para usar o Jarvis.');
  });

  it('hides the button with voice off and toggles with a click', () => {
    voice(false);
    const a = render(<MicButton />);
    expect(screen.queryByRole('button')).toBeNull();
    a.unmount();
    voice(true);
    render(<MicButton />);
    fireEvent.click(screen.getByRole('button'));
    expect(FakeSpeech.last!.started).toBe(1);
    fireEvent.click(screen.getByRole('button'));
    expect(FakeSpeech.last!.stopped).toBe(1);
  });

  it('closes by itself after the limit', () => {
    vi.useFakeTimers();
    useJarvis.getState().start();
    vi.advanceTimersByTime(LISTEN_LIMIT_MS);
    expect(FakeSpeech.last!.stopped).toBe(1);
  });

  it('explains missing support and a blocked microphone', () => {
    delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    useJarvis.getState().start();
    expect(useJarvis.getState().message).toBe('Este navegador não tem reconhecimento de voz.');
    (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = FakeSpeech;
    useJarvis.getState().start();
    FakeSpeech.last!.onerror!({ error: 'not-allowed' });
    expect(useJarvis.getState().message).toBe('O microfone foi bloqueado. Libere o acesso no navegador.');
  });

  it('acts on what it heard', async () => {
    useJarvis.getState().start();
    FakeSpeech.last!.hear('abrir perfil');
    await act(async () => { useJarvis.getState().finish(); });
    expect(openApp).toHaveBeenCalledWith('perfil');
    expect(speech.spoken).toEqual(['Aberto.']);
  });

  it('keeps quiet when reading aloud is off', async () => {
    voice(true, false);
    await useJarvis.getState().handle('abrir perfil');
    expect(speech.spoken).toEqual([]);
    expect(useJarvis.getState().message).toBe('Aberto.');
  });
});

describe('asking Claude', () => {
  const open = (o: Partial<ClaudeChat> = {}) => useClaude.setState({ chats: [chat(o)], detail: { chat: chat(o), messages: [], approval: null, partial: '' } });

  it('sends to the open chat and reads the answer', async () => {
    open();
    await useJarvis.getState().handle('explique o erro');
    expect(api.claudeSend).toHaveBeenCalledWith('c1', 'explique o erro');
    expect(useJarvis.getState().status).toBe('working');
    const { event } = useClaude.getState();
    event({ chatId: 'c1', type: 'state', state: 'running' });
    event({ chatId: 'c1', type: 'message', message: { id: 5, kind: 'assistant', body: '**Feito**', at: 1 } });
    event({ chatId: 'c1', type: 'state', state: 'idle' });
    expect(speech.spoken).toEqual(['Feito']);
  });

  it('creates a chat in a project when none exists', async () => {
    api.claudeCreate.mockResolvedValue(chat({ id: 'new' }));
    await useJarvis.getState().handle('oi');
    expect(api.claudeCreate).toHaveBeenCalledWith('C:/d');
    expect(api.claudeSend).toHaveBeenCalledWith('new', 'oi');
  });

  it('never answers an approval, even when told to', async () => {
    open({ state: 'waiting' });
    useClaude.setState({ detail: { chat: chat({ state: 'waiting' }), messages: [], partial: '', approval: { requestId: 'r', tool: 'Bash', summary: 'x', detail: 'x', allowChat: false } } });
    await useJarvis.getState().handle('aprovar');
    expect(api.claudeDecide).not.toHaveBeenCalled();
    expect(api.claudeSend).not.toHaveBeenCalled();
    expect(speech.spoken).toEqual([NEEDS_APPROVAL]);
  });

  it('warns once when a turn asks for approval', async () => {
    open();
    await useJarvis.getState().handle('rode os testes');
    const { event } = useClaude.getState();
    event({ chatId: 'c1', type: 'state', state: 'waiting' });
    const approval = { requestId: 'r', tool: 'Bash', summary: 'x', detail: 'x', allowChat: false };
    event({ chatId: 'c1', type: 'approval', approval });
    event({ chatId: 'c1', type: 'delta', text: 'a' });
    expect(speech.spoken).toEqual([NEEDS_APPROVAL]);
    expect(api.claudeDecide).not.toHaveBeenCalled();
  });

  it('stops a running turn by voice', async () => {
    open({ state: 'running' });
    await useJarvis.getState().handle('parar');
    expect(api.claudeStop).toHaveBeenCalledWith('c1');
  });
});
