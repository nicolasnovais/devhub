import { create } from 'zustand';
import type { ClaudeChat, ClaudeChatDetail, ClaudeDecision, ClaudeEvent } from '../../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';

/** Server messages on these routes are already fixed pt-BR text. */
const message = (e: unknown, fallback: string): string => {
  if (e instanceof TypeError) return 'Sem conexão com o DEVHUB.';
  if (e instanceof ApiError && e.message) return e.message;
  return fallback;
};

type ClaudeStore = {
  chats: ClaudeChat[];
  detail: ClaudeChatDetail | null;
  error: string | null;
  load(): Promise<void>;
  open(id: string): Promise<void>;
  create(projectPath: string): Promise<string | null>;
  send(text: string): Promise<boolean>;
  decide(decision: ClaudeDecision): Promise<void>;
  stop(): Promise<void>;
  remove(id: string): Promise<void>;
  event(e: ClaudeEvent): void;
};

export const useClaude = create<ClaudeStore>((set, get) => ({
  chats: [], detail: null, error: null,
  async load() {
    try {
      const chats = await api.claudeChats();
      set({ chats, error: null });
      const open = get().detail?.chat.id;
      if (open) await get().open(open);
    } catch (e) {
      set({ error: message(e, 'Não foi possível ler as conversas.') });
    }
  },
  async open(id) {
    try {
      set({ detail: await api.claudeChat(id), error: null });
    } catch (e) {
      set({ error: message(e, 'Não foi possível abrir a conversa.') });
    }
  },
  async create(projectPath) {
    try {
      const chat = await api.claudeCreate(projectPath);
      set((s) => ({ chats: [chat, ...s.chats], detail: { chat, messages: [], approval: null, partial: '' }, error: null }));
      return chat.id;
    } catch (e) {
      set({ error: message(e, 'Não foi possível criar a conversa.') });
      return null;
    }
  },
  async send(text) {
    const id = get().detail?.chat.id;
    if (!id) return false;
    try {
      await api.claudeSend(id, text);
      set({ error: null });
      return true;
    } catch (e) {
      set({ error: message(e, 'Não foi possível enviar a mensagem.') });
      return false;
    }
  },
  async decide(decision) {
    const d = get().detail;
    if (!d?.approval) return;
    try {
      await api.claudeDecide(d.chat.id, d.approval.requestId, decision);
    } catch (e) {
      set({ error: message(e, 'Não foi possível registrar a decisão.') });
    }
  },
  async stop() {
    const id = get().detail?.chat.id;
    if (!id) return;
    try {
      await api.claudeStop(id);
    } catch (e) {
      set({ error: message(e, 'Não foi possível parar o Claude.') });
    }
  },
  async remove(id) {
    try {
      await api.claudeRemove(id);
      set((s) => ({ chats: s.chats.filter((c) => c.id !== id), detail: s.detail?.chat.id === id ? null : s.detail, error: null }));
    } catch (e) {
      set({ error: message(e, 'Não foi possível apagar a conversa.') });
    }
  },
  event(e) {
    if (e.type === 'state') {
      set((s) => ({ chats: s.chats.map((c) => (c.id === e.chatId ? { ...c, state: e.state } : c)) }));
      // The title and the order change with the first message of a turn.
      if (e.state === 'idle') void api.claudeChats().then((chats) => set({ chats })).catch(() => {});
    }
    const d = get().detail;
    if (!d || d.chat.id !== e.chatId) return;
    if (e.type === 'delta') set({ detail: { ...d, partial: d.partial + e.text } });
    if (e.type === 'approval') set({ detail: { ...d, approval: e.approval } });
    if (e.type === 'state') set({ detail: { ...d, chat: { ...d.chat, state: e.state }, partial: e.state === 'idle' ? '' : d.partial } });
    if (e.type === 'message' && !d.messages.some((m) => m.id === e.message.id)) {
      set({ detail: { ...d, messages: [...d.messages, e.message], partial: e.message.kind === 'assistant' ? '' : d.partial } });
    }
  },
}));
