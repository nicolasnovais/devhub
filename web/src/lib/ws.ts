import type { WsClientMessage, WsEvent } from '../../../shared/types.ts';

export type WsStatus = 'connecting' | 'open' | 'closed';

export const backoffDelay = (attempt: number): number => Math.min(15_000, 1000 * 2 ** attempt);

const defaultUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export function connectWs(onEvent: (e: WsEvent) => void, onStatus: (s: WsStatus) => void, url = defaultUrl()): { close(): void; send(m: WsClientMessage): boolean } {
  let attempt = 0;
  let stopped = false;
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const open = () => {
    if (stopped) return;
    onStatus('connecting');
    const current = new WebSocket(url);
    socket = current;
    // Callbacks from a socket that is no longer the current one are ignored.
    current.onopen = () => {
      if (socket !== current) return;
      attempt = 0;
      onStatus('open');
    };
    current.onmessage = (m) => {
      if (socket !== current) return;
      try {
        onEvent(JSON.parse(String(m.data)) as WsEvent);
      } catch {
        // ignore malformed frames
      }
    };
    current.onclose = () => {
      if (socket !== current) return;
      onStatus('closed');
      if (!stopped) timer = setTimeout(open, backoffDelay(attempt++));
    };
  };

  open();
  return {
    send(m) {
      if (!socket || socket.readyState !== 1) return false; // 1 = OPEN
      socket.send(JSON.stringify(m));
      return true;
    },
    close() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      const old = socket;
      socket = null;
      if (old) {
        old.onopen = null;
        old.onmessage = null;
        old.onclose = null;
        old.close();
      }
    },
  };
}
