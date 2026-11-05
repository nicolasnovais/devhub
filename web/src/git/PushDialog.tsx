import { useState } from 'react';
import type { PushPreview } from '../../../shared/types.ts';

export function PushDialog({ preview, onCancel, onSend }: { preview: PushPreview; onCancel(): void; onSend(confirmName: string | undefined): void }) {
  const [name, setName] = useState('');
  const { guard } = preview;
  const production = guard.level === 'production';
  const hidden = preview.total - preview.commits.length;
  return (
    <div className="git-push" role="dialog" aria-label="Confirmar push">
      <h3>Push para {preview.remote}/{preview.target}</h3>
      {production && <p className="git-danger">Isto publica em produção. Digite <b>{guard.projectName}</b> para confirmar.</p>}
      {guard.level === 'preview' && <p className="sub">Este push gera um deploy de preview.</p>}
      {preview.setUpstream && <p className="sub">Primeiro push desta branch: o upstream será criado.</p>}
      {preview.commits.length === 0 ? <p className="sub">Nenhum commit novo.</p> : (
        <ul className="git-push-list">{preview.commits.map((c) => <li key={c.hash}><code>{c.short}</code> {c.subject}</li>)}</ul>
      )}
      {hidden > 0 && <p className="sub">+{hidden} {hidden === 1 ? 'commit' : 'commits'}</p>}
      {production && (
        <label className="field"><span>Nome do projeto</span>
          <input aria-label="Nome do projeto" value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <div className="git-push-row">
        <button className="btn ghost" onClick={onCancel}>Cancelar</button>
        <button className={`btn ${production ? 'danger' : ''}`} disabled={production && name !== guard.projectName} onClick={() => onSend(production ? name : undefined)}>Enviar</button>
      </div>
    </div>
  );
}
