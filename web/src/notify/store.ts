import { create } from 'zustand';
import type { Notification, NotificationKind } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';

type NotifyState = {
  items: Notification[];
  toasts: Notification[];
  load(): Promise<void>;
  add(n: Notification): void;
  dismiss(id: string): void;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
};

export const useNotify = create<NotifyState>((set, get) => ({
  items: [],
  toasts: [],
  async load() {
    set({ items: await api.listNotifications() });
  },
  add(n) {
    if (get().items.some((x) => x.id === n.id)) return;
    set((s) => ({ items: [n, ...s.items], toasts: [...s.toasts, n].slice(-4) }));
  },
  dismiss(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  async markRead(id) {
    const updated = await api.markRead(id);
    set((s) => ({ items: s.items.map((x) => (x.id === id ? updated : x)) }));
  },
  async markAllRead() {
    for (const n of get().items.filter((x) => !x.read)) await get().markRead(n.id);
  },
}));

export async function notify(kind: NotificationKind, title: string, body = ''): Promise<void> {
  try {
    useNotify.getState().add(await api.createNotification({ kind, title, body }));
  } catch {
    useNotify.getState().add({ id: crypto.randomUUID(), kind, title, body, createdAt: new Date().toISOString(), read: false });
  }
}
