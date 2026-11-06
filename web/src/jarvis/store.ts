import { create } from 'zustand';
import type { ClaudeChatDetail } from '../../../shared/types.ts';
import { APPS } from '../apps/registry.tsx';
import { useClaude } from '../claude/store.ts';
import { useProfile } from '../profile/store.ts';
import { activeProject } from '../projects/actions.ts';
import { openProject } from '../projects/open.ts';
import { useProjects } from '../projects/store.ts';
import { useSettings } from '../settings/store.ts';
import { openApp } from '../shell/transitions.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { parseIntent, speakable } from './intents.ts';
import { createRecognizer, silence, speak, type Recognizer } from './speech.ts';

export const LISTEN_LIMIT_MS = 30_000;
export const NEEDS_APPROVAL = 'Preciso da sua aprovação na tela.';

const ERRORS: Record<string, string> = {
  'not-allowed': 'O microfone foi bloqueado. Libere o acesso no navegador.',
  'service-not-allowed': 'O microfone foi bloqueado. Libere o acesso no navegador.',
  network: 'O reconhecimento de voz precisa de internet.',
  'audio-capture': 'Nenhum microfone encontrado.',
};

type Status = 'idle' | 'listening' | 'working' | 'speaking';
type JarvisStore = {
  status: Status;
  transcript: string;
  message: string | null;
  start(): void;
  finish(): void;
  toggle(): void;
  handle(text: string): Promise<void>;
  say(text: string): void;
};

let recognizer: Recognizer | null = null;
let limit: ReturnType<typeof setTimeout> | null = null;
let stopWatching: (() => void) | null = null;

const clearLimit = () => {
  if (limit) clearTimeout(limit);
  limit = null;
};

/** Sends the text as a normal message. Approvals stay on screen: nothing here can answer one. */
async function ask(text: string, say: (t: string) => void, set: (p: Partial<JarvisStore>) => void) {
  const claude = useClaude.getState();
  let chat = claude.detail?.chat ?? claude.chats[0] ?? null;
  if (chat && claude.detail?.chat.id !== chat.id) await claude.open(chat.id);
  if (!chat) {
    const project = activeProject() ?? useProjects.getState().projects.find((p) => !p.hidden && !p.missing);
    if (!project) return say('Abra um projeto antes de falar com o Claude.');
    const id = await claude.create(project.path);
    if (!id) return say('Não consegui abrir uma conversa.');
    chat = useClaude.getState().detail!.chat;
  }
  const now = useClaude.getState().detail!;
  if (now.approval) return say(NEEDS_APPROVAL);
  if (now.chat.state !== 'idle') return say('Ainda estou trabalhando nesta conversa.');
  openApp('claude');
  const id = chat.id;
  const lastBefore = now.messages.at(-1)?.id ?? 0;
  if (!(await claude.send(text))) return say('Não consegui enviar para o Claude.');
  set({ status: 'working' });
  let warned = false;
  // The state event can arrive before or after the HTTP answer, so idle alone does not mean finished.
  let started = false;
  stopWatching?.();
  const replies = (d: ClaudeChatDetail) => d.messages.filter((m) => m.id > lastBefore && m.kind !== 'user' && m.kind !== 'tool');
  const check = (d: ClaudeChatDetail | null) => {
    if (!d || d.chat.id !== id) return;
    if (d.approval && !warned) {
      warned = true;
      say(NEEDS_APPROVAL);
      set({ status: 'working' });
    }
    if (d.chat.state !== 'idle') {
      started = true;
      return;
    }
    if (!started && replies(d).length === 0) return;
    off();
    stopWatching = null;
    const answer = replies(d).at(-1);
    say(answer ? speakable(answer.body) || 'Pronto.' : 'Pronto.');
  };
  const off = useClaude.subscribe((s) => check(s.detail));
  stopWatching = off;
  check(useClaude.getState().detail);
}

export const useJarvis = create<JarvisStore>((set, get) => ({
  status: 'idle', transcript: '', message: null,

  start() {
    if (recognizer) return;
    silence();
    if (!useSettings.getState().settings.voiceEnabled) return set({ message: 'Ligue a voz em Configurações para usar o Jarvis.' });
    let text = '';
    const rec = createRecognizer({
      onText: (t) => {
        text = t;
        set({ transcript: t });
      },
      onError: (code) => {
        if (code !== 'aborted' && code !== 'no-speech') set({ message: ERRORS[code] ?? 'O reconhecimento de voz falhou.' });
      },
      onEnd: () => {
        clearLimit();
        recognizer = null;
        set({ status: 'idle' });
        if (text) void get().handle(text);
      },
    });
    if (!rec) return set({ message: 'Este navegador não tem reconhecimento de voz.' });
    recognizer = rec;
    set({ status: 'listening', transcript: '', message: null });
    try {
      rec.start();
    } catch {
      recognizer = null;
      return set({ status: 'idle', message: 'O reconhecimento de voz falhou.' });
    }
    limit = setTimeout(() => get().finish(), LISTEN_LIMIT_MS);
  },

  finish() {
    clearLimit();
    recognizer?.stop();
  },

  toggle() {
    if (recognizer) get().finish();
    else get().start();
  },

  say(text) {
    set({ message: text });
    if (!useSettings.getState().settings.voiceSpeak) return set({ status: 'idle' });
    set({ status: 'speaking' });
    speak(text, () => { if (get().status === 'speaking') set({ status: 'idle' }); });
  },

  async handle(text) {
    const { say } = get();
    const projects = useProjects.getState().projects.filter((p) => !p.hidden && !p.missing);
    const intent = parseIntent(text, { apps: APPS.filter((a) => a.dock !== false), projects });
    const profile = useProfile.getState().profile;
    switch (intent.type) {
      case 'app':
        openApp(intent.id);
        return say('Aberto.');
      case 'project': {
        const p = projects.find((x) => x.path === intent.path);
        if (p) await openProject(p);
        return say(`Projeto ${p?.name ?? ''} aberto.`);
      }
      case 'ambiguous':
        return say('Não entendi qual projeto. Repita o nome.');
      case 'sync':
        await useProfile.getState().sync();
        return say('Perfil sincronizado.');
      case 'level':
        return say(profile ? `Você está no nível ${profile.level}, ${profile.rank}.` : 'Ainda não li seu perfil.');
      case 'quests': {
        const open = profile?.quests.filter((q) => !q.completedAt) ?? [];
        return say(open.length ? `Faltam ${open.length} quests: ${open.map((q) => q.title).join('; ')}.` : 'Nenhuma quest aberta.');
      }
      case 'system': {
        const t = useTelemetry.getState().data;
        return say(t ? `CPU em ${t.cpu} por cento, memória em ${Math.round((t.ramUsed / t.ramTotal) * 100)} por cento.` : 'Ainda sem dados do sistema.');
      }
      case 'stop': {
        silence();
        stopWatching?.();
        stopWatching = null;
        set({ status: 'idle', message: null });
        if (useClaude.getState().detail?.chat.state !== 'idle') await useClaude.getState().stop();
        return;
      }
      case 'ask':
        return ask(intent.text, say, set);
    }
  },
}));
