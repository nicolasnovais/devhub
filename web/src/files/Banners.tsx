import type { Doc } from './docs.ts';
import { useDocs } from './docs.ts';

export function Banners({ doc, onCompare }: { doc: Doc; onCompare(): void }) {
  const d = useDocs.getState();
  return (
    <>
      {doc.disk === 'changed' && (
        <div className="band warn" role="alert">
          <span>O arquivo mudou no disco.</span>
          <button className="btn ghost" onClick={() => void d.reload(doc.path)}>Recarregar</button>
          {doc.diskText !== null && <button className="btn ghost" onClick={onCompare}>Comparar</button>}
          <button className="btn" onClick={() => void d.keepMine(doc.path)}>Manter o meu</button>
        </div>
      )}
      {doc.disk === 'deleted' && (
        <div className="band bad" role="alert">
          <span>Apagado no disco. Salvar (Ctrl+S) recria o arquivo.</span>
          {doc.restored && <button className="btn ghost" onClick={() => void d.discard(doc.path)}>Descartar</button>}
        </div>
      )}
      {doc.restored && doc.disk === 'same' && (
        <div className="band info">
          <span>Alterações não salvas restauradas.</span>
          <button className="btn ghost" onClick={() => void d.discard(doc.path)}>Descartar</button>
        </div>
      )}
      {doc.reason && <div className="band info"><span>{doc.reason}</span></div>}
    </>
  );
}
