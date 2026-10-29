import { useState } from 'react';
import { Icon } from '../apps/icons.tsx';
import { notify } from '../notify/store.ts';
import { switchWorkspace } from '../shell/transitions.ts';
import { useWorkspaces } from './store.ts';

export function WorkspaceTabs() {
  const { list, activeId, create, rename, remove, move } = useWorkspaces();
  const [editing, setEditing] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const askRemove = async (id: string, name: string) => {
    if (!confirm(`Apagar o espaço "${name}"? As janelas dele serão fechadas.`)) return;
    if ((await remove(id)) === 'last') await notify('warn', 'O último espaço não pode ser apagado');
  };

  const add = async () => {
    const ws = await create(`Espaço ${list.length + 1}`);
    await switchWorkspace(ws.id);
    setEditing(ws.id);
  };

  return (
    <div className="ws-tabs" role="tablist" aria-label="Espaços de trabalho">
      {list.map((w, i) =>
        editing === w.id ? (
          <input
            key={w.id}
            className="ws-edit"
            autoFocus
            defaultValue={w.name}
            maxLength={40}
            aria-label="Nome do espaço"
            onFocus={(e) => e.target.select()}
            onBlur={(e) => { void rename(w.id, e.target.value.trim() || w.name); setEditing(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(null); }}
          />
        ) : (
          <button
            key={w.id}
            role="tab"
            aria-selected={w.id === activeId}
            className={w.id === activeId ? 'act' : ''}
            draggable
            title="Clique para abrir · duplo clique renomeia · botão direito ou Delete apaga · F2 renomeia"
            onClick={() => void switchWorkspace(w.id)}
            onDoubleClick={() => setEditing(w.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              void askRemove(w.id, w.name);
            }}
            onKeyDown={(e) => {
              if (e.key === 'F2') { e.preventDefault(); setEditing(w.id); }
              else if (e.key === 'Delete') { e.preventDefault(); void askRemove(w.id, w.name); }
            }}
            onDragStart={() => setDragId(w.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => { if (dragId && dragId !== w.id) void move(dragId, i); setDragId(null); }}
          >
            <small>{i + 1}</small>
            {w.name}
          </button>
        ),
      )}
      <button className="ws-add" aria-label="Novo espaço" onClick={() => void add()}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  );
}
