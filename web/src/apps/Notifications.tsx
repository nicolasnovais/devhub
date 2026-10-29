import { useState } from 'react';
import type { NotificationKind } from '../../../shared/types.ts';
import { useNotify } from '../notify/store.ts';

const FILTERS: { id: NotificationKind | 'all'; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'info', label: 'Info' },
  { id: 'warn', label: 'Avisos' },
  { id: 'error', label: 'Erros' },
];

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function NotificationsApp() {
  const { items, markRead, markAllRead } = useNotify();
  const [filter, setFilter] = useState<NotificationKind | 'all'>('all');
  const shown = items.filter((n) => filter === 'all' || n.kind === filter);

  return (
    <div className="app notifications">
      <div className="toolbar">
        {FILTERS.map((f) => (
          <button key={f.id} className={filter === f.id ? 'chip on' : 'chip'} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
        <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={() => void markAllRead()}>
          Marcar todas como lidas
        </button>
      </div>
      {shown.length === 0 && <p className="sub">Nada por aqui.</p>}
      <ul className="nlist">
        {shown.map((n) => {
          const content = (
            <>
              <b>{n.title}</b>
              {n.body && <span>{n.body}</span>}
              <time dateTime={n.createdAt}>{fmt(n.createdAt)}</time>
            </>
          );
          return (
            <li key={n.id} className={`n ${n.kind} ${n.read ? 'read' : ''}`}>
              {n.read ? content : <button type="button" className="n-btn" onClick={() => void markRead(n.id)}>{content}</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
