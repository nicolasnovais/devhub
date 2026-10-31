import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef, useState } from 'react';
import type { PtyClientMsg, PtyServerMsg } from '../../../shared/types.ts';
import type { TabMeta } from './actions.ts';
import { XTERM_THEME } from './theme.ts';

type Props = { meta: TabMeta; visible: boolean; onRestart: () => void };

export function TermView({ meta, visible, onRestart }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<{ fit(): void; focus(): void } | null>(null);
  const [ended, setEnded] = useState<{ code: number | null } | null>(null);

  useEffect(() => {
    const el = host.current!;
    const term = new Terminal({
      fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: 13, lineHeight: 1.2, cursorBlink: true, scrollback: 5000, theme: XTERM_THEME,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon((_e, uri) => window.open(uri, '_blank', 'noopener')));
    term.open(el);
    const safeFit = () => {
      if (el.offsetWidth === 0 || el.offsetHeight === 0) return;
      try {
        fit.fit();
      } catch {
        // not laid out yet
      }
    };

    let ws: WebSocket | null = null;
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    const send = (m: PtyClientMsg) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    };
    const sendSize = () => send({ t: 'resize', cols: term.cols, rows: term.rows });
    const connect = () => {
      const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/pty/${meta.id}`);
      sock.binaryType = 'arraybuffer';
      ws = sock;
      sock.onopen = () => {
        attempt = 0;
        term.reset(); // the server replays the scrollback next
        safeFit();
        sendSize();
      };
      sock.onmessage = (m) => {
        if (typeof m.data === 'string') {
          const c = JSON.parse(m.data) as PtyServerMsg;
          if (c.t === 'exit') setEnded({ code: c.code });
          return;
        }
        term.write(new Uint8Array(m.data as ArrayBuffer));
      };
      sock.onclose = (e) => {
        if (disposed || ws !== sock) return;
        if (e.code === 4404) {
          setEnded({ code: null });
          return;
        }
        retry = setTimeout(connect, Math.min(5000, 500 * 2 ** attempt++));
      };
    };
    connect();

    term.onData((d) => send({ t: 'in', d }));
    term.onResize(sendSize);
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
      if (e.code === 'KeyC') {
        const sel = term.getSelection();
        if (sel) void navigator.clipboard.writeText(sel);
        return false;
      }
      if (e.code === 'KeyV') {
        void navigator.clipboard.readText().then((t) => term.paste(t));
        return false;
      }
      return true;
    });
    const ro = new ResizeObserver(safeFit);
    ro.observe(el);
    handle.current = { fit: safeFit, focus: () => term.focus() };

    return () => {
      disposed = true;
      if (retry) clearTimeout(retry);
      ro.disconnect();
      ws?.close();
      term.dispose();
    };
  }, [meta.id]);

  useEffect(() => {
    if (!visible) return;
    handle.current?.fit();
    handle.current?.focus();
  }, [visible]);

  return (
    <div className="termview" style={{ display: visible ? 'flex' : 'none' }} data-testid="termview" data-session={meta.id}>
      <div ref={host} className="xhost" />
      {ended && (
        <div className="tended" role="status">
          <p>{ended.code === null ? 'Esta sessão não existe mais (o servidor reiniciou).' : `Sessão encerrada (código ${ended.code}).`}</p>
          <button className="btn" onClick={onRestart}>{meta.script ? `Rodar ${meta.script} de novo` : 'Reiniciar'}</button>
        </div>
      )}
    </div>
  );
}
