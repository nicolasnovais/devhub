import { useEffect, useState } from 'react';
import type { RecentFile } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useProjects } from '../projects/store.ts';
import { useSettings } from '../settings/store.ts';
import { openFile } from './open.ts';
import { baseName, keyOf } from './paths.ts';
import { useFiles } from './store.ts';

export function Sidebar(o: { root: string | null; active: string | null; onRoot(root: string): void }) {
  const info = useFiles((s) => s.info);
  const projects = useProjects((s) => s.projects);
  const { settings, update } = useSettings();
  const [recent, setRecent] = useState<RecentFile[]>([]);
  useEffect(() => {
    void api.recentFiles().then(setRecent, () => setRecent([]));
  }, [o.active]);

  const roots = (info?.roots ?? []).filter((r) => r.kind !== 'project');
  const pinned = (info?.roots ?? []).filter((r) => r.kind === 'project' && projects.some((p) => p.pinned && keyOf(p.path) === keyOf(r.path)));
  const item = (r: { path: string; name: string; missing: boolean; kind: string }) => (
    <li key={r.path} className={`${o.root && keyOf(o.root) === keyOf(r.path) ? 'on' : ''} ${r.missing ? 'gone' : ''}`}>
      <button disabled={r.missing} title={r.path} onClick={() => o.onRoot(r.path)}>{r.name}</button>
      {r.missing && r.kind === 'extra' && (
        <button className="mini-x" title="Remover" aria-label={`Remover ${r.name}`} onClick={() => void update({ fileRoots: settings.fileRoots.filter((p) => keyOf(p) !== keyOf(r.path)) })}>×</button>
      )}
    </li>
  );

  return (
    <aside className="files-side">
      <h4>Pastas</h4>
      <ul>{roots.map(item)}</ul>
      {pinned.length > 0 && <><h4>Fixados</h4><ul>{pinned.map(item)}</ul></>}
      <h4>Recentes</h4>
      <ul className="recent">
        {recent.slice(0, 12).map((r) => (
          <li key={r.path}><button title={r.path} onClick={() => openFile(r.path)}>{baseName(r.path)}</button></li>
        ))}
        {recent.length === 0 && <li className="empty">Nada ainda</li>}
      </ul>
    </aside>
  );
}
