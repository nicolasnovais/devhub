import type { WsEvent } from '../shared/types.ts';

export type Bus = {
  emit(e: WsEvent): void;
  on(fn: (e: WsEvent) => void): () => void;
  last(type: WsEvent['type']): WsEvent | undefined;
};

export function createBus(): Bus {
  const subs = new Set<(e: WsEvent) => void>();
  const lastByType = new Map<WsEvent['type'], WsEvent>();
  return {
    emit(e) {
      lastByType.set(e.type, e);
      for (const fn of subs) fn(e);
    },
    on(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    last: (type) => lastByType.get(type),
  };
}
