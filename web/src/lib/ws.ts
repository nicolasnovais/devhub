import type { WsEvent } from '../../../shared/types.ts';

export type WsStatus = 'connecting' | 'open' | 'closed';

export const backoffDelay = (attempt: number): number => Math.min(15_000, 1000 * 2 ** attempt);

const defaultUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export function connectWs(onEvent: (e: WsEvent) => void, onStatus: (s: WsStatus) => void, url = defaultUrl()): { close(): void } {
  let attempt = 0;
  let stopped = false;
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const open = () => {
    onStatus('connecting');
    socket = new WebSocket(url);
    socket.onopen = () => {
      attempt = 0;
      onStatus('open');
    };
    socket.onmessage = (m) => {
      try {
        onEvent(JSON.parse(String(m.data)) as WsEvent);
      } catch {
        // ignore malformed frames
      }
    };
    socket.onclose = () => {
      onStatus('closed');
      if (!stopped) timer = setTimeout(open, backoffDelay(attempt++));
    };
  };

  open();
  return {
    close() {
      stopped = true;
      if (timer) clearTimeout(timer);
      socket?.close();
    },
  };
}
