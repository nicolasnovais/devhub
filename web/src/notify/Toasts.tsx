import { useEffect, useRef } from 'react';
import type { Notification } from '../../../shared/types.ts';
import { playSound } from '../lib/sound.ts';
import { useScene } from '../scene/store.ts';
import { useNotify } from './store.ts';

function Toast({ n }: { n: Notification }) {
  const remaining = useRef(4000);
  const started = useRef(Date.now());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismiss = () => useNotify.getState().dismiss(n.id);
  const start = () => {
    started.current = Date.now();
    timer.current = setTimeout(dismiss, remaining.current);
  };
  const pause = () => {
    if (timer.current) clearTimeout(timer.current);
    remaining.current -= Date.now() - started.current;
  };
  useEffect(() => {
    playSound('toast');
    useScene.getState().pulse();
    start();
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);
  return (
    <div className={`toast ${n.kind}`} role="status" onMouseEnter={pause} onMouseLeave={start} onFocus={pause} onBlur={start} onClick={dismiss}>
      <b>{n.title}</b>
      {n.body && <small>{n.body}</small>}
      <button type="button" className="toast-x" aria-label="Dispensar" onClick={(e) => { e.stopPropagation(); dismiss(); }}>×</button>
    </div>
  );
}

export function Toasts() {
  const toasts = useNotify((s) => s.toasts);
  return <div className="toasts">{toasts.map((n) => <Toast key={n.id} n={n} />)}</div>;
}
