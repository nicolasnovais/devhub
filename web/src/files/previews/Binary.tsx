import { api } from '../../lib/api.ts';
import { notify } from '../../notify/store.ts';
import { baseName, extOf } from '../paths.ts';

export function BinaryCard({ path, note }: { path: string; note?: string }) {
  const open = (target: 'vscode' | 'explorer') => api.openFileExternal(path, target).catch((e: unknown) => notify('error', 'Não foi possível abrir', e instanceof Error ? e.message : String(e)));
  return (
    <div className="bin-card">
      <h3>{baseName(path)}</h3>
      <p>{note ?? `Arquivo ${extOf(path) || 'sem extensão'} sem pré-visualização.`}</p>
      <div className="row-btns">
        <button className="btn ghost" onClick={() => void open('explorer')}>Mostrar no Explorer</button>
        <button className="btn ghost" onClick={() => void open('vscode')}>Abrir no VSCode</button>
      </div>
    </div>
  );
}
